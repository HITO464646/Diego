// Modelos 3D de autos (GT3 y hatchback urbano) construidos proceduralmente + cabina en primera persona.
import * as THREE from './vendor/three.module.js';
import { clamp } from './util.js';

const RING = 22;

function superRing(w, yb, yt, n = 3.2) {
  const pts = [];
  const yc = (yb + yt) / 2, hh = (yt - yb) / 2;
  for (let i = 0; i < RING; i++) {
    const a = (i / RING) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    pts.push([w * Math.sign(c) * Math.pow(Math.abs(c), 2 / n), yc + hh * Math.sign(s) * Math.pow(Math.abs(s), 2 / n)]);
  }
  return pts;
}

/** stations: [{x, w, yb, yt}] -> BufferGeometry con colores por vértice (colorFn(x,y,z,ny,nz)->THREE.Color) */
function loft(stations, colorFn, n = 3.2) {
  const pos = [], idx = [];
  const rings = stations.map((st) => superRing(st.w, st.yb, st.yt, st.n || n));
  rings.forEach((ring, si) => ring.forEach((p) => pos.push(stations[si].x, p[1], p[0])));
  for (let si = 0; si < rings.length - 1; si++) {
    for (let i = 0; i < RING; i++) {
      const a = si * RING + i, b = si * RING + ((i + 1) % RING), c = (si + 1) * RING + i, d = (si + 1) * RING + ((i + 1) % RING);
      idx.push(a, c, b, b, c, d);
    }
  }
  // tapas
  const addCap = (si, flip) => {
    const ring = rings[si];
    const cy = ring.reduce((s, p) => s + p[1], 0) / RING;
    const ci = pos.length / 3;
    pos.push(stations[si].x, cy, 0);
    for (let i = 0; i < RING; i++) {
      const a = si * RING + i, b = si * RING + ((i + 1) % RING);
      if (flip) idx.push(ci, b, a); else idx.push(ci, a, b);
    }
  };
  addCap(0, true); addCap(rings.length - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nrm = g.getAttribute('normal');
  const col = [];
  for (let i = 0; i < pos.length / 3; i++) {
    const c = colorFn(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], nrm.getY(i), nrm.getZ(i));
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function numberTexture(num, bg = '#ffffff', fg = '#111') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = bg;
  x.beginPath(); x.arc(64, 64, 58, 0, Math.PI * 2); x.fill();
  x.fillStyle = fg;
  x.font = 'bold 72px Arial';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(num), 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const M = {};
function mat(key, make) { return M[key] || (M[key] = make()); }
const wheelGeo = new THREE.CylinderGeometry(0.335, 0.335, 0.3, 20).rotateX(Math.PI / 2);
const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.31, 12).rotateX(Math.PI / 2);
const spokeGeo = new THREE.BoxGeometry(0.4, 0.04, 0.32);

export function buildCar(opts = {}) {
  const type = opts.type || 'gt3';
  const color = new THREE.Color(opts.color || '#2b8cff');
  const accent = new THREE.Color(opts.accent || '#ffffff');
  const dark = new THREE.Color('#161616');
  const glassCol = new THREE.Color('#10151c');
  const group = new THREE.Group();
  const body = new THREE.Group(); // roll/pitch
  group.add(body);
  const gt3 = type === 'gt3';

  let lowerSt, cabinSt, wheelX, trackHalf, wheelR, eye, length;
  if (gt3) {
    lowerSt = [
      { x: -2.3, w: 0.84, yb: 0.34, yt: 0.8 }, { x: -2.12, w: 0.94, yb: 0.2, yt: 0.96 }, { x: -1.6, w: 1.0, yb: 0.16, yt: 1.0 },
      { x: -0.8, w: 1.02, yb: 0.15, yt: 0.98 }, { x: 0.0, w: 1.0, yb: 0.15, yt: 0.92 }, { x: 0.8, w: 1.0, yb: 0.15, yt: 0.88 },
      { x: 1.4, w: 0.98, yb: 0.16, yt: 0.8 }, { x: 1.9, w: 0.92, yb: 0.17, yt: 0.64 }, { x: 2.2, w: 0.82, yb: 0.18, yt: 0.48 }, { x: 2.3, w: 0.68, yb: 0.2, yt: 0.38 },
    ];
    cabinSt = [
      { x: -1.25, w: 0.78, yb: 0.96, yt: 0.99 }, { x: -0.95, w: 0.8, yb: 0.95, yt: 1.14 }, { x: -0.5, w: 0.8, yb: 0.94, yt: 1.24 },
      { x: 0.0, w: 0.8, yb: 0.92, yt: 1.27 }, { x: 0.35, w: 0.8, yb: 0.9, yt: 1.24 }, { x: 0.75, w: 0.78, yb: 0.88, yt: 1.1 }, { x: 1.05, w: 0.74, yb: 0.86, yt: 0.9 },
    ];
    wheelX = [1.48, -1.22]; trackHalf = 0.86; wheelR = 0.335; eye = new THREE.Vector3(0.12, 1.08, -0.38); length = 4.6;
  } else {
    lowerSt = [
      { x: -1.95, w: 0.78, yb: 0.3, yt: 0.95 }, { x: -1.8, w: 0.84, yb: 0.24, yt: 1.0 }, { x: -1.0, w: 0.86, yb: 0.22, yt: 0.98 },
      { x: 0.2, w: 0.86, yb: 0.22, yt: 0.92 }, { x: 1.0, w: 0.85, yb: 0.22, yt: 0.86 }, { x: 1.6, w: 0.82, yb: 0.24, yt: 0.78 }, { x: 1.95, w: 0.74, yb: 0.28, yt: 0.6 },
    ];
    cabinSt = [
      { x: -1.75, w: 0.74, yb: 0.95, yt: 1.2 }, { x: -1.4, w: 0.76, yb: 0.93, yt: 1.44 }, { x: -0.3, w: 0.77, yb: 0.92, yt: 1.48 },
      { x: 0.4, w: 0.77, yb: 0.9, yt: 1.46 }, { x: 0.95, w: 0.74, yb: 0.86, yt: 1.2 }, { x: 1.25, w: 0.7, yb: 0.84, yt: 0.9 },
    ];
    wheelX = [1.2, -1.15]; trackHalf = 0.76; wheelR = 0.3; eye = new THREE.Vector3(0.0, 1.22, -0.32); length = 3.95;
  }

  const bodyColor = (x, y, z, ny) => {
    const c = color.clone();
    if (gt3) {
      if (Math.abs(z) < 0.13 && ny > 0.4 && x > -2.0) c.copy(accent); // franja central
      if (y < 0.27) c.copy(dark); // faldones
      if (x < -2.05 && y > 0.5 && y < 0.8 && ny < 0.3) c.copy(dark); // difusor/parachoques
      if (x > 2.05 && y < 0.45) c.copy(dark);
      if (Math.abs(z) > 0.9 && y > 0.4 && y < 0.5 && x > -0.4 && x < 1.0) c.copy(accent); // línea lateral
    } else if (y < 0.3) c.copy(dark);
    return c;
  };
  const bodyGeo = loft(lowerSt, bodyColor, gt3 ? 3.4 : 3);
  const bodyMat = mat('body' + type, () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.35 }));
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  body.add(bodyMesh);

  const cabinGeo = loft(cabinSt, (x, y, z, ny) => (ny > 0.78 ? color.clone().lerp(accent, gt3 ? 0 : 0) : glassCol.clone()), gt3 ? 3 : 3.4);
  const cabinMat = mat('cabin' + type, () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.6 }));
  const cabinMesh = new THREE.Mesh(cabinGeo, cabinMat);
  body.add(cabinMesh);

  const blackMat = mat('black', () => new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.6, metalness: 0.2 }));
  const addBox = (sx, sy, sz, x, y, z, m = blackMat, parent = body) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  if (gt3) {
    addBox(0.55, 0.04, 1.95, 2.25, 0.2, 0); // splitter
    addBox(0.7, 0.05, 1.6, -2.2, 0.27, 0); // difusor
    // alerón trasero
    const wingMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4, metalness: 0.2 });
    const wing = addBox(0.42, 0.045, 1.9, -2.2, 1.22, 0, wingMat); wing.rotation.z = 0.08;
    addBox(0.25, 0.04, 1.84, -2.08, 1.17, 0, blackMat).rotation.z = 0.1;
    addBox(0.5, 0.3, 0.04, -2.2, 1.17, 0.95, blackMat); addBox(0.5, 0.3, 0.04, -2.2, 1.17, -0.95, blackMat);
    addBox(0.06, 0.32, 0.06, -2.1, 1.0, 0.45, blackMat); addBox(0.06, 0.32, 0.06, -2.1, 1.0, -0.45, blackMat);
    // espejos
    addBox(0.12, 0.09, 0.2, 0.62, 1.02, 0.98, bodyMat === null ? blackMat : new THREE.MeshStandardMaterial({ color })); addBox(0.12, 0.09, 0.2, 0.62, 1.02, -0.98, new THREE.MeshStandardMaterial({ color }));
    // tomas de aire / faros
    addBox(0.05, 0.1, 0.5, 2.28, 0.48, 0.5, new THREE.MeshStandardMaterial({ color: 0xffffee, emissive: 0xffffcc, emissiveIntensity: 1.2 }));
    addBox(0.05, 0.1, 0.5, 2.28, 0.48, -0.5, new THREE.MeshStandardMaterial({ color: 0xffffee, emissive: 0xffffcc, emissiveIntensity: 1.2 }));
    addBox(0.04, 0.2, 0.9, 2.3, 0.3, 0, blackMat);
  } else {
    addBox(0.05, 0.12, 0.45, 1.97, 0.62, 0.5, new THREE.MeshStandardMaterial({ color: 0xffffee, emissive: 0xffffcc, emissiveIntensity: 1 }));
    addBox(0.05, 0.12, 0.45, 1.97, 0.62, -0.5, new THREE.MeshStandardMaterial({ color: 0xffffee, emissive: 0xffffcc, emissiveIntensity: 1 }));
    addBox(0.05, 0.14, 0.9, 1.98, 0.38, 0, blackMat);
  }
  // luces traseras (se encienden al frenar)
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff0000, emissiveIntensity: 0.25 });
  const tx = gt3 ? -2.31 : -1.97;
  const ty = gt3 ? 0.7 : 0.75;
  addBox(0.04, 0.09, 0.7, tx, ty, 0.42, tailMat); addBox(0.04, 0.09, 0.7, tx, ty, -0.42, tailMat);

  // números
  if (gt3) {
    const tex = numberTexture(opts.number ?? 7);
    const dm = new THREE.MeshBasicMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const sgn of [1, -1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), dm);
      p.position.set(0.05, 0.62, sgn * 1.012);
      p.rotation.y = sgn > 0 ? 0 : Math.PI;
      body.add(p);
    }
    const hood = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.45), dm);
    hood.position.set(1.45, 0.805, 0.42); hood.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); hood.rotation.x = -Math.PI / 2 + 0.0;
    hood.rotation.order = 'YXZ'; hood.rotation.set(-Math.PI / 2 - 0.2, 0, 0, 'ZXY');
    // el capó tiene pendiente: orientar con quaternion
    hood.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, -Math.PI / 2, 'YXZ'));
    hood.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.2));
    body.add(hood);
  }

  // sombra falsa
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(length + 0.6, 2.5),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  // ruedas
  const wheels = [];
  const tireMat = mat('tire', () => new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }));
  const rimMat = mat('rim', () => new THREE.MeshStandardMaterial({ color: 0xb8b8c0, roughness: 0.3, metalness: 0.8 }));
  const wG = wheelGeo.clone().scale(wheelR / 0.335, 1, wheelR / 0.335);
  for (const wx of wheelX) {
    for (const side of [-1, 1]) {
      const steerG = new THREE.Group();
      steerG.position.set(wx, wheelR, side * trackHalf);
      const spin = new THREE.Group();
      spin.add(new THREE.Mesh(wG, tireMat));
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.scale.set(wheelR / 0.335, 1, wheelR / 0.335);
      spin.add(rim);
      const sp = new THREE.Mesh(spokeGeo, blackMat); sp.scale.set(wheelR / 0.335, 1, 1); spin.add(sp);
      const sp2 = sp.clone(); sp2.rotation.z = Math.PI / 2; spin.add(sp2);
      steerG.add(spin);
      body.add(steerG);
      wheels.push({ steer: steerG, spin, front: wx > 0 });
    }
  }

  const car = { group, body, wheels, tailMat, type, eye, length, bodyMesh, cabinMesh, cockpit: null, wheelR, roll: 0, pitch: 0, lift: 0, color, accent };
  car.update = (p, dt) => {
    group.position.set(p.x, car.lift || 0, p.z);
    group.rotation.y = -p.yaw;
    const wantRoll = clamp(-p.ay * 0.0034, -0.05, 0.05);
    const wantPitch = clamp(p.ax * 0.0016, -0.04, 0.03);
    car.roll += (wantRoll - car.roll) * Math.min(1, dt * 8);
    car.pitch += (wantPitch - car.pitch) * Math.min(1, dt * 8);
    body.rotation.x = car.roll;
    body.rotation.z = car.pitch;
    for (const w of wheels) {
      w.spin.rotation.z = -p.wheelRot;
      if (w.front) w.steer.rotation.y = -p.steer;
    }
    tailMat.emissiveIntensity = p.braking ? 2.2 : 0.25;
  };
  return car;
}

