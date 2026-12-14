import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import './style.css';

const $ = (selector) => document.querySelector(selector);
const menuScreen = $('#menu-screen');
const menuTop = $('#menu-top');
const menuBottom = $('#menu-bottom');
const loadingScreen = $('#loading-screen');
const gameScreen = $('#game-screen');
const modal = $('#modal');
const modalTitle = $('#modal-title');
const modalContent = $('#modal-content');
const toast = $('#toast');

const safeGet = (key, fallback = '') => {
  try { const value = localStorage.getItem(key); return value === null ? fallback : value; }
  catch { return fallback; }
};
const safeSet = (key, value) => {
  try { localStorage.setItem(key, String(value)); } catch { /* Storage is optional. */ }
};
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

let toastTimer = 0;
function notify(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

function openModal(title, content) {
  modalTitle.textContent = title;
  modalContent.replaceChildren(content);
  modal.hidden = false;
  const first = modalContent.querySelector('input,select,button');
  if (first) first.focus();
}
function closeModal() { modal.hidden = true; }
$('.modal-close').addEventListener('click', closeModal);
modal.addEventListener('click', (event) => { if (event.target === modal) closeModal(); });

const qualityNames = { lite: 'سبک', balanced: 'متعادل', full: 'عالی' };
const settings = {
  quality: safeGet('lc-quality', 'lite'),
  sensitivity: clamp(Number(safeGet('lc-sensitivity', '1')), 0.5, 2),
  volume: clamp(Number(safeGet('lc-volume', '0.55')), 0, 1),
  handed: safeGet('lc-handed', 'right'),
  controlScale: clamp(Number(safeGet('lc-control-scale', '1')), 0.8, 1.25)
};
let playerName = '';
try { playerName = sessionStorage.getItem('lc-session-name') || ''; } catch { playerName = ''; }

function createSettingsPanel() {
  const panel = document.createElement('div');
  panel.className = 'settings-list';

  const qualityRow = document.createElement('div');
  qualityRow.className = 'setting-row';
  const qualityLabel = document.createElement('label');
  qualityLabel.textContent = 'کیفیت گرافیک';
  const qualitySelect = document.createElement('select');
  qualitySelect.setAttribute('aria-label', 'کیفیت گرافیک');
  Object.entries(qualityNames).forEach(([value, label]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    qualitySelect.append(option);
  });
  qualitySelect.value = settings.quality;
  qualitySelect.addEventListener('change', () => {
    settings.quality = qualitySelect.value;
    safeSet('lc-quality', settings.quality);
    applyQuality();
    notify('کیفیت گرافیک روی «' + qualityNames[settings.quality] + '» قرار گرفت');
  });
  qualityRow.append(qualityLabel, qualitySelect);
  panel.append(qualityRow);

  function addRange(labelText, value, min, max, step, key, onChange, suffix = '') {
    const row = document.createElement('div');
    row.className = 'setting-range';
    const heading = document.createElement('div');
    heading.className = 'range-heading';
    const label = document.createElement('label');
    label.textContent = labelText;
    const valueText = document.createElement('b');
    valueText.textContent = Math.round(value * 100) + suffix;
    heading.append(label, valueText);
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.addEventListener('input', () => {
      settings[key] = Number(input.value);
      safeSet('lc-' + key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()), settings[key]);
      valueText.textContent = Math.round(settings[key] * 100) + suffix;
      onChange();
    });
    row.append(heading, input);
    panel.append(row);
  }

  addRange('حساسیت چرخش دوربین', settings.sensitivity / 2, 0.25, 1, 0.05, 'sensitivity', () => {
    settings.sensitivity = clamp(Number(panel.querySelectorAll('input[type="range"]')[0].value) * 2, 0.5, 2);
    safeSet('lc-sensitivity', settings.sensitivity);
  }, '٪');
  addRange('صدای موتور و محیط', settings.volume, 0, 1, 0.05, 'volume', updateAudioVolume, '٪');

  const handedRow = document.createElement('div');
  handedRow.className = 'setting-row';
  const handedLabel = document.createElement('label');
  handedLabel.textContent = 'جای کنترل‌ها در موبایل';
  const handedSelect = document.createElement('select');
  handedSelect.setAttribute('aria-label', 'جای کنترل‌ها');
  [['right', 'راست‌دست'], ['left', 'چپ‌دست']].forEach(([value, label]) => {
    const option = document.createElement('option');
    option.value = value; option.textContent = label; handedSelect.append(option);
  });
  handedSelect.value = settings.handed;
  handedSelect.addEventListener('change', () => {
    settings.handed = handedSelect.value;
    safeSet('lc-handed', settings.handed);
    $('#mobile-controls').dataset.handed = settings.handed;
  });
  handedRow.append(handedLabel, handedSelect);
  panel.append(handedRow);

  addRange('اندازه‌ی کنترل‌های لمسی', settings.controlScale / 1.25, 0.64, 1, 0.04, 'controlScale', () => {
    settings.controlScale = Number(panel.querySelectorAll('input[type="range"]')[2].value) * 1.25;
    safeSet('lc-control-scale', settings.controlScale);
    document.documentElement.style.setProperty('--touch-scale', String(settings.controlScale));
  }, '٪');

  const note = document.createElement('p');
  note.className = 'modal-note';
  note.textContent = 'نام بازیکن فقط برای همین نشست نگه داشته می‌شود. محیط و خودروها از فایل‌های خود بازی ساخته می‌شوند و محتوای جداگانه‌ای دانلود نمی‌شود.';
  panel.append(note);
  return panel;
}

function showSettings() {
  openModal('تنظیمات بازی', createSettingsPanel());
}

function showNamePanel() {
  const form = document.createElement('form');
  form.className = 'entry-form';
  const description = document.createElement('p');
  description.className = 'entry-description';
  description.textContent = 'برای ورود به منطقه‌ی آزمایشی یک اسم موقت انتخاب کن. فعلاً نیازی به ساخت حساب نیست.';
  const input = document.createElement('input');
  input.type = 'text';
  input.name = 'nickname';
  input.maxLength = 16;
  input.minLength = 2;
  input.autocomplete = 'nickname';
  input.placeholder = 'مثلاً Shayan';
  input.required = true;
  input.value = playerName;
  input.setAttribute('aria-label', 'نام بازیکن');
  const foot = document.createElement('div');
  foot.className = 'form-foot';
  const hint = document.createElement('small');
  hint.textContent = '۲ تا ۱۶ نویسه';
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'form-submit';
  submit.textContent = 'ادامه';
  foot.append(hint, submit);
  form.append(description, input, foot);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const clean = input.value.trim().replace(/[<>]/g, '').slice(0, 16);
    if (clean.length < 2) { notify('اسم باید حداقل دو نویسه داشته باشد'); input.focus(); return; }
    playerName = clean;
    try { sessionStorage.setItem('lc-session-name', playerName); } catch { /* Session storage is optional. */ }
    $('#menu-player-name').textContent = playerName;
    closeModal();
    showQualityPanel();
  });
  openModal('اسمت توی شهر چیه؟', form);
}

