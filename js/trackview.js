// Construcción visual de un circuito (asfalto, pianos, barreras, boxes, tribunas, árboles, cielo).
import * as THREE from './vendor/three.module.js';
import { PIT } from './track.js';
import { rng, paintNoise } from './util.js';

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function ribbon(track, d0, d1, y, uvScale = 8, color = null, step = 1) {
  const n = track.n, pos = [], uv = [], idx = [];
  const cnt = Math.floor(n / step);
  for (let k = 0; k <= cnt; k++) {
    const i = (k * step) % n;
    const s = k * step * track.ds;
    for (const d of [d0, d1]) {
      pos.push(track.x[i] + track.rx[i] * d, y, track.z[i] + track.rz[i] * d);
      uv.push(d === d0 ? 0 : 1, s / uvScale);
    }
    if (k < cnt) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Banda de pit lane (offset variable) */
function pitRibbon(track, y) {
  const pos = [], uv = [], idx = [];
  const total = PIT.laneHalf + PIT.ramp;
  const i0 = Math.round(-total / track.ds), i1 = Math.round(total / track.ds);
  let k = 0;
  for (let j = i0; j <= i1; j++) {
    const i = ((j % track.n) + track.n) % track.n;
    const u = j * track.ds;
    const o = track.pitOffset(u);
    for (const d of [o - PIT.halfW, o + PIT.halfW]) pos.push(track.x[i] + track.rx[i] * d, y, track.z[i] + track.rz[i] * d);
    uv.push(0, u / 8, 1, u / 8);
    if (j < i1) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    k++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function buildSky(kind) {
  const presets = {
    day: { top: '#2f6fd0', mid: '#8fc4f0', hor: '#dff0ff', fog: '#cfe6f7', sun: 0xfff2d8, sunI: 2.2, hemi: 0.9 },
    sunset: { top: '#2a3a7a', mid: '#e58a5a', hor: '#ffd29a', fog: '#e8b88e', sun: 0xffb070, sunI: 1.6, hemi: 0.7 },
    overcast: { top: '#6f7d8a', mid: '#9aa7b2', hor: '#c7d0d6', fog: '#b4bec6', sun: 0xdde6ee, sunI: 1.0, hemi: 1.1 },
    night: { top: '#050914', mid: '#0d1830', hor: '#1c2c4c', fog: '#0c1426', sun: 0x6f86c0, sunI: 0.35, hemi: 0.35 },
  };
  const p = presets[kind] || presets.day;
  const geo = new THREE.SphereGeometry(3000, 20, 12);
  const col = [];
  const top = new THREE.Color(p.top), mid = new THREE.Color(p.mid), hor = new THREE.Color(p.hor);
  const pa = geo.getAttribute('position');
  for (let i = 0; i < pa.count; i++) {
    const h = pa.getY(i) / 3000;
    const c = h > 0.25 ? mid.clone().lerp(top, Math.min(1, (h - 0.25) / 0.6)) : hor.clone().lerp(mid, Math.max(0, h) / 0.25);
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  mesh.renderOrder = -10;
  return { mesh, preset: p };
}

export function buildTrackScene(track, quality = 1) {
  const scene = new THREE.Scene();
  const sky = buildSky(track.sky);
  scene.add(sky.mesh);
  scene.background = new THREE.Color(sky.preset.fog);
  scene.fog = new THREE.Fog(sky.preset.fog, 120, quality > 0 ? 1100 : 700);
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x6a7a55, sky.preset.hemi));
  const sun = new THREE.DirectionalLight(sky.preset.sun, sky.preset.sunI);
  sun.position.set(300, 500, 200); scene.add(sun);

  const R = rng(7 + track.n);
  // suelo
  const grassTex = canvasTex(256, 256, (c, w, h) => {
    paintNoise(c, w, h, 11, (u, v, a1, a2, a3) => {
      const k = 0.55 + 0.25 * a1 + 0.22 * a2 + 0.2 * (a3 - 0.5);
      return [58 * k + 14, 112 * k + 16, 44 * k + 8];
    });
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(${30 + R() * 40},${100 + R() * 60},${20 + R() * 30},0.35)`; c.fillRect(R() * w, R() * h, 1, 2 + R() * 2); }
  });
  grassTex.repeat.set(300, 300); grassTex.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshLambertMaterial({ map: grassTex }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05;
  scene.add(ground);

  const asphalt = canvasTex(512, 512, (c, w, h) => {
    paintNoise(c, w, h, 21, (u, v, a1, a2, a3) => {
      const lane = (u > 0.2 && u < 0.38) || (u > 0.62 && u < 0.8) ? 0.82 : 1;   // goma en la trazada
      const g = (46 + 18 * a2 + 10 * a1 + 30 * (a3 - 0.5)) * lane;
      return [g, g, g + 3];
    });
    c.strokeStyle = 'rgba(15,15,18,0.45)'; c.lineWidth = 1;
    for (let i = 0; i < 14; i++) { c.beginPath(); let x = R() * w, y = R() * h; c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (R() - 0.5) * 40; y += R() * 40; c.lineTo(x, y); } c.stroke(); }
    c.fillStyle = '#ececec'; c.fillRect(3, 0, 8, h); c.fillRect(w - 11, 0, 8, h);
  });
  asphalt.anisotropy = 8;
  const road = new THREE.Mesh(ribbon(track, -track.halfW, track.halfW, 0.0, 13), new THREE.MeshLambertMaterial({ map: asphalt }));
  scene.add(road);
  // postes de referencia a ambos lados (dan sensación de velocidad)
  {
    const step = 14, cnt = Math.floor(track.length / step) * 2;
    const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 1.3, 0.16), new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }), cnt);
    const band = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 0.35, 0.18), new THREE.MeshLambertMaterial({ color: 0xd02020 }), cnt);
    const mtx = new THREE.Matrix4(); let k = 0;
    for (let s = 0; s < track.length - step / 2 && k < cnt; s += step) {
      const inPit = Math.abs(track.uOf(Math.floor(s / track.ds) % track.n)) < PIT.laneHalf + PIT.ramp;
      for (const side of [-1, 1]) {
        if (side > 0 && inPit) continue;
        const p = track.point(s, side * (track.halfW + 4.6));
        mtx.makeTranslation(p.x, 0.65, p.z); post.setMatrixAt(k, mtx); mtx.makeTranslation(p.x, 1.0, p.z); band.setMatrixAt(k, mtx); k++;
      }
    }
    post.count = band.count = k; scene.add(post); scene.add(band);
  }

  const kerbTex = canvasTex(32, 64, (c, w, h) => { c.fillStyle = '#d9d9d9'; c.fillRect(0, 0, w, h); c.fillStyle = '#d02020'; c.fillRect(0, 0, w, h / 2); });
  const kerbMat = new THREE.MeshLambertMaterial({ map: kerbTex });
  const kw = track.kerbW;
  scene.add(new THREE.Mesh(ribbon(track, track.halfW, track.halfW + kw, 0.015, 2.5), kerbMat));
  scene.add(new THREE.Mesh(ribbon(track, -track.halfW - kw, -track.halfW, 0.015, 2.5), kerbMat));
  // runoff (grava)
  const gravel = canvasTex(128, 128, (c, w, h) => {
    paintNoise(c, w, h, 31, (u, v, a1, a2, a3) => { const k = 0.7 + 0.3 * a2 + 0.5 * (a3 - 0.5); return [190 * k, 170 * k, 125 * k]; });
  });
  const gm = new THREE.MeshLambertMaterial({ map: gravel });
  scene.add(new THREE.Mesh(ribbon(track, track.halfW + kw, track.halfW + kw + 7, 0.005, 8), gm));
  scene.add(new THREE.Mesh(ribbon(track, -track.halfW - kw - 7, -track.halfW - kw, 0.005, 8), gm));

  // barreras
  const wallDist = track.halfW + kw + track.runoff;
  const wallTex = canvasTex(64, 32, (c, w, h) => { c.fillStyle = '#c9ccd0'; c.fillRect(0, 0, w, h); c.fillStyle = '#d02020'; c.fillRect(0, 0, w / 2, h / 2); c.fillStyle = '#fff'; c.fillRect(w / 2, h / 2, w / 2, h / 2); });
  const wallMat = new THREE.MeshLambertMaterial({ map: wallTex, side: THREE.DoubleSide });
  const wallRibbon = (d, step = 1) => {
    const pos = [], uv = [], idx = [], cnt = Math.floor(track.n / step);
    for (let k = 0; k <= cnt; k++) {
      const i = (k * step) % track.n, s = k * step * track.ds;
      const x = track.x[i] + track.rx[i] * d, z = track.z[i] + track.rz[i] * d;
      pos.push(x, 0, z, x, 1.1, z); uv.push(s / 6, 0, s / 6, 1);
      if (k < cnt) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return new THREE.Mesh(g, wallMat);
  };
  scene.add(wallRibbon(-wallDist));
  // lado derecho: barrera con hueco para el pit (se omite en la zona de boxes)
  {
    const pos = [], uv = [], idx = []; let k = 0;
    const zoneN = Math.round((PIT.laneHalf + PIT.ramp) / track.ds);
    let open = true;
    for (let j = 0; j <= track.n; j++) {
      const i = j % track.n; const u = track.uOf(i);
      const inZ = Math.abs(u) < PIT.laneHalf + PIT.ramp;
      let d = wallDist;
      if (inZ) d = Math.max(wallDist, track.pitOffset(u) + PIT.halfW + 7);
      const x = track.x[i] + track.rx[i] * d, z = track.z[i] + track.rz[i] * d;
      pos.push(x, 0, z, x, 1.1, z); uv.push(j * track.ds / 6, 0, j * track.ds / 6, 1);
      if (j < track.n) { const a = j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, wallMat));
  }

  // pit lane
  const pitTex = canvasTex(64, 64, (c, w, h) => { c.fillStyle = '#4a4c52'; c.fillRect(0, 0, w, h); c.fillStyle = '#f2c230'; c.fillRect(0, 0, 4, h); c.fillRect(w - 4, 0, 4, h); });
  scene.add(pitBuild(track, pitTex));

  // línea de meta
  const finishTex = canvasTex(64, 16, (c, w, h) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) { c.fillStyle = (x + y) % 2 ? '#111' : '#fff'; c.fillRect(x * 4, y * 4, 4, 4); } }, false);
  const fin = new THREE.Mesh(new THREE.PlaneGeometry(1.6, track.halfW * 2), new THREE.MeshBasicMaterial({ map: finishTex }));
  fin.rotation.order = 'YXZ'; fin.rotation.set(-Math.PI / 2, -Math.atan2(track.tz[0], track.tx[0]), 0);
  fin.position.set(track.x[0], 0.02, track.z[0]);
  scene.add(fin);
  // pórtico
  const gantry = new THREE.Group();
  const gm2 = new THREE.MeshLambertMaterial({ color: 0x25272c });
  const pw = track.halfW + 3;
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7, 0.6), gm2); p.position.set(0, 3.5, s * pw); gantry.add(p); }
  const banner = canvasTex(512, 64, (c, w, h) => { c.fillStyle = '#c8102e'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 44px Arial'; c.textAlign = 'center'; c.fillText('META · GT3 SERIES', w / 2, 46); }, false);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.4, pw * 2 + 1), [gm2, gm2, gm2, gm2, new THREE.MeshBasicMaterial({ map: banner }), new THREE.MeshBasicMaterial({ map: banner })]);
  beam.position.y = 7.2; gantry.add(beam);
  gantry.position.set(track.x[0], 0, track.z[0]); gantry.rotation.y = -Math.atan2(track.tz[0], track.tx[0]);
  scene.add(gantry);

  // tribunas y edificio de boxes
  const crowd = canvasTex(128, 64, (c, w, h) => { c.fillStyle = '#555a66'; c.fillRect(0, 0, w, h); for (let i = 0; i < 700; i++) { c.fillStyle = `hsl(${R() * 360},70%,${45 + R() * 25}%)`; c.fillRect(R() * w, R() * h, 3, 3); } });
  crowd.repeat.set(10, 1);
  const standMat = new THREE.MeshLambertMaterial({ map: crowd });
  const stand = (u, d, len, side) => {
    const p = track.point(u < 0 ? u + track.length : u, d);
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, 9, 10), standMat);
    const a = Math.atan2(p.tz, p.tx);
    m.position.set(p.x, 4.5, p.z); m.rotation.y = -a;
    scene.add(m);
  };
  stand(-80, -(wallDist + 14), 130, -1);
  stand(160, -(wallDist + 14), 120, -1);
  // edificio de boxes detrás de la calle
  const garage = canvasTex(256, 64, (c, w, h) => { c.fillStyle = '#d9dce2'; c.fillRect(0, 0, w, h); for (let i = 0; i < PIT.boxes; i++) { c.fillStyle = '#20242c'; c.fillRect(i * (w / PIT.boxes) + 3, 14, w / PIT.boxes - 6, h - 14); c.fillStyle = '#d02020'; c.fillRect(i * (w / PIT.boxes) + 3, 8, w / PIT.boxes - 6, 6); } }, false);
  const gb = new THREE.Mesh(new THREE.BoxGeometry(PIT.boxes * PIT.boxSpacing, 6, 8), [new THREE.MeshLambertMaterial({ color: 0xcfd2d8 }), new THREE.MeshLambertMaterial({ color: 0xcfd2d8 }), new THREE.MeshLambertMaterial({ color: 0x777777 }), new THREE.MeshLambertMaterial({ color: 0x777777 }), new THREE.MeshLambertMaterial({ map: garage }), new THREE.MeshLambertMaterial({ color: 0xcfd2d8 })]);
  { const p = track.point(0, PIT.P + PIT.halfW + 4.5); gb.position.set(p.x, 3, p.z); gb.rotation.y = -Math.atan2(p.tz, p.tx) + Math.PI; }
  scene.add(gb);

  // árboles (instanciados)
  const trunkG = new THREE.CylinderGeometry(0.25, 0.35, 2.2, 5); trunkG.translate(0, 1.1, 0);
  const crownG = new THREE.ConeGeometry(2, 6, 7); crownG.translate(0, 5, 0);
  const count = quality > 0 ? 420 : 200;
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshLambertMaterial({ color: 0x5a3b22 }), count);
  const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshLambertMaterial({ color: track.sky === 'sunset' ? 0x5f7a3a : 0x2f6b34 }), count);
  const m4 = new THREE.Matrix4(), sc = new THREE.Vector3(), q = new THREE.Quaternion(), ps = new THREE.Vector3();
  let placed = 0, tries = 0;
  const sub = []; for (let i = 0; i < track.n; i += 4) sub.push(i);
  while (placed < count && tries < count * 40) {
    tries++;
    const i = sub[Math.floor(R() * sub.length)];
    const d = (R() < 0.5 ? -1 : 1) * (wallDist + 6 + R() * 160);
    const x = track.x[i] + track.rx[i] * d, z = track.z[i] + track.rz[i] * d;
    let ok = true;
    for (let k = 0; k < sub.length; k += 2) { const j = sub[k]; if (Math.hypot(x - track.x[j], z - track.z[j]) < wallDist + 4) { ok = false; break; } }
    if (!ok) continue;
    const s = 0.7 + R() * 0.9;
    ps.set(x, 0, z); sc.set(s, s * (0.9 + R() * 0.5), s);
    m4.compose(ps, q, sc);
    trunks.setMatrixAt(placed, m4); crowns.setMatrixAt(placed, m4); placed++;
  }
  trunks.count = crowns.count = placed;
  scene.add(trunks, crowns);

  // colinas lejanas
  const hillMat = new THREE.MeshLambertMaterial({ color: track.sky === 'overcast' ? 0x56655a : 0x4f7a5a });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, r = 1300 + R() * 400;
    const h = new THREE.Mesh(new THREE.ConeGeometry(250 + R() * 300, 150 + R() * 300, 7), hillMat);
    h.position.set(Math.cos(a) * r + 100, 60, Math.sin(a) * r + 100); scene.add(h);
  }
  scene.userData = { sky, sun };
  return scene;
}

function pitBuild(track, tex) {
  const g = pitRibbon(track, 0.012);
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex }));
}

// Minimapa
export function drawMinimap(ctx, track, cars, w, h) {
  if (!track._mm) {
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (let i = 0; i < track.n; i++) { minx = Math.min(minx, track.x[i]); maxx = Math.max(maxx, track.x[i]); minz = Math.min(minz, track.z[i]); maxz = Math.max(maxz, track.z[i]); }
    const sc = Math.min((w - 24) / (maxx - minx), (h - 24) / (maxz - minz));
    const m = { minx, minz, sc, ox: (w - (maxx - minx) * sc) / 2, oz: (h - (maxz - minz) * sc) / 2 };
    const X = (x) => m.ox + (x - m.minx) * m.sc, Z = (z) => m.oz + (z - m.minz) * m.sc;
    // capa estática (fondo + pista + boxes + salida) en un canvas aparte
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d');
    c.fillStyle = 'rgba(10,14,22,0.62)'; c.beginPath(); c.roundRect(0, 0, w, h, 14); c.fill();
    c.lineJoin = 'round'; c.lineCap = 'round';
    const trace = () => { c.beginPath(); for (let i = 0; i <= track.n; i += 3) { const j = i % track.n; if (i === 0) c.moveTo(X(track.x[j]), Z(track.z[j])); else c.lineTo(X(track.x[j]), Z(track.z[j])); } c.closePath(); };
    trace(); c.lineWidth = 9; c.strokeStyle = 'rgba(0,0,0,0.75)'; c.stroke();
    trace(); c.lineWidth = 6; c.strokeStyle = '#d7dbe3'; c.stroke();
    trace(); c.lineWidth = 3.4; c.strokeStyle = '#4a4f5a'; c.stroke();
    // pit lane
    c.beginPath(); let first = true;
    for (let u = -PIT.laneHalf - PIT.ramp; u <= PIT.laneHalf + PIT.ramp; u += 6) {
      const s = ((u % track.length) + track.length) % track.length; const p = track.point(s, track.pitOffset(u));
      if (first) { c.moveTo(X(p.x), Z(p.z)); first = false; } else c.lineTo(X(p.x), Z(p.z));
    }
    c.lineWidth = 2.2; c.strokeStyle = '#ffd400'; c.stroke();
    // línea de salida/meta
    const p0 = track.point(0, 0), p1a = track.point(0, -track.halfW), p1b = track.point(0, track.halfW);
    c.beginPath(); c.moveTo(X(p1a.x), Z(p1a.z)); c.lineTo(X(p1b.x), Z(p1b.z)); c.lineWidth = 3; c.strokeStyle = '#fff'; c.setLineDash([2, 2]); c.stroke(); c.setLineDash([]);
    c.fillStyle = '#fff'; c.font = 'bold 10px Arial'; c.fillText('S/F', X(p0.x) + 5, Z(p0.z) - 6);
    track._mm = m; track._mmCv = cv;
  }
  const m = track._mm;
  const X = (x) => m.ox + (x - m.minx) * m.sc, Z = (z) => m.oz + (z - m.minz) * m.sc;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(track._mmCv, 0, 0);
  const list = cars.slice().sort((a, b) => (a.player ? 1 : 0) - (b.player ? 1 : 0));
  for (const c of list) {
    const x = X(c.x), z = Z(c.z);
    if (c.player) {
      ctx.save(); ctx.translate(x, z); ctx.rotate(c.yaw || 0);
      ctx.fillStyle = '#ffd400'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-5, 5); ctx.lineTo(-2.5, 0); ctx.lineTo(-5, -5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    } else {
      ctx.fillStyle = c.color || '#f55'; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(x, z, 3.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
}
