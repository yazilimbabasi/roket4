import * as THREE from 'three';
import { BOOM_B64 } from './boomData.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- sabitler
const G = 9.81 * 10;      // 10 g yerçekimi
const RHO = 1.225;        // sabit hava yoğunluğu: düşerken yükseklik yüzünden hız kaybı olmaz
const L = 0.8;            // roket boyu (m), s=0 burun ucu
const R = 0.03;           // gövde yarıçapı
const XCP = 0.6;          // basınç merkezi (burundan, m)
const NOZ = 0.03;         // meme uzunluğu
const PADH = 0.02;        // rampa yüksekliği
const ROD = 1.0;          // fırlatma çubuğu boyu (m)
const AREF = Math.PI * R * R;
const CNA = 12;           // normal kuvvet eğimi
const CD0 = 0.25;         // gövde sürükleme katsayısı
const ASIDE = 0.05;       // yandan akışta ek sürükleme alanı
const KP = 60;            // yön otopilotu: açı kazancı
const KD = 12;            // yön otopilotu: sönümleme
const DELTA = 0.2;        // itki yönlendirme (gimbal) açısı, rad: düşük hızda da çevirir
const CTRL_FIN = 0.035;   // kanatçık kumanda gücü: hızla birlikte artar
const RATE_MAX = 2.8;     // joystick tam yatık: burun dönüş hızı (rad/s)
const LEAD = 0.9;         // istenen yön roketten en fazla bu kadar (rad) önde gider
const H = 1 / 900;        // fizik adımı
const HIT_R = 25;         // yer hedefi yarıçapı (m)
const PLANE_HIT_R = 30;   // uçak isabet yarıçapı (m)
const PLANE_SCALE = 3;    // uçak büyüklüğü
const TANK_SCALE = 7.5;   // tank büyüklüğü
const TANK_KILL = 300;    // tankı patlatmak için gereken en düşük çarpma hızı (m/s)
const MIS_R = 7;          // füze bu kadar yakından geçerse roketi patlatır (m)
const MIS_TURN = 0.8;      // füzenin en hızlı dönüşü (rad/s): büyüdükçe kaçmak zorlaşır
const MIS_VMIN = 230;     // füzenin en düşük hızı (m/s)
const MIS_VMAX = 550;     // füzenin en yüksek hızı (m/s): bundan hızlı roket kaçabilir
const MIS_LIFE = 7;       // füzenin yakıtı (s)
const FIRE_GAP = 2.5;     // bir füze bitince yenisine kadar bekleme (s)
const WARN_DIST = 400;    // uyarı mesafesi (m)

// ---------------------------------------------------------------- sahne
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xc9d3df, 150, 5000);

const camera = new THREE.PerspectiveCamera(45, 1, 0.2, 30000);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

scene.add(new THREE.HemisphereLight(0xdfe8f5, 0x58604c, 1.8));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.set(-3, 5, 4);
scene.add(sun);

// ---------------------------------------------------------------- gökyüzü
const skyCanvas = document.createElement('canvas');
skyCanvas.width = 2;
skyCanvas.height = 256;
const skyCtx = skyCanvas.getContext('2d');
const skyTex = new THREE.CanvasTexture(skyCanvas);
skyTex.colorSpace = THREE.SRGBColorSpace;
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(12000, 32, 16),
  new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false })
);
sky.renderOrder = -1;
sky.frustumCulled = false;
scene.add(sky);

const cTopLo = new THREE.Color('#6a88b3');
const cTopHi = new THREE.Color('#0e1b36');
const cHorLo = new THREE.Color('#c9d3df');
const cHorHi = new THREE.Color('#5f7aa0');
let lastSkyK = -1;

function updateSky(alt) {
  const k = Math.min(alt / 5000, 1);
  if (Math.abs(k - lastSkyK) < 0.003) return;
  lastSkyK = k;
  const top = cTopLo.clone().lerp(cTopHi, k);
  const hor = cHorLo.clone().lerp(cHorHi, k);
  const g = skyCtx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, top.getStyle());
  g.addColorStop(0.5, hor.getStyle());
  g.addColorStop(1, hor.getStyle());
  skyCtx.fillStyle = g;
  skyCtx.fillRect(0, 0, 2, 256);
  skyTex.needsUpdate = true;
  scene.fog.color.copy(hor);
}

// ---------------------------------------------------------------- zemin
function makeGridTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#59684f';
  x.fillRect(0, 0, 256, 256);
  x.strokeStyle = '#74856a';
  x.lineWidth = 4;
  x.strokeRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1000, 1000);
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(20000, 20000),
  new THREE.MeshStandardMaterial({ map: makeGridTexture(), roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const pad = new THREE.Mesh(
  new THREE.CylinderGeometry(0.3, 0.3, PADH, 24),
  new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.9 })
);
pad.position.y = PADH / 2;
scene.add(pad);

const rod = new THREE.Mesh(
  new THREE.CylinderGeometry(0.003, 0.003, 1.3, 8),
  new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.6 })
);
rod.position.set(R + 0.012, 0.65 + PADH, 0);
scene.add(rod);

// hız hissi için ağaçlar
const trees = [];
{
  const geo = new THREE.ConeGeometry(1, 1, 6);
  const mat = new THREE.MeshStandardMaterial({ color: 0x3f5a3a, flatShading: true, roughness: 1 });
  for (let i = 0; i < 170; i++) {
    const h = 2 + Math.random() * 3;
    const m = new THREE.Mesh(geo, mat);
    let x, z;
    do {
      x = (Math.random() - 0.5) * 1300;
      z = (Math.random() - 0.5) * 1300;
    } while (Math.hypot(x, z) < 15);
    m.scale.set(h * 0.3, h, h * 0.3);
    m.position.set(x, h / 2, z);
    scene.add(m);
    trees.push(m);
  }
}

// bulutlar
{
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.8 });
  for (let i = 0; i < 90; i++) {
    const s = new THREE.Sprite(mat);
    const size = 120 + Math.random() * 350;
    s.scale.set(size, size * 0.45, 1);
    s.position.set(
      (Math.random() - 0.5) * 5000,
      150 + Math.pow(Math.random(), 1.5) * 4500,
      (Math.random() - 0.5) * 5000
    );
    scene.add(s);
  }
}

// ---------------------------------------------------------------- yer hedefi
const targetGroup = new THREE.Group();
{
  const mk = (geo, color) => {
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      })
    );
    m.rotation.x = -Math.PI / 2;
    return m;
  };
  const outer = mk(new THREE.CircleGeometry(HIT_R, 48), 0xffffff);
  outer.position.y = 0.15;
  const ring = mk(new THREE.RingGeometry(HIT_R * 0.62, HIT_R * 0.88, 48), 0xe5412d);
  ring.position.y = 0.2;
  const dot = mk(new THREE.CircleGeometry(HIT_R * 0.3, 32), 0xe5412d);
  dot.position.y = 0.25;
  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(1.5, 1.5, 500, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xff6a3d, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide
    })
  );
  beacon.position.y = 250;
  targetGroup.add(outer, ring, dot, beacon);
}
scene.add(targetGroup);

let tx = 0, tz = 0;
function newTarget() {
  const ang = Math.random() * Math.PI * 2;
  const dist = 250 + Math.random() * 650;
  tx = Math.sin(ang) * dist;
  tz = -Math.cos(ang) * dist;
  targetGroup.position.set(tx, 0, tz);
  for (const m of trees) {
    m.visible = Math.hypot(m.position.x - tx, m.position.z - tz) > HIT_R + 4;
  }
}

// ---------------------------------------------------------------- uçak (uçak modu)
const plane = new THREE.Group();
plane.rotation.order = 'YXZ';
{
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xe8eaed, roughness: 0.5 });
  const wingMat = new THREE.MeshStandardMaterial({ color: 0xc3c9d1, roughness: 0.6 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xd9382a, roughness: 0.5 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x2b3a4d, roughness: 0.3 });
  const fus = new THREE.Mesh(new THREE.CapsuleGeometry(0.95, 12, 4, 16), bodyMat);
  fus.rotation.z = Math.PI / 2;
  plane.add(fus);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.25, 17), wingMat);
  wing.position.set(0.8, -0.25, 0);
  plane.add(wing);
  for (const sg of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.27, 1.2), redMat);
    tip.position.set(0.8, -0.25, sg * 8);
    plane.add(tip);
  }
  const tailH = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.18, 6), wingMat);
  tailH.position.set(-6.3, 0.2, 0);
  plane.add(tailH);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.8, 0.22), redMat);
  fin.position.set(-6.3, 1.5, 0);
  plane.add(fin);
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 8), glassMat);
  cockpit.scale.set(1.6, 0.7, 0.9);
  cockpit.position.set(4.2, 0.7, 0);
  plane.add(cockpit);

  // uzaktan fark edilsin diye hafif parıltı
  const gc = document.createElement('canvas');
  gc.width = gc.height = 64;
  const gx = gc.getContext('2d');
  const gg = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gg.addColorStop(0, 'rgba(255,120,60,0.9)');
  gg.addColorStop(1, 'rgba(255,120,60,0)');
  gx.fillStyle = gg;
  gx.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(gc);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, opacity: 0.5, fog: false })
  );
  glow.scale.setScalar(30);
  plane.add(glow);
}
plane.scale.setScalar(PLANE_SCALE);
plane.visible = false;
scene.add(plane);