function showQualityPanel() {
  const panel = document.createElement('div');
  panel.className = 'quality-options';
  const description = document.createElement('p');
  description.className = 'entry-description';
  description.textContent = 'کیفیت مناسب دستگاهت رو انتخاب کن. برای تبلت‌های قدیمی، حالت سبک پیشنهاد می‌شه.';
  panel.append(description);
  const items = [
    { id: 'lite', title: 'سبک', subtitle: 'برای گوشی و تبلت ضعیف', detail: 'جزئیات کمتر، اجرای روان‌تر' },
    { id: 'balanced', title: 'متعادل', subtitle: 'کیفیت و سرعت متناسب', detail: 'جزئیات متوسط' },
    { id: 'full', title: 'عالی', subtitle: 'برای دستگاه‌های قوی', detail: 'وضوح و جزئیات بیشتر' }
  ];
  items.forEach((item) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quality-choice' + (settings.quality === item.id ? ' selected' : '');
    const title = document.createElement('b'); title.textContent = item.title;
    const subtitle = document.createElement('span'); subtitle.textContent = item.subtitle;
    const detail = document.createElement('small'); detail.textContent = item.detail;
    button.append(title, subtitle, detail);
    button.addEventListener('click', () => {
      settings.quality = item.id;
      safeSet('lc-quality', settings.quality);
      closeModal();
      beginLoading();
    });
    panel.append(button);
  });
  openModal('کیفیت گرافیک را انتخاب کن', panel);
}

let loadingTimers = [];
function beginLoading() {
  menuScreen.hidden = true;
  menuTop.hidden = true;
  menuBottom.hidden = true;
  $('#world').hidden = true;
  loadingScreen.hidden = false;
  $('#loading-player').textContent = 'ورود بازیکن: ' + playerName;
  const stages = [
    [0, 'آماده‌سازی منطقه‌ی آزمایشی'],
    [18, 'ساخت خیابان‌ها و ساختمان‌ها'],
    [39, 'آماده‌سازی شخصیت و دوربین'],
    [63, 'چینش خودروهای محیطی'],
    [84, 'تنظیم کنترل‌های دستگاه'],
    [100, 'آماده‌ی ورود']
  ];
  let step = 0;
  function advance() {
    const item = stages[step];
    $('#loading-progress').style.width = item[0] + '%';
    $('#loading-percent').textContent = item[0].toLocaleString('fa-IR') + '٪';
    $('#loading-stage').textContent = item[1];
    step += 1;
    if (step < stages.length) {
      loadingTimers.push(setTimeout(advance, step === stages.length - 1 ? 420 : 340));
    } else {
      loadingTimers.push(setTimeout(() => {
        loadingScreen.hidden = true;
        startGame();
      }, 260));
    }
  }
  advance();
}

let renderer = null;
let scene = null;
let camera = null;
let gameClock = new THREE.Clock();
let animationFrame = 0;
let inGame = false;
let paused = false;
let isMobile = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
let firstPerson = false;
let player = null;
let playerModel = null;
let playerVerticalSpeed = 0;
let playerOnGround = true;
let playerYaw = 0;
let cameraYaw = 0;
let walkPhase = 0;
let viewPitch = 0;
let currentVehicle = null;
let cars = [];
let obstacles = [];
let qualityApplied = 'lite';
let lastRenderTime = 0;
let mapContext = $('#minimap').getContext('2d');
let engineAudio = null;

const input = {
  keys: Object.create(null),
  stickX: 0,
  stickY: 0,
  jump: false,
  run: false,
  gas: false,
  brake: false
};

const presets = {
  lite: { pixelMobile: 0.82, pixelDesktop: 1, fpsMobile: 30, fpsDesktop: 40, extra: false },
  balanced: { pixelMobile: 1, pixelDesktop: 1.35, fpsMobile: 40, fpsDesktop: 50, extra: true },
  full: { pixelMobile: 1.25, pixelDesktop: 1.7, fpsMobile: 45, fpsDesktop: 60, extra: true }
};

const mat = (color, roughness = 0.9, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const boxGeometry = new THREE.BoxGeometry(1, 1, 1);

function addBox(parent, width, height, depth, material, x, y, z) {
  const mesh = new THREE.Mesh(boxGeometry, material);
  mesh.scale.set(width, height, depth);
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}
function addCylinder(parent, radiusTop, radiusBottom, height, material, x, y, z, segments = 10) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

const worldMaterials = {};

function makeTexture(width, height, painter, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  painter(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  if (renderer && renderer.capabilities) texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  texture.needsUpdate = true;
  return texture;
}

function makeAsphaltTexture() {
  let seed = 71;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  return makeTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#34383a'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9800; i++) {
      const n = Math.floor(rand() * 38);
      ctx.fillStyle = 'rgba(' + (n + 42) + ',' + (n + 44) + ',' + (n + 45) + ',' + (0.08 + rand() * 0.24) + ')';
      const s = 0.5 + rand() * 2.4;
      ctx.fillRect(rand() * w, rand() * h, s, s);
    }
    ctx.strokeStyle = 'rgba(20,23,24,.23)'; ctx.lineWidth = 2;
    for (let i = 0; i < 24; i++) {
      const x = rand() * w, y = rand() * h;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + rand() * 45, y + rand() * 7 - 3); ctx.stroke();
    }
  }, 4, 4);
}

function makeConcreteTexture() {
  let seed = 13;
  const rand = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296; };
  return makeTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#99998d'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const v = Math.floor(105 + rand() * 80);
      ctx.fillStyle = 'rgba(' + v + ',' + v + ',' + (v - 5) + ',' + (0.05 + rand() * 0.18) + ')';
      const s = 1 + rand() * 3;
      ctx.fillRect(rand() * w, rand() * h, s, s);
    }
    ctx.strokeStyle = 'rgba(40,43,41,.25)'; ctx.lineWidth = 2;
    for (let x = 0; x <= w; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  }, 5, 5);
}

function makeGrassTexture() {
  let seed = 91;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  return makeTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#687b61'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 8500; i++) {
      const r = Math.floor(65 + rand() * 75);
      ctx.fillStyle = 'rgba(' + (r - 12) + ',' + r + ',' + (r - 20) + ',' + (0.08 + rand() * 0.2) + ')';
      ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 5);
    }
  }, 7, 7);
}

function makeFacadeTexture(baseColor, seedValue) {
  let seed = seedValue || 1;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  return makeTexture(256, 512, (ctx, w, h) => {
    ctx.fillStyle = baseColor; ctx.fillRect(0, 0, w, h);
    const shade = ctx.createLinearGradient(0, 0, w, 0);
    shade.addColorStop(0, 'rgba(0,0,0,.18)'); shade.addColorStop(.45, 'rgba(255,255,255,.07)'); shade.addColorStop(1, 'rgba(0,0,0,.22)');
    ctx.fillStyle = shade; ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < 7; row++) {
      const y = 15 + row * 70;
      ctx.fillStyle = 'rgba(25,31,34,.34)'; ctx.fillRect(0, y + 52, w, 7);
      for (let col = 0; col < 4; col++) {
        const x = 13 + col * 62;
        ctx.fillStyle = '#343f43'; ctx.fillRect(x, y, 42, 43);
        ctx.fillStyle = rand() > .36 ? '#7c9a9c' : '#c4aa7f';
        ctx.fillRect(x + 4, y + 4, 34, 34);
        ctx.fillStyle = 'rgba(255,255,255,.24)'; ctx.fillRect(x + 5, y + 5, 4, 32);
        ctx.fillStyle = 'rgba(22,31,35,.58)'; ctx.fillRect(x + 20, y + 4, 2, 35);
      }
    }
    ctx.fillStyle = 'rgba(35,42,42,.35)'; ctx.fillRect(0, 0, w, 12); ctx.fillRect(0, h - 12, w, 12);
    for (let i = 0; i < 1500; i++) {
      ctx.fillStyle = 'rgba(255,255,255,' + (rand() * .035) + ')';
      ctx.fillRect(rand() * w, rand() * h, 1, 1);
    }
  }, 1, 1);
}

