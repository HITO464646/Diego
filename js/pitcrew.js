// Equipo de boxes: mecánicos que esperan, suben el auto, cambian las ruedas, cargan combustible
// y un jefe con cartel "PARE". Todo es visual: el tiempo lo maneja race.js.
import * as THREE from './vendor/three.module.js';

const lerp = (a, b, t) => a + (b - a) * t;
const cl = (x, a, b) => Math.max(a, Math.min(b, x));
const ease = (t) => { t = cl(t, 0, 1); return t * t * (3 - 2 * t); };

const M = {};
const mat = (k, f) => (M[k] || (M[k] = f()));

function person(suit, helmet) {
  const root = new THREE.Group();
  const hip = new THREE.Group(); root.add(hip);
  const suitM = new THREE.MeshLambertMaterial({ color: suit });
  const dark = mat('pdark', () => new THREE.MeshLambertMaterial({ color: 0x1a1c22 }));
  const helm = new THREE.MeshLambertMaterial({ color: helmet });
  const skin = mat('pskin', () => new THREE.MeshLambertMaterial({ color: 0xe0b090 }));
  const legs = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(0, 0, s * 0.1);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.78, 0.16), dark); m.position.y = -0.39; g.add(m);
    hip.add(g); legs.push(g);
  }
  const torso = new THREE.Group(); hip.add(torso);
  const tb = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.58, 0.42), suitM); tb.position.y = 0.29; torso.add(tb);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), helm); head.position.y = 0.72; torso.add(head);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.18), dark); visor.position.set(0.09, 0.72, 0); torso.add(visor);
  const arms = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(0, 0.52, s * 0.27);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.55, 0.11), suitM); m.position.y = -0.26; g.add(m);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), skin); h.position.y = -0.55; g.add(h);
    torso.add(g); arms.push(g);
  }
  const p = { root, hip, torso, legs, arms, ph: 0 };
  // k = agachado (0..1), lift = brazos arriba (0..1), walk = fase de caminata
  p.pose = (k, armUp, moving, dt) => {
    p.ph += moving ? dt * 9 : 0;
    const sw = moving ? Math.sin(p.ph) * 0.55 : 0;
    hip.position.y = lerp(0.8, 0.46, k) + (moving ? Math.abs(Math.sin(p.ph)) * 0.04 : 0);
    legs[0].rotation.z = sw + k * 1.1; legs[1].rotation.z = -sw + k * 1.1;
    legs[0].scale.y = legs[1].scale.y = lerp(1, 0.7, k);
    torso.rotation.z = -0.5 * k;
    arms[0].rotation.z = -sw * 0.8 - 1.2 * k - armUp * 1.5; arms[1].rotation.z = sw * 0.8 - 1.2 * k - armUp * 1.5;
  };
  return p;
}

function wheelProp(r, isNew) {
  const g = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.3, 18), mat('tyre', () => new THREE.MeshLambertMaterial({ color: 0x141414 })));
  tyre.rotation.x = Math.PI / 2; g.add(tyre);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, 0.31, 14), mat('prim', () => new THREE.MeshLambertMaterial({ color: 0xb8b8c0 })));
  rim.rotation.x = Math.PI / 2; g.add(rim);
  if (isNew) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(r * 0.8, 0.02, 6, 24), new THREE.MeshBasicMaterial({ color: 0xffd400 }));
    band.position.z = 0.16; g.add(band);
    const b2 = band.clone(); b2.position.z = -0.16; g.add(b2);
  }
  return g;
}

function signTex(txt, bg, fg) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.beginPath(); x.arc(64, 64, 62, 0, 7); x.fill();
  x.strokeStyle = '#fff'; x.lineWidth = 6; x.beginPath(); x.arc(64, 64, 56, 0, 7); x.stroke();
  x.fillStyle = fg; x.font = `bold ${txt.length > 5 ? 26 : 38}px Arial`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 64, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// recorre una lista de waypoints [[t, x, z], ...] con suavizado; devuelve [x, z, moving, angle]