// ---------------------------------------------------------------- patlama efekti
function radialTex(stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [o, col] of stops) g.addColorStop(o, col);
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const fireTex = radialTex([
  [0, 'rgba(255,255,235,1)'], [0.25, 'rgba(255,205,90,0.95)'],
  [0.6, 'rgba(255,100,20,0.6)'], [1, 'rgba(255,60,0,0)']
]);
const smokeTex = radialTex([
  [0, 'rgba(75,75,80,0.8)'], [0.6, 'rgba(62,62,68,0.4)'], [1, 'rgba(50,50,55,0)']
]);
const sparkTex = radialTex([
  [0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,225,130,0.9)'], [1, 'rgba(255,160,40,0)']
]);
const debrisTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const x = c.getContext('2d');
  x.fillStyle = '#9aa0a8';
  x.fillRect(1, 1, 14, 14);
  x.strokeStyle = '#3a3d42';
  x.lineWidth = 2;
  x.strokeRect(1, 1, 14, 14);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

// ilk parlama
const boom = new THREE.Mesh(
  new THREE.SphereGeometry(1, 16, 12),
  new THREE.MeshBasicMaterial({
    color: 0xffc060, transparent: true, opacity: 1, fog: false, depthWrite: false,
    blending: THREE.AdditiveBlending
  })
);
boom.visible = false;
scene.add(boom);
let boomT = -1;
let boomS = 1;

const fxList = [];
function addFx(tex, blending, x, y, z, vx, vy, vz, life, s0, s1, op0, extra) {
  const mat = new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, blending, opacity: op0, fog: false
  });
  const sp = new THREE.Sprite(mat);
  sp.position.set(x, y, z);
  sp.scale.setScalar(s0);
  scene.add(sp);
  fxList.push({ sp, vx, vy, vz, age: 0, life, s0, s1, op0, drag: 0, rise: 0, grav: 0, ...extra });
}
function randDir() {
  const u = Math.random() * 2 - 1;
  const a = Math.random() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return { x: s * Math.cos(a), y: u, z: s * Math.sin(a) };
}

function explode(x, y, z, sc, debris) {
  // ateş topu
  for (let i = 0; i < 40; i++) {
    const d = randDir();
    const sp = (10 + Math.random() * 40) * sc;
    addFx(fireTex, THREE.AdditiveBlending, x, y, z, d.x * sp, d.y * sp, d.z * sp,
      0.5 + Math.random() * 0.8, (3 + Math.random() * 4) * sc, (8 + Math.random() * 10) * sc, 1, { drag: 2.5 });
  }
  // duman
  for (let i = 0; i < 22; i++) {
    const d = randDir();
    const sp = (3 + Math.random() * 14) * sc;
    addFx(smokeTex, THREE.NormalBlending, x, y, z, d.x * sp, (Math.abs(d.y) * 0.6 + 0.4) * sp, d.z * sp,
      1.8 + Math.random() * 1.8, (5 + Math.random() * 5) * sc, (10 + Math.random() * 14) * sc, 0.85,
      { drag: 0.9, rise: 3 * sc });
  }
  // kıvılcım
  for (let i = 0; i < 30; i++) {
    const d = randDir();
    const sp = (10 + Math.random() * 40) * sc;
    addFx(sparkTex, THREE.AdditiveBlending, x, y, z, d.x * sp, d.y * sp + 8 * sc, d.z * sp,
      0.7 + Math.random() * 0.8, (1.5 + Math.random() * 2.5) * sc, 0.3 * sc, 1, { drag: 0.6, grav: G * 0.35 });
  }
  // parçalar (uçak)
  if (debris) {
    for (let i = 0; i < 18; i++) {
      const d = randDir();
      const sp = (5 + Math.random() * 18) * sc;
      const s = 2 + Math.random() * 3;
      addFx(debrisTex, THREE.NormalBlending, x, y, z, d.x * sp, d.y * sp, d.z * sp,
        3.5 + Math.random(), s, s, 1, { drag: 0.3, grav: G });
    }
  }
  boom.position.set(x, y, z);
  boom.visible = true;
  boomT = 0;
  boomS = sc;
}

function updateFx(dt) {
  for (let i = fxList.length - 1; i >= 0; i--) {
    const f = fxList[i];
    f.age += dt;
    const u = f.age / f.life;
    if (u >= 1) {
      scene.remove(f.sp);
      f.sp.material.dispose();
      fxList.splice(i, 1);
      continue;
    }
    const k = Math.exp(-f.drag * dt);
    f.vx *= k; f.vy *= k; f.vz *= k;
    f.vy += (f.rise - f.grav) * dt;
    const p = f.sp.position;
    p.x += f.vx * dt;
    p.y += f.vy * dt;
    p.z += f.vz * dt;
    if (p.y < 0.3) {
      p.y = 0.3;
      f.vy = 0;
      f.vx *= 0.5;
      f.vz *= 0.5;
    }
    f.sp.scale.setScalar(f.s0 + (f.s1 - f.s0) * Math.min(1, u * 1.5));
    f.sp.material.opacity = f.op0 * (1 - u * u);
  }
}

function clearFx() {
  for (const f of fxList) {
    scene.remove(f.sp);
    f.sp.material.dispose();
  }
  fxList.length = 0;
}

// istenen burun yönü işareti (dışarıdan bakışta)
const aim = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const x = c.getContext('2d');
      x.strokeStyle = '#7dffb0';
      x.lineWidth = 6;
      x.beginPath();
      x.moveTo(32, 6); x.lineTo(58, 32); x.lineTo(32, 58); x.lineTo(6, 32);
      x.closePath();
      x.stroke();
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })(),
    transparent: true, depthTest: false, depthWrite: false, fog: false
  })
);
aim.renderOrder = 20;
aim.visible = false;
scene.add(aim);

// ---------------------------------------------------------------- roket modeli
const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.45, side: THREE.DoubleSide });
const dark = new THREE.MeshStandardMaterial({ color: 0x33363b, roughness: 0.6 });

const pivot = new THREE.Group();      // dünya konumu = ağırlık merkezi, +y = burun yönü
const rollGroup = new THREE.Group();  // kendi ekseni etrafında dönüş
const model = new THREE.Group();      // burundan kuyruğa, y = -s
pivot.add(rollGroup);
rollGroup.add(model);
scene.add(pivot);

const finHinges = [];
{
  // burun konisi
  const noseLen = 0.18;
  const pts = [];
  for (let i = 0; i <= 20; i++) {
    const x = i / 20;
    pts.push(new THREE.Vector2(R * Math.sqrt(1 - (1 - x) * (1 - x)), -x * noseLen));
  }
  model.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 32), white));

  // gövde
  const bodyLen = 0.62;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, bodyLen, 32, 1, true), white);
  body.position.y = -(noseLen + bodyLen / 2);
  model.add(body);

  // kanatçıklar (her biri kendi eksenine menteşeli)
  const shape = new THREE.Shape();
  shape.moveTo(R * 0.9, -0.58);
  shape.lineTo(R * 0.9, -0.8);
  shape.lineTo(R + 0.07, -0.83);
  shape.lineTo(R + 0.07, -0.72);
  shape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelEnabled: false });
  finGeo.translate(0, 0.72, -0.002);
  for (let i = 0; i < 4; i++) {
    const holder = new THREE.Group();
    holder.rotation.y = (i * Math.PI) / 2;
    const hinge = new THREE.Group();
    hinge.position.y = -0.72;
    hinge.add(new THREE.Mesh(finGeo, white));
    holder.add(hinge);
    model.add(holder);
    finHinges.push(hinge);
  }

  // meme
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, NOZ, 16), dark);
  nozzle.position.y = -(L + NOZ / 2);
  model.add(nozzle);
}

