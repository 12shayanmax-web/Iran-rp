import * as THREE from 'three';
import './style.css';

const world = document.querySelector('#world');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9bb7c0);
scene.fog = new THREE.FogExp2(0x9bb7c0, 0.012);
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 260);
camera.position.set(17, 13, 23);
camera.lookAt(0, 4, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.8));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
world.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xdcecff, 0x5c645f, 2.0));
const sun = new THREE.DirectionalLight(0xffe4bd, 3.2);
sun.position.set(-24, 35, 18);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -55; sun.shadow.camera.right = 55;
sun.shadow.camera.top = 55; sun.shadow.camera.bottom = -55;
scene.add(sun);

const mat = (color, roughness = 0.92) => new THREE.MeshStandardMaterial({ color, roughness });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), mat(0x758b76));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.08; ground.receiveShadow = true; scene.add(ground);

function box(w, h, d, material, x, y, z, cast = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z); mesh.castShadow = cast; mesh.receiveShadow = true; scene.add(mesh); return mesh;
}
const roadMat = mat(0x41494b), sidewalk = mat(0xb9b4a5), white = mat(0xe4ddc8);
box(240, .08, 12, roadMat, 0, .01, 0, false);
box(240, .09, 2.2, sidewalk, 0, .05, 7.1, false);
box(240, .09, 2.2, sidewalk, 0, .05, -7.1, false);
for (let x = -110; x < 115; x += 12) box(5, .025, .16, white, x, .065, 0, false);

const buildingMats = [0xc98d68, 0xd8c6a5, 0x8caaa8, 0xc3b8a0, 0x9b9b89].map(c => mat(c));
const roofMat = mat(0x535e5c);
for (let i = 0; i < 17; i++) {
  const side = i % 2 ? 1 : -1;
  const x = -88 + i * 11;
  const w = 7 + (i % 3) * 1.3, h = 7 + ((i * 7) % 13);
  const z = side * (13 + (i % 2) * 1.2);
  box(w, h, 8, buildingMats[i % buildingMats.length], x, h / 2, z);
  box(w + .3, .45, 8.3, roofMat, x, h + .2, z);
  const windowMat = mat(0x324d58, .48);
  for (let row = 0; row < Math.max(1, Math.floor(h / 3)); row++) {
    for (let col = -1; col <= 1; col++) {
      box(.85, 1.15, .08, windowMat, x + col * 2.1, 2.1 + row * 2.6, z + side * 4.05, false);
    }
  }
}

const treeTrunk = mat(0x665044), leaves = [0x66866b, 0x82966a, 0x527765].map(c => mat(c));
for (let i = 0; i < 24; i++) {
  const x = -105 + i * 9.1, z = i % 2 ? 10 : -10;
  box(.45, 2.1, .45, treeTrunk, x, 1.05, z);
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 + (i % 3) * .25, 1), leaves[i % 3]);
  crown.position.set(x, 3.1, z); crown.castShadow = true; scene.add(crown);
}

const person = new THREE.Group();
const body = new THREE.Mesh(new THREE.CapsuleGeometry(.48, 1.05, 4, 8), mat(0x263e50));
body.position.y = 1.25; body.castShadow = true; person.add(body);
const head = new THREE.Mesh(new THREE.SphereGeometry(.38, 16, 12), mat(0xd4a17e));
head.position.y = 2.25; head.castShadow = true; person.add(head);
person.position.set(1.2, 0, 5.2); scene.add(person);

const clouds = new THREE.Group(); scene.add(clouds);
for (let i = 0; i < 7; i++) {
  const cloud = new THREE.Mesh(new THREE.SphereGeometry(2.2 + (i % 3), 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .2 }));
  cloud.position.set(-28 + i * 11, 24 + (i % 2) * 3, -42); cloud.scale.set(1.8, .45, .8); clouds.add(cloud);
}

let targetX = 17, targetZ = 23, quality = 'high';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();
  if (!reducedMotion) {
    camera.position.x += (targetX + Math.sin(t * .08) * 1.8 - camera.position.x) * .012;
    camera.position.z += (targetZ + Math.cos(t * .07) * 1.5 - camera.position.z) * .012;
    person.rotation.y = Math.sin(t * .35) * .08;
    clouds.position.x = Math.sin(t * .025) * 2;
  }
  camera.lookAt(0, 5.2, 0);
  renderer.render(scene, camera);
}
animate();

function resize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'low' ? 1 : quality === 'medium' ? 1.35 : 1.8));
}
addEventListener('resize', resize);

const modal = document.querySelector('#modal');
const modalTitle = document.querySelector('#modal-title');
const modalContent = document.querySelector('#modal-content');
const toast = document.querySelector('#toast');
let toastTimer;
function notify(message) {
  toast.textContent = message; toast.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}
function openModal(title, content) {
  modalTitle.textContent = title; modalContent.replaceChildren();
  modalContent.append(content); modal.hidden = false;
}
function closeModal() { modal.hidden = true; }
document.querySelector('.modal-close').addEventListener('click', closeModal);
modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); if (e.key === 'Enter' && modal.hidden) document.querySelector('[data-action="play"]').click(); });

function settingsPanel() {
  const wrap = document.createElement('div'); wrap.className = 'settings-list';
  const label = document.createElement('label'); label.textContent = 'کیفیت گرافیک';
  const select = document.createElement('select');
  [['low','پایین'],['medium','متوسط'],['high','بالا']].forEach(([v,t]) => { const o = document.createElement('option'); o.value=v; o.textContent=t; select.append(o); });
  select.value = quality; select.addEventListener('change', () => { quality = select.value; resize(); notify('کیفیت گرافیک تغییر کرد'); });
  const row = document.createElement('div'); row.className='setting-row'; row.append(label, select); wrap.append(row);
  const note = document.createElement('p'); note.className='modal-note'; note.textContent='تنظیمات فعلاً فقط روی صحنه‌ی منو اعمال می‌شوند'; wrap.append(note);
  return wrap;
}
document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => {
  const action = button.dataset.action;
  if (action === 'settings') openModal('تنظیمات', settingsPanel());
  else if (action === 'play') notify('بخش آنلاین هنوز در حال ساخت است');
  else if (action === 'character') notify('شخصی‌سازی شخصیت در مرحله‌ی بعد اضافه می‌شود');
  else if (action === 'social') notify('امکانات اجتماعی هنوز فعال نشده‌اند');
}));
