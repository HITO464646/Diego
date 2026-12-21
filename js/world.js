// Mundo abierto: ciudad explorable a pie o en auto, y el departamento (casa) con el PC/simulador.
import * as THREE from './vendor/three.module.js';
import { CarPhys, CAR_SPECS } from './carphys.js';
import { buildCar, buildCockpit, makeEnv, drawDash } from './carmodel.js';
import { Input } from './input.js';
import { S } from './career.js';
import { clamp, lerp, rng, smoothstep, wrapAngle } from './util.js';

const PITCH = 100, SLAB = 42, INNER = 37.5, NB = 3; // bloques -3..3
export const CITY = { PITCH, SLAB, NB };

function tex(w, h, draw, rep = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
function labelSprite(text, color = '#ffd400') {
  const t = tex(512, 128, (c, w, h) => { c.fillStyle = 'rgba(8,12,20,0.78)'; c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 26); c.fill(); c.strokeStyle = color; c.lineWidth = 6; c.stroke(); c.fillStyle = '#fff'; c.font = 'bold 56px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + 2); }, false);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(11, 2.75, 1); s.renderOrder = 10; return s;
}
function signTex(text, bg, fg = '#fff') {
  return tex(512, 128, (c, w, h) => { c.fillStyle = bg; c.fillRect(0, 0, w, h); c.fillStyle = fg; c.font = 'bold 64px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + 4); }, false);
}

// Controlador a pie
class Foot {
  constructor() { this.x = 0; this.z = 0; this.yaw = 0; this.pitch = 0; this.bob = 0; this.eye = 1.7; this.speed = 0; }
  update(dt, solid) {
    const [lx, ly] = Input.consumeLook();
    const k = 0.0042 * (S.settings.sens || 1);
    this.yaw += lx * k; this.pitch = clamp(this.pitch - ly * k, -1.2, 1.2);
    const mx = Input.moveX, my = Input.moveY, mag = Math.min(1, Math.hypot(mx, my));
    const sp = mag > 0.85 ? 5.6 : 3.2;
    const fx = Math.cos(this.yaw), fz = Math.sin(this.yaw), rx = -Math.sin(this.yaw), rz = Math.cos(this.yaw);
    const vx = (fx * my + rx * mx) * sp * Math.min(1, mag * 1.1), vz = (fz * my + rz * mx) * sp * Math.min(1, mag * 1.1);
    this.speed = Math.hypot(vx, vz);
    this.x += vx * dt; this.z += vz * dt;
    solid(this);
    this.bob += this.speed * dt * 2.2;
  }
  apply(cam) {
    const by = Math.sin(this.bob) * 0.035 * Math.min(1, this.speed / 3);
    cam.position.set(this.x, this.eye + by, this.z);
    cam.lookAt(this.x + Math.cos(this.yaw) * Math.cos(this.pitch), this.eye + by + Math.sin(this.pitch), this.z + Math.sin(this.yaw) * Math.cos(this.pitch));
  }
}

export class World {
  constructor(renderer) {
    this.r = renderer;
    this.camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 1800);
    this.foot = new Foot();
    this.locs = []; this.near = null; this.mode = 'foot'; this.where = 'city';
    this.wp = null; this.R = rng(1234);
    this._buildCity();
    this._buildHome();
    this.carPhys = new CarPhys(CAR_SPECS.hatch, { assists: { abs: true, tc: 2, auto: true, stab: 0, steerAssist: 0 }, fuel: 40 });
    this.car = buildCar({ type: 'hatch', color: '#e8d34a', accent: '#222' });
    buildCockpit(this.car); this.car.cockpit.visible = false;
    this.city.add(this.car.group);
    this.camMode = 'chase';
    this.parkCar();
  }

  // ---------------- Ciudad ----------------
  _buildCity() {
    const sc = this.city = new THREE.Scene();
    this.sky = new THREE.Color('#9cc7ee');
    sc.environment = makeEnv(); sc.environmentIntensity = 0.7; sc.background = this.sky.clone(); sc.fog = new THREE.Fog(0x9cc7ee, 90, 520);
    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x6a6a55, 1.0); sc.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d0, 2.0); this.sun.position.set(200, 400, 120); sc.add(this.sun);
    const R = this.R;
    // suelo y calles
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: 0x4a7a3c }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; sc.add(ground);
    const roadTex = tex(64, 64, (c, w, h) => { c.fillStyle = '#3a3c40'; c.fillRect(0, 0, w, h); for (let i = 0; i < 500; i++) { const v = 45 + Math.random() * 25; c.fillStyle = `rgb(${v},${v},${v + 3})`; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); } c.fillStyle = '#d8d8c0'; c.fillRect(w / 2 - 1, 0, 2, h / 2 - 8); c.fillStyle = 'rgba(255,255,255,0.05)'; for (let i = 0; i < 80; i++) c.fillRect(Math.random() * w, Math.random() * h, 2, 2); });
    const L = (NB + 1.5) * PITCH * 2 + 150;
    const roadV = roadTex.clone(); roadV.needsUpdate = true; roadV.repeat.set(1, L / 16);
    const roadH = roadTex.clone(); roadH.needsUpdate = true; roadH.repeat.set(1, L / 16);
    for (let k = -NB; k <= NB + 1; k++) {
      const c = (k - 0.5) * PITCH;
      const v = new THREE.Mesh(new THREE.PlaneGeometry(16, L), new THREE.MeshLambertMaterial({ map: roadV }));
      v.rotation.x = -Math.PI / 2; v.position.set(c, 0.005, 0); sc.add(v);
      const hgeo = new THREE.PlaneGeometry(16, L); // calles en dirección X: rotar 90° sobre el eje vertical
      const h = new THREE.Mesh(hgeo, new THREE.MeshLambertMaterial({ map: roadH }));
      h.rotation.order = 'YXZ'; h.rotation.set(-Math.PI / 2, Math.PI / 2, 0); h.position.set(0, 0.006, c); sc.add(h);
    }
    // bloques: centros en (i*PITCH, j*PITCH) con i,j en -3..3; las calles quedan en i*PITCH±PITCH/2
    this.blocks = [];
    const win = tex(64, 64, (c, w, h) => { c.fillStyle = '#9aa4b2'; c.fillRect(0, 0, w, h); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const lit = Math.random() < 0.55; c.fillStyle = lit ? '#ffe9a8' : '#27313f'; c.fillRect(x * 16 + 3, y * 16 + 4, 10, 9); } });
    const winMat = new THREE.MeshLambertMaterial({ map: win, vertexColors: true, emissiveMap: win, emissive: new THREE.Color(0x000000) });
    this.winMat = winMat;
    const pos = [], uv = [], col = [], idx = [];
    let vi = 0;
    const face = (p0, p1, p2, p3, u, v, color) => { for (const p of [p0, p1, p2, p3]) pos.push(...p); uv.push(0, 0, u, 0, u, v, 0, v); for (let i = 0; i < 4; i++) col.push(color.r, color.g, color.b); idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3); vi += 4; };
    const addBox = (x, z, w, d, y0, h, color) => {
      const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y0 + h;
      const uw = w / 5, ud = d / 5, vh = Math.max(1, h / 3.5);
      face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], uw, vh, color);
      face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], uw, vh, color);
      face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], ud, vh, color);
      face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], ud, vh, color);
      const roof = color.clone().multiplyScalar(0.55);
      face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0.01, 0.01, roof);
    };
    this.addBox = addBox;
    const palette = ['#c9ccd2', '#d8c9b0', '#b8c4d0', '#d9d0c4', '#a9b5a0', '#cdb8b0', '#e0e0e0'];
    const slabCol = new THREE.Color('#9d9d98');
    const park = (i, j) => (i === 2 && j === 2) || (i === -3 && j === -3) || (i === 1 && j === 3);
    const special = { '0,0': 'home', '2,-1': 'pizza', '-2,1': 'garage', '-1,-2': 'tech' };
    this.parks = [];
    for (let i = -NB; i <= NB; i++) for (let j = -NB; j <= NB; j++) {
      const cx = i * PITCH, cz = j * PITCH;
      this.blocks.push({ x: cx, z: cz, park: park(i, j), key: `${i},${j}` });
      addBox(cx, cz, SLAB * 2, SLAB * 2, 0, 0.18, slabCol);
      if (park(i, j)) { this.parks.push([cx, cz]); continue; }
      const sp = special[`${i},${j}`];
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
        const lx = cx + (a ? 19 : -19), lz = cz + (b ? 19 : -19);
        if (sp && a === 0 && b === 1) continue; // lote reservado para el edificio especial
        const w = 28 + R() * 8, d = 28 + R() * 8;
        const centerBoost = 1 - Math.hypot(i, j) / 5;
        const h = 8 + R() * 20 + centerBoost * R() * 26;
        addBox(lx, lz, w, d, 0.18, h, new THREE.Color(R.pick ? R.pick(palette) : palette[0]));
      }
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); bg.setIndex(idx); bg.computeVertexNormals();
    sc.add(new THREE.Mesh(bg, winMat));

    // edificios especiales
    const sh = (i, j, id, name, color, icon) => {
      const cx = i * PITCH, cz = j * PITCH;
      const lx = cx - 19, lz = cz + 19;
      const m = new THREE.Mesh(new THREE.BoxGeometry(32, 14, 32), new THREE.MeshLambertMaterial({ color }));
      m.position.set(lx, 7.18, lz); sc.add(m);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(26, 6.5), new THREE.MeshBasicMaterial({ map: signTex(name, '#101010') }));
      sign.position.set(lx, 11, lz + 16.05); sc.add(sign);
      const sign2 = sign.clone(); sign2.position.set(lx - 16.05, 11, lz); sign2.rotation.y = -Math.PI / 2; sc.add(sign2);
      // puerta/escaparate
      const door = new THREE.Mesh(new THREE.PlaneGeometry(8, 5), new THREE.MeshBasicMaterial({ color: 0x1b2a3a })); door.position.set(lx, 2.7, lz + 16.05); sc.add(door);
      // punto de interacción: vereda sur del bloque, frente al edificio
      this.locs.push({ id, name, x: lx, z: cz + SLAB - 1.2, r: 6, color: '#ffd400', icon });
    };
    sh(0, 0, 'home', 'MI CASA', 0xc7a56a, '🏠');
    sh(2, -1, 'pizza', 'PIZZERÍA ROMA', 0xd9534f, '🍕');
    sh(-2, 1, 'garage', 'TALLER RAMÓN', 0x4f7dd9, '🔧');
    sh(-1, -2, 'tech', 'TECHZONE PC', 0x3a3f5c, '💻');
    // puerta del autódromo
    const gx = (NB + 0.5) * PITCH + 62, gz = 0;
    const gate = new THREE.Group();
    const gm = new THREE.MeshLambertMaterial({ color: 0x1d2330 });
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(2, 14, 2), gm); p.position.set(0, 7, s * 11); gate.add(p); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(3, 5, 26), [gm, gm, gm, gm, new THREE.MeshBasicMaterial({ map: signTex('AUTÓDROMO', '#c8102e') }), new THREE.MeshBasicMaterial({ map: signTex('AUTÓDROMO', '#c8102e') })]);
    top.position.y = 14; gate.add(top); gate.position.set(gx, 0, gz); sc.add(gate);
    const avenue = new THREE.Mesh(new THREE.PlaneGeometry(160, 22), new THREE.MeshLambertMaterial({ color: 0x3a3c40 })); avenue.rotation.x = -Math.PI / 2; avenue.position.set((NB + 0.5) * PITCH + 70, 0.006, 0); sc.add(avenue);
    this.locs.push({ id: 'track', name: 'AUTÓDROMO', x: gx - 6, z: 0, r: 9, color: '#ff4040', icon: '🏁' });

    // faroles y árboles instanciados
    const lampG = new THREE.CylinderGeometry(0.1, 0.12, 6, 6); lampG.translate(0, 3, 0);
    const bulbG = new THREE.SphereGeometry(0.35, 8, 6); bulbG.translate(0, 6.1, 0);
    const lamps = new THREE.InstancedMesh(lampG, new THREE.MeshLambertMaterial({ color: 0x333840 }), 400);
    this.bulbMat = new THREE.MeshBasicMaterial({ color: 0x555544 });
    const bulbs = new THREE.InstancedMesh(bulbG, this.bulbMat, 400);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.3, 2.4, 6).translate(0, 1.2, 0), new THREE.MeshLambertMaterial({ color: 0x5a3b22 }), 500);
    const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.9, 0).translate(0, 4.2, 0), new THREE.MeshLambertMaterial({ color: 0x3a8a40 }), 500);
    const m4 = new THREE.Matrix4(); let nl = 0, nt = 0;
    for (const b of this.blocks) {
      for (let k = -3; k <= 3; k++) {
        for (const sgn of [-1, 1]) {
          const px = b.x + k * 12, pz = b.z + sgn * (SLAB - 1.5);
          if (nl < 400 && Math.abs(k) % 3 === 0) { m4.makeTranslation(px, 0.18, pz); lamps.setMatrixAt(nl, m4); bulbs.setMatrixAt(nl, m4); nl++; }
          if (nt < 500 && Math.abs(k) % 3 === 1) { const s = 0.8 + R() * 0.5; m4.makeScale(s, s, s).setPosition(b.x + k * 12 + 6, 0.18, b.z - sgn * (SLAB - 1.5)); trunk.setMatrixAt(nt, m4); crown.setMatrixAt(nt, m4); nt++; }
        }
      }
      if (b.park) for (let q = 0; q < 28 && nt < 500; q++) { const s = 0.9 + R() * 0.9; m4.makeScale(s, s, s).setPosition(b.x + (R() - 0.5) * 70, 0.18, b.z + (R() - 0.5) * 70); trunk.setMatrixAt(nt, m4); crown.setMatrixAt(nt, m4); nt++; }
    }
    lamps.count = bulbs.count = nl; trunk.count = crown.count = nt;
    sc.add(lamps, bulbs, trunk, crown);
    // césped de parques
    for (const [px, pz] of this.parks) { const g = new THREE.Mesh(new THREE.PlaneGeometry(SLAB * 2 - 6, SLAB * 2 - 6), new THREE.MeshLambertMaterial({ color: 0x4f9a45 })); g.rotation.x = -Math.PI / 2; g.position.set(px, 0.2, pz); sc.add(g); }

    // balizas
    this.beacons = new THREE.Group(); sc.add(this.beacons);
    for (const l of this.locs) this._beacon(l);
    // marcador de misión
    this.wpMesh = new THREE.Group();
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 60, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0x40ff80, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    cyl.position.y = 30; this.wpMesh.add(cyl); this.wpLabel = labelSprite('ENTREGA', '#40ff80'); this.wpLabel.position.y = 14; this.wpMesh.add(this.wpLabel);
    this.wpMesh.visible = false; sc.add(this.wpMesh);
    // límites urbanos
    this.limit = (NB + 0.5) * PITCH + 20;
  }
  _beacon(l) {
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 40, 14, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(l.color), transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }));
    cyl.position.set(l.x, 20, l.z); this.beacons.add(cyl);
    const lab = labelSprite(`${l.icon} ${l.name}`, l.color); lab.position.set(l.x, 9, l.z); this.beacons.add(lab);
  }
  setWaypoint(p, text) { if (!p) { this.wpMesh.visible = false; this.wp = null; return; } this.wp = p; this.wpMesh.visible = true; this.wpMesh.position.set(p.x, 0, p.z); if (text) this.wpLabel.material.map = null; }

  // ---------------- Casa ----------------
  _buildHome() {
    const sc = this.home = new THREE.Scene();
    sc.background = new THREE.Color('#1a1f2b');
    sc.add(new THREE.HemisphereLight(0xfff2dd, 0x554433, 1.1));
    const lamp = new THREE.PointLight(0xffe6c0, 60, 14); lamp.position.set(0, 2.5, 0); sc.add(lamp);
    const W = 8, D = 6, H = 2.8;
    const wood = new THREE.MeshLambertMaterial({ color: 0x8a6a46 }), wall = new THREE.MeshLambertMaterial({ color: 0xcfcab9, side: THREE.DoubleSide }), ceil = new THREE.MeshLambertMaterial({ color: 0xe8e4da, side: THREE.DoubleSide });
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(W, D), wood); fl.rotation.x = -Math.PI / 2; sc.add(fl);
    const ce = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceil); ce.rotation.x = Math.PI / 2; ce.position.y = H; sc.add(ce);
    const wl = (w, x, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), wall); m.position.set(x, H / 2, z); m.rotation.y = ry; sc.add(m); };
    wl(W, 0, -D / 2, 0); wl(W, 0, D / 2, Math.PI); wl(D, -W / 2, 0, Math.PI / 2); wl(D, W / 2, 0, -Math.PI / 2);
    this.homeBounds = { x0: -W / 2 + 0.4, x1: W / 2 - 0.4, z0: -D / 2 + 0.4, z1: D / 2 - 0.4 };
    const box = (w, h, d, x, y, z, color, parent = sc) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color })); m.position.set(x, y, z); parent.add(m); return m; };
    // cama (esquina -x,-z)
    box(2, 0.5, 1.1, -3, 0.25, -2.2, 0x3a4a7a); box(0.5, 0.2, 0.9, -3.7, 0.6, -2.2, 0xeeeeee);
    // ventana
    const wn = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.3), new THREE.MeshBasicMaterial({ color: 0x9cc7ee })); wn.position.set(0, 1.6, -D / 2 + 0.02); sc.add(wn);
    // puerta (pared +z)
    const door = box(1, 2.1, 0.08, 2.8, 1.05, D / 2 - 0.05, 0x5a3b22);
    // escritorio y PC
    box(2.4, 0.06, 0.9, 2.4, 0.75, -2.3, 0x333333); box(0.06, 0.75, 0.8, 1.3, 0.37, -2.3, 0x222222); box(0.06, 0.75, 0.8, 3.5, 0.37, -2.3, 0x222222);
    this.pcGroup = new THREE.Group(); sc.add(this.pcGroup);
    box(0.7, 0.4, 0.04, 2.4, 1.05, -2.6, 0x111111, this.pcGroup);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.36), new THREE.MeshBasicMaterial({ color: 0x2a7bff })); scr.position.set(2.4, 1.05, -2.575); this.pcGroup.add(scr);
    box(0.25, 0.45, 0.4, 3.1, 0.99, -2.4, 0x1a1a1a, this.pcGroup); box(0.5, 0.03, 0.18, 2.4, 0.79, -2.1, 0x222222, this.pcGroup);
    this.pcGroup.visible = false;
    this.rigGroup = new THREE.Group(); sc.add(this.rigGroup);
    // volante y pedales + asiento
    box(0.5, 0.06, 0.3, 2.4, 0.84, -1.75, 0x222222, this.rigGroup);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.02, 8, 20), new THREE.MeshLambertMaterial({ color: 0x111111 })); wheel.position.set(2.4, 0.98, -1.75); wheel.rotation.x = -0.3; this.rigGroup.add(wheel);
    box(0.5, 0.1, 0.3, 2.4, 0.06, -1.3, 0x333333, this.rigGroup); box(0.5, 0.55, 0.5, 2.4, 0.3, -0.9, 0x992222, this.rigGroup); box(0.5, 0.6, 0.1, 2.4, 0.8, -0.65, 0x992222, this.rigGroup);
    this.rigGroup.visible = false;
    // estante de trofeos
    box(2, 0.06, 0.3, -3.2, 1.4, 2.8, 0x6a4a2a); this.trophyGroup = new THREE.Group(); sc.add(this.trophyGroup);
    const sofa = box(2, 0.5, 0.9, 0, 0.25, 2.3, 0x555e72); box(2, 0.5, 0.2, 0, 0.7, 2.7, 0x555e72);
    box(0.8, 0.4, 0.5, -1.2, 0.2, 0.3, 0x2f3646);
    // interactuables
    this.homeLocs = [
      { id: 'door', name: 'Salir a la calle', x: 2.8, z: D / 2 - 1.1, r: 1.6 },
      { id: 'bed', name: 'Dormir', x: -2.2, z: -1.6, r: 1.6 },
      { id: 'pc', name: 'Usar el PC / Simulador', x: 2.4, z: -1.2, r: 1.5 },
    ];
  }
  refreshHome() {
    this.pcGroup.visible = S.has.pc; this.rigGroup.visible = S.has.pc && S.has.wheel;
    this.trophyGroup.clear();
    const m = new THREE.MeshLambertMaterial({ color: 0xffd400 });
    for (let i = 0; i < Math.min(8, S.trophies + S.sim.wins); i++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.04, 0.2, 8), m); c.position.set(-3.8 + i * 0.24, 1.53, 2.8); this.trophyGroup.add(c); }
  }

  // ---------------- Estado / control ----------------
  parkCar() {
    const p = this.carPhys; p.reset(-6, PITCH * 0 + SLAB + 8, 0); p.yaw = 0; p.vx = 0; this.car.update({ x: p.x, z: p.z, yaw: p.yaw, ax: 0, ay: 0, wheelRot: 0, steer: 0 }, 0.01);
    this.car.group.visible = true;
  }
  spawnCity(at) {
    this.where = 'city'; this.mode = 'foot'; Input.setMode('foot');
    const f = this.foot;
    if (at === 'track') { f.x = this.locs.find((l) => l.id === 'track').x - 4; f.z = 5; f.yaw = Math.PI; }
    else if (at === 'saved' && S.pos) { f.x = S.pos.x; f.z = S.pos.z; f.yaw = S.pos.yaw; }
    else { f.x = 0; f.z = SLAB + 3; f.yaw = -Math.PI / 2; }
    f.pitch = 0; f.eye = 1.7; this.scene = this.city;
  }
  spawnHome() { this.where = 'home'; this.mode = 'foot'; Input.setMode('foot'); const f = this.foot; f.x = 2.6; f.z = 1.8; f.yaw = -Math.PI / 2 - 0.2; f.pitch = 0; f.eye = 1.65; this.scene = this.home; this.refreshHome(); }

  setTime(min) {
    const h = (min / 60) % 24;
    const k = h < 5 ? 0 : h < 7 ? (h - 5) / 2 : h < 18 ? 1 : h < 20 ? 1 - (h - 18) / 2 : 0; // luz diurna 0..1
    const dusk = h >= 17.5 && h < 20 ? 1 - Math.abs(h - 18.75) / 1.25 : h >= 5 && h < 7 ? 1 - Math.abs(h - 6) / 1 : 0;
    const day = new THREE.Color('#9cc7ee'), night = new THREE.Color('#0a1226'), sunset = new THREE.Color('#e89a62');
    const c = night.clone().lerp(day, k).lerp(sunset, clamp(dusk, 0, 1) * 0.6);
    this.city.background.copy(c); this.city.fog.color.copy(c);
    this.hemi.intensity = 0.25 + 0.8 * k; this.sun.intensity = 0.1 + 1.9 * k;
    const nightLit = 1 - k;
    this.winMat.emissive.setRGB(nightLit * 0.9, nightLit * 0.8, nightLit * 0.45);
    this.bulbMat.color.setRGB(0.35 + nightLit * 0.65, 0.35 + nightLit * 0.6, 0.3 + nightLit * 0.2);
  }

  /** Colisión a pie contra los bloques */
  _footSolid(f) {
    if (this.where === 'home') {
      const b = this.homeBounds; f.x = clamp(f.x, b.x0, b.x1); f.z = clamp(f.z, b.z0, b.z1); return;
    }
    const r = 0.45;
    for (const b of this.blocks) {
      if (b.park) continue;
      const dx = f.x - b.x, dz = f.z - b.z;
      const lim = INNER - 0.1 + r;
      if (Math.abs(dx) < lim && Math.abs(dz) < lim) {
        const px = lim - Math.abs(dx), pz = lim - Math.abs(dz);
        if (px < pz) f.x += Math.sign(dx || 1) * px; else f.z += Math.sign(dz || 1) * pz;
      }
    }
    f.x = clamp(f.x, -this.limit, this.limit + 120); f.z = clamp(f.z, -this.limit, this.limit);
  }
  _carSolid(p) {
    for (const b of this.blocks) {
      const lim = SLAB - 0.4 + 1.3;
      const dx = p.x - b.x, dz = p.z - b.z;
      if (Math.abs(dx) < lim && Math.abs(dz) < lim) {
        const px = lim - Math.abs(dx), pz = lim - Math.abs(dz);
        let nx = 0, nz = 0;
        if (px < pz) { p.x += Math.sign(dx || 1) * px; nx = Math.sign(dx || 1); } else { p.z += Math.sign(dz || 1) * pz; nz = Math.sign(dz || 1); }
        p.collide(nx, nz, 0.25, 0.1);
      }
    }
    const L = this.limit + 150;
    if (p.x > L) { p.x = L; p.collide(-1, 0); } if (p.x < -this.limit) { p.x = -this.limit; p.collide(1, 0); }
    if (p.z > this.limit) { p.z = this.limit; p.collide(0, -1); } if (p.z < -this.limit) { p.z = -this.limit; p.collide(0, 1); }
  }

  carNear() { const p = this.carPhys; return Math.hypot(this.foot.x - p.x, this.foot.z - p.z) < 5; }
  enterCar() { this.mode = 'car'; Input.setMode('drive'); this.carPhys.reverse = false; this.camMode = 'chase'; this.car.cockpit.visible = false; this.car.cabinMesh.visible = true; this.car.bodyMesh.visible = true; }
  exitCar() {
    const p = this.carPhys; this.mode = 'foot'; Input.setMode('foot');
    const f = this.foot; f.x = p.x + Math.cos(p.yaw + Math.PI / 2) * 2.4; f.z = p.z + Math.sin(p.yaw + Math.PI / 2) * 2.4; f.yaw = p.yaw - Math.PI / 2; f.pitch = 0;
    this.car.cabinMesh.visible = true; this.car.bodyMesh.visible = true; this.car.cockpit.visible = false;
  }
  playerPos() { return this.mode === 'car' ? this.carPhys : this.foot; }

  update(dt) {
    dt = Math.min(dt, 0.05);
    if (this.where === 'home') {
      this.foot.update(dt, (f) => this._footSolid(f)); this.foot.apply(this.camera);
      this._interact(this.homeLocs);
      return;
    }
    if (this.mode === 'foot') {
      this.foot.update(dt, (f) => this._footSolid(f)); this.foot.apply(this.camera);
    } else {
      const p = this.carPhys;
      if (Input.take('camera')) { this.camMode = this.camMode === 'chase' ? 'cockpit' : 'chase'; this.car.cockpit.visible = this.camMode === 'cockpit'; this.car.cabinMesh.visible = this.camMode !== 'cockpit'; this.car.bodyMesh.visible = this.camMode !== 'cockpit'; }
      const n = Math.ceil(dt / (1 / 120));
      for (let i = 0; i < n; i++) { p.step(dt / n, { steer: Input.steer, throttle: Input.throttle, brake: Input.brake }, {}); this._carSolid(p); }
      if (p.fuel < 5) p.fuel = 40;
      this.car.update({ x: p.x, z: p.z, yaw: p.yaw, ax: p.ax, ay: p.ay, wheelRot: p.wheelRot, steer: p.steer, braking: p.brk > 0.1 }, dt);
      this.car.group.updateMatrixWorld(true);
      const cam = this.camera;
      if (this.camMode === 'cockpit') {
        cam.position.copy(this.car.body.localToWorld(this.car.eye.clone()));
        const q = new THREE.Quaternion(); this.car.body.getWorldQuaternion(q);
        q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2));
        cam.quaternion.copy(q);
        const cp = this.car.cockpit;
        if (cp.userData.roll) cp.userData.roll.rotation.z = -p.steer * 5.2 * 0.9;
        drawDash(cp, { gear: p.gear, reverse: p.reverse, kmh: p.speed * 3.6, rpm: p.rpm, redline: p.spec.redline, tc: p.tcActive, abs: p.absActive, limiter: false });
        cam.fov = 70 + Math.min(1, p.speed / 40) * 12; cam.updateProjectionMatrix();
      } else {
        const f = p.fwd, d = 8;
        cam.position.x += (p.x - f[0] * d - cam.position.x) * Math.min(1, dt * 5); cam.position.z += (p.z - f[1] * d - cam.position.z) * Math.min(1, dt * 5); cam.position.y = 3.2;
        cam.lookAt(p.x + f[0] * 5, 1.2, p.z + f[1] * 5);
      }
      Input.consumeLook();
    }
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    // interacción
    const list = this.locs.slice();
    this._interact(list);
    if (this.mode === 'foot' && this.carNear() && !this.near) this.near = { id: 'car', name: 'Subir al auto' };
    if (this.mode === 'car' && !this.near && this.carPhys.speed < 3) this.near = { id: 'exitcar', name: 'Bajar del auto' };
    this.wpMesh.rotation.y += dt;
    for (const b of this.beacons.children) if (b.isMesh) b.rotation.y += dt * 0.5;
  }
  _interact(list) {
    const pp = this.playerPos(); this.near = null;
    if (this.mode === 'car' && this.carPhys.speed > 9) return;
    let best = 1e9;
    for (const l of list) { const d = Math.hypot(pp.x - l.x, pp.z - l.z); if (d < l.r + (this.mode === 'car' ? 6 : 0) && d < best) { best = d; this.near = l; } }
  }

  render() {
    this.r.setScissorTest(false); this.r.setViewport(0, 0, innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.r.render(this.scene, this.camera);
  }
}