// alev
const flame = new THREE.Group();
const flameOuter = new THREE.Mesh(
  new THREE.ConeGeometry(0.03, 0.35, 16),
  new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.85, fog: false })
);
const flameInner = new THREE.Mesh(
  new THREE.ConeGeometry(0.017, 0.22, 16),
  new THREE.MeshBasicMaterial({ color: 0xffe27a, fog: false })
);
flameOuter.rotation.x = Math.PI;
flameInner.rotation.x = Math.PI;
flameOuter.position.y = -0.175;
flameInner.position.y = -0.11;
flame.add(flameOuter, flameInner);
flame.position.y = -(L + NOZ);
flame.visible = false;
model.add(flame);

// ağırlık merkezi işareti
const cgRing = new THREE.Mesh(
  new THREE.TorusGeometry(R * 1.03, 0.003, 8, 32),
  new THREE.MeshBasicMaterial({ color: 0x2b2f36 })
);
cgRing.rotation.x = Math.PI / 2;
pivot.add(cgRing);

// ---------------------------------------------------------------- durum
const params = { thrust: 50, mass: 0.3, cg: 0.5 * L };
// konum, hız, eksen (burun yönü, birim vektör), açısal hız
const S = { px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 1, az: 0, wx: 0, wy: 0, wz: 0 };
let state = 'pad';        // 'pad' | 'flying' | 'landed' | 'done'
let t = 0;
let y0 = 0;
let onRod = false;
let rodS = 0, rodU = 0;
let rodX0 = 0, rodY0 = 0, rodZ0 = 0;
let a0x = 0, a0y = 1, a0z = 0;
let windX = 0, windZ = 0;
let rollAngle = 0;
let resultText = '';
let dirX = 0, dirY = 1, dirZ = 0; // istenen burun yönü: joystick bunu döndürür, bırakınca sabit kalır
let planeMode = false;
let rocketView = false;
let tankMode = false;
let levelReq = false;                        // "kamerayı düzelt" istendi
const camUp = new THREE.Vector3(0, 0, -1);   // roket bakışında ekranın yukarısı
let ptime = 0;                    // uçağın zamanı
let minDist = Infinity;           // uçağa en yakın geçiş
let camDistSaved = null;
let camYaw = 0.21;
let camPitch = 0.1;
let camDist = 2.8;
let inX = 0, inY = 0;             // joystick: x = ekranda sağ, y = ekranda yukarı
const stick = $('stick');
const knob = $('knob');

const padY = () => L - params.cg + NOZ + PADH;

function readUI() {
  params.thrust = +$('sT').value;
  params.mass = +$('sW').value / 1000;
  params.cg = (+$('sC').value / 100) * L;
  $('vT').textContent = $('sT').value + ' N';
  $('vW').textContent = $('sW').value + ' g';
  $('vC').textContent = '%' + $('sC').value;
  model.position.y = params.cg;
  if (state === 'pad') S.py = padY();
}
['sT', 'sW', 'sC'].forEach((id) => $(id).addEventListener('input', readUI));

function farCam(d) {
  if (camDistSaved === null) camDistSaved = camDist;
  camDist = Math.max(camDist, d);
}

function reset() {
  state = 'pad';
  t = 0;
  onRod = false;
  resultText = '';
  Object.assign(S, { px: 0, py: padY(), pz: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 1, az: 0, wx: 0, wy: 0, wz: 0 });
  pivot.visible = true;
  boom.visible = false;
  boomT = -1;
  clearFx();
  minDist = Infinity;
  if (camDistSaved !== null) {
    camDist = camDistSaved;
    camDistSaved = null;
  }
  dirX = 0; dirY = 1; dirZ = 0;
  centerStick();
  targetGroup.visible = !planeMode && !tankMode;
  plane.visible = planeMode;
  tank.visible = tankMode;
  clearShells();
  camUp.set(0, 0, -1);
  levelReq = false;
  if (tankMode) {
    newTank();
  } else if (planeMode) {
    newPlane();
    for (const m of trees) m.visible = true;
  } else {
    newTarget();
  }
}

function launch() {
  state = 'flying';
  t = 0;
  onRod = true;
  rodX0 = S.px; rodY0 = S.py; rodZ0 = S.pz;
  y0 = S.py;
  const x = (Math.random() - 0.5) * 0.03;
  const z = (Math.random() - 0.5) * 0.03;
  const n = Math.hypot(x, 1, z);
  a0x = x / n; a0y = 1 / n; a0z = z / n;
  S.ax = a0x; S.ay = a0y; S.az = a0z;
  rodS = 0; rodU = 0;
  windX = (Math.random() - 0.5) * 3;
  windZ = (Math.random() - 0.5) * 3;
}

// yere çarpma
function land() {
  const spd = Math.hypot(S.vx, S.vy, S.vz);
  let hit = false;
  if (tankMode) {
    resultText = `Tank ıskalandı\nTanka ${Math.round(Math.hypot(S.px - TK.x, S.pz - TK.z))} m`;
  } else if (planeMode) {
    resultText = `Uçak ıskalandı\nEn yakın geçiş: ${Math.round(minDist)} m`;
  } else {
    const d = Math.hypot(S.px - tx, S.pz - tz);
    hit = d <= HIT_R;
    resultText = hit
      ? `Hedef vuruldu! (${d.toFixed(1)} m)`
      : `Iskaladın: hedefe ${Math.round(d)} m`;
  }
  S.vx = S.vy = S.vz = 0;
  S.wx = S.wy = S.wz = 0;
  if (spd > 10) {
    state = 'done';
    S.py = Math.max(S.py, 0.5);
    pivot.visible = false;
    explode(S.px, 1.5, S.pz, hit ? 2.6 : 1.8, false);
    playExplosion(hit ? 1 : 0.75);
    farCam(70);
  } else {
    state = 'landed';
  }
}

// ---------------------------------------------------------------- tank (tank modu)
const tank = new THREE.Group();
const turret = new THREE.Group();
const gun = new THREE.Group();
const tankMats = {
  body: new THREE.MeshStandardMaterial({ color: 0x8a7a45, roughness: 0.8, flatShading: true }),
  dark: new THREE.MeshStandardMaterial({ color: 0x2c2d29, roughness: 0.9, flatShading: true }),
  gun: new THREE.MeshStandardMaterial({ color: 0x5d5534, roughness: 0.7 })
};
const tankColors = Object.values(tankMats).map((m) => m.color.getHex());
{
  const box = (w, h, d, mat, x, y, z, parent = tank) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  // +x = tankın önü
  for (const sg of [-1, 1]) {
    box(7, 1, 0.8, tankMats.dark, 0, 0.5, sg * 1.45);
    for (let i = 0; i < 6; i++) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.9, 12), tankMats.gun);
      w.rotation.x = Math.PI / 2;
      w.position.set(-2.75 + i * 1.1, 0.48, sg * 1.45);
      tank.add(w);
    }
  }
  box(6.6, 0.8, 3.4, tankMats.body, 0, 1.4, 0);
  turret.position.set(-0.3, 1.8, 0);
  box(3, 0.9, 2.4, tankMats.body, 0, 0.45, 0, turret);
  box(0.8, 0.25, 0.8, tankMats.dark, -0.5, 1.02, 0.5, turret);
  gun.position.set(1.4, 0.45, 0);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 4, 12), tankMats.gun);
  barrel.rotation.z = -Math.PI / 2;
  barrel.position.x = 2;
  gun.add(barrel);
  turret.add(gun);
  tank.add(turret);
}
gun.rotation.order = 'YXZ';
tank.scale.setScalar(TANK_SCALE);
tank.visible = false;
scene.add(tank);

const TK = { x: 0, z: 0, hx: 0, hz: 0, head: 0, v: 10, wx: 0, wz: 0, cool: 0, dead: false };
const shells = [];
const shellTex = radialTex([
  [0, 'rgba(255,255,230,1)'], [0.3, 'rgba(255,190,60,1)'], [1, 'rgba(255,60,0,0)']
]);

function newWaypoint() {
  const a = Math.random() * Math.PI * 2;
  const r = 30 + Math.random() * 90;
  TK.wx = TK.hx + Math.cos(a) * r;
  TK.wz = TK.hz + Math.sin(a) * r;
}

function clearShells() {
  for (const s of shells) {
    scene.remove(s.sp);
    s.sp.material.dispose();
  }
  shells.length = 0;
}

