import * as THREE from 'three';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/800.css';
import './style.css';
import { City } from './world.ts';
import {
  disposeObject,
  makeAvatar,
  makeEntity,
  makeViewmodel,
  updateAvatar,
  type Avatar,
} from './entities.ts';
import { GameAudio } from './audio.ts';
import { updateViewmodel } from './weapon-motion.ts';
import { ProximityVoice } from './voice.ts';
import { UI, type AimTarget } from './ui.ts';
import { EYE_HEIGHT, JOBS, PROPS, PROTOCOL, TICK_RATE, WEAPONS, entitySize } from '../shared/catalog.ts';
import { BLOCKS, doorBox } from '../shared/map.ts';
import { direction, idleInput, movePlayer, normalizeTouchStick, rayBox } from '../shared/movement.ts';
import { applyDelta } from '../shared/replication.ts';
import type {
  Box,
  ClientMessage,
  Entity,
  Input,
  Motion,
  Player,
  ServerMessage,
  Snapshot,
  WeaponId,
} from '../shared/types.ts';

const ui = new UI();
const audio = new GameAudio();
const voice = new ProximityVoice();
voice.onChange = (status) => ui.updateVoice(status);
voice.onNotice = (message) => ui.notice(message);
ui.onVoice = (command, id) => {
  if (command === 'mic') {
    if (['ready', 'requesting'].includes(voice.status.microphone)) voice.disableMicrophone();
    else void voice.enableMicrophone();
  } else if (command === 'deafen') voice.toggleDeafened();
  else if (command === 'mute' && id) voice.toggleMute(id);
};
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(ui.settings.fov, innerWidth / innerHeight, 0.06, 420);
camera.rotation.order = 'YXZ';
const initialQuality = ui.settings.quality;
const renderer = new THREE.WebGLRenderer({
  antialias: initialQuality === 'high',
  powerPreference: 'high-performance',
});
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, initialQuality === 'mobile' ? (Math.min(innerWidth, innerHeight) < 400 ? 0.95 : 1.2) : initialQuality === 'high' ? 1.6 : 1));
renderer.shadowMap.enabled = initialQuality === 'high';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.13;
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Keep world, shadow and first-person passes in the same frame's telemetry.
renderer.info.autoReset = false;
ui.el('viewport').append(renderer.domElement);
const city = new City(scene, renderer, initialQuality);
const viewScene = new THREE.Scene();
viewScene.add(new THREE.HemisphereLight('#e0e5cf', '#7a7358', 2.7));
const viewLight = new THREE.DirectionalLight('#fff0ca', 2.1);
viewLight.position.set(-1, 3, 2);
viewScene.add(viewLight);
const viewCamera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.01, 10);
const models = new Map<WeaponId, THREE.Group>();
const entityVisuals = new Map<string, THREE.Group>();
const avatars = new Map<string, Avatar>();
const keys = new Set<string>();
const touchMode = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;
if (touchMode) document.documentElement.classList.add('touch-device');
const touchInput = { x: 0, y: 0, jump: false, sprint: false };
let joystickPointer = -1, lookPointer = -1;
let lookX = 0, lookY = 0, lastRenderedAt = 0;
let socket: WebSocket | undefined,
  myId = '',
  state: Snapshot | undefined,
  me: Player | undefined;
let predicted: Motion = { x: 0, y: 0, z: 24, vy: 0, grounded: true };
let pending: Input[] = [],
  seq = 0,
  yaw = 0,
  pitch = 0,
  ping = 0,
  lastInputTime = 0;
let clockOffset = 0,
  lastFrame = performance.now(),
  accumulator = 0,
  elapsed = 0,
  hudTimer = 0,
  stepTimer = 0,
  recoil = 0;
let mouseDown = false,
  nextFire = 0,
  lastHealth = 100,
  progressEnd = 0,
  progressStart = 0,
  connectedAt = 0;
let fallbackActive = false,
  fallbackDrag = false;