function buildWorld() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9caeaa);
  scene.fog = new THREE.Fog(0x9caeaa, 58, 160);
  const asphaltMap = makeAsphaltTexture();
  const concreteMap = makeConcreteTexture();
  const grassMap = makeGrassTexture();
  worldMaterials.grass = new THREE.MeshStandardMaterial({ map: grassMap, roughness: 1 });
  worldMaterials.asphalt = new THREE.MeshStandardMaterial({ map: asphaltMap, roughness: 1 });
  worldMaterials.sidewalk = new THREE.MeshStandardMaterial({ map: concreteMap, roughness: 1 });
  worldMaterials.line = mat(0xe0d5bd);
  worldMaterials.trunk = mat(0x59483b);
  worldMaterials.leaves = [mat(0x557461), mat(0x78906f), mat(0x657d63)];
  worldMaterials.glass = mat(0x435b62, 0.35, 0.12);
  worldMaterials.roof = mat(0x4a5556);

  scene.add(new THREE.HemisphereLight(0xdde8e5, 0x59645b, 1.75));
  const sun = new THREE.DirectionalLight(0xffdfbd, 2.3);
  sun.position.set(-25, 42, 20);
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(170, 170), worldMaterials.grass);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.18;
  scene.add(ground);

  // A textured street grid and a dedicated vehicle test bay.
  addBox(scene, 142, 0.12, 15, worldMaterials.asphalt, 0, -0.05, -5);
  addBox(scene, 15, 0.12, 142, worldMaterials.asphalt, 0, -0.05, -3);
  addBox(scene, 142, 0.08, 2.4, worldMaterials.sidewalk, 0, 0.015, -14);
  addBox(scene, 142, 0.08, 2.4, worldMaterials.sidewalk, 0, 0.015, 3.9);
  addBox(scene, 2.4, 0.08, 142, worldMaterials.sidewalk, -8.7, 0.015, -3);
  addBox(scene, 2.4, 0.08, 142, worldMaterials.sidewalk, 8.7, 0.015, -3);
  addBox(scene, 39, 0.12, 11.5, worldMaterials.asphalt, 0, -0.005, 11.5);
  addBox(scene, 39, 0.08, 0.55, worldMaterials.sidewalk, 0, 0.05, 17.4);

  for (let i = 0; i < 14; i++) {
    addBox(scene, 4.2, 0.025, 0.16, worldMaterials.line, -56 + i * 8.4, 0.035, -5);
    addBox(scene, 0.16, 0.025, 4.2, worldMaterials.line, 0, 0.035, -55 + i * 8.4);
  }
  for (let i = 0; i < 6; i++) {
    const x = -15 + i * 6;
    addBox(scene, 0.11, 0.025, 8.6, worldMaterials.line, x, 0.07, 11.4);
  }

  const plazaMat = new THREE.MeshStandardMaterial({ map: concreteMap, roughness: 1 });
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 0.16, 24), plazaMat);
  plaza.position.set(0, -0.005, -25);
  scene.add(plaza);
  const fountainBase = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.5, 0.45, 16), mat(0x777e79));
  fountainBase.position.set(0, 0.23, -25);
  scene.add(fountainBase);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 1.85, 0.1, 16), new THREE.MeshStandardMaterial({ color: 0x668d91, roughness: 0.18, metalness: 0.22 }));
  water.position.set(0, 0.5, -25);
  scene.add(water);

  const buildingSets = [
    [-34, -29, 12, 12, 12], [-20, -37, 10, 12, 15], [21, -37, 12, 12, 11],
    [36, -28, 12, 13, 16], [-35, 8, 12, 12, 13], [35, 9, 12, 12, 14],
    [-35, 34, 13, 12, 11], [-20, 42, 12, 10, 13], [22, 42, 13, 10, 12],
    [37, 34, 11, 12, 15], [-48, -9, 9, 10, 9], [48, 13, 9, 10, 11]
  ];
  const facadeColors = ['#a78d73', '#9ba6a2', '#b6ad98', '#89999b', '#bba083', '#9c988b'];
  const count = qualityApplied === 'lite' ? 8 : buildingSets.length;
  for (let i = 0; i < count; i++) {
    const [x, z, width, depth, height] = buildingSets[i];
    const facade = new THREE.MeshStandardMaterial({ map: makeFacadeTexture(facadeColors[i % facadeColors.length], i + 3), roughness: 0.9 });
    const building = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), facade);
    building.position.set(x, height / 2, z);
    scene.add(building);
    addBox(scene, width + 0.35, 0.34, depth + 0.35, worldMaterials.roof, x, height + 0.16, z);
    addBox(scene, width + 0.5, 0.22, 0.35, mat(0x343b3c), x, 2.05, z - depth / 2 - 0.19);
    obstacles.push({ x, z, halfX: width / 2, halfZ: depth / 2 });
    if (i % 3 === 0) {
      addBox(scene, width * 0.42, 0.55, 0.28, mat(0x344c50), x, 1.7, z - depth / 2 - 0.4);
      addBox(scene, width * 0.36, 0.05, 0.32, mat(0xd5ad82), x, 2.0, z - depth / 2 - 0.42);
    }
  }

  const treeCount = qualityApplied === 'lite' ? 9 : 19;
  for (let i = 0; i < treeCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (13 + (i % 4) * 4);
    const z = -41 + Math.floor(i / 2) * 8;
    if (Math.abs(z + 5) < 11) continue;
    addCylinder(scene, 0.22, 0.3, 2.1, worldMaterials.trunk, x, 1.0, z, 7);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.55 + (i % 3) * 0.25, 1), worldMaterials.leaves[i % 3]);
    crown.position.set(x, 2.8, z);
    scene.add(crown);
  }

  const lampMat = mat(0x4a5150, 0.55, 0.25);
  const lampCount = qualityApplied === 'lite' ? 4 : 8;
  for (let i = 0; i < lampCount; i++) {
    const z = -48 + i * 13;
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * 10;
    addCylinder(scene, 0.07, 0.1, 4.4, lampMat, x, 2.2, z, 6);
    addBox(scene, 0.9, 0.12, 0.22, mat(0xc5b18c), x + side * 0.35, 4.35, z);
  }
}