function newTank() {
  const ang = Math.random() * Math.PI * 2;
  const dist = 350 + Math.random() * 400;
  TK.x = TK.hx = Math.sin(ang) * dist;
  TK.z = TK.hz = -Math.cos(ang) * dist;
  TK.head = Math.random() * Math.PI * 2;
  TK.v = 9 + Math.random() * 6;
  TK.cool = 1;
  TK.dead = false;
  Object.values(tankMats).forEach((m, i) => m.color.setHex(tankColors[i]));
  turret.rotation.y = 0;
  gun.rotation.z = 0;
  newWaypoint();
  placeTank();
  for (const m of trees) m.visible = Math.hypot(m.position.x - TK.hx, m.position.z - TK.hz) > 135;
}

function placeTank() {
  tank.position.set(TK.x, 0, TK.z);
  tank.rotation.y = -TK.head;
}

function moveTank(dt) {
  if (TK.dead) return;
  const dx = TK.wx - TK.x, dz = TK.wz - TK.z;
  if (Math.hypot(dx, dz) < 12) newWaypoint();
  let d = Math.atan2(dz, dx) - TK.head;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  TK.head += clamp(d, -0.8 * dt, 0.8 * dt);
  TK.x += Math.cos(TK.head) * TK.v * dt;
  TK.z += Math.sin(TK.head) * TK.v * dt;
  placeTank();
}

// füzenin yöneleceği nokta: roketin şimdiki hızıyla varacağı yer
function leadDir(x, y, z, v) {
  const time = Math.min(Math.hypot(S.px - x, S.py - y, S.pz - z) / v, 1.5);
  const dx = S.px + S.vx * time - x;
  const dy = Math.max(1, S.py + S.vy * time) - y;
  const dz = S.pz + S.vz * time - z;
  const n = Math.hypot(dx, dy, dz) || 1;
  return { x: dx / n, y: dy / n, z: dz / n };
}

const misSpeed = () => clamp(Math.hypot(S.vx, S.vy, S.vz) + 110, MIS_VMIN, MIS_VMAX);

function tankShoot(dt) {
  if (TK.dead) return;
  const ox = TK.x, oy = 2.25 * TANK_SCALE, oz = TK.z;
  if (state !== 'flying' || onRod) return;
  const d = leadDir(ox, oy, oz, misSpeed());
  // kule ve namlu rokete döner
  turret.rotation.y = -Math.atan2(d.z, d.x) + TK.head;
  gun.rotation.z = clamp(Math.asin(d.y), -0.1, 1.45);

  if (shells.length) return; // aynı anda tek füze
  TK.cool -= dt;
  const range = Math.hypot(S.px - ox, S.py - oy, S.pz - oz);
  // çok yakına gelen rokete atamaz: son dalışta şansın olur
  if (TK.cool > 0 || S.py < 12 || range < 120 || range > 1500) return;
  TK.cool = FIRE_GAP;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: shellTex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending
  }));
  const muzzle = 5 * TANK_SCALE;
  const m = {
    sp, age: 0, puff: 0, lock: true, v: 180,
    x: ox + d.x * muzzle, y: oy + d.y * muzzle, z: oz + d.z * muzzle,
    dx: d.x, dy: d.y, dz: d.z
  };
  sp.position.set(m.x, m.y, m.z);
  sp.scale.setScalar(5);
  scene.add(sp);
  shells.push(m);
  addFx(fireTex, THREE.AdditiveBlending, m.x, m.y, m.z, 0, 0, 0, 0.18, 5, 9, 1);
}

// füzeyi güdümle ve ilerlet; rokete yeterince yaklaşırsa true
function moveShells(dt) {
  for (let i = shells.length - 1; i >= 0; i--) {
    const m = shells[i];
    m.age += dt;
    m.v += clamp(misSpeed() - m.v, -200 * dt, 250 * dt);
    const rx = m.x - S.px, ry = m.y - S.py, rz = m.z - S.pz;
    const dist = Math.hypot(rx, ry, rz);
    if (m.lock && state === 'flying') {
      // roketi geride bıraktıysa (ıskaladıysa) kilidi kaybeder, geri dönemez
      const ahead = -(rx * m.dx + ry * m.dy + rz * m.dz) / (dist || 1);
      if (ahead < 0.2 && m.age > 0.6 && dist < 200) { m.lock = false; m.age = Math.max(m.age, MIS_LIFE - 1); }
      else {
        const d = leadDir(m.x, m.y, m.z, m.v);
        const cos = clamp(m.dx * d.x + m.dy * d.y + m.dz * d.z, -1, 1);
        const ang = Math.acos(cos);
        if (ang > 1e-4) {
          const k = Math.min(1, (MIS_TURN * dt) / ang);
          m.dx += (d.x - m.dx) * k; m.dy += (d.y - m.dy) * k; m.dz += (d.z - m.dz) * k;
          const n = Math.hypot(m.dx, m.dy, m.dz);
          m.dx /= n; m.dy /= n; m.dz /= n;
        }
      }
    }
    // bu adımdaki göreli hareket boyunca en yakın mesafe
    const ux = (m.dx * m.v - S.vx) * dt, uy = (m.dy * m.v - S.vy) * dt, uz = (m.dz * m.v - S.vz) * dt;
    const uu = ux * ux + uy * uy + uz * uz;
    const k = uu > 0 ? clamp(-(rx * ux + ry * uy + rz * uz) / uu, 0, 1) : 0;
    m.x += m.dx * m.v * dt; m.y += m.dy * m.v * dt; m.z += m.dz * m.v * dt;
    m.sp.position.set(m.x, m.y, m.z);
    if (state === 'flying' && Math.hypot(rx + ux * k, ry + uy * k, rz + uz * k) <= MIS_R) return true;
    // duman izi
    m.puff -= dt;
    if (m.puff <= 0) {
      m.puff = 0.03;
      addFx(smokeTex, THREE.NormalBlending, m.x, m.y, m.z, 0, 0, 0, 0.9, 2, 7, 0.6);
    }
    if (m.age > MIS_LIFE || m.y < 0) {
      addFx(fireTex, THREE.AdditiveBlending, m.x, Math.max(m.y, 1), m.z, 0, 0, 0, 0.35, 4, 14, 1);
      scene.remove(m.sp);
      m.sp.material.dispose();
      shells.splice(i, 1);
    }
  }
  return false;
}

// yaklaşan füze uyarısı: yazı, yön işareti ve bip sesi
let beepT = 0;
function updateWarning(dt) {
  const warn = $('warn'), mark = $('mmark');
  let near = null, nd = Infinity;
  if (state === 'flying') {
    for (const m of shells) {
      const d = Math.hypot(m.x - S.px, m.y - S.py, m.z - S.pz);
      if (m.lock && d < WARN_DIST && d < nd) { near = m; nd = d; }
    }
  }
  if (!near) {
    warn.style.display = mark.style.display = 'none';
    beepT = 0;
    return;
  }
  warn.style.display = 'block';
  $('warnD').textContent = Math.round(nd) + ' m';
  const [x, y] = toScreen(_v.set(near.x, near.y, near.z).sub(camera.position));
  mark.style.display = 'block';
  mark.style.transform = `translate(${x}px, ${y}px)`;
  beepT -= dt;
  if (beepT <= 0) {
    beepT = 0.1 + (0.35 * nd) / WARN_DIST; // yaklaştıkça sıklaşır
    beep();
  }
}

function shotDown() {
  state = 'done';
  S.vx = S.vy = S.vz = 0;
  S.wx = S.wy = S.wz = 0;
  resultText = 'Tankın füzesi seni vurdu!';
  clearShells();
  pivot.visible = false;
  explode(S.px, S.py, S.pz, 2, true);
  playExplosion(1);
  farCam(70);
}

// roket burnu bu adımda tankın içinden geçti mi? (tankın kendi eksenlerinde kutu testi)
function sweepTank(x0, y0_, z0, x1, y1, z1) {
  const c = Math.cos(TK.head), s = Math.sin(TK.head);
  const loc = (x, y, z) => {
    const dx = x - TK.x, dz = z - TK.z;
    return [dx * c + dz * s, y, -dx * s + dz * c];
  };
  const a = loc(x0, y0_, z0), b = loc(x1, y1, z1);
  const k = TANK_SCALE;
  const lo = [-3.7 * k, -1, -2.1 * k], hi = [3.7 * k, 3 * k, 2.1 * k];
  let tIn = 0, tOut = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i];
    if (Math.abs(d) < 1e-9) {
      if (a[i] < lo[i] || a[i] > hi[i]) return null;
      continue;
    }
    let u = (lo[i] - a[i]) / d, v = (hi[i] - a[i]) / d;
    if (u > v) [u, v] = [v, u];
    tIn = Math.max(tIn, u);
    tOut = Math.min(tOut, v);
    if (tIn > tOut) return null;
  }
  return { x: x0 + (x1 - x0) * tIn, y: y0_ + (y1 - y0_) * tIn, z: z0 + (z1 - z0) * tIn };
}