// -------- Cabina en primera persona (solo para el auto del jugador) --------
export function buildCockpit(car) {
  const gt3 = car.type === 'gt3';
  const g = new THREE.Group();
  const black = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.8, side: THREE.DoubleSide });
  const grey = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.7, side: THREE.DoubleSide });
  const eye = car.eye;
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
    parent.add(mesh); return mesh;
  };
  const addHands = (roll, pivot, gx) => {
    const glove = new THREE.MeshStandardMaterial({ color: 0x23252c, roughness: 0.8 });
    const gloveAcc = new THREE.MeshStandardMaterial({ color: car.accent, roughness: 0.6 });
    const suit = new THREE.MeshStandardMaterial({ color: car.color.clone().multiplyScalar(0.6), roughness: 0.85 });
    const bx = (w, h, d, m, x, y, z, parent) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); parent.add(q); return q; };
    for (const sd of [-1, 1]) {
      const hand = new THREE.Group(); hand.position.set(sd * gx, -0.005, 0.0); roll.add(hand);
      bx(0.07, 0.1, 0.05, glove, 0, 0, 0.032, hand);                 // palma por delante del aro
      for (let f = 0; f < 4; f++) bx(0.062, 0.02, 0.05, glove, 0, 0.036 - f * 0.024, -0.02, hand); // dedos enrollados atrás
      bx(0.03, 0.05, 0.03, glove, -sd * 0.04, 0.02, 0.045, hand);    // pulgar
      bx(0.075, 0.02, 0.052, gloveAcc, 0, -0.058, 0.035, hand);      // puño de color
      // antebrazo hacia el piloto (no gira con el volante)
      const from = new THREE.Vector3(sd * gx * 0.85, -0.07, 0.07), to = new THREE.Vector3(sd * 0.36, -0.42, 0.6);
      const dir = to.clone().sub(from), arm = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, dir.length(), 10), suit);
      arm.position.copy(from).addScaledVector(dir, 0.5); arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()); pivot.add(arm);
    }
  };
  if (gt3) {
    const carbonTex = (() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d');
      x.fillStyle = '#2a2d35'; x.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#3a3e48' : '#22252c'; x.fillRect(i * 8, j * 8, 8, 4); x.fillStyle = (i + j) % 2 ? '#22252c' : '#3a3e48'; x.fillRect(i * 8, j * 8 + 4, 8, 4); }
      const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const carbon = new THREE.MeshStandardMaterial({ map: carbonTex, roughness: 0.5, metalness: 0.15, emissive: 0x20232a, emissiveIntensity: 0.6, side: THREE.DoubleSide });
    { const pl = new THREE.PointLight(0xffffff, 1.1, 4, 1.5); pl.position.set(0.3, 1.2, -0.2); g.add(pl); }
    const white = new THREE.MeshStandardMaterial({ color: 0x2b2d34, roughness: 0.5, metalness: 0.4 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0aa, roughness: 0.3, metalness: 0.9 });
    const driver = new THREE.Vector3(eye.x, eye.y, eye.z);
    const faceDriver = (m) => { m.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(driver, m.position, new THREE.Vector3(0, 1, 0))); };
    const tube = (x0, y0, z0, x1, y1, z1, r = 0.024, m = white) => {
      const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), d = b.clone().sub(a);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), m);
      mesh.position.copy(a).addScaledVector(d, 0.5); mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); g.add(mesh); return mesh;
    };
    // tablero de carbono con visera sobre el cuadro
    add(new THREE.BoxGeometry(0.46, 0.12, 1.7), carbon, 0.9, 0.85, 0);
    add(new THREE.BoxGeometry(0.3, 0.03, 1.66), carbon, 0.78, 0.915, 0, 0, 0, 0.1);
    // capó visible (pintura del auto) con franja de color de acento
    const paint = new THREE.MeshStandardMaterial({ color: car.color, roughness: 0.3, metalness: 0.4 });
    const hood = add(new THREE.BoxGeometry(1.25, 0.05, 1.62), paint, 1.7, 0.99, 0, 0, 0, -0.12);
    add(new THREE.BoxGeometry(1.2, 0.052, 0.12), new THREE.MeshStandardMaterial({ color: car.accent, roughness: 0.4 }), 1.7, 0.995, 0, 0, 0, -0.12);
    for (const sd of [-1, 1]) add(new THREE.BoxGeometry(1.2, 0.07, 0.3), paint, 1.6, 0.9, sd * 0.86, 0, 0, -0.1);
    void hood;
    // pantalla del tablero (comparte textura con el volante)
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const tex2 = new THREE.CanvasTexture(cv); tex2.colorSpace = THREE.SRGBColorSpace;
    const dashBezel = add(new THREE.PlaneGeometry(0.29, 0.155), new THREE.MeshBasicMaterial({ color: 0x050506 }), 0.752, 0.985, -0.66);
    const dashScr = add(new THREE.PlaneGeometry(0.27, 0.135), new THREE.MeshBasicMaterial({ map: tex2 }), 0.748, 0.985, -0.66);
    faceDriver(dashBezel); faceDriver(dashScr);
    // tablet central (como la de la foto)
    // consola central con teclado de botones
    const padCv = document.createElement('canvas'); padCv.width = 128; padCv.height = 192; const px = padCv.getContext('2d');
    px.fillStyle = '#17181c'; px.fillRect(0, 0, 128, 192);
    for (let r = 0; r < 6; r++) for (let q = 0; q < 4; q++) { px.fillStyle = '#d8d8dc'; px.fillRect(10 + q * 29, 10 + r * 20, 24, 14); }
    for (let q = 0; q < 4; q++) { px.fillStyle = ['#e23030', '#ff9d00', '#2fb85a', '#2f7be2'][q]; px.beginPath(); px.arc(22 + q * 29, 150, 9, 0, 7); px.fill(); }
    px.fillStyle = '#3a3c44'; px.fillRect(10, 172, 108, 10);
    const padTex = new THREE.CanvasTexture(padCv); padTex.colorSpace = THREE.SRGBColorSpace;
    const pad = add(new THREE.PlaneGeometry(0.15, 0.22), new THREE.MeshBasicMaterial({ map: padTex }), 0.58, 0.8, 0.3); faceDriver(pad);
    add(new THREE.BoxGeometry(0.4, 0.3, 0.2), carbon, 0.45, 0.62, 0.3); // túnel
    // tubos de ventilación
    for (const zz of [-0.1, 0.5]) { const v = tube(0.8, 0.96, zz, 0.62, 0.99, zz, 0.036, steel); void v; }
    // jaula antivuelco
    tube(0.72, 0.9, 0.95, 0.2, 1.4, 0.92, 0.015); tube(0.72, 0.9, -0.95, 0.2, 1.4, -0.92, 0.015);
    tube(0.2, 1.4, -0.88, 0.2, 1.4, 0.88, 0.02); tube(-0.5, 1.36, -0.9, -0.5, 1.36, 0.9, 0.02);
    tube(-0.5, 1.36, -0.9, 0.2, 1.4, -0.88, 0.02); tube(-0.5, 1.36, 0.9, 0.2, 1.4, 0.88, 0.02);
    
    // puertas, piso y asientos
    add(new THREE.PlaneGeometry(1.5, 0.55), carbon, 0.1, 0.72, -0.86).rotation.y = 0;
    add(new THREE.PlaneGeometry(1.5, 0.55), carbon, 0.1, 0.72, 0.86);
    add(new THREE.PlaneGeometry(2.0, 1.7), new THREE.MeshStandardMaterial({ color: 0x25272d, side: THREE.DoubleSide }), 0.1, 0.42, 0).rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.14, 0.55, 0.5), new THREE.MeshStandardMaterial({ color: 0x14151a, roughness: 0.95 }), -0.42, 0.74, -0.38);    // respaldo propio
    // volante GT (rectangular con empuñaduras)
    const pivot = new THREE.Object3D();
    pivot.position.set(0.5, 0.95, eye.z);
    const axis = new THREE.Vector3(-0.94, 0.34, 0).normalize();
    { const zA = axis.clone(), xA = new THREE.Vector3(0, 1, 0).cross(zA).normalize(), yA = zA.clone().cross(xA); pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, zA)); }
    g.add(pivot);
    const roll = new THREE.Object3D(); roll.scale.setScalar(0.85);
    pivot.add(roll);
    const sh = new THREE.Shape(); const W = 0.17, H = 0.1, R = 0.045;
    sh.moveTo(-W + R, -H); sh.lineTo(W - R, -H); sh.quadraticCurveTo(W, -H, W, -H + R); sh.lineTo(W, H - R); sh.quadraticCurveTo(W, H, W - R, H); sh.lineTo(-W + R, H); sh.quadraticCurveTo(-W, H, -W, H - R); sh.lineTo(-W, -H + R); sh.quadraticCurveTo(-W, -H, -W + R, -H);
    const hole = new THREE.Path(); const w2 = 0.115, h2 = 0.06;
    hole.moveTo(-w2, -h2); hole.lineTo(w2, -h2); hole.lineTo(w2, h2); hole.lineTo(-w2, h2); hole.closePath(); sh.holes.push(hole);
    const wGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
    const rimMat = new THREE.MeshStandardMaterial({ map: carbonTex, roughness: 0.55, metalness: 0.1, emissive: 0x20232a, emissiveIntensity: 0.6 });
    const wm = new THREE.Mesh(wGeo, rimMat); wm.position.z = -0.015; roll.add(wm);
    // cara central con botones y pantalla
    const faceCv = document.createElement('canvas'); faceCv.width = 256; faceCv.height = 128; const fx = faceCv.getContext('2d');
    fx.fillStyle = '#0d0e12'; fx.fillRect(0, 0, 256, 128);
    const cols = ['#e23030', '#ff9d00', '#2fb85a', '#2f7be2', '#d8d8dc', '#b04cd8'];
    for (let k = 0; k < 7; k++) { fx.fillStyle = cols[k % 6]; fx.beginPath(); fx.arc(22 + (k % 2) * 28, 22 + Math.floor(k / 2) * 30, 9, 0, 7); fx.fill(); fx.beginPath(); fx.arc(234 - (k % 2) * 28, 22 + Math.floor(k / 2) * 30, 9, 0, 7); fx.fill(); }
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.23, 0.115), new THREE.MeshBasicMaterial({ map: (() => { const t = new THREE.CanvasTexture(faceCv); t.colorSpace = THREE.SRGBColorSpace; return t; })() }));
    face.position.set(0, 0, 0.02); roll.add(face);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.05), new THREE.MeshBasicMaterial({ map: tex }));
    scr.position.set(0, 0.022, 0.022); roll.add(scr);
    const leds = [];
    for (let i = 0; i < 10; i++) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.0085, 0.008, 0.004), new THREE.MeshBasicMaterial({ color: 0x222222 }));
      l.position.set(-0.052 + i * 0.0115, 0.058, 0.022); roll.add(l); leds.push(l);
    }
    addHands(roll, pivot, 0.155);
    g.userData = { roll, tex, tex2, cv, leds, screenCtx: cv.getContext('2d'), lastDraw: 0 };
  } else {
    const plastic = new THREE.MeshStandardMaterial({ color: 0x3a3d45, roughness: 0.8, emissive: 0x16171b, emissiveIntensity: 0.7, side: THREE.DoubleSide });
    const darkP = new THREE.MeshStandardMaterial({ color: 0x24262c, roughness: 0.8, emissive: 0x0e0f12, emissiveIntensity: 0.7, side: THREE.DoubleSide });
    { const pl = new THREE.PointLight(0xffffff, 1.0, 4, 1.5); pl.position.set(0.3, 1.4, -0.2); g.add(pl); }
    const driver = new THREE.Vector3(eye.x, eye.y, eye.z);
    const faceDriver = (m) => { m.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(driver, m.position, new THREE.Vector3(0, 1, 0))); };
    add(new THREE.BoxGeometry(0.5, 0.2, 1.74), plastic, 0.85, 0.9, 0);
    add(new THREE.BoxGeometry(0.34, 0.03, 1.7), darkP, 0.76, 1.0, 0, 0, 0, 0.1);
    const paint = new THREE.MeshStandardMaterial({ color: car.color, roughness: 0.35, metalness: 0.3 });
    add(new THREE.BoxGeometry(1.1, 0.05, 1.5), paint, 1.7, 1.0, 0, 0, 0, -0.13);
    // cuadro de instrumentos detrás del volante
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const frame = add(new THREE.PlaneGeometry(0.34, 0.17), new THREE.MeshBasicMaterial({ color: 0x08090b }), 0.72, 1.07, eye.z); faceDriver(frame);
    const scr = add(new THREE.PlaneGeometry(0.31, 0.145), new THREE.MeshBasicMaterial({ map: tex }), 0.715, 1.07, eye.z); faceDriver(scr);
    // pilares y piso
    add(new THREE.BoxGeometry(0.07, 0.55, 0.07), darkP, 0.85, 1.15, -0.8, 0, 0, -0.75); add(new THREE.BoxGeometry(0.07, 0.55, 0.07), darkP, 0.85, 1.15, 0.8, 0, 0, -0.75);
    add(new THREE.PlaneGeometry(2.0, 1.7), darkP, 0.0, 0.45, 0).rotation.x = Math.PI / 2;
    add(new THREE.PlaneGeometry(1.6, 0.6), plastic, 0.1, 0.8, -0.86); add(new THREE.PlaneGeometry(1.6, 0.6), plastic, 0.1, 0.8, 0.86);
    const pivot = new THREE.Object3D(); pivot.position.set(0.46, 1.03, eye.z);
    { const zA = new THREE.Vector3(-0.85, 0.5, 0).normalize(), xA = new THREE.Vector3(0, 1, 0).cross(zA).normalize(), yA = zA.clone().cross(xA); pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, zA)); }
    g.add(pivot);
    const roll = new THREE.Object3D(); pivot.add(roll);
    const rimM = new THREE.MeshStandardMaterial({ color: 0x2a2c32, roughness: 0.8, emissive: 0x101114, emissiveIntensity: 0.6 });
    roll.add(new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.024, 10, 28), rimM));
    roll.add(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 0.03), rimM));
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 14), new THREE.MeshStandardMaterial({ color: car.accent, roughness: 0.5 })); hub.rotation.x = Math.PI / 2; roll.add(hub);
    addHands(roll, pivot, 0.15);
    g.userData = { roll, tex, tex2: null, cv, leds: [], screenCtx: cv.getContext('2d'), lastDraw: 0 };
  }
  car.body.add(g);
  car.cockpit = g;
  g.visible = false;
  return g;
}