const cameraPos = new THREE.Vector3(0, EYE_HEIGHT, 24);
const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
const beam = new THREE.Line(
  beamGeo,
  new THREE.LineBasicMaterial({ color: '#78d7ff', transparent: true, opacity: 0.9 }),
);
beam.frustumCulled = false;
beam.visible = false;
scene.add(beam);
const shotLines: { object: THREE.Line; until: number }[] = [];
const locked = () => document.pointerLockElement === renderer.domElement;
const controlsActive = () => locked() || fallbackActive;
const serverNow = () => Date.now() + clockOffset;
function send(message: ClientMessage): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}
function action(name: string, target?: string, value?: string | number | boolean): void {
  send({ type: 'action', action: name, target, value });
}
function lock(): void {
  if (!ui.playing || ui.menu || ui.chatOpen) return;
  const fallback = () => {
    if (!ui.menu && !ui.chatOpen) {
      fallbackActive = true;
      ui.notice(
        'Mouse capture unavailable in this browser. Hold right mouse to look; Alt + left click for alternate use.',
      );
    }
  };
  try {
    renderer.domElement.requestPointerLock()?.catch(fallback);
  } catch {
    fallback();
  }
}
function releaseControls(): void {
  voice.setTalking(false);
  keys.clear();
  touchInput.x = touchInput.y = 0;
  touchInput.jump = touchInput.sprint = false;
  joystickPointer = lookPointer = -1;
  mouseDown = false;
  fallbackActive = fallbackDrag = false;
  action('release');
  if (locked()) document.exitPointerLock();
  if (me) send({ type: 'input', input: { ...idleInput(), seq: ++seq, yaw, pitch } });
}
async function requestMobileLandscape(): Promise<void> {
  if (!touchMode) return;

  const root = document.documentElement as HTMLElement & {
    requestFullscreen?: (options?: FullscreenOptions) => Promise<void>;
  };
  if (!document.fullscreenElement && document.fullscreenEnabled && root.requestFullscreen) {
    try {
      await root.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      // Some mobile browsers block fullscreen; still try the orientation API below.
    }
  }

  const orientation = screen.orientation as
    | (ScreenOrientation & { lock?: (value: string) => Promise<void> })
    | undefined;
  if (orientation?.lock) {
    try {
      await orientation.lock('landscape');
      return;
    } catch {
      // Orientation lock can be disabled by the browser or device settings.
    }
  }

  if (window.matchMedia('(orientation: portrait)').matches)
    ui.notice('چرخش خودکار در مرورگر در دسترس نیست؛ چرخش خودکار گوشی را روشن کنید یا از کنترل‌های حالت عمودی استفاده کنید.');
}
ui.onResume = () => {
  lock();
  void requestMobileLandscape();
};
ui.onMenu = releaseControls;
ui.onAction = (name, target, value) => {
  action(name, target, value);
  if (name === 'tool') setTimeout(() => action('equip', 'toolgun'), 90);
};
ui.onChat = (text) => send({ type: 'chat', text });
ui.onSettings = () => {
  audio.setVolume(ui.settings.volume);
  voice.setVolume(ui.settings.voiceVolume);
  camera.fov = ui.settings.fov;
  camera.updateProjectionMatrix();
  const quality = ui.settings.quality;
  renderer.shadowMap.enabled = quality === 'high';
  city.setQuality(quality);
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'mobile' ? (Math.min(innerWidth, innerHeight) < 400 ? 0.95 : 1.2) : quality === 'high' ? 1.6 : 1));
  lastRenderedAt = 0;
};
ui.onSettings();