function createPlayer() {
  const group = new THREE.Group();
  const skin = mat(0xc99170, 0.92);
  const darkHair = mat(0x292522, 0.9);
  const jacket = mat(0x263e50, 0.92);
  const shirt = mat(0xd0c8b7, 0.95);
  const pants = mat(0x30363c, 0.96);
  const shoes = mat(0x191f22, 0.9);
  const fabricMap = makeTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#6e7c84'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1000; i++) {
      ctx.fillStyle = 'rgba(255,255,255,' + (Math.random() * 0.06) + ')';
      ctx.fillRect(Math.random() * w, Math.random() * h, 1, 2);
    }
    ctx.strokeStyle = 'rgba(14,24,31,.32)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 16); ctx.lineTo(w, 16); ctx.moveTo(0, 112); ctx.lineTo(w, 112); ctx.stroke();
  });
  jacket.map = fabricMap;
  const bodyPoints = [
    new THREE.Vector2(0.13, 0.82), new THREE.Vector2(0.2, 0.87),
    new THREE.Vector2(0.26, 1.02), new THREE.Vector2(0.31, 1.28),
    new THREE.Vector2(0.34, 1.48), new THREE.Vector2(0.29, 1.61),
    new THREE.Vector2(0.16, 1.64), new THREE.Vector2(0.1, 1.58)
  ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(bodyPoints, 12), jacket);
  group.add(torso);

  const shirtFront = addBox(group, 0.11, 0.54, 0.035, shirt, 0, 1.28, -0.286);
  shirtFront.rotation.z = 0;
  addBox(group, 0.22, 0.08, 0.07, jacket, 0, 1.58, -0.24);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.19, 10), skin);
  neck.position.y = 1.69;
  group.add(neck);
  const headGroup = new THREE.Group();
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.235, 16, 12), skin);
  head.scale.set(0.92, 1.15, 0.9);
  head.position.y = 1.96;
  headGroup.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.235, 14, 10), darkHair);
  hair.scale.set(1.02, 0.55, 0.97);
  hair.position.set(0, 2.12, 0.015);
  headGroup.add(hair);
  const fringe = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), darkHair);
  fringe.scale.set(1.2, 0.42, 0.7);
  fringe.position.set(0, 2.07, -0.17);
  headGroup.add(fringe);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), mat(0x242526));
    eye.position.set(side * 0.075, 1.98, -0.207);
    headGroup.add(eye);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), skin);
    ear.position.set(side * 0.22, 1.94, 0);
    headGroup.add(ear);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), skin);
  nose.scale.set(0.65, 0.75, 0.9);
  nose.position.set(0, 1.92, -0.225);
  headGroup.add(nose);
  group.add(headGroup);

  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const armGeo = new THREE.CapsuleGeometry(0.095, 0.38, 4, 8);
  const forearmGeo = new THREE.CapsuleGeometry(0.08, 0.32, 4, 8);
  for (const [pivot, side] of [[leftArm, -1], [rightArm, 1]]) {
    pivot.position.set(side * 0.36, 1.47, 0);
    const upper = new THREE.Mesh(armGeo, jacket);
    upper.position.y = -0.22;
    pivot.add(upper);
    const cuff = new THREE.Mesh(forearmGeo, jacket);
    cuff.position.y = -0.57;
    pivot.add(cuff);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 9, 7), skin);
    hand.position.y = -0.79;
    pivot.add(hand);
    group.add(pivot);
  }

  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  const legGeo = new THREE.CapsuleGeometry(0.115, 0.38, 4, 8);
  const shinGeo = new THREE.CapsuleGeometry(0.09, 0.33, 4, 8);
  for (const [pivot, side] of [[leftLeg, -1], [rightLeg, 1]]) {
    pivot.position.set(side * 0.145, 0.86, 0);
    const thigh = new THREE.Mesh(legGeo, pants);
    thigh.position.y = -0.22;
    pivot.add(thigh);
    const shin = new THREE.Mesh(shinGeo, pants);
    shin.position.y = -0.56;
    pivot.add(shin);
    const shoe = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.14, 0.38, 2, 0.045), shoes);
    shoe.position.set(0, -0.79, -0.065);
    pivot.add(shoe);
    group.add(pivot);
  }
  addBox(group, 0.09, 0.26, 0.045, darkHair, -0.2, 1.22, 0.16);
  group.position.set(0, 0, 14.8);
  group.userData.parts = { leftArm, rightArm, leftLeg, rightLeg, headGroup, torso };
  scene.add(group);
  return group;
}


const carSpecs = [
  { id: 'sedan', name: 'SEDAN', title: 'سدان شهری', color: 0x344a60, width: 1.88, length: 4.55, bodyH: 0.62, cabinH: 0.72, cabinL: 2.18, max: 23, accel: 10, turn: 1.48 },
  { id: 'suv', name: 'SUV', title: 'شاسی‌بلند', color: 0x59635f, width: 2.02, length: 4.85, bodyH: 0.78, cabinH: 0.9, cabinL: 2.45, max: 20, accel: 8.5, turn: 1.25 },
  { id: 'coupe', name: 'COUPE', title: 'کوپه', color: 0x743c3e, width: 1.86, length: 4.35, bodyH: 0.57, cabinH: 0.57, cabinL: 1.95, max: 26, accel: 11, turn: 1.62 },
  { id: 'pickup', name: 'PICKUP', title: 'وانت دوکابین', color: 0x8a826b, width: 1.92, length: 5.0, bodyH: 0.68, cabinH: 0.72, cabinL: 2.05, max: 19, accel: 8.2, turn: 1.18 },
  { id: 'sport', name: 'SPORT', title: 'اسپرت', color: 0xc0c0b3, width: 1.94, length: 4.42, bodyH: 0.5, cabinH: 0.5, cabinL: 1.82, max: 30, accel: 13, turn: 1.75 }
];