export function drawDash(cockpit, st) {
  const u = cockpit.userData;
  if (!u.screenCtx) return;
  const now = performance.now();
  if (now - u.lastDraw < 90) return;
  u.lastDraw = now;
  const c = u.screenCtx;
  c.fillStyle = '#05080d'; c.fillRect(0, 0, 256, 128);
  { const fr = clamp((st.rpm - 2000) / (st.redline - 2000), 0, 1); c.fillStyle = '#1b222c'; c.fillRect(8, 6, 240, 10); c.fillStyle = fr > 0.9 ? '#4080ff' : fr > 0.7 ? '#ff3030' : '#20e060'; c.fillRect(8, 6, 240 * fr, 10); }
  c.fillStyle = '#ffd400'; c.font = 'bold 84px Arial'; c.textAlign = 'center';
  c.fillText(st.reverse ? 'R' : String(st.gear), 70, 96);
  c.fillStyle = '#fff'; c.font = 'bold 44px Arial';
  c.fillText(String(Math.round(st.kmh)), 180, 70);
  c.font = '16px Arial'; c.fillStyle = '#8aa'; c.fillText('km/h', 180, 92);
  c.fillStyle = st.tc ? '#ff9d00' : '#335'; c.fillText('TC', 150, 118);
  c.fillStyle = st.abs ? '#ff9d00' : '#335'; c.fillText('ABS', 205, 118);
  const f = clamp((st.rpm - 4500) / (st.redline - 4500), 0, 1);
  u.leds.forEach((l, i) => {
    const on = f > (i + 0.5) / 10;
    l.material.color.set(!on ? 0x222222 : i < 4 ? 0x20e060 : i < 8 ? 0xff3030 : 0x4080ff);
    if (st.limiter && (now % 160) < 80) l.material.color.set(0x4080ff);
  });
  u.tex.needsUpdate = true; if (u.tex2) u.tex2.needsUpdate = true;
}

/** Mapa de entorno simple (cielo/horizonte/suelo) para que la pintura y las llantas reflejen. */
let _env = null;
export function makeEnv() {
  if (_env) return _env;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const x = cv.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#4f86c8'); g.addColorStop(0.42, '#bcd8f2'); g.addColorStop(0.5, '#f4f1e6'); g.addColorStop(0.52, '#5c6a55'); g.addColorStop(1, '#2a2f2c');
  x.fillStyle = g; x.fillRect(0, 0, 256, 128);
  const s = x.createRadialGradient(180, 34, 2, 180, 34, 26); s.addColorStop(0, 'rgba(255,255,240,1)'); s.addColorStop(1, 'rgba(255,255,240,0)');
  x.fillStyle = s; x.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(cv); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  _env = t; return t;
}