function hitTank(p) {
  const spd = Math.hypot(S.vx, S.vy, S.vz);
  const kill = spd >= TANK_KILL;
  state = 'done';
  S.px = p.x; S.py = p.y; S.pz = p.z;
  S.vx = S.vy = S.vz = 0;
  S.wx = S.wy = S.wz = 0;
  clearShells();
  pivot.visible = false;
  if (kill) {
    TK.dead = true;
    Object.values(tankMats).forEach((m) => m.color.multiplyScalar(0.12));
    turret.rotation.y += 0.7;
    gun.rotation.z = -0.1;
    resultText = `Tank patlatıldı! (${Math.round(spd)} m/s)`;
    explode(TK.x, 1.6 * TANK_SCALE, TK.z, 7, true);
    playExplosion(1);
    farCam(150);
  } else {
    resultText = `Zırh delinmedi! Hızın ${Math.round(spd)} m/s\nEn az ${TANK_KILL} m/s gerekiyor`;
    explode(p.x, p.y, p.z, 0.5, false);
    playExplosion(0.5);
    farCam(60);
  }
}

// ---------------------------------------------------------------- uçak yörüngesi
const pl = { cx: 0, cz: 0, alt: 200, r: 350, v: 60, dir: 1, phi0: 0, ph: 0, amp: 25 };
const PL = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

function planeAt(time) {
  const w = pl.v / pl.r;
  const phi = pl.phi0 + pl.dir * w * time;
  const a = 0.35 * time + pl.ph;
  PL.x = pl.cx + pl.r * Math.cos(phi);
  PL.z = pl.cz + pl.r * Math.sin(phi);
  PL.y = pl.alt + pl.amp * Math.sin(a);
  PL.vx = -pl.r * w * pl.dir * Math.sin(phi);
  PL.vz = pl.r * w * pl.dir * Math.cos(phi);
  PL.vy = pl.amp * 0.35 * Math.cos(a);
}

function newPlane() {
  const ang = Math.random() * Math.PI * 2;
  const dist = 300 + Math.random() * 400;
  pl.cx = Math.sin(ang) * dist;
  pl.cz = -Math.cos(ang) * dist;
  pl.r = 250 + Math.random() * 200;
  pl.v = 55 + Math.random() * 25;
  pl.alt = 150 + Math.random() * 200;
  pl.dir = Math.random() < 0.5 ? -1 : 1;
  pl.phi0 = Math.random() * Math.PI * 2;
  pl.ph = Math.random() * Math.PI * 2;
  ptime = 0;
}

function hitPlane(x, y, z) {
  state = 'done';
  S.px = x; S.py = y; S.pz = z;
  S.vx = S.vy = S.vz = 0;
  S.wx = S.wy = S.wz = 0;
  resultText = 'Uçak vuruldu!';
  plane.visible = false;
  pivot.visible = false;
  explode(x, y, z, 3.2, true);
  playExplosion(1);
  farCam(110);
}

// ---------------------------------------------------------------- fizik
function step(dt) {
  t += dt;
  ptime += dt;
  const m = params.mass;
  const T = params.thrust; // yakıt bitmez

  // fırlatma çubuğu üzerinde
  if (onRod) {
    const acc = T / m - G * a0y;
    if (rodS <= 0 && acc <= 0) {
      rodU = 0;
      return;
    }
    rodU += acc * dt;
    rodS += rodU * dt;
    if (rodS < 0) {
      rodS = 0;
      rodU = Math.max(rodU, 0);
    }
    S.px = rodX0 + a0x * rodS;
    S.py = rodY0 + a0y * rodS;
    S.pz = rodZ0 + a0z * rodS;
    S.vx = a0x * rodU; S.vy = a0y * rodU; S.vz = a0z * rodU;
    if (rodS >= ROD) {
      onRod = false;
      // küçük rahatsızlık
      const wx = Math.random() - 0.5, wy = Math.random() - 0.5, wz = Math.random() - 0.5;
      const dp = wx * a0x + wy * a0y + wz * a0z;
      S.wx = (wx - dp * a0x) * 0.8;
      S.wy = (wy - dp * a0y) * 0.8;
      S.wz = (wz - dp * a0z) * 0.8;
    }
    return;
  }

  // serbest uçuş
  let { px, py, pz, vx, vy, vz, ax, ay, az, wx, wy, wz } = S;
  const windVx = windX + 1.0 * Math.sin(t * 0.9);
  const windVz = windZ + 1.0 * Math.cos(t * 0.7);
  const rx = vx - windVx, ry = vy, rz = vz - windVz;
  const s = Math.hypot(rx, ry, rz);
  const I = (m * L * L) / 12;
  const q = s > 0.3 ? 0.5 * RHO * s * s : 0;

  let Fx = T * ax, Fy = T * ay - m * G, Fz = T * az;
  let tqx = 0, tqy = 0, tqz = 0;
  let arx = 0, ary = 0, arz = 0; // aerodinamik toparlama momenti
  let cdamp = 0.002;             // aerodinamik sönümleme katsayısı

  if (s > 0.3) {
    const rd = rx * ax + ry * ay + rz * az;
    const lx = rx - rd * ax, ly = ry - rd * ay, lz = rz - rd * az; // eksene dik akış
    const kN = (q * AREF * CNA) / s;
    const Nx = -kN * lx, Ny = -kN * ly, Nz = -kN * lz;              // normal kuvvet
    const sin2 = (lx * lx + ly * ly + lz * lz) / (s * s);
    const D = q * (CD0 * AREF + ASIDE * sin2);
    Fx += Nx - (D * rx) / s;
    Fy += Ny - (D * ry) / s;
    Fz += Nz - (D * rz) / s;

    // basınç merkezindeki kuvvetin ağırlık merkezine göre momenti
    const d = XCP - params.cg; // >0: kararlı
    arx = -d * (ay * Nz - az * Ny);
    ary = -d * (az * Nx - ax * Nz);
    arz = -d * (ax * Ny - ay * Nx);
    tqx = arx; tqy = ary; tqz = arz;

    // aerodinamik sönümleme
    const K = d * q * AREF * CNA;
    cdamp = (K > 0 ? 2 * 0.25 * Math.sqrt(K * I) : 0) + 0.002;
    tqx -= cdamp * wx; tqy -= cdamp * wy; tqz -= cdamp * wz;
  } else {
    tqx -= 0.002 * wx; tqy -= 0.002 * wy; tqz -= 0.002 * wz;
  }

  // yön otopilotu: burnu istenen yöne (dirX, dirY, dirZ) çevirir.
  // Düşük hızda itki yönlendirme, yüksek hızda kanatçıklar iş görür.
  {
    const LG = L - params.cg + NOZ;
    const cx = ay * dirZ - az * dirY;
    const cy = az * dirX - ax * dirZ;
    const cz = ax * dirY - ay * dirX;
    const sinE = Math.hypot(cx, cy, cz);
    const cosE = ax * dirX + ay * dirY + az * dirZ;
    let ex = 0, ey = 0, ez = 0;
    if (sinE > 1e-5) {
      const k = Math.atan2(sinE, cosE) / sinE;
      ex = cx * k; ey = cy * k; ez = cz * k;
    } else if (cosE < 0) {
      // tam ters yön: dik herhangi bir eksenden dön
      let nx = 0, ny = az, nz = -ay;
      let nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-3) { nx = ay; ny = -ax; nz = 0; nl = Math.hypot(nx, ny, nz); }
      ex = (nx / nl) * Math.PI; ey = (ny / nl) * Math.PI; ez = (nz / nl) * Math.PI;
    }
    // aerodinamik yelkovan momentini dengele, sonra istenen yöne çevir
    // (hızlı uçuşta aerodinamik sönümleme de dengelenir: burun yavaşlamasın)
    let cmx = I * (KP * ex - KD * wx) - arx + cdamp * wx;
    let cmy = I * (KP * ey - KD * wy) - ary + cdamp * wy;
    let cmz = I * (KP * ez - KD * wz) - arz + cdamp * wz;
    const cap = T * LG * Math.sin(DELTA) + q * AREF * CNA * CTRL_FIN;
    const cm = Math.hypot(cmx, cmy, cmz);
    if (cm > cap) {
      const k = cap / cm;
      cmx *= k; cmy *= k; cmz *= k;
    }
    tqx += cmx; tqy += cmy; tqz += cmz;
  }

  // açısal hız ve eksen
  wx += (tqx / I) * dt;
  wy += (tqy / I) * dt;
  wz += (tqz / I) * dt;
  const wd = wx * ax + wy * ay + wz * az;
  wx -= wd * ax; wy -= wd * ay; wz -= wd * az;
  const wm = Math.hypot(wx, wy, wz);
  if (wm > 80) { const k = 80 / wm; wx *= k; wy *= k; wz *= k; }

  ax += (wy * az - wz * ay) * dt;
  ay += (wz * ax - wx * az) * dt;
  az += (wx * ay - wy * ax) * dt;
  const an = Math.hypot(ax, ay, az);
  ax /= an; ay /= an; az /= an;

  // konum ve hız
  vx += (Fx / m) * dt;
  vy += (Fy / m) * dt;
  vz += (Fz / m) * dt;
  px += vx * dt;
  py += vy * dt;
  pz += vz * dt;

  // burnun adım öncesi konumu (tank çarpışması için)
  const nx0 = S.px + params.cg * S.ax, ny0 = S.py + params.cg * S.ay, nz0 = S.pz + params.cg * S.az;
  Object.assign(S, { px, py, pz, vx, vy, vz, ax, ay, az, wx, wy, wz });

  if (tankMode) {
    moveTank(dt);
    const p = sweepTank(nx0, ny0, nz0, px + params.cg * ax, py + params.cg * ay, pz + params.cg * az);
    if (p) {
      hitTank(p);
      return;
    }
    tankShoot(dt);
    if (moveShells(dt)) {
      shotDown();
      return;
    }
  }

  if (planeMode) {
    planeAt(ptime);
    const dd = Math.hypot(px - PL.x, py - PL.y, pz - PL.z);
    if (dd < minDist) minDist = dd;
    if (dd <= PLANE_HIT_R) {
      hitPlane(px, py, pz);
      return;
    }
  }

  const yTail = py - (L - params.cg + NOZ) * ay;
  const yNose = py + params.cg * ay;
  if (Math.min(yTail, yNose) <= 0) land();
}