async function refreshStatus(): Promise<void> {
  try {
    const response = await fetch('/api/status');
    if (!response.ok) throw new Error();
    const status = await response.json();
    ui.serverName = status.name;
    ui.el('password-row').hidden = !status.password;
    if (!ui.playing && !ui.accountBusy && socket?.readyState !== WebSocket.CONNECTING)
      ui.status(`${status.players} residents online · Join the city`);
  } catch {
    if (!ui.playing) ui.status('Server unavailable. Check that the Iran RP server is running.');
  }
}
void refreshStatus();
async function leaveSession(): Promise<void> {
  if (!socket || socket.readyState === WebSocket.CLOSED) return;
  const ws = socket;
  const closed = new Promise<void>((done) => ws.addEventListener('close', () => done(), { once: true }));
  ws.close();
  await closed;
}
ui.onAccount = async (action, username, password) => {
  if (ui.accountBusy) return;
  ui.status(action === 'register' ? 'Saving your account…' : 'Signing in…', true);
  ui.showLoading(action === 'register' ? 'Creating your account…' : 'Signing in to your account…');
  try {
    const guestToken =
      action === 'register' ? (localStorage.getItem('openrp-token') ?? undefined) : undefined;
    const response = await fetch('/api/account', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, username, password, token: guestToken }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not sign in.');
    await leaveSession();
    localStorage.setItem('openrp-account-token', result.token);
    localStorage.setItem('openrp-account', result.username);
    if (action === 'register' && guestToken) localStorage.removeItem('openrp-token');
    ui.onConnect(result.name, ui.input('server-password').value, true);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not reach the server.';
    ui.hideLoading();
    ui.status(message);
    ui.notice(message, 'error');
  }
};
ui.onSignOut = async () => {
  if (ui.accountBusy) return;
  ui.setAccountBusy(true);
  try {
    if (ui.username) {
      const response = await fetch('/api/account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout', token: localStorage.getItem('openrp-account-token') }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not sign out.');
      localStorage.removeItem('openrp-account-token');
      localStorage.removeItem('openrp-account');
    }
    await leaveSession();
    ui.username = undefined;
    ui.entryMode('login');
    ui.status('Signed out. Your belongings are saved.');
  } catch (error) {
    ui.notice((error as Error).message, 'error');
  } finally {
    ui.setAccountBusy(false);
  }
};
ui.onConnect = (name, password, account = false) => {
  if (socket?.readyState === WebSocket.CONNECTING || socket?.readyState === WebSocket.OPEN) return;
  void requestMobileLandscape();
  ui.showLoading('Opening a secure connection to Iran RP…');
  ui.clearSession();
  audio.init();
  void voice.prepare();
  audio.setVolume(ui.settings.volume);
  ui.status('Joining the district…', true);
  if (!account) localStorage.setItem('openrp-name', name);
  seq = 0;
  pending = [];
  myId = '';
  state = undefined;
  me = undefined;
  mouseDown = false;
  keys.clear();
  let ws: WebSocket;
  try {
    ws = socket = new WebSocket(
      `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not create a server connection.';
    ui.hideLoading();
    ui.status(message);
    ui.notice(message, 'error');
    return;
  }
  let rejection = '';
  let firstStateTimeout = 0;
  const heartbeat = window.setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify({ type: 'ping', time: Date.now() }));
    } catch {
      // The socket may be closing while the heartbeat is queued.
    }
  }, 3000);
  const connectTimeout = window.setTimeout(() => {
    if (socket !== ws || myId) return;
    rejection = 'The server did not respond in time. Please try again.';
    ws.close(4000, 'Connection timeout');
  }, 15000);
  ws.addEventListener('open', () => {
    ui.updateLoading('Connected to the server. Joining the district…');
    send({
      type: 'join',
      name,
      password,
      account,
      token: localStorage.getItem(account ? 'openrp-account-token' : 'openrp-token') ?? undefined,
    });
  });
  ws.addEventListener('message', (event) => {
    if (socket !== ws) return;
    let msg: ServerMessage;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (msg.type === 'welcome') {
      clearTimeout(connectTimeout);
      if (msg.protocol !== PROTOCOL) {
        rejection = 'Client/server version mismatch. Refresh the page.';
        ws.close();
        return;
      }
      myId = msg.id;
      firstStateTimeout = window.setTimeout(() => {
        if (socket !== ws || !myId || state) return;
        rejection = 'The server accepted the connection but did not send the initial game state.';
        ws.close(4001, 'Initial game state timeout');
      }, 10000);
      voice.connect(msg.id, msg.voiceTicket);
      ui.username = msg.username;
      if (msg.username) {
        localStorage.setItem('openrp-account-token', msg.token);
        localStorage.setItem('openrp-account', msg.username);
      } else {
        localStorage.setItem('openrp-token', msg.token);
        localStorage.setItem('openrp-name', msg.name);
      }
      ui.setAccountBusy(false);
      ui.serverName = msg.serverName;
      ui.connected();
      connectedAt = performance.now();
      yaw = pitch = 0;
      // This asynchronous callback cannot rely on a browser user activation.
      ui.open('pause');
      ui.notice('Connected. Click Return to the streets to start playing.');
    } else if (msg.type === 'state') {
      receiveState(msg);
      if (state) window.clearTimeout(firstStateTimeout);
    } else if (msg.type === 'delta' && state) receiveState(applyDelta(state, msg));
    else if (msg.type === 'pong') ping = Math.round(Date.now() - msg.time);
    else if (msg.type === 'contract-state') {
      ui.contracts = msg.entries;
      if (ui.menu === 'contracts') ui.renderMenu();
    } else if (msg.type === 'weapon-inspection') ui.showWeaponInspection(msg);
    else if (msg.type === 'notice') {
      if (!myId) rejection = msg.text;
      ui.notice(msg.text, msg.tone);
    } else if (msg.type === 'chat') ui.chat(msg);
    else if (msg.type === 'shot') {
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(msg.from.x, msg.from.y, msg.from.z),
          new THREE.Vector3(msg.to.x, msg.to.y, msg.to.z),
        ]),
        new THREE.LineBasicMaterial({ color: '#eedca2', transparent: true, opacity: 0.7 }),
      );
      scene.add(line);
      shotLines.push({ object: line, until: performance.now() + 75 });
      if (msg.shooter === myId) {
        recoil = 1;
        if (msg.hit) {
          ui.el('hitmarker').hidden = false;
          setTimeout(() => {
            ui.el('hitmarker').hidden = true;
          }, 130);
        }
      }
      if (me) audio.shot(msg.weapon, msg.shooter === myId ? 1 : audio.distanceGain(msg.from, me));
    } else if (msg.type === 'sound' && me) audio.effect(msg.sound, audio.distanceGain(msg.position, me));
    else if (msg.type === 'progress') {
      progressEnd = msg.end;
      progressStart = serverNow();
      ui.el('progress').querySelector('span')!.textContent = msg.label;
    }
  });
  ws.addEventListener('close', (event) => {
    clearTimeout(connectTimeout);
    clearTimeout(firstStateTimeout);
    clearInterval(heartbeat);
    if (socket !== ws) return;
    releaseControls();
    voice.disconnect();
    const closeDetail = event.reason ? `: ${event.reason}` : '';
    const disconnectReason =
      rejection ||
      (event.code === 1008
        ? `Connection closed: ${event.reason || 'check your identity or server rules'}.`
        : event.code === 1006
          ? 'The game server interrupted the WebSocket connection (1006). Check the Render Web Service and its start command.'
          : `Disconnected from the city server (code ${event.code}${closeDetail}). Enter the district to reconnect.`);
    ui.disconnected(disconnectReason);
    state = undefined;
    me = undefined;
    pending = [];
    for (const a of avatars.values()) disposeObject(a.root);
    avatars.clear();
    for (const e of entityVisuals.values()) disposeObject(e);
    entityVisuals.clear();
    beam.visible = false;
  });
  ws.addEventListener('error', () => {
    rejection ||= 'Could not reach the server. Check the address and try again.';
    ui.updateLoading('Could not reach the city server. Waiting for connection to close…');
  });
};
function entityBox(e: Entity): Box {
  const [w, h, d] = entitySize(e.kind),
    m = new THREE.Matrix4().makeRotationFromQuaternion(
      new THREE.Quaternion(e.q.x, e.q.y, e.q.z, e.q.w),
    ).elements;
  return {
    x: e.x,
    y: e.y,
    z: e.z,
    w: Math.abs(m[0]) * w + Math.abs(m[4]) * h + Math.abs(m[8]) * d,
    h: Math.abs(m[1]) * w + Math.abs(m[5]) * h + Math.abs(m[9]) * d,
    d: Math.abs(m[2]) * w + Math.abs(m[6]) * h + Math.abs(m[10]) * d,
  };
}
function colliders(): Box[] {
  return [
    ...BLOCKS,
    ...(state?.doors.filter((d) => !d.open).map(doorBox) ?? []),
    ...(state?.entities.filter((e) => !(e.fading && e.fadeUntil > serverNow())).map(entityBox) ?? []),
  ];
}
function receiveState(snapshot: Snapshot): void {
  const p = snapshot.players.find((p) => p.id === myId);
  if (!p) return;
  const first = !me;
  if (first) {
    yaw = p.yaw;
    pitch = p.pitch;
  }
  state = snapshot;
  me = p;
  voice.updateWorld(p, snapshot.players);
  clockOffset = snapshot.time - Date.now() + ping / 2;
  pending = pending.filter((i) => i.seq > p.seq);
  predicted = { x: p.x, y: p.y, z: p.z, vy: p.vy, grounded: p.grounded };
  if (!p.deadUntil && !p.arrestedUntil) {
    const boxes = colliders();
    for (const input of pending) movePlayer(predicted, input, 1 / TICK_RATE, boxes);
  }
  if (
    first ||
    cameraPos.distanceTo(new THREE.Vector3(predicted.x, predicted.y + EYE_HEIGHT, predicted.z)) > 4
  )
    cameraPos.set(predicted.x, predicted.y + (p.crouch ? 1.02 : EYE_HEIGHT), predicted.z);
  if (p.health < lastHealth && !first) {
    document.body.classList.add('hurt');
    setTimeout(() => document.body.classList.remove('hurt'), 240);
  }
  lastHealth = p.health;
  city.updateDoors(snapshot.doors);
  const ids = new Set(snapshot.entities.map((e) => e.id));
  for (const [id, visual] of entityVisuals)
    if (!ids.has(id)) {
      disposeObject(visual);
      entityVisuals.delete(id);
    }
  for (const e of snapshot.entities) {
    let visual = entityVisuals.get(e.id);
    if (!visual || visual.userData.color !== e.color) {
      if (visual) disposeObject(visual);
      visual = makeEntity(e);
      visual.position.set(e.x, e.y, e.z);
      visual.quaternion.set(e.q.x, e.q.y, e.q.z, e.q.w);
      entityVisuals.set(e.id, visual);
      scene.add(visual);
    }
    visual.visible = !(e.fading && e.fadeUntil > snapshot.time);
  }
  const playerIds = new Set(snapshot.players.map((p) => p.id));
  for (const [id, a] of avatars)
    if (!playerIds.has(id)) {
      disposeObject(a.root);
      avatars.delete(id);
    }
  for (const other of snapshot.players) {
    if (other.id === myId) continue;
    let a = avatars.get(other.id);
    if (!a || a.job !== other.job) {
      if (a) disposeObject(a.root);
      a = makeAvatar(other);
      a.root.position.set(other.x, other.y, other.z);
      avatars.set(other.id, a);
      scene.add(a.root);
    }
  }
  if (first) ui.update(snapshot, p, ping);
}
function makeInput(): Input {
  const active = (controlsActive() || touchMode) && !ui.menu && !ui.chatOpen && me && !me.deadUntil;
  const forward = touchMode ? -touchInput.y : (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const right = touchMode ? touchInput.x : (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  return {
    seq: ++seq,
    forward: active ? forward : 0,
    right: active ? right : 0,
    yaw,
    pitch,
    jump: !!active && (touchMode ? touchInput.jump : keys.has('Space')),
    sprint: !!active && (touchMode ? touchInput.sprint : keys.has('ShiftLeft') || keys.has('ShiftRight')),
    crouch: !!active && !touchMode && (keys.has('ControlLeft') || keys.has('ControlRight')),
  };
}
function aim(): AimTarget | undefined {
  if (!state || !me || me.deadUntil) return;
  const origin = camera.position,
    dir = direction(yaw, pitch),
    maxRange = ['physgun', 'toolgun'].includes(me.weapon) ? 12 : 3.4;
  let nearest = maxRange,
    target: AimTarget | undefined;
  for (const b of BLOCKS) {
    const t = rayBox(origin, dir, b, nearest);
    if (t !== null) nearest = t;
  }
  for (const d of state.doors) {
    const t = rayBox(origin, dir, doorBox(d), nearest);
    if (t === null) continue;
    nearest = t;
    const owner = state.players.find((p) => p.id === d.owner);
    target = {
      kind: 'door',
      id: d.id,
      title: d.name,
      detail: d.public
        ? 'Shared entrance · open to everyone'
        : d.group
          ? 'Civil Protection property'
          : d.owner
            ? `Owned by ${owner?.name ?? 'an offline resident'}${d.locked ? ' · Locked' : ''}`
            : `Unowned · $${d.price}`,
      hint: `E  ${d.open ? 'Close' : 'Open'} door     C  ${d.owner || d.group || d.public ? 'Manage' : 'Buy property'}`,
    };
  }
  for (const e of state.entities) {
    if (e.fading && e.fadeUntil > serverNow()) continue;
    const t = rayBox(origin, dir, entityBox(e), nearest);
    if (t === null) continue;
    nearest = t;
    const owner = state.players.find((p) => p.id === e.owner)?.name ?? 'an offline resident';
    const title =
      PROPS.find((v) => v.id === e.kind)?.name ??
      {
        printer: 'Money printer',
        tipjar: 'Tip jar',
        microwave: 'Microwave',
        shipment: `${e.item ? WEAPONS[e.item].name : 'Weapon'} shipment`,
        money: `$${e.cash}`,
        food: 'Meal',
        weapon: e.item ? WEAPONS[e.item].name : 'Dropped firearm',
      }[e.kind as 'printer'];
    target = {
      kind: 'entity',
      id: e.id,
      title,
      detail:
        e.kind === 'tipjar'
          ? `Voluntary tips for ${owner}`
          : e.kind === 'weapon'
            ? `${e.loadedAmmo ?? 0} loaded · ${e.reserveAmmo ?? 0} reserve · E to pick up`
            : e.kind === 'printer'
              ? `$${e.cash} ready · ${owner}`
              : e.kind === 'shipment' || e.kind === 'microwave'
                ? `${e.stock} in stock · $${e.price} each · ${owner}`
                : `Owned by ${owner}${e.frozen ? ' · Frozen' : ''}`,
      hint:
        e.kind === 'tipjar'
          ? 'E  Leave a tip     C  Options'
          : e.kind === 'printer'
            ? 'E  Collect / confiscate     C  Options'
            : ['shipment', 'microwave', 'money', 'weapon'].includes(e.kind)
              ? 'E  Use / buy     C  Options'
              : me.weapon === 'physgun'
                ? 'Hold LMB  Grab     RMB  Freeze'
                : 'Equip Physics Gun to move · Q for tools',
    };
  }
  for (const p of state.players) {
    if (p.id === myId || p.deadUntil) continue;
    const t = rayBox(origin, dir, { x: p.x, y: p.y + 0.9, z: p.z, w: 0.65, h: 1.8, d: 0.65 }, nearest);
    if (t === null) continue;
    nearest = t;
    target = {
      kind: 'player',
      id: p.id,
      title: p.name,
      detail: `${p.jobTitle ? `${p.jobTitle} · ` : ''}${JOBS[p.job].name}${p.wantedUntil ? ` · WANTED: ${p.wantedReason}` : ''}`,
      hint: 'C  Resident actions     V  Voice     Y  Text',
    };
  }
  return target;
}
document.addEventListener('keydown', (event) => {
  if (event.code === 'Escape') {
    if (document.fullscreenElement) {
      event.preventDefault();
      void document.exitFullscreen().catch(() => {});
      return;
    }
    if (ui.chatOpen) {
      event.preventDefault();
      ui.closeChat();
    } else if (ui.menu) {
      event.preventDefault();
      ui.close();
    } else if (fallbackActive) ui.open('pause');
    return;
  }
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes((event.target as HTMLElement).tagName)) return;
  if (event.repeat) return;
  const menus: Record<string, string> = {
    F1: 'help',
    F4: 'jobs',
    KeyQ: 'build',
    Tab: 'players',
    KeyC: 'context',
  };
  if (menus[event.code] && (ui.playing || event.code === 'F1')) {
    event.preventDefault();
    ui.open(menus[event.code]);
    return;
  }
  if (!ui.playing || !me || ui.menu) return;
  if (event.code === 'KeyY' || event.code === 'Enter') {
    event.preventDefault();
    ui.openChat();
    return;
  }
  if (!controlsActive()) return;
  if (['Space', 'ControlLeft', 'ControlRight'].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (event.code === 'KeyV') {
    event.preventDefault();
    if (voice.status.microphone === 'ready') voice.setTalking(true);
    else {
      ui.open('settings');
      ui.notice('Enable your microphone, return to the streets, then hold V to talk.');
    }
  }
  if (/^Digit[1-9]$/.test(event.code)) {
    const w = me.weapons[Number(event.code.slice(-1)) - 1];
    if (w) action('equip', w);
  }
  if (event.code === 'KeyE') {
    const t = aim();
    if (t?.kind === 'entity' && state?.entities.find((e) => e.id === t.id)?.kind === 'tipjar')
      ui.open('context', t);
    else if (t) action('interact', t.id);
  }
  if (event.code === 'KeyR') action(me.holding ? 'rotate' : 'reload');
  if (event.code === 'KeyF') action('fade');
  if (event.code === 'KeyZ') action('undo');
});
document.addEventListener('keyup', (event) => {
  keys.delete(event.code);
  if (event.code === 'KeyV') voice.setTalking(false);
});
document.addEventListener('mousemove', (event) => {
  if (!(locked() || (fallbackActive && fallbackDrag)) || ui.menu || ui.chatOpen) return;
  yaw = (yaw - event.movementX * 0.002 * ui.settings.sensitivity) % (Math.PI * 2);
  pitch = THREE.MathUtils.clamp(pitch - event.movementY * 0.002 * ui.settings.sensitivity, -1.48, 1.48);
});
document.addEventListener('pointerlockchange', () => {
  if (locked()) {
    fallbackActive = false;
  } else {
    keys.clear();
    voice.setTalking(false);
    mouseDown = false;
    action('release');
    setTimeout(() => {
      if (ui.playing && !ui.menu && !ui.chatOpen) ui.open('pause');
    }, 40);
  }
});
renderer.domElement.addEventListener('click', () => {
  if (!touchMode && ui.playing && !ui.menu && !ui.chatOpen && !controlsActive()) lock();
});
document.addEventListener('mousedown', (event) => {
  if (!controlsActive() || ui.menu || ui.chatOpen || !me) return;
  if (fallbackActive && event.button === 2) {
    fallbackDrag = true;
    return;
  }
  if (fallbackActive && event.button === 0 && event.altKey) {
    action('secondary');
    return;
  }
  if (event.button === 0) {
    mouseDown = true;
    nextFire = performance.now() + WEAPONS[me.weapon].delay;
    action('primary');
  }
  if (event.button === 2) action('secondary');
});
document.addEventListener('mouseup', (event) => {
  if (event.button === 2) fallbackDrag = false;
  if (event.button === 0) {
    mouseDown = false;
    if (me?.weapon === 'physgun') action('release');
  }
});
document.addEventListener('contextmenu', (event) => {
  if (ui.playing) event.preventDefault();
});
document.addEventListener(
  'wheel',
  (event) => {
    if (!controlsActive() || !me) return;
    event.preventDefault();
    if (me.holding) action('distance', undefined, event.deltaY > 0 ? 0.5 : -0.5);
    else {
      const i = me.weapons.indexOf(me.weapon),
        next = (i + (event.deltaY > 0 ? 1 : -1) + me.weapons.length) % me.weapons.length;
      action('equip', me.weapons[next]);
    }
  },
  { passive: false },
);
window.addEventListener('blur', releaseControls);

if (touchMode) {
  const joystick = ui.el('touch-joystick');
  const stick = ui.el('touch-stick');
  const look = ui.el('touch-look');

  const updateJoystick = (clientX: number, clientY: number) => {
    const rect = joystick.getBoundingClientRect();
    const radius = Math.max(1, Math.min(rect.width, rect.height) * 0.34);
    const vector = normalizeTouchStick(
      clientX - (rect.left + rect.width / 2),
      clientY - (rect.top + rect.height / 2),
      radius,
    );
    touchInput.x = vector.x;
    touchInput.y = vector.y;
    stick.style.setProperty('--stick-x', `${vector.offsetX}px`);
    stick.style.setProperty('--stick-y', `${vector.offsetY}px`);
  };
  const resetJoystick = (pointerId?: number) => {
    if (pointerId !== undefined && pointerId !== joystickPointer) return;
    joystickPointer = -1;
    touchInput.x = touchInput.y = 0;
    stick.style.setProperty('--stick-x', '0px');
    stick.style.setProperty('--stick-y', '0px');
  };
  const updateLook = (clientX: number, clientY: number) => {
    const dx = clientX - lookX;
    const dy = clientY - lookY;
    lookX = clientX;
    lookY = clientY;
    yaw = (yaw - dx * 0.0045 * ui.settings.sensitivity) % (Math.PI * 2);
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.0045 * ui.settings.sensitivity, -1.35, 1.35);
  };
  const stopLook = (pointerId?: number) => {
    if (pointerId !== undefined && pointerId !== lookPointer) return;
    lookPointer = -1;
  };

  const supportsPointerEvents = !!(window as Window & { PointerEvent?: typeof PointerEvent }).PointerEvent;
  if (supportsPointerEvents) {
    joystick.addEventListener('pointerdown', (event: PointerEvent) => {
      if (!ui.playing || ui.menu || ui.chatOpen || event.pointerType === 'mouse') return;
      event.preventDefault();
      joystickPointer = event.pointerId;
      try { joystick.setPointerCapture(event.pointerId); } catch { /* Window listeners remain as fallback. */ }
      updateJoystick(event.clientX, event.clientY);
    });
    look.addEventListener('pointerdown', (event: PointerEvent) => {
      if (!ui.playing || ui.menu || ui.chatOpen || event.pointerType === 'mouse') return;
      event.preventDefault();
      lookPointer = event.pointerId;
      lookX = event.clientX;
      lookY = event.clientY;
      try { look.setPointerCapture(event.pointerId); } catch { /* Window listeners remain as fallback. */ }
    });
    window.addEventListener('pointermove', (event: PointerEvent) => {
      if (event.pointerId === joystickPointer) {
        event.preventDefault();
        updateJoystick(event.clientX, event.clientY);
      }
      if (event.pointerId === lookPointer && !ui.menu && !ui.chatOpen) {
        event.preventDefault();
        updateLook(event.clientX, event.clientY);
      }
    }, { passive: false });
    window.addEventListener('pointerup', (event: PointerEvent) => {
      resetJoystick(event.pointerId);
      stopLook(event.pointerId);
    });
    window.addEventListener('pointercancel', (event: PointerEvent) => {
      resetJoystick(event.pointerId);
      stopLook(event.pointerId);
    });
    joystick.addEventListener('lostpointercapture', (event: PointerEvent) => resetJoystick(event.pointerId));
    look.addEventListener('lostpointercapture', (event: PointerEvent) => stopLook(event.pointerId));
  } else {
    let joystickTouch = -1;
    let lookTouch = -1;
    const findTouch = (touches: TouchList, identifier: number) =>
      Array.from(touches).find((touch) => touch.identifier === identifier);
    joystick.addEventListener('touchstart', (event: TouchEvent) => {
      if (!ui.playing || ui.menu || ui.chatOpen || joystickTouch !== -1) return;
      const touch = event.changedTouches[0];
      if (!touch) return;
      event.preventDefault();
      joystickTouch = touch.identifier;
      updateJoystick(touch.clientX, touch.clientY);
    }, { passive: false });
    look.addEventListener('touchstart', (event: TouchEvent) => {
      if (!ui.playing || ui.menu || ui.chatOpen || lookTouch !== -1) return;
      const touch = event.changedTouches[0];
      if (!touch) return;
      event.preventDefault();
      lookTouch = touch.identifier;
      lookX = touch.clientX;
      lookY = touch.clientY;
    }, { passive: false });
    window.addEventListener('touchmove', (event: TouchEvent) => {
      const move = findTouch(event.touches, joystickTouch);
      if (move) { event.preventDefault(); updateJoystick(move.clientX, move.clientY); }
      const view = findTouch(event.touches, lookTouch);
      if (view && !ui.menu && !ui.chatOpen) { event.preventDefault(); updateLook(view.clientX, view.clientY); }
    }, { passive: false });
    const finishTouch = (event: TouchEvent) => {
      for (const touch of Array.from(event.changedTouches)) {
        if (touch.identifier === joystickTouch) { joystickTouch = -1; resetJoystick(); }
        if (touch.identifier === lookTouch) { lookTouch = -1; stopLook(); }
      }
    };
    window.addEventListener('touchend', finishTouch);
    window.addEventListener('touchcancel', finishTouch);
  }

  ui.el('touch-rotate').addEventListener('click', () => { void requestMobileLandscape(); });
  const bindHold = (id: string, start: () => void, stop: () => void) => {
    const button = ui.el(id);
    button.addEventListener('pointerdown', (event: PointerEvent) => {
      if (!ui.playing || event.pointerType === 'mouse') return;
      event.preventDefault();
      event.stopPropagation();
      try { button.setPointerCapture(event.pointerId); } catch { /* Ignore unsupported capture. */ }
      start();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      button.addEventListener(type, () => stop());
  };
  bindHold('touch-jump', () => { touchInput.jump = true; }, () => { touchInput.jump = false; });
  bindHold('touch-sprint', () => { touchInput.sprint = true; }, () => { touchInput.sprint = false; });
  bindHold('touch-fire', () => {
    if (!me) return;
    mouseDown = true;
    nextFire = performance.now() + WEAPONS[me.weapon].delay;
    action('primary');
  }, () => { mouseDown = false; });
  ui.el('touch-use').addEventListener('pointerdown', (event: PointerEvent) => {
    if (!ui.playing || !me || event.pointerType === 'mouse') return;
    event.preventDefault(); event.stopPropagation();
    const target = aim();
    if (target?.kind === 'entity' && state?.entities.find((entity) => entity.id === target.id)?.kind === 'tipjar')
      ui.open('context', target);
    else if (target) action('interact', target.id);
  });
  ui.el('touch-reload').addEventListener('pointerdown', (event: PointerEvent) => {
    if (!ui.playing || !me || event.pointerType === 'mouse') return;
    event.preventDefault(); event.stopPropagation(); action('reload');
  });
  ui.el('touch-weapon').addEventListener('pointerdown', (event: PointerEvent) => {
    if (!ui.playing || !me || event.pointerType === 'mouse') return;
    event.preventDefault(); event.stopPropagation();
    const index = me.weapons.indexOf(me.weapon);
    action('equip', me.weapons[(index + 1) % me.weapons.length]);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) resetJoystick(); });
}
window.addEventListener('pagehide', () => voice.disconnect());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseControls();
});
window.addEventListener('resize', () => {
  if (touchMode) {
    const quality = ui.settings.quality;
    renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'mobile' ? (Math.min(innerWidth, innerHeight) < 400 ? 0.95 : 1.2) : quality === 'high' ? 1.6 : 1));
  }
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  viewCamera.aspect = camera.aspect;
  viewCamera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
renderer.domElement.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  ui.notice('Graphics context lost. Reload the page to reconnect.', 'error');
  releaseControls();
});

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  elapsed += dt;
  accumulator = Math.min(accumulator + dt, 0.12);
  hudTimer += dt;
  if (me && state && ui.playing) {
    while (accumulator >= 1 / TICK_RATE) {
      accumulator -= 1 / TICK_RATE;
      const input = makeInput();
      send({ type: 'input', input });
      lastInputTime = now;
      if (!me.deadUntil && !me.arrestedUntil) movePlayer(predicted, input, 1 / TICK_RATE, colliders());
      pending.push(input);
      if (pending.length > 90) pending.shift();
    }
    if (mouseDown && WEAPONS[me.weapon].damage && now >= nextFire) {
      action('primary');
      nextFire = now + WEAPONS[me.weapon].delay;
    }
    const touchMoving = touchMode && (Math.abs(touchInput.x) > 0.12 || Math.abs(touchInput.y) > 0.12);
    const moving =
      (controlsActive() || touchMode) &&
      !ui.menu &&
      (touchMoving || keys.has('KeyW') || keys.has('KeyS') || keys.has('KeyA') || keys.has('KeyD')) &&
      predicted.grounded;
    const sprinting = touchMode ? touchInput.sprint : keys.has('ShiftLeft') || keys.has('ShiftRight');
    stepTimer += dt;
    if (moving && stepTimer > (sprinting ? 0.29 : 0.43)) {
      audio.footstep();
      stepTimer = 0;
    }
    const bob = moving ? Math.sin(elapsed * (sprinting ? 18 : 12)) * 0.025 : 0;
    const targetCamera = new THREE.Vector3(
      predicted.x,
      predicted.y + (me.crouch ? 1.02 : EYE_HEIGHT) + bob,
      predicted.z,
    );
    cameraPos.lerp(targetCamera, 1 - Math.exp(-25 * dt));
    camera.position.copy(cameraPos);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    for (const e of state.entities) {
      const visual = entityVisuals.get(e.id);
      if (visual) {
        visual.position.lerp(new THREE.Vector3(e.x, e.y, e.z), 1 - Math.exp(-18 * dt));
        visual.quaternion.slerp(new THREE.Quaternion(e.q.x, e.q.y, e.q.z, e.q.w), 1 - Math.exp(-18 * dt));
      }
    }
    for (const other of state.players) {
      const a = avatars.get(other.id);
      if (a) updateAvatar(a, other, dt, cameraPos, serverNow(), colliders);
    }
    if (hudTimer > 0.1) {
      hudTimer = 0;
      ui.update(
        { ...state, time: serverNow() },
        { ...me, x: predicted.x, y: predicted.y, z: predicted.z },
        ping,
      );
      ui.target(aim());
      voice.updateListener(
        cameraPos,
        direction(yaw, pitch),
        new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion),
      );
    }
    let model = models.get(me.weapon);
    if (!model) {
      model = makeViewmodel(me.weapon);
      model.scale.setScalar(0.68);
      models.set(me.weapon, model);
      viewScene.add(model);
    }
    for (const [id, group] of models) group.visible = id === me.weapon;
    recoil = Math.max(0, recoil - dt * 7);
    updateViewmodel(model, {
      weapon: me.weapon,
      reloadUntil: me.deadUntil || me.arrestedUntil ? 0 : me.reloadUntil,
      now: serverNow(),
      elapsed,
      bob,
      moving,
      recoil,
    });
    const held = me.holding ? entityVisuals.get(me.holding) : undefined;
    beam.visible = !!held;
    if (held) {
      const start = new THREE.Vector3(0.3, -0.27, -1.13)
        .applyQuaternion(camera.quaternion)
        .add(camera.position);
      const pos = beam.geometry.attributes.position;
      pos.setXYZ(0, start.x, start.y, start.z);
      pos.setXYZ(1, held.position.x, held.position.y, held.position.z);
      pos.needsUpdate = true;
    }
    ui.el('progress').hidden = progressEnd <= serverNow();
    if (progressEnd > serverNow())
      (ui.el('progress').querySelector('progress') as HTMLProgressElement).value =
        (serverNow() - progressStart) / (progressEnd - progressStart);
    if (now - connectedAt > 1000 && now - lastInputTime > 1000) keys.clear();
  } else {
    accumulator = 0;
    camera.position.set(8.5 + Math.sin(elapsed * 0.045) * 0.9, 4.7, 28);
    camera.lookAt(-4, 3, -12);
  }
  for (let i = shotLines.length - 1; i >= 0; i--)
    if (shotLines[i].until <= now) {
      const { object } = shotLines.splice(i, 1)[0];
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
      object.removeFromParent();
    }
  const frameLimit = ui.settings.quality === 'mobile' ? 1000 / 45 : ui.settings.quality === 'low' ? 1000 / 50 : 0;
  if (frameLimit && now - lastRenderedAt < frameLimit) return;
  lastRenderedAt = now;
  city.update(elapsed, dt, camera.position);
  renderer.info.reset();
  renderer.autoClear = true;
  renderer.render(scene, camera);
  if (ui.playing && me && !me.deadUntil && !ui.menu && !ui.chatOpen) {
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(viewScene, viewCamera);
  }
}
requestAnimationFrame(frame);

// Read-only, development-only telemetry for reproducible browser QA. No game authority lives here.
if (import.meta.env.DEV)
  Object.defineProperty(window, '__OPENRP_DEBUG__', {
    get: () => ({
      me,
      state,
      predicted: { ...predicted },
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      locked: locked(),
      menu: ui.menu,
      entities: entityVisuals.size,
      avatars: avatars.size,
    }),
  });