function createCar(spec, x, z) {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.34, metalness: 0.32 });
  const trim = mat(0x1d252a, 0.48, 0.2);
  const glass = new THREE.MeshStandardMaterial({ color: 0x243b48, roughness: 0.18, metalness: 0.18, transparent: true, opacity: 0.94 });
  const chrome = mat(0xa6aaa6, 0.28, 0.78);
  const rubber = mat(0x15191c, 0.98);
  const rim = mat(0xb7b8b2, 0.26, 0.82);
  const headlight = new THREE.MeshStandardMaterial({ color: 0xffe9ba, emissive: 0x70552a, roughness: 0.25 });
  const tailLight = new THREE.MeshStandardMaterial({ color: 0x9e2624, emissive: 0x3f0806, roughness: 0.35 });

  const base = new THREE.Mesh(new RoundedBoxGeometry(spec.width, spec.bodyH, spec.length, 3, 0.12), paint);
  base.position.y = 0.73;
  group.add(base);
  const hood = new THREE.Mesh(new RoundedBoxGeometry(spec.width * 0.92, 0.19, spec.length * 0.29, 3, 0.07), paint);
  hood.position.set(0, 1.03, -spec.length * 0.34);
  group.add(hood);
  const trunk = new THREE.Mesh(new RoundedBoxGeometry(spec.width * 0.91, 0.16, spec.length * 0.22, 3, 0.06), paint);
  trunk.position.set(0, 0.99, spec.length * 0.37);
  group.add(trunk);

  const cabinHeight = spec.cabinH;
  const cabinLength = spec.cabinL;
  const cabin = new THREE.Mesh(new RoundedBoxGeometry(spec.width * 0.82, cabinHeight, cabinLength, 3, 0.13), glass);
  cabin.position.set(0, 1.34 + cabinHeight * 0.14, 0.12);
  group.add(cabin);
  const roof = new THREE.Mesh(new RoundedBoxGeometry(spec.width * 0.73, 0.12, cabinLength * 0.56, 3, 0.07), paint);
  roof.position.set(0, 1.34 + cabinHeight * 0.64, 0.12);
  group.add(roof);

  // Window pillars, sills, mirrors and the door seams give the silhouettes more car-like proportions.
  for (const side of [-1, 1]) {
    const pillarFront = addBox(group, 0.09, cabinHeight * 0.82, 0.12, paint, side * spec.width * 0.36, 1.36, -cabinLength * 0.36);
    pillarFront.rotation.x = -0.12;
    const pillarRear = addBox(group, 0.1, cabinHeight * 0.82, 0.13, paint, side * spec.width * 0.36, 1.36, cabinLength * 0.37);
    pillarRear.rotation.x = 0.1;
    addBox(group, 0.075, 0.38, cabinLength * 0.7, paint, side * spec.width * 0.47, 1.16, 0.1);
    addBox(group, 0.06, 0.035, 0.42, chrome, side * spec.width * 0.48, 1.03, -0.15);
    addBox(group, 0.16, 0.1, 0.2, paint, side * spec.width * 0.54, 1.27, -0.68);
    addBox(group, 0.018, 0.32, cabinLength * 0.48, trim, side * spec.width * 0.505, 0.95, 0.1);
    addBox(group, 0.18, 0.045, 0.055, chrome, side * spec.width * 0.51, 1.0, -0.25);
    addBox(group, 0.18, 0.045, 0.055, chrome, side * spec.width * 0.51, 1.0, 0.48);
  }

  addBox(group, spec.width * 0.83, 0.13, 0.13, trim, 0, 0.72, -spec.length / 2 - 0.045);
  addBox(group, spec.width * 0.84, 0.13, 0.13, trim, 0, 0.72, spec.length / 2 + 0.045);
  addBox(group, spec.width * 0.52, 0.12, 0.07, chrome, 0, 0.74, -spec.length / 2 - 0.12);
  addBox(group, spec.width * 0.48, 0.1, 0.07, chrome, 0, 0.73, spec.length / 2 + 0.12);
  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.13, 0.09, 2, 0.035), headlight);
    head.position.set(side * spec.width * 0.31, 0.86, -spec.length / 2 - 0.11);
    group.add(head);
    const tail = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.13, 0.09, 2, 0.025), tailLight);
    tail.position.set(side * spec.width * 0.32, 0.84, spec.length / 2 + 0.11);
    group.add(tail);
    addBox(group, 0.07, 0.06, 0.45, trim, side * spec.width * 0.44, 0.72, 0);
  }
  addBox(group, spec.width * 0.56, 0.12, 0.08, trim, 0, 0.78, -spec.length / 2 - 0.14);
  addBox(group, 0.48, 0.22, 0.045, trim, 0, 0.78, -spec.length / 2 - 0.17);

  if (spec.id === 'pickup') {
    addBox(group, spec.width * 0.82, 0.1, spec.length * 0.3, trim, 0, 1.02, spec.length * 0.28);
    for (const side of [-1, 1]) addBox(group, 0.08, 0.4, spec.length * 0.3, paint, side * spec.width * 0.42, 1.14, spec.length * 0.28);
    addBox(group, spec.width * 0.83, 0.4, 0.1, paint, 0, 1.14, spec.length * 0.43);
  }
  if (spec.id === 'sport' || spec.id === 'coupe') {
    addBox(group, spec.width * 0.76, 0.07, 0.12, trim, 0, 1.45, spec.length * 0.43);
    addBox(group, 0.07, 0.34, 0.1, trim, -spec.width * 0.32, 1.28, spec.length * 0.43);
    addBox(group, 0.07, 0.34, 0.1, trim, spec.width * 0.32, 1.28, spec.length * 0.43);
  }
  if (spec.id === 'suv') {
    addBox(group, spec.width * 0.75, 0.075, spec.length * 0.42, trim, 0, 1.78, 0.05);
    addBox(group, spec.width * 0.82, 0.07, spec.length * 0.55, chrome, 0, 0.96, -0.04);
  }

  const wheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.25, 16);
  for (const side of [-1, 1]) {
    for (const axle of [-1, 1]) {
      const wheel = new THREE.Group();
      const tyre = new THREE.Mesh(wheelGeo, rubber);
      tyre.rotation.z = Math.PI / 2;
      wheel.add(tyre);
      const rimMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.265, 12), rim);
      rimMesh.rotation.z = Math.PI / 2;
      wheel.add(rimMesh);
      const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.27, 10), trim);
      hubCap.rotation.z = Math.PI / 2;
      wheel.add(hubCap);
      for (let bolt = 0; bolt < 5; bolt++) {
        const angle = bolt * Math.PI * 2 / 5;
        const lug = new THREE.Mesh(new THREE.SphereGeometry(0.018, 5, 4), chrome);
        lug.position.set(side * 0.135, Math.cos(angle) * 0.145, Math.sin(angle) * 0.145);
        wheel.add(lug);
      }
      wheel.position.set(side * (spec.width / 2 + 0.01), 0.4, axle * (spec.length * 0.34));
      wheel.userData.front = axle === -1;
      group.add(wheel);
      wheels.push(wheel);
    }
  }

  group.position.set(x, 0, z);
  scene.add(group);
  return {
    spec, group, wheels, x, z, yaw: 0, speed: 0,
    maxSpeed: spec.max, acceleration: spec.accel, turnRate: spec.turn,
    occupied: false, radius: spec.length * 0.43
  };
}


function buildCars() {
  cars = [];
  const positions = [-13, -6.5, 0, 6.5, 13];
  carSpecs.forEach((spec, index) => {
    cars.push(createCar(spec, positions[index], 8.8));
  });
}

function createRenderer() {
  const canvas = $('#game-canvas');
  const preset = presets[settings.quality] || presets.lite;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: settings.quality === 'full' && !isMobile,
      alpha: false,
      powerPreference: 'low-power',
      stencil: false,
      depth: true
    });
  } catch (error) {
    console.error('WebGL renderer could not start', error);
    notify('مرورگر نتوانست گرافیک سه‌بعدی را اجرا کند. از نسخه‌ی جدید Chrome استفاده کن.');
    return false;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? preset.pixelMobile : preset.pixelDesktop));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  qualityApplied = settings.quality;
  return true;
}

function resizeGame() {
  if (!renderer || !camera) return;
  isMobile = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  const preset = presets[settings.quality] || presets.lite;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? preset.pixelMobile : preset.pixelDesktop));
  renderer.setSize(innerWidth, innerHeight, false);
  $('#mobile-controls').classList.toggle('is-mobile', isMobile);
  $('#desktop-help').hidden = isMobile;
  if (isMobile) $('#mobile-controls').hidden = false;
  else $('#mobile-controls').hidden = true;
}
addEventListener('resize', resizeGame);

function applyQuality() {
  if (!renderer) return;
  const preset = presets[settings.quality] || presets.lite;
  const maxRatio = isMobile ? preset.pixelMobile : preset.pixelDesktop;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio));
  renderer.setSize(innerWidth, innerHeight, false);
  qualityApplied = settings.quality;
}

function collidesWithWorld(x, z, radius, ignoreCar = null) {
  if (Math.abs(x) > 65 - radius || Math.abs(z) > 65 - radius) return true;
  for (const obstacle of obstacles) {
    if (x + radius > obstacle.x - obstacle.halfX && x - radius < obstacle.x + obstacle.halfX &&
        z + radius > obstacle.z - obstacle.halfZ && z - radius < obstacle.z + obstacle.halfZ) return true;
  }
  for (const car of cars) {
    if (car === ignoreCar || car === currentVehicle) continue;
    const dx = x - car.x;
    const dz = z - car.z;
    if (dx * dx + dz * dz < 2.15 * 2.15) return true;
  }
  return false;
}