// ---------------------------------------------------------------- ses
let audio = null;

function beep() {
  if (!audio) return;
  const { ctx, master } = audio;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'square';
  o.frequency.value = 1400;
  g.gain.value = 0.18;
  o.connect(g).connect(master);
  o.start();
  o.stop(ctx.currentTime + 0.07);
}

function noiseBuffer(ctx, sec, brown) {
  const len = Math.floor(ctx.sampleRate * sec);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last;
    } else {
      d[i] = w;
    }
    peak = Math.max(peak, Math.abs(d[i]));
  }
  const k = 0.9 / (peak || 1); // normalle: sessiz kalmasın
  for (let i = 0; i < len; i++) d[i] *= k;
  return buf;
}

function initAudio() {
  if (audio) {
    if (audio.ctx.state !== 'running') audio.ctx.resume().catch(() => {});
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  let ctx;
  try {
    ctx = new AC();
  } catch (e) {
    return;
  }
  const src = (buf) => {
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    return s;
  };
  const roar = src(noiseBuffer(ctx, 2, true));
  const hiss = src(noiseBuffer(ctx, 2, false));
  const roarLP = ctx.createBiquadFilter();
  roarLP.type = 'lowpass';
  roarLP.frequency.value = 400;
  const hissBP = ctx.createBiquadFilter();
  hissBP.type = 'bandpass';
  hissBP.frequency.value = 2500;
  hissBP.Q.value = 0.6;
  const roarG = ctx.createGain();
  const hissG = ctx.createGain();
  const oscG = ctx.createGain();
  roarG.gain.value = hissG.gain.value = oscG.gain.value = 0;
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.value = 40;

  const master = ctx.createGain();
  master.gain.value = 1;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.ratio.value = 6;
  roar.connect(roarLP).connect(roarG).connect(master);
  hiss.connect(hissBP).connect(hissG).connect(master);
  osc.connect(oscG).connect(master);
  master.connect(comp).connect(ctx.destination);
  roar.start();
  hiss.start();
  osc.start();

  audio = { ctx, master, roarLP, roarG, hissBP, hissG, osc, oscG, boomSample: null };
  ctx.resume().catch(() => {});

  // patlama kaydını çöz
  try {
    const bin = atob(BOOM_B64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    ctx.decodeAudioData(u8.buffer).then((b) => { if (audio) audio.boomSample = b; }).catch(() => {});
  } catch (e) { /* ses olmadan devam */ }
}

// active: motor çalışıyor mu, v: itki oranı 0..1 (sürgüye göre)
function updateAudio(active, v) {
  if (!audio) return;
  const now = audio.ctx.currentTime;
  const k = 0.06;
  const vol = active ? 0.35 + 0.65 * v : 0;
  audio.roarG.gain.setTargetAtTime(vol * 1.0, now, k);
  audio.roarLP.frequency.setTargetAtTime(300 + v * 2400, now, k);
  audio.hissG.gain.setTargetAtTime(active ? vol * (0.1 + 0.5 * v) : 0, now, k);
  audio.hissBP.frequency.setTargetAtTime(1500 + v * 3000, now, k);
  audio.oscG.gain.setTargetAtTime(vol * 0.3, now, k);
  audio.osc.frequency.setTargetAtTime(38 + v * 60, now, k);
}

function playExplosion(vol = 1) {
  if (!audio || !audio.boomSample) return;
  const { ctx, master, boomSample } = audio;
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  const src = ctx.createBufferSource();
  src.buffer = boomSample;
  src.playbackRate.value = vol >= 1 ? 0.9 : 1.0; // büyük patlama daha derin ve uzun
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(g).connect(master);
  src.start();
}

// ilk dokunuşta sesi aç (Android/tarayıcı kuralı)
['pointerdown', 'touchstart', 'click'].forEach((ev) =>
  document.addEventListener(ev, initAudio, { passive: true, capture: true })
);
document.addEventListener('visibilitychange', () => {
  if (!audio) return;
  if (document.hidden) audio.ctx.suspend().catch(() => {});
  else audio.ctx.resume().catch(() => {});
});

// ---------------------------------------------------------------- yön kumandası
// Joystick burnu ekranda baktığın yöne döndürür: yukarı = burun yukarı, sağ = burun sağa.
// Bırakınca ortaya döner, roket o anki yönünü korur.
let stickId = null;
function centerStick() {
  inX = inY = 0;
  knob.style.transform = 'translate(0px, 0px)';
}
function setStick(e) {
  const r = stick.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const maxR = r.width / 2 - knob.offsetWidth / 2;
  let dx = e.clientX - cx;
  let dy = e.clientY - cy;
  const len = Math.hypot(dx, dy);
  if (len > maxR) {
    dx *= maxR / len;
    dy *= maxR / len;
  }
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  inX = dx / maxR;
  inY = -dy / maxR;
}
stick.addEventListener('pointerdown', (e) => {
  stickId = e.pointerId;
  stick.setPointerCapture(e.pointerId);
  setStick(e);
});
stick.addEventListener('pointermove', (e) => {
  if (e.pointerId === stickId) setStick(e);
});
const releaseStick = (e) => {
  if (e.pointerId !== stickId) return;
  stickId = null;
  centerStick();
};
stick.addEventListener('pointerup', releaseStick);
stick.addEventListener('pointercancel', releaseStick);

// ---------------------------------------------------------------- kamera: döndür + yakınlaştır
const pts = new Map();
let moved = 0;
let multi = false;
let lastPinch = 0;
const pinchDist = () => {
  const [a, b] = [...pts.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
};

function onTap() {
  initAudio();
  if (state === 'pad') launch();
  else reset(); // uçuşta veya sonrasında dokun: başa dön, yeni hedef
}

canvas.addEventListener('pointerdown', (e) => {
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  if (pts.size === 1) {
    moved = 0;
    multi = false;
  } else {
    multi = true;
    lastPinch = pinchDist();
  }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x;
  const dy = e.clientY - p.y;
  p.x = e.clientX;
  p.y = e.clientY;
  if (pts.size === 1) {
    moved += Math.abs(dx) + Math.abs(dy);
    camYaw -= dx * 0.008;
    camPitch = clamp(camPitch + dy * 0.008, -0.3, 1.5);
  } else {
    const d = pinchDist();
    if (lastPinch > 0 && d > 0) camDist = clamp((camDist * lastPinch) / d, 1, 150);
    lastPinch = d;
    moved += 100;
  }
});
function endPointer(e, cancelled) {
  if (!pts.has(e.pointerId)) return;
  const tap = !cancelled && pts.size === 1 && !multi && moved <= 10;
  pts.delete(e.pointerId);
  lastPinch = 0;
  if (tap) onTap();
}
canvas.addEventListener('pointerup', (e) => endPointer(e, false));
canvas.addEventListener('pointercancel', (e) => endPointer(e, true));
canvas.addEventListener(
  'wheel',
  (e) => {
    camDist = clamp(camDist * Math.exp(e.deltaY * 0.001), 1, 150);
    e.preventDefault();
  },
  { passive: false }
);

// ---------------------------------------------------------------- mini harita
const mm = $('map');
const mctx = mm.getContext('2d');
const MS = 224;
mm.width = mm.height = MS;

function drawArrow(x, y, ang, color) {
  mctx.save();
  mctx.translate(x, y);
  mctx.rotate(ang);
  mctx.fillStyle = color;
  mctx.beginPath();
  mctx.moveTo(10, 0);
  mctx.lineTo(-7, -6);
  mctx.lineTo(-7, 6);
  mctx.closePath();
  mctx.fill();
  mctx.restore();
}

function drawMap() {
  const c = MS / 2;
  mctx.clearRect(0, 0, MS, MS);
  const far = tankMode ? Math.hypot(TK.x, TK.z) : planeMode ? Math.hypot(pl.cx, pl.cz) + pl.r : Math.hypot(tx, tz);
  const range = Math.max(far * 1.3, Math.hypot(S.px, S.pz) * 1.15, 80);
  const k = (c - 14) / range;

  mctx.strokeStyle = 'rgba(255,255,255,0.18)';
  mctx.lineWidth = 1;
  for (const f of [0.5, 1]) {
    mctx.beginPath();
    mctx.arc(c, c, (c - 14) * f, 0, Math.PI * 2);
    mctx.stroke();
  }
  mctx.beginPath();
  mctx.moveTo(c, 6); mctx.lineTo(c, MS - 6);
  mctx.moveTo(6, c); mctx.lineTo(MS - 6, c);
  mctx.stroke();

  // rampa
  mctx.fillStyle = '#ffffff';
  mctx.fillRect(c - 4, c - 4, 8, 8);

  if (tankMode) {
    drawArrow(c + TK.x * k, c + TK.z * k, TK.head, TK.dead ? '#555a60' : '#ff4d3d');
    mctx.fillStyle = '#ffb347';
    for (const s of shells) mctx.fillRect(c + s.x * k - 2, c + s.z * k - 2, 4, 4);
  } else if (planeMode) {
    if (state !== 'done') {
      mctx.strokeStyle = 'rgba(255,77,61,0.4)';
      mctx.lineWidth = 1.5;
      mctx.setLineDash([4, 4]);
      mctx.beginPath();
      mctx.arc(c + pl.cx * k, c + pl.cz * k, pl.r * k, 0, Math.PI * 2);
      mctx.stroke();
      mctx.setLineDash([]);
      drawArrow(c + PL.x * k, c + PL.z * k, Math.atan2(PL.vz, PL.vx), '#ff4d3d');
    }
  } else {
    const mx = c + tx * k;
    const my = c + tz * k;
    mctx.strokeStyle = '#ff4d3d';
    mctx.lineWidth = 3;
    mctx.beginPath();
    mctx.arc(mx, my, Math.max(HIT_R * k, 7), 0, Math.PI * 2);
    mctx.stroke();
    mctx.fillStyle = '#ff4d3d';
    mctx.beginPath();
    mctx.arc(mx, my, 3, 0, Math.PI * 2);
    mctx.fill();
  }

  // roket
  if (state !== 'done') {
    if (Math.hypot(S.ax, S.az) > 0.08) {
      drawArrow(c + S.px * k, c + S.pz * k, Math.atan2(S.az, S.ax), '#ffe27a');
    } else {
      mctx.fillStyle = '#ffe27a';
      mctx.beginPath();
      mctx.arc(c + S.px * k, c + S.pz * k, 4, 0, Math.PI * 2);
      mctx.fill();
    }
  }
}

// ---------------------------------------------------------------- düğmeler
const btnView = $('btnView');
const btnPlane = $('btnPlane');
btnView.addEventListener('click', () => {
  rocketView = !rocketView;
  btnView.classList.toggle('on', rocketView);
});
const btnTank = $('btnTank');
function setMode(p, tk) {
  planeMode = p;
  tankMode = tk;
  btnPlane.classList.toggle('on', p);
  btnTank.classList.toggle('on', tk);
  reset();
}
btnPlane.addEventListener('click', () => setMode(!planeMode, false));
btnTank.addEventListener('click', () => setMode(false, !tankMode));
$('btnLevel').addEventListener('click', () => {
  levelReq = true;
  if (!rocketView) {
    // dışarıdan bakış: kamerayı roketin arkasına al
    if (Math.hypot(S.ax, S.az) > 0.1) camYaw = Math.atan2(-S.ax, -S.az);
    camPitch = 0.1;
  }
});

// ---------------------------------------------------------------- döngü
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _c = new THREE.Vector3();
const _v = new THREE.Vector3();
const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _f = new THREE.Vector3();
const _q = new THREE.Quaternion();
const camQ = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _z = new THREE.Vector3();

// roket bakışında ekranın "yukarısı": dönüşlerde kendiliğinden sıçramaz,
// düzelt düğmesine basılınca ufka göre düzelir (gökyüzü yukarı)
function updateCamUp(a, dt) {
  camUp.addScaledVector(a, -camUp.dot(a));
  if (camUp.lengthSq() < 1e-6) camUp.set(a.y, a.z, a.x).addScaledVector(a, -(a.x * a.y + a.y * a.z + a.z * a.x));
  camUp.normalize();
  if (!levelReq) return;
  _x.copy(UP).addScaledVector(a, -a.y);
  if (_x.length() < 0.15) return; // burun dimdik: ufuk yok, eğilince düzelecek
  _x.normalize();
  const ang = Math.atan2(_z.crossVectors(camUp, _x).dot(a), camUp.dot(_x));
  camUp.applyAxisAngle(a, ang * Math.min(1, dt * 10));
  if (Math.abs(ang) < 0.02) levelReq = false;
}

// dünyadaki yönü (kameraya göre) ekran piksellerine çevirir; ekran dışıysa kenara yapıştırır
function toScreen(v) {
  v.applyQuaternion(_q.copy(camera.quaternion).invert());
  let sx, sy;
  if (v.z < -0.05) {
    const th = Math.tan((curFov * Math.PI) / 360);
    sx = v.x / -v.z / th / camera.aspect;
    sy = v.y / -v.z / th;
  } else {
    const l = Math.hypot(v.x, v.y) || 1;
    sx = (v.x / l) * 10;
    sy = (v.y / l) * 10;
  }
  const mx = Math.max(Math.abs(sx), Math.abs(sy));
  if (mx > 0.92) {
    sx *= 0.92 / mx;
    sy *= 0.92 / mx;
  }
  return [(sx * 0.5 + 0.5) * window.innerWidth, (-sy * 0.5 + 0.5) * window.innerHeight];
}
let last = performance.now();
let acc = 0;
let lastHint = null;
let curFov = 45;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  const rv = rocketView && (state === 'pad' || state === 'flying');

  // joystick: istenen burun yönünü kameranın ekran eksenlerinde döndürür
  const sl = Math.hypot(inX, inY);
  if (sl > 0.08 && (state === 'pad' || state === 'flying')) {
    _r.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const e = Math.min(1, (sl - 0.08) / 0.92);
    const rate = RATE_MAX * (0.25 * e + 0.75 * e * e); // orta: ince ayar, uç: hızlı
    const cx = inX / sl, cy = inY / sl;
    let ux = cx * _r.x + cy * _u.x;
    let uy = cx * _r.y + cy * _u.y;
    let uz = cx * _r.z + cy * _u.z;
    const ud = ux * dirX + uy * dirY + uz * dirZ;
    ux -= ud * dirX; uy -= ud * dirY; uz -= ud * dirZ;
    // burun tam ekran ekseninde (örn. dikey aşağı) ise "yukarı" burnu döndüremez:
    // sadece o durumda küçük bir itme ile burun ekranın içine doğru savrulur
    const ul0 = Math.hypot(ux, uy, uz);
    if (ul0 < 0.15) {
      _f.set(0, 0, -1).applyQuaternion(camera.quaternion);
      const fd = _f.x * dirX + _f.y * dirY + _f.z * dirZ;
      const fx = _f.x - fd * dirX, fy = _f.y - fd * dirY, fz = _f.z - fd * dirZ;
      const fl = Math.hypot(fx, fy, fz);
      if (fl > 1e-4) {
        const w = ((1 - ul0 / 0.15) * 0.5) / fl;
        ux += fx * w; uy += fy * w; uz += fz * w;
      }
    }
    const ul = Math.hypot(ux, uy, uz);
    if (ul > 1) { ux /= ul; uy /= ul; uz /= ul; }
    const oX = dirX, oY = dirY, oZ = dirZ;
    const oldAng = Math.acos(clamp(oX * S.ax + oY * S.ay + oZ * S.az, -1, 1));
    dirX += ux * rate * dt;
    dirY += uy * rate * dt;
    dirZ += uz * rate * dt;
    const dn = Math.hypot(dirX, dirY, dirZ);
    dirX /= dn; dirY /= dn; dirZ /= dn;
    const newAng = Math.acos(clamp(dirX * S.ax + dirY * S.ay + dirZ * S.az, -1, 1));
    // roket yetişemiyorsa komut daha fazla öne kaçmasın
    if (state === 'flying' && !onRod && newAng > LEAD && newAng > oldAng) {
      dirX = oX; dirY = oY; dirZ = oZ;
    }
  }

  if (state === 'flying') {
    acc += dt;
    while (acc >= H) {
      step(H);
      acc -= H;
      if (state !== 'flying') {
        acc = 0;
        break;
      }
    }
    rollAngle += dt * 1.5;
  } else if (state === 'landed') {
    // yavaş temas: yan yatıp yere otur
    const k = 1 - Math.exp(-dt * 8);
    const hl = Math.hypot(S.ax, S.az);
    const hx = hl > 1e-3 ? S.ax / hl : 1;
    const hz = hl > 1e-3 ? S.az / hl : 0;
    S.ax += (hx - S.ax) * k;
    S.ay += (0 - S.ay) * k;
    S.az += (hz - S.az) * k;
    const n = Math.hypot(S.ax, S.ay, S.az);
    S.ax /= n; S.ay /= n; S.az /= n;
    S.py += (R - S.py) * k;
  }
  if (state !== 'flying') {
    ptime += dt;
    if (tankMode) {
      moveTank(dt);
      moveShells(dt);
    }
  }
  // zemin roketi takip eder (kareler kaymaz): yüksek hızda dünyanın kenarına varılmaz
  ground.position.set(Math.round(S.px / 20) * 20, 0, Math.round(S.pz / 20) * 20);

  // uçak
  if (planeMode) {
    planeAt(ptime);
    if (state !== 'done') {
      plane.position.set(PL.x, PL.y, PL.z);
      const sp = Math.hypot(PL.vx, PL.vz);
      plane.rotation.y = Math.atan2(-PL.vz, PL.vx);
      plane.rotation.x = pl.dir * Math.min(Math.atan((sp * sp) / (9.81 * pl.r)), 0.8);
    }
  }

  // patlama
  if (boomT >= 0) {
    boomT += dt;
    const u = boomT / 0.45;
    boom.scale.setScalar((1 + boomT * 40) * boomS);
    boom.material.opacity = Math.max(0, 1 - u);
    if (u >= 1) {
      boom.visible = false;
      boomT = -1;
    }
  }
  updateFx(dt);

  // roket
  _a.set(S.ax, S.ay, S.az);
  pivot.position.set(S.px, S.py, S.pz);
  pivot.quaternion.setFromUnitVectors(UP, _a);
  rollGroup.rotation.y = rollAngle;

  // kanatçık açıları: hata yönüne göre
  _c.set(S.ay * dirZ - S.az * dirY, S.az * dirX - S.ax * dirZ, S.ax * dirY - S.ay * dirX);
  const sinE = _c.length();
  const angE = Math.atan2(sinE, S.ax * dirX + S.ay * dirY + S.az * dirZ);
  const mag = clamp(angE / 0.5, 0, 1);
  if (sinE > 1e-4) _c.multiplyScalar(mag / sinE);
  else _c.set(0, 0, 0);
  _c.applyQuaternion(_q.copy(pivot.quaternion).invert());
  _c.applyAxisAngle(UP, -rollAngle);
  for (let i = 0; i < 4; i++) {
    const phi = (i * Math.PI) / 2;
    const target = clamp(-(_c.x * Math.cos(phi) - _c.z * Math.sin(phi)) * 0.5, -0.5, 0.5);
    const h = finHinges[i];
    h.rotation.x += (target - h.rotation.x) * Math.min(1, dt * 15);
  }

  // alev
  const burning = state === 'flying';
  flame.visible = burning && !rv;
  if (burning) {
    const base = 0.4 + Math.min(params.thrust / 200, 2) * 1.1;
    flame.scale.set(1 + Math.random() * 0.15, base * (0.85 + Math.random() * 0.3), 1);
  }

  // motor sesi: itkiyle orantılı
  updateAudio(burning, clamp((params.thrust - 20) / 180, 0, 1));

  // kamera
  let fov = 45;
  updateCamUp(_a, dt);
  if (rv) {
    _z.copy(_a).negate();
    _x.crossVectors(camUp, _z);
    camera.quaternion.setFromRotationMatrix(_m.makeBasis(_x, camUp, _z));
    camera.position.set(S.px, S.py, S.pz).addScaledVector(_a, params.cg + 0.03);
    fov = 80;
  } else {
    const ty = S.py + 0.05;
    const cp = Math.cos(camPitch);
    camera.position.set(
      S.px + camDist * Math.sin(camYaw) * cp,
      Math.max(ty + camDist * Math.sin(camPitch), 0.25),
      S.pz + camDist * Math.cos(camYaw) * cp
    );
    camera.lookAt(S.px, ty, S.pz);
  }
  if (fov !== curFov) {
    curFov = fov;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  sky.position.copy(camera.position);

  // dışarıdan bakışta istenen yön işareti
  if (!rv && (state === 'pad' || state === 'flying')) {
    const dist = Math.max(1.2, camDist * 0.55);
    aim.position.set(S.px + dirX * dist, S.py + dirY * dist, S.pz + dirZ * dist);
    aim.scale.setScalar(Math.max(0.1, camDist * 0.07));
    aim.visible = true;
  } else {
    aim.visible = false;
  }

  // roket bakışında nişan ve komut işareti
  $('cross').style.display = rv ? 'block' : 'none';
  const cmd = $('cmd');
  const tmark = $('tmark');
  if (rv) {
    const [cx_, cy_] = toScreen(_v.set(dirX, dirY, dirZ));
    cmd.style.display = 'block';
    cmd.style.transform = `translate(${cx_}px, ${cy_}px) rotate(45deg)`;
    // hedefin yeri: kırmızı işaret
    if (tankMode) _v.set(TK.x, 2 * TANK_SCALE, TK.z);
    else if (planeMode) _v.set(PL.x, PL.y, PL.z);
    else _v.set(tx, 0, tz);
    _v.sub(camera.position);
    const d = _v.length();
    const [mx_, my_] = toScreen(_v);
    tmark.style.display = 'block';
    tmark.style.transform = `translate(${mx_}px, ${Math.min(my_, window.innerHeight - 36)}px)`;
    $('tmarkD').textContent = Math.round(d) + ' m';
  } else {
    cmd.style.display = 'none';
    tmark.style.display = 'none';
  }

  // gösterge
  const alt = state === 'pad' ? 0 : Math.max(0, S.py - y0);
  const spd = Math.hypot(S.vx, S.vy, S.vz);
  $('alt').textContent = Math.round(alt);
  $('spd').textContent = Math.round(spd);
  $('pitch').textContent = Math.round(Math.asin(clamp(S.ay, -1, 1)) * 57.2958);
  if (tankMode) {
    $('tgtLbl').textContent = 'Tank';
    $('tgt').textContent = Math.round(Math.hypot(S.px - TK.x, S.py, S.pz - TK.z));
    $('rowPA').style.display = 'none';
  } else if (planeMode) {
    $('tgtLbl').textContent = 'Uçak';
    $('tgt').textContent = Math.round(Math.hypot(S.px - PL.x, S.py - PL.y, S.pz - PL.z));
    $('rowPA').style.display = '';
    $('pAlt').textContent = Math.round(PL.y);
  } else {
    $('tgtLbl').textContent = 'Hedef';
    $('tgt').textContent = Math.round(Math.hypot(S.px - tx, S.pz - tz));
    $('rowPA').style.display = 'none';
  }
  updateWarning(dt);
  updateSky(alt);
  drawMap();

  const hint =
    state === 'pad'
      ? 'Fırlatmak için dokun'
      : state === 'landed' || state === 'done'
      ? resultText + '\nYeniden başlamak için dokun'
      : '';
  if (hint !== lastHint) {
    lastHint = hint;
    $('hint').textContent = hint;
  }

  renderer.render(scene, camera);
}

readUI();
reset();
requestAnimationFrame(frame);