function path(t, pts) {
  if (t <= pts[0][0]) return [pts[0][1], pts[0][2], false, null];
  for (let i = 1; i < pts.length; i++) {
    if (t <= pts[i][0]) {
      const a = pts[i - 1], b = pts[i], f = (t - a[0]) / Math.max(1e-4, b[0] - a[0]);
      const dx = b[1] - a[1], dz = b[2] - a[2];
      const mv = dx * dx + dz * dz > 1e-4;
      return [lerp(a[1], b[1], ease(f)), lerp(a[2], b[2], ease(f)), mv, mv ? Math.atan2(dz, dx) : null];
    }
  }
  const l = pts[pts.length - 1]; return [l[1], l[2], false, null];
}

export class PitCrew {
  /** idle: lista de 6 posiciones mundo [x,z] donde esperan. */
  constructor(scene, idle, teamColor = 0x2b8cff) {
    this.scene = scene; this.idle = idle; this.active = false; this.done = false; this.lift = 0;
    this.root = new THREE.Group(); scene.add(this.root);
    this.people = [];
    const suits = [teamColor, teamColor, teamColor, teamColor, 0xffd400, 0xff7a00];
    for (let i = 0; i < 6; i++) {
      const p = person(suits[i], i === 5 ? 0xffffff : 0xdddddd);
      p.pos = [idle[i][0], idle[i][1]]; p.ang = 0; p.crouch = 0; p.up = 0; p.moving = false;
      this.root.add(p.root); this.people.push(p);
    }
    // cartel
    this.sign = new THREE.Group(); this.root.add(this.sign);
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.6, 0.04), new THREE.MeshLambertMaterial({ color: 0x222222 })); pole.position.y = 0.8; this.sign.add(pole);
    this.stopTex = signTex('PARE', '#d01818', '#fff'); this.goTex = signTex('ADELANTE', '#1a9a3a', '#fff');
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(0.34, 24), new THREE.MeshBasicMaterial({ map: this.stopTex, side: THREE.DoubleSide }));
    this.disc.position.set(0, 1.75, 0); this.disc.rotation.y = -Math.PI / 2; this.sign.add(this.disc);
    this.sign.visible = false;
    // ruedas auxiliares
    this.props = [];
    // gato, tanque y manguera
    this.jacks = [0, 1].map(() => { const j = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.3), new THREE.MeshLambertMaterial({ color: 0xcc2222 })); j.visible = false; this.root.add(j); return j; });
    this.tank = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.8, 0.5), new THREE.MeshLambertMaterial({ color: 0xdd2020 })); this.tank.visible = false; this.root.add(this.tank);
    this.hose = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 6), new THREE.MeshLambertMaterial({ color: 0x111111 })); this.hose.visible = false; this.root.add(this.hose);
    this.setIdle();
  }

  setIdle() {
    this.people.forEach((p, i) => { p.pos = [this.idle[i][0], this.idle[i][1]]; p.moving = false; p.crouch = 0; p.up = 0; });
    this.faceIdle = true;
  }

  /** car: modelo (wheels), ph: fisica (x,z,yaw), plan: {tyres, fuel} */
  start(model, ph, plan) {
    this.model = model; this.plan = plan; this.t = 0; this.active = true; this.done = false;
    this.cx = ph.x; this.cz = ph.z; this.yaw = ph.yaw;
    this.fwd = [Math.cos(ph.yaw), Math.sin(ph.yaw)]; this.rgt = [-Math.sin(ph.yaw), Math.cos(ph.yaw)];
    const toL = (x, z) => { const dx = x - this.cx, dz = z - this.cz; return [dx * this.fwd[0] + dz * this.fwd[1], dx * this.rgt[0] + dz * this.rgt[1]]; };
    this.toW = (lx, lz) => [this.cx + this.fwd[0] * lx + this.rgt[0] * lz, this.cz + this.fwd[1] * lx + this.rgt[1] * lz];
    const W = model.wheels.map((w) => ({ x: w.steer.position.x, z: w.steer.position.z, r: model.wheelR }));
    const th = Math.abs(W[0].z);
    this.W = W;
    const idleL = this.idle.map((p) => toL(p[0], p[1]));
    this.sched = [];
    // 4 mecánicos de rueda
    const tyres = plan.tyres;
    const tw0 = 1.3;
    for (let k = 0; k < 4; k++) {
      const w = W[k], s = Math.sign(w.z) || 1;
      const A = [w.x, s * (th + 0.78)], B = [w.x + (w.x > 0 ? 0.6 : -0.6), s * 2.7];
      const tw = tw0 + 0.12 * k;
      const via = [3.4, s < 0 ? -2.4 : 2.6];
      const idl = idleL[k];
      const pts = [[0, idl[0], idl[1]]];
      pts.push([0.55, via[0], via[1] > 0 && s < 0 ? 2.8 : via[1]]);
      if (s < 0) pts.push([0.9, via[0], -2.6]);
      pts.push([1.2, A[0], A[1]]);
      let end = 1.2;
      if (tyres) {
        pts.push([tw + 1.0, A[0], A[1]]);                  // agachado hasta aquí
        pts.push([tw + 1.5, B[0], B[1]]);                  // lleva la vieja
        pts.push([tw + 1.8, B[0], B[1]]);
        pts.push([tw + 2.4, A[0], A[1]]);                  // trae la nueva
        pts.push([tw + 3.4, A[0], A[1]]);
        end = tw + 3.5;
      }
      this.sched.push({ kind: 'wheel', k, pts, A, B, s, tw, end, idl });
    }
    // combustible
    const fuelDur = plan.fuel > 0 ? Math.max(1.6, plan.fuel / 9) : 0;
    const F = [-1.0, th + 1.0];
    const fidl = idleL[4];
    this.sched.push({ kind: 'fuel', pts: [[0, fidl[0], fidl[1]], [1.1, F[0], F[1]]], F, dur: fuelDur, end: 1.2 + fuelDur + 0.3, idl: fidl });
    // cartel
    const S = [4.9, 1.5];
    const sidl = idleL[5];
    this.sched.push({ kind: 'sign', pts: [[0, sidl[0], sidl[1]], [1.2, S[0], S[1]]], S, end: 1.3, idl: sidl });
    const need = Math.max(1.3, tyres ? tw0 + 0.12 * 3 + 3.5 : 1.3, plan.fuel > 0 ? 1.2 + fuelDur + 0.3 : 1.3);
    this.tServ = need + 0.15;        // fin del trabajo
    this.tRelease = 1.4;             // regreso a puestos
    this.tLower = 0.6;               // el auto baja
    this.total = this.tServ + this.tRelease + this.tLower;
    // props
    this.props.forEach((p) => this.root.remove(p)); this.props = [];
    this.carried = []; this.dropped = [];
    for (let k = 0; k < 4; k++) {
      const c = wheelProp(W[k].r, false); c.visible = false; this.root.add(c); this.props.push(c);
      const n = wheelProp(W[k].r, true); n.visible = false; this.root.add(n); this.props.push(n);
      const d = wheelProp(W[k].r, false); d.visible = false; this.root.add(d); this.props.push(d);
      this.carried.push({ old: c, nw: n }); this.dropped.push(d);
    }
    this.disc.material.map = this.stopTex;
    this.sign.visible = true; this.sign.userData.up = 0;
    // tanque, gatos
    const tk = this.toW(-2.4, th + 2.6); this.tank.position.set(tk[0], 0.4, tk[1]); this.tank.visible = plan.fuel > 0;
    this.jacks[0].position.set(...(() => { const p = this.toW(1.3, 0); return [p[0], 0.1, p[1]]; })());
    this.jacks[1].position.set(...(() => { const p = this.toW(-1.2, 0); return [p[0], 0.1, p[1]]; })());
    this.jacks.forEach((j) => { j.rotation.y = -ph.yaw; j.visible = false; });
    this.stage = 'subir';
    this.faceIdle = false;
  }

  update(dt) {
    if (!this.active) return;
    this.t += dt;
    const t = this.t, ts = this.tServ;
    const rel = t - ts;                                   // tiempo desde que acaba el servicio
    // elevación del auto
    const liftIn = ease(t / 0.9), liftOut = ease(1 - (rel - this.tRelease) / this.tLower);
    this.lift = 0.13 * (rel < this.tRelease ? liftIn : cl(liftOut, 0, 1));
    this.jacks.forEach((j) => { j.visible = this.lift > 0.01; j.scale.y = Math.max(0.1, this.lift / 0.13); j.position.y = this.lift * 0.5 + 0.02; });
    const lookC = (x, z) => Math.atan2(this.cz - z, this.cx - x);
    for (let i = 0; i < this.sched.length; i++) {
      const sc = this.sched[i];
      const P = this.people[sc.kind === 'wheel' ? sc.k : sc.kind === 'fuel' ? 4 : 5];
      let lx, lz, moving, ang, crouch = 0, up = 0;
      if (rel < 0) {
        const r = path(t, sc.pts); [lx, lz, moving, ang] = r;
        if (sc.kind === 'wheel' && this.plan.tyres) {
          const tt = t - sc.tw;
          // agachado: antes de retirar y al colocar
          if (tt > 0 && tt < 1.0) crouch = ease(tt / 0.4) * (tt > 0.8 ? 1 - ease((tt - 0.8) / 0.2) : 1);
          else if (tt >= 2.4 && tt < 3.4) crouch = ease((tt - 2.4) / 0.4) * (tt > 3.2 ? 1 - ease((tt - 3.2) / 0.2) : 1);
          this.wheelProps(sc, tt);
        }
        if (sc.kind === 'fuel') {
          if (t > 1.2 && t < 1.2 + sc.dur) crouch = 0.25;
        }
        if (sc.kind === 'sign') { this.sign.userData.up = ease((t - 1.0) / 0.4); up = this.sign.userData.up; }
      } else {
        // regreso a puestos
        const f = path(Math.min(rel, this.tRelease), this.retreatPts(sc, rel)); [lx, lz, moving, ang] = f;
        if (sc.kind === 'sign') { this.sign.userData.up = 1 - ease((rel - 0.5) / 0.6); up = this.sign.userData.up; }
        if (sc.kind === 'wheel') this.wheelProps(sc, 99);
      }
      if (sc.kind === 'fuel') this.updateHose(sc, rel < 0 && t > 1.2 && t < 1.2 + sc.dur, P, lx, lz);
      const [wx, wz] = this.toW(lx, lz);
      P.root.position.set(wx, this.lift * (rel < 0 && !moving ? 0 : 0), wz);
      // dirección: en local -> mundo
      let face;
      if (moving && ang != null) {
        const dxw = this.fwd[0] * Math.cos(ang) + this.rgt[0] * Math.sin(ang), dzw = this.fwd[1] * Math.cos(ang) + this.rgt[1] * Math.sin(ang);
        face = Math.atan2(dzw, dxw);
      } else face = lookC(wx, wz);
      P.root.rotation.y = -face;
      P.pose(crouch, up, moving, dt);
      if (sc.kind === 'sign') this.placeSign(wx, wz, P);
    }
    // texto del cartel
    if (rel >= 0 && this.disc.material.map !== this.goTex) { this.disc.material.map = this.goTex; this.disc.material.needsUpdate = true; }
    this.sign.visible = this.sign.userData.up > 0.02;
    // etapa para mensajes
    this.stage = rel >= this.tRelease ? 'bajando' : rel >= 0 ? 'listo' : t < 1.3 ? 'subir' : (this.plan.fuel > 0 && (!this.plan.tyres || t > 1.4) ? 'servicio' : 'servicio');
    if (t >= this.total) { this.active = false; this.done = true; this.lift = 0; this.finish(); }
  }

  retreatPts(sc, rel) {
    // desde donde terminó hasta su puesto, pasando por delante del auto si estaba del lado izquierdo
    const end = sc.pts[sc.pts.length - 1];
    let here = [end[1], end[2]];
    if (sc.kind === 'wheel') here = [sc.A[0], sc.A[1]];
    const pts = [[0, here[0], here[1]]];
    const left = here[1] < 0;
    if (left) { pts.push([0.4, 3.4, -2.6]); pts.push([0.8, 3.4, 2.8]); }
    else pts.push([0.4, here[0], here[1]]);
    pts.push([this.tRelease, sc.idl[0], sc.idl[1]]);
    if (sc.kind === 'sign') { pts.length = 0; pts.push([0, here[0], here[1]], [0.5, here[0], here[1]], [this.tRelease, sc.idl[0], sc.idl[1]]); }
    return pts;
  }

  wheelProps(sc, tt) {
    const k = sc.k, w = this.W[k], mw = this.model.wheels[k];
    const [px, pz] = this.toW(sc.A[0], sc.A[1]);
    const P = this.people[k];
    const hand = (lx, lz, h) => { const [x, z] = this.toW(lx, lz); return [x, z, h]; };
    const old = this.carried[k].old, nw = this.carried[k].nw, drop = this.dropped[k];
    let carOld = false, carNew = false, dropped = false, hide = false;
    if (!this.plan.tyres) return;
    if (tt >= 99) { hide = false; dropped = true; }
    else if (tt < 1.0) { hide = false; }
    else if (tt < 1.5) { hide = true; carOld = true; }
    else if (tt < 1.8) { hide = true; dropped = true; }
    else if (tt < 2.4) { hide = true; dropped = true; carNew = true; }
    else if (tt < 3.0) { hide = true; dropped = true; carNew = true; }
    else { hide = false; dropped = true; }
    mw.steer.visible = !hide;
    drop.visible = dropped;
    const [bx, bz] = this.toW(sc.B[0] + (sc.s < 0 ? -0.1 : 0.1), sc.B[1] + sc.s * 0.8);
    drop.position.set(bx, w.r, bz); drop.rotation.set(0, -this.yaw, 0);
    const place = (obj, on) => {
      obj.visible = on; if (!on) return;
      // frente al mecánico, a la altura de la cintura
      const x = P.root.position.x, z = P.root.position.z, a = -P.root.rotation.y;
      obj.position.set(x + Math.cos(a) * 0.35, 0.55, z + Math.sin(a) * 0.35);
      obj.rotation.set(0, -a + Math.PI / 2, 0);
    };
    place(old, carOld); place(nw, carNew);
    // la nueva rueda se ve en el auto al terminar
    if (tt >= 3.0 && tt < 99) { /* visible por hide=false */ }
  }

  placeSign(wx, wz, P) {
    const up = this.sign.userData.up;
    this.sign.position.set(wx - this.fwd[0] * 0.05 + this.rgt[0] * 0.2, 0, wz + this.rgt[1] * 0.2 - this.fwd[1] * 0.05);
    this.sign.rotation.y = -this.yaw;
    this.sign.scale.setScalar(Math.max(0.01, up));
  }

  updateHose(sc, on, P, lx, lz) {
    this.hose.visible = on;
    if (!on) return;
    const a = this.tank.position;
    const [hx, hz] = this.toW(lx, lz);
    const b = new THREE.Vector3(hx, 0.95, hz);
    const target = new THREE.Vector3(...(() => { const p = this.toW(-0.9, this.W[0] ? Math.abs(this.W[0].z) * 0.9 : 0.8); return [p[0], 0.95, p[1]]; })());
    // manguera: del tanque al mecánico, y este al auto (se dibuja solo el primer tramo + una boquilla corta)
    const mid = b.clone();
    const dir = mid.clone().sub(new THREE.Vector3(a.x, 0.6, a.z));
    const len = dir.length();
    this.hose.position.copy(new THREE.Vector3(a.x, 0.6, a.z).add(dir.clone().multiplyScalar(0.5)));
    this.hose.scale.set(1, len, 1);
    this.hose.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    P.arms[0].rotation.z = -1.4; void target;
  }

  finish() {
    this.model.wheels.forEach((w) => { w.steer.visible = true; });
    this.carried.forEach((c) => { c.old.visible = false; c.nw.visible = false; });
    this.hose.visible = false; this.sign.visible = false; this.jacks.forEach((j) => { j.visible = false; });
    this.people.forEach((p, i) => { p.pos = [this.idle[i][0], this.idle[i][1]]; p.root.position.set(p.pos[0], 0, p.pos[1]); p.pose(0, 0, false, 0); });
  }

  /** coloca al equipo en sus puestos de espera, mirando hacia el carril. */
  placeIdle(faceX, faceZ) {
    this.people.forEach((p, i) => {
      p.root.position.set(this.idle[i][0], 0, this.idle[i][1]);
      p.root.rotation.y = -Math.atan2(faceZ - this.idle[i][1], faceX - this.idle[i][0]);
      p.pose(0, 0, false, 0);
    });
  }
}