function nearestCar() {
  if (!player || currentVehicle) return null;
  let best = null;
  let bestDistance = 7.4;
  for (const car of cars) {
    if (car.occupied) continue;
    const dx = car.x - player.position.x;
    const dz = car.z - player.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < bestDistance) { best = car; bestDistance = distance; }
  }
  return best;
}

function enterOrExitVehicle() {
  if (currentVehicle) {
    const car = currentVehicle;
    const exitOffset = new THREE.Vector3(car.spec.width / 2 + 0.9, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), car.yaw);
    const exitX = car.x + exitOffset.x;
    const exitZ = car.z + exitOffset.z;
    player.position.set(exitX, 0, exitZ);
    if (collidesWithWorld(exitX, exitZ, 0.5, car)) {
      player.position.set(car.x - exitOffset.x, 0, car.z - exitOffset.z);
    }
    playerModel.visible = !firstPerson;
    car.occupied = false;
    currentVehicle = null;
    playerYaw = car.yaw;
    cameraYaw = car.yaw;
    $('#vehicle-hud').hidden = true;
    $('#drive-actions').hidden = true;
    $('#mobile-controls').classList.remove('is-driving');
    $('#touch-use').textContent = 'سوار شدن';
    notify('از خودرو پیاده شدی');
  } else {
    const car = nearestCar();
    if (!car) { notify('برای سوار شدن به یکی از خودروها نزدیک شو'); return; }
    currentVehicle = car;
    car.occupied = true;
    car.speed = 0;
    playerModel.visible = false;
    cameraYaw = car.yaw;
    $('#vehicle-hud').hidden = false;
    $('#drive-actions').hidden = false;
    $('#mobile-controls').classList.add('is-driving');
    $('#touch-use').textContent = 'پیاده شدن';
    $('#vehicle-name').textContent = car.spec.name;
    notify('سوار ' + car.spec.title + ' شدی');
  }
  updateHudVisibility();
}

function updateHudVisibility() {
  const prompt = $('#nearby-prompt');
  if (currentVehicle) {
    prompt.hidden = true;
    $('#vehicle-hud').hidden = false;
    return;
  }
  $('#vehicle-hud').hidden = true;
  const car = nearestCar();
  prompt.hidden = !car;
}

function initAudio() {
  if (engineAudio) {
    if (engineAudio.context.state === 'suspended') engineAudio.context.resume().catch(() => {});
    return;
  }
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.value = 42;
    gain.gain.value = 0;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    engineAudio = { context, oscillator, gain };
    updateAudioVolume();
  } catch { engineAudio = null; }
}
function updateAudioVolume() {
  if (!engineAudio) return;
  const volume = settings.volume * (currentVehicle ? 0.035 : 0);
  engineAudio.gain.gain.setTargetAtTime(volume, engineAudio.context.currentTime, 0.08);
}
function updateAudio() {
  if (!engineAudio) return;
  const speed = currentVehicle ? Math.abs(currentVehicle.speed) : 0;
  engineAudio.oscillator.frequency.setTargetAtTime(42 + speed * 4, engineAudio.context.currentTime, 0.08);
  updateAudioVolume();
}

function startGame() {
  firstPerson = false;
  playerYaw = 0;
  cameraYaw = 0;
  walkPhase = 0;
  viewPitch = 0;
  playerVerticalSpeed = 0;
  playerOnGround = true;
  currentVehicle = null;
  input.keys = Object.create(null);
  input.stickX = input.stickY = 0;
  input.jump = input.run = input.gas = input.brake = false;
  gameScreen.hidden = false;
  $('#hud-name').textContent = playerName;
  $('#mobile-controls').dataset.handed = settings.handed;
  document.documentElement.style.setProperty('--touch-scale', String(settings.controlScale));
  $('#mobile-controls').hidden = !isMobile;
  $('#desktop-help').hidden = isMobile;
  if (!createRenderer()) {
    gameScreen.hidden = true;
    menuScreen.hidden = false; menuTop.hidden = false; menuBottom.hidden = false; $('#world').hidden = false;
    return;
  }
  buildWorld();
  playerModel = createPlayer();
  player = playerModel;
  buildCars();
  camera = new THREE.PerspectiveCamera(67, innerWidth / innerHeight, 0.1, 180);
  camera.position.set(0, 4, 23);
  camera.lookAt(0, 1.3, 14);
  gameClock = new THREE.Clock();
  lastRenderTime = 0;
  inGame = true;
  paused = false;
  $('#pause-layer').hidden = true;
  $('#minimap-wrap').hidden = false;
  resizeGame();
  initAudio();
  animationFrame = requestAnimationFrame(gameLoop);
}

function toggleCamera() {
  firstPerson = !firstPerson;
  if (playerModel && !currentVehicle) playerModel.visible = !firstPerson;
  notify(firstPerson ? 'نمای اول‌شخص' : 'نمای سوم‌شخص');
}

function openPause() {
  if (!inGame) return;
  paused = true;
  $('#pause-layer').hidden = false;
  if (engineAudio) engineAudio.gain.gain.setTargetAtTime(0, engineAudio.context.currentTime, 0.05);
}
function resumeGame() {
  paused = false;
  $('#pause-layer').hidden = true;
  gameClock.getDelta();
  if (engineAudio && engineAudio.context.state === 'suspended') engineAudio.context.resume().catch(() => {});
}

function exitToMenu() {
  inGame = false;
  paused = false;
  cancelAnimationFrame(animationFrame);
  if (currentVehicle) {
    currentVehicle.occupied = false;
    currentVehicle.speed = 0;
    currentVehicle = null;
  }
  if (renderer) {
    renderer.dispose();
    renderer = null;
  }
  scene = null;
  camera = null;
  cars = [];
  obstacles = [];
  player = null;
  playerModel = null;
  $('#game-canvas').width = 1;
  $('#game-canvas').height = 1;
  gameScreen.hidden = true;
  menuScreen.hidden = false;
  menuTop.hidden = false;
  menuBottom.hidden = false;
  $('#world').hidden = false;
  $('#pause-layer').hidden = true;
  if (engineAudio) engineAudio.gain.gain.setTargetAtTime(0, engineAudio.context.currentTime, 0.05);
}

function updatePlayer(dt) {
  const key = input.keys;
  const moveX = (key.KeyD || key.ArrowRight ? 1 : 0) - (key.KeyA || key.ArrowLeft ? 1 : 0) + input.stickX;
  const moveForward = (key.KeyW || key.ArrowUp ? 1 : 0) - (key.KeyS || key.ArrowDown ? 1 : 0) - input.stickY;
  const length = Math.hypot(moveX, moveForward);
  if (length > 0.08) {
    const sideX = Math.cos(cameraYaw);
    const sideZ = -Math.sin(cameraYaw);
    const forwardX = -Math.sin(cameraYaw);
    const forwardZ = -Math.cos(cameraYaw);
    let dx = (sideX * moveX + forwardX * moveForward) / Math.max(1, length);
    let dz = (sideZ * moveX + forwardZ * moveForward) / Math.max(1, length);
    const speed = (key.ShiftLeft || key.ShiftRight || input.run) ? 5.8 : 3.5;
    dx *= speed * dt; dz *= speed * dt;
    const nextX = player.position.x + dx;
    if (!collidesWithWorld(nextX, player.position.z, 0.48)) player.position.x = nextX;
    const nextZ = player.position.z + dz;
    if (!collidesWithWorld(player.position.x, nextZ, 0.48)) player.position.z = nextZ;
    const direction = Math.atan2(-dx, -dz);
    playerYaw = smoothAngle(playerYaw, direction, Math.min(1, dt * 10));
  }

  if (input.jump && playerOnGround) {
    playerVerticalSpeed = 5.5;
    playerOnGround = false;
  }
  input.jump = false;
  playerVerticalSpeed -= 14 * dt;
  player.position.y += playerVerticalSpeed * dt;
  if (player.position.y <= 0) {
    player.position.y = 0;
    playerVerticalSpeed = 0;
    playerOnGround = true;
  }
  player.rotation.y = playerYaw;
  const parts = player.userData.parts;
  const moving = length > 0.08;
  if (moving) {
    walkPhase += dt * ((key.ShiftLeft || key.ShiftRight || input.run) ? 11 : 7.5);
    const stride = Math.sin(walkPhase) * 0.52;
    parts.leftLeg.rotation.x = stride;
    parts.rightLeg.rotation.x = -stride;
    parts.leftArm.rotation.x = -stride * 0.72;
    parts.rightArm.rotation.x = stride * 0.72;
    parts.torso.rotation.z = Math.sin(walkPhase * 2) * 0.025;
  } else {
    parts.leftLeg.rotation.x = lerp(parts.leftLeg.rotation.x, 0, Math.min(1, dt * 10));
    parts.rightLeg.rotation.x = lerp(parts.rightLeg.rotation.x, 0, Math.min(1, dt * 10));
    parts.leftArm.rotation.x = lerp(parts.leftArm.rotation.x, 0, Math.min(1, dt * 10));
    parts.rightArm.rotation.x = lerp(parts.rightArm.rotation.x, 0, Math.min(1, dt * 10));
    parts.torso.rotation.z = lerp(parts.torso.rotation.z, 0, Math.min(1, dt * 10));
  }
}

function updateVehicle(dt) {
  const car = currentVehicle;
  if (!car) return;
  const key = input.keys;
  const throttle = (key.KeyW || key.ArrowUp || input.gas ? 1 : 0) - (key.KeyS || key.ArrowDown || input.brake ? 1 : 0);
  const steer = (key.KeyA || key.ArrowLeft ? 1 : 0) - (key.KeyD || key.ArrowRight ? 1 : 0) - input.stickX;
  const maxForward = car.maxSpeed;
  const maxReverse = car.maxSpeed * 0.32;

  if (throttle !== 0) {
    car.speed += throttle * car.acceleration * dt;
  } else {
    car.speed *= Math.exp(-1.5 * dt);
  }
  car.speed = clamp(car.speed, -maxReverse, maxForward);
  if (Math.abs(car.speed) < 0.035 && throttle === 0) car.speed = 0;

  const speedRatio = Math.min(1, Math.abs(car.speed) / 8);
  const previousYaw = car.yaw;
  if (Math.abs(car.speed) > 0.12) {
    car.yaw += steer * car.turnRate * (0.12 + speedRatio) * Math.sign(car.speed) * dt;
  }
  cameraYaw += car.yaw - previousYaw;
  const dx = -Math.sin(car.yaw) * car.speed * dt;
  const dz = -Math.cos(car.yaw) * car.speed * dt;
  const nextX = car.x + dx;
  const nextZ = car.z + dz;
  if (!collidesWithWorld(nextX, nextZ, 1.45, car)) {
    car.x = nextX; car.z = nextZ;
  } else {
    car.speed *= -0.12;
  }
  car.group.position.set(car.x, 0, car.z);
  car.group.rotation.y = car.yaw;
  car.wheels.forEach((wheel) => {
    wheel.rotation.x += car.speed * dt / 0.39;
    if (wheel.userData.front) wheel.rotation.y = steer * 0.28;
  });
  $('#vehicle-speed').textContent = String(Math.round(Math.abs(car.speed) * 3.6)).toLocaleString('fa-IR');
}

function updateCamera(dt) {
  const actorPosition = currentVehicle ? currentVehicle.group.position : player.position;
  const actorYaw = currentVehicle ? currentVehicle.yaw : playerYaw;
  const targetHeight = currentVehicle ? 1.15 : 1.42;
  const target = new THREE.Vector3(actorPosition.x, actorPosition.y + targetHeight, actorPosition.z);

  if (firstPerson) {
    const localSeat = currentVehicle ? new THREE.Vector3(0, 1.35, 0.12) : new THREE.Vector3(0, 1.78, 0);
    if (currentVehicle) localSeat.applyAxisAngle(new THREE.Vector3(0, 1, 0), actorYaw);
    const desired = new THREE.Vector3(actorPosition.x + localSeat.x, actorPosition.y + localSeat.y, actorPosition.z + localSeat.z);
    camera.position.lerp(desired, Math.min(1, dt * 14));
    const lookDirection = new THREE.Vector3(
      -Math.sin(cameraYaw) * Math.cos(viewPitch),
      Math.sin(viewPitch),
      -Math.cos(cameraYaw) * Math.cos(viewPitch)
    );
    camera.lookAt(camera.position.clone().add(lookDirection.multiplyScalar(18)));
  } else {
    const distance = currentVehicle ? 9.0 : 6.8;
    const height = currentVehicle ? 3.4 : 3.0;
    const desired = new THREE.Vector3(
      actorPosition.x + Math.sin(cameraYaw) * distance,
      actorPosition.y + height,
      actorPosition.z + Math.cos(cameraYaw) * distance
    );
    camera.position.lerp(desired, Math.min(1, dt * 6.5));
    const lookTarget = target.clone();
    lookTarget.y += viewPitch * 2.4;
    camera.lookAt(lookTarget);
  }
}


function drawMinimap() {
  const canvas = $('#minimap');
  const ctx = mapContext;
  const size = canvas.width;
  const center = size / 2;
  const actor = currentVehicle ? currentVehicle.group.position : player.position;
  const yaw = currentVehicle ? currentVehicle.yaw : playerYaw;
  const scale = 1.05;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath(); ctx.arc(center, center, center - 3, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = '#17232b'; ctx.fillRect(0, 0, size, size);
  ctx.translate(center - actor.x * scale, center - actor.z * scale);

  ctx.fillStyle = '#3e4b50';
  ctx.fillRect(-75 * scale, -11 * scale, 150 * scale, 13 * scale);
  ctx.fillRect(-11 * scale, -75 * scale, 13 * scale, 150 * scale);
  ctx.fillStyle = '#5e6969';
  ctx.fillRect(-75 * scale, -13.1 * scale, 150 * scale, 1.5 * scale);
  ctx.fillRect(-13.1 * scale, -75 * scale, 1.5 * scale, 150 * scale);
  ctx.fillStyle = '#a4a89a';
  for (const obstacle of obstacles) {
    ctx.fillRect((obstacle.x - obstacle.halfX) * scale, (obstacle.z - obstacle.halfZ) * scale, obstacle.halfX * 2 * scale, obstacle.halfZ * 2 * scale);
  }
  ctx.fillStyle = '#d1ae85';
  cars.forEach((car) => {
    ctx.beginPath(); ctx.arc(car.x * scale, car.z * scale, car === currentVehicle ? 3.5 : 2.2, 0, Math.PI * 2); ctx.fill();
  });
  ctx.restore();

  ctx.save();
  ctx.translate(center, center);
  ctx.rotate(yaw);
  ctx.fillStyle = '#e5c394';
  ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 7); ctx.lineTo(0, 4); ctx.lineTo(-7, 7); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#e0c49f';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(center, center, center - 3, 0, Math.PI * 2); ctx.stroke();
}

let lastHudUpdate = 0;
function gameLoop(now) {
  if (!inGame) return;
  animationFrame = requestAnimationFrame(gameLoop);
  if (paused || !renderer || !scene) return;
  const dt = Math.min(0.04, gameClock.getDelta());
  if (currentVehicle) updateVehicle(dt);
  else updatePlayer(dt);
  updateCamera(dt);
  if (now - lastHudUpdate > 180) {
    updateHudVisibility();
    drawMinimap();
    lastHudUpdate = now;
  }
  updateAudio();
  const preset = presets[settings.quality] || presets.lite;
  const targetFps = isMobile ? preset.fpsMobile : preset.fpsDesktop;
  if (now - lastRenderTime >= 1000 / targetFps) {
    renderer.render(scene, camera);
    lastRenderTime = now;
  }
}

$('#settings-button').addEventListener('click', showSettings);
$('#view-toggle').addEventListener('click', toggleCamera);
$('#pause-button').addEventListener('click', openPause);
$('#resume-button').addEventListener('click', resumeGame);
$('#pause-settings').addEventListener('click', showSettings);
$('#exit-button').addEventListener('click', exitToMenu);
$('#map-toggle').addEventListener('click', () => { $('#minimap-wrap').hidden = !$('#minimap-wrap').hidden; });
$('#touch-view').addEventListener('click', toggleCamera);
$('#touch-use').addEventListener('click', enterOrExitVehicle);
$('#touch-jump').addEventListener('pointerdown', (event) => { event.preventDefault(); if (!currentVehicle) input.jump = true; });
$('#touch-run').addEventListener('pointerdown', (event) => { event.preventDefault(); input.run = true; event.currentTarget.setPointerCapture(event.pointerId); });
$('#touch-run').addEventListener('pointerup', () => { input.run = false; });
$('#touch-run').addEventListener('pointercancel', () => { input.run = false; });
$('#touch-gas').addEventListener('pointerdown', (event) => { event.preventDefault(); input.gas = true; event.currentTarget.setPointerCapture(event.pointerId); });
$('#touch-gas').addEventListener('pointerup', () => { input.gas = false; });
$('#touch-gas').addEventListener('pointercancel', () => { input.gas = false; });
$('#touch-brake').addEventListener('pointerdown', (event) => { event.preventDefault(); input.brake = true; event.currentTarget.setPointerCapture(event.pointerId); });
$('#touch-brake').addEventListener('pointerup', () => { input.brake = false; });
$('#touch-brake').addEventListener('pointercancel', () => { input.brake = false; });

addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !modal.hidden) { closeModal(); return; }
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  input.keys[event.code] = true;
  if (event.repeat) return;
  if (event.code === 'KeyV' && inGame && !paused) toggleCamera();
  if (event.code === 'KeyE' && inGame && !paused) enterOrExitVehicle();
  if (event.code === 'Escape' && inGame) {
    if (paused) resumeGame(); else openPause();
  }
});
addEventListener('keyup', (event) => { input.keys[event.code] = false; });
addEventListener('blur', () => {
  input.keys = Object.create(null);
  input.run = input.gas = input.brake = input.jump = false;
  input.stickX = input.stickY = 0;
});

const stick = $('#move-stick');
const knob = $('#stick-knob');
let stickPointer = null;
function updateStick(event) {
  const rect = stick.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const max = rect.width * 0.31;
  const dx = event.clientX - cx;
  const dy = event.clientY - cy;
  const length = Math.hypot(dx, dy);
  const ratio = length > max ? max / length : 1;
  const x = dx * ratio;
  const y = dy * ratio;
  knob.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  input.stickX = clamp(x / max, -1, 1);
  input.stickY = clamp(y / max, -1, 1);
}
function resetStick() {
  stickPointer = null;
  input.stickX = input.stickY = 0;
  knob.style.transform = 'translate(0,0)';
}
stick.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  stickPointer = event.pointerId;
  stick.setPointerCapture(event.pointerId);
  updateStick(event);
});
stick.addEventListener('pointermove', (event) => { if (event.pointerId === stickPointer) updateStick(event); });
stick.addEventListener('pointerup', resetStick);
stick.addEventListener('pointercancel', resetStick);

let lookPointer = null;
let lastLookX = 0;
let lastLookY = 0;
const canvas = $('#game-canvas');
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
canvas.addEventListener('pointerdown', (event) => {
  if (!inGame || paused) return;
  const isTouchLook = event.pointerType === 'touch' && (settings.handed === 'right' ? event.clientX > innerWidth * 0.43 : event.clientX < innerWidth * 0.57);
  const isMouseLook = event.pointerType === 'mouse' && event.button === 2;
  if (!isTouchLook && !isMouseLook) return;
  event.preventDefault();
  lookPointer = event.pointerId;
  lastLookX = event.clientX;
  lastLookY = event.clientY;
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (event.pointerId !== lookPointer) return;
  const dx = event.clientX - lastLookX;
  const dy = event.clientY - lastLookY;
  lastLookX = event.clientX; lastLookY = event.clientY;
  cameraYaw -= dx * 0.005 * settings.sensitivity;
  viewPitch = clamp(viewPitch - dy * 0.0027 * settings.sensitivity, -0.28, 0.5);
});
function endLook(event) { if (event.pointerId === lookPointer) lookPointer = null; }
canvas.addEventListener('pointerup', endLook);
canvas.addEventListener('pointercancel', endLook);

document.querySelectorAll('[data-action]').forEach((button) => {
  button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'play') {
      if (!playerName) showNamePanel();
      else showQualityPanel();
    } else if (action === 'settings') {
      showSettings();
    } else if (action === 'character') {
      notify('شخصی‌سازی شخصیت در مرحله‌ی بعد اضافه می‌شود');
    } else if (action === 'social') {
      notify('امکانات دوستان و بازی آنلاین در مرحله‌ی بعد اضافه می‌شوند');
    }
  });
});

addEventListener('keydown', (event) => {
  if (event.code === 'Enter' && !modal.hidden && modalTitle.textContent === 'اسمت توی شهر چیه؟') {
    const inputEl = modalContent.querySelector('input');
    if (inputEl && document.activeElement !== inputEl) inputEl.focus();
  } else if (event.code === 'Enter' && !modal.hidden && modalTitle.textContent === 'کیفیت گرافیک را انتخاب کن') {
    const first = modalContent.querySelector('button');
    if (first) first.click();
  } else if (event.code === 'Enter' && modal.hidden && !inGame) {
    document.querySelector('[data-action="play"]').click();
  }
});

$('#menu-player-name').textContent = playerName || 'مسافر شهر';
$('#mobile-controls').dataset.handed = settings.handed;
document.documentElement.style.setProperty('--touch-scale', String(settings.controlScale));
