// Sesión de carrera: pista, autos, IA, vueltas, boxes, penalizaciones, cámaras y HUD.
import * as THREE from './vendor/three.module.js';
import { Track, PIT } from './track.js';
import { buildTrackScene, drawMinimap } from './trackview.js';
import { CarPhys, CAR_SPECS, ASSIST_PRESETS } from './carphys.js';
import { AIDriver } from './ai.js';
import { buildCar, buildCockpit, drawDash } from './carmodel.js';
import { PitCrew } from './pitcrew.js';
import { makeEnv } from './carmodel.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { S, DRIVERS, RIVAL_TEAMS } from './career.js';
import { clamp, lerp, rng, fmtTime, fmtGap } from './util.js';

const DT = 1 / 120;
const PIT_LIMIT = 22.0; // m/s (~79 km/h)

const wrapD = (a, b, L) => { let d = a - b; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; return d; };

export class Race {
  constructor(renderer, cfg) {
    this.r = renderer;
    this.cfg = cfg;
    this.kind = cfg.kind; // practice | qualy | race | tournament
    this.track = new Track(cfg.trackId, !!cfg.rev);
    const q = S.settings.quality;
    this.scene = buildTrackScene(this.track, q);
    this.scene.environment = makeEnv(); this.scene.environmentIntensity = 0.9;
    this.camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.08, 3500);
    this.rear = new THREE.PerspectiveCamera(48, 3.2, 0.1, 1500);
    this.R = rng((Date.now() & 0xffff) + 11);
    this.cars = []; this.paused = false; this.t = 0; this.acc = 0; this.state = 'grid'; this.light = 0; this.lightT = 0; this.goDelay = 1 + this.R() * 1.2;
    this.camMode = S.settings.cam || 'cockpit';
    this.hudT = 0; this.pitRequest = false; this.finishedAt = null; this.done = false;
    this.laps = cfg.laps || 0;
    this.bestProfile = null; this.curProfile = new Float32Array(120).fill(NaN); this.bestLap = null; this.bestLapTime = Infinity;
    this.msg = ''; this.msgT = 0; this.lookYaw = 0; this.shake = 0;
    this.practice = this.kind === 'practice' || this.kind === 'qualy';
    this.pitState = null;
    this._build();
    this.mmCtx = document.getElementById('minimap').getContext('2d');
    this.mirrorEl = document.getElementById('mirror');
  }

  _build() {
    const t = this.track, cfg = this.cfg;
    const spec = CAR_SPECS.gt3;
    const assists = { ...ASSIST_PRESETS[S.settings.assist || 'normal'] };
    const team = cfg.team || { color: '#2b8cff', accent: '#ffffff', number: 7, power: 1, grip: 1, name: 'Sim' };
    const nAI = this.kind === 'practice' || this.kind === 'qualy' ? 0 : cfg.grid || 10;
    const total = nAI + 1;
    const fuel = this.practice ? 40 : clamp((this.laps + 1) * 3.2 + 6, 20, 100);
    // orden de parrilla
    const pStart = clamp(cfg.startPos ?? total - 1, 0, total - 1);
    const names = DRIVERS.slice().sort(() => this.R() - 0.5);
    const lo = cfg.skill ? cfg.skill[0] : 0.88, hi = cfg.skill ? cfg.skill[1] : 0.98;
    let aiIdx = 0;
    const lineup = [];
    for (let i = 0; i < total; i++) lineup.push(i === pStart ? 'P' : 'A');
    const boxes = [...Array(PIT.boxes).keys()];
    const pBox = 4; this.playerBox = pBox;
    const aiBoxes = boxes.filter((b) => b !== pBox);
    lineup.forEach((who, row) => {
      const s = t.length - 9 - row * 8.5;
      const d = row % 2 ? 3.1 : -3.1;
      const p = t.point(s, d);
      let phys, ai = null, name, color, accent, number, player = false;
      if (who === 'P') {
        player = true; name = cfg.playerName || 'Tú'; color = team.color; accent = team.accent; number = team.number;
        phys = new CarPhys(spec, { powerMul: team.power, gripMul: team.grip, assists, fuel, wearRate: cfg.wearRate ?? 1.3 });
      } else {
        const skill = lerp(lo, hi, this.R());
        name = names[aiIdx % names.length];
        const rt = RIVAL_TEAMS[aiIdx % RIVAL_TEAMS.length]; color = rt[0]; accent = rt[1]; number = 2 + aiIdx * 3 + Math.floor(this.R() * 3);
        phys = new CarPhys(spec, { powerMul: 1, gripMul: 1, assists: { abs: true, tc: 2, auto: true, stab: 0.4, steerAssist: 0.5 }, fuel: fuel + 4, wearRate: cfg.wearRate ?? 1.3 });
        ai = new AIDriver(t, skill, spec, { pitLap: 1 + Math.floor(this.R() * Math.max(1, this.laps - 2)), box: aiBoxes[aiIdx % aiBoxes.length] });
        ai.skill0 = skill;
        aiIdx++;
      }
      phys.reset(p.x, p.z, p.hdg);
      const model = buildCar({ type: 'gt3', color, accent, number });
      this.scene.add(model.group);
      const c = { name, player, phys, ai, model, color, idx: -1, prog: s - t.length, lastS: s, lapIdx: -1, lapStart: 0, lapTimes: [], best: Infinity, finished: false, finishTime: 0, pits: 0, pen: 0, startRow: row, loc: null, inp: { steer: 0, throttle: 0, brake: 1 }, stuckT: 0, pitStops: 0, offT: 0, warns: 0, wasOff: false };
      model.update({ x: phys.x, z: phys.z, yaw: phys.yaw, ax: 0, ay: 0, wheelRot: 0, steer: 0 }, 0.01);
      this.cars.push(c);
      if (player) { this.player = c; buildCockpit(model); }
    });
    this.player.model.group.visible = true;
    this.setCamera(this.camMode);
    // marca del box propio
    const bp = t.point(((t.pitBoxU(pBox) % t.length) + t.length) % t.length, PIT.P + 1.9);
    const mk = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.4), new THREE.MeshBasicMaterial({ color: 0x20e060, transparent: true, opacity: 0.5, depthWrite: false }));
    mk.rotation.x = -Math.PI / 2; mk.rotation.z = Math.atan2(bp.tz, bp.tx); mk.position.set(bp.x, 0.05, bp.z);
    mk.rotation.order = 'YXZ'; mk.rotation.set(-Math.PI / 2, -Math.atan2(bp.tz, bp.tx), 0);
    this.scene.add(mk);
    // conos de pit del equipo (decoración): mecánicos
    for (let i = 0; i < PIT.boxes; i++) {
      const uu = ((t.pitBoxU(i) % t.length) + t.length) % t.length;
      if (i === pBox) {
        const idle = [];
        for (let k = 0; k < 6; k++) { const q = t.point((uu + (k - 2.5) * 1.15 + t.length) % t.length, PIT.P + PIT.halfW + 1.9); idle.push([q.x, q.z]); }
        this.crew = new PitCrew(this.scene, idle, new THREE.Color(this.player.color).getHex());
        const q = t.point(uu, PIT.P); this.crew.placeIdle(q.x, q.z);
        continue;
      }
      const p = t.point(uu, PIT.P + PIT.halfW + 1.2);
      const crew = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 1.5, 8), new THREE.MeshLambertMaterial({ color: 0xdd5533 }));
      crew.position.set(p.x, 0.75, p.z); this.scene.add(crew);
    }
    if (this.kind === 'practice' || this.kind === 'qualy') {
      this.state = 'run'; this.player.inp = { steer: 0, throttle: 0, brake: 0 };
      this.player.phys.reset(...(() => { const p = t.point(t.length - 20, 0); return [p.x, p.z, p.hdg]; })());
      this.player.prog = -20; this.player.lastS = t.length - 20;
    } else {
      UI.show('r-lights', true);
    }
    ['b-up', 'b-dn'].forEach((id) => document.getElementById(id).classList.toggle('hidden', !!assists.auto));
    Sound.resume(); Sound.startEngine('gt3');
  }

  setCamera(m) {
    this.camMode = m; S.settings.cam = m;
    const p = this.player;
    p.model.cockpit.visible = m === 'cockpit';
    p.model.cockpit.userData.roll && (p.model.cockpit.userData.roll.visible = true);
    p.model.bodyMesh.visible = m !== 'cockpit' || true;
    p.model.cabinMesh.visible = m !== 'cockpit';
  }
  cycleCamera() { const o = ['cockpit', 'hood', 'chase']; this.setCamera(o[(o.indexOf(this.camMode) + 1) % o.length]); }

  message(t, sec = 2.5, color = '#fff') { this.msg = t; this.msgT = sec; const el = document.getElementById('r-msg'); el.textContent = t; el.style.color = color; }

  // ---------------- Actualización ----------------
  update(dt) {
    if (this.paused || this.done) return;
    if (Input.take('camera')) this.cycleCamera();
    if (Input.take('pit') && !this.practice) { this.pitRequest = !this.pitRequest; this.message(this.pitRequest ? 'BOXES: entras esta vuelta' : 'Boxes cancelado', 1.8, '#ffd400'); }
    if (Input.take('limiter')) { this.player.phys.limiterOn = !this.player.phys.limiterOn; }
    if (Input.take('reset')) this.resetPlayer();
    this.acc += Math.min(dt, 0.1);
    let steps = 0;
    while (this.acc >= DT && steps < 12) { this.acc -= DT; steps++; this.step(DT); }
    this.msgT -= dt; if (this.msgT < 0 && this.msg) { this.msg = ''; document.getElementById('r-msg').textContent = ''; }
    if (this.crew && this.crew.active) {
      this.crew.update(dt); this.player.model.lift = this.crew.lift;
      const st = this.crew.stage, tx = { subir: '🛠 Elevando el auto…', servicio: this.pitPlan.tyres && this.pitPlan.fuel ? '🛠 Neumáticos y combustible…' : this.pitPlan.tyres ? '🛠 Cambiando neumáticos…' : '🛠 Cargando combustible…', listo: '✅ Listo, el equipo se retira', bajando: '⬇ Bajando el auto…' }[st];
      if (tx && tx !== this.pitMsgStage) { this.pitMsgStage = tx; this.message(tx, 30, st === 'listo' || st === 'bajando' ? '#4dff88' : '#ffd400'); }
      if (this.crew.done) this.endPitService();
    }
    this.updateVisuals(dt);
    this.hudT += dt; if (this.hudT > 0.07) { this.hudT = 0; this.updateHud(); }
  }

  step(dt) {
    this.t += dt;
    if (this.state === 'grid') {
      this.lightT += dt;
      const n = Math.min(5, Math.floor(this.lightT / 0.9));
      if (n !== this.light) { this.light = n; document.querySelectorAll('#r-lights i').forEach((e, i) => e.classList.toggle('on', i < n)); if (n > 0) Sound.light(); }
      if (this.lightT > 4.5 + this.goDelay) { this.state = 'run'; this.t = 0; UI.show('r-lights', false); Sound.go(); this.message('¡GO GO GO!', 1.5, '#4dff88'); for (const c of this.cars) c.lapStart = 0; }
    }
    const running = this.state === 'run';
    const T = this.track;
    // entradas
    for (const c of this.cars) {
      if (c.player) {
        if (!running || this.pitState === 'stopped') c.inp = { steer: 0, throttle: running ? 0 : Input.throttle, brake: 1, shiftUp: false, shiftDown: false, noRev: true };
        else {
          c.inp = { steer: Input.steer, throttle: Input.throttle, brake: Input.brake, shiftUp: Input.take('shiftUp'), shiftDown: Input.take('shiftDown') };
        }
        if (c.phys.limiterOn && c.pitLane) { const over = c.phys.speed - PIT_LIMIT; if (over > -1) { c.inp.throttle *= clamp(-over / 3, 0, 1); if (over > 0.5) c.inp.brake = Math.max(c.inp.brake, clamp(over / 4, 0.1, 0.6)); } }
        if (this.pitState === 'stopped') { c.inp.brake = 1; c.inp.throttle = 0; c.inp.noRev = true; }
      } else if (c.ai) {
        if (running && this.cfg.aiPits && c.ai.mode === 'race' && !c.ai.pitDone && c.lapIdx >= c.ai.pitLap && c.loc) {
          const u = T.uOf(c.loc.i);
          if (u < -250 && u > -296) { c.ai.mode = 'pit'; c.ai.pitStopTime = 3.5 + this.R() * 1.5; c.ai.pitTimer = 0; c.pitStops++; }
        }
        if (!running) c.inp = { steer: 0, throttle: 0, brake: 1, noRev: true };
        else if (!c._tick || (c._tick = (c._tick + 1) % 2) === 0) {
          c.ai.rubber = this.rubber(c);
          c.inp = c.ai.drive(c.phys, dt * 2, { running, others: this.nearby(c) }); c.inp.noRev = true;
          if (c.inp.stuck) this.recover(c);
        }
        if (c._tick === undefined) c._tick = 0;
      }
    }
    // física
    for (const c of this.cars) {
      const ph = c.phys, loc = T.locate(ph.x, ph.z, c.idx);
      c.idx = loc.i; c.loc = loc;
      const sf = T.surface(loc.i, loc.d - 1), sr = T.surface(loc.i, loc.d + 1);
      const grip = (sf.grip + sr.grip) / 2;
      const env = { gripF: grip, gripR: grip, drag: (sf.drag + sr.drag) / 2 };
      if (this.practice) { ph.fuel = 40; ph.wear = Math.min(ph.wear, 0.05); }
      ph.step(dt, c.inp, env);
      // paredes
      const loc2 = T.locate(ph.x, ph.z, loc.i), surf = T.surface(loc2.i, loc2.d);
      const wall = surf.wall;
      const over = Math.abs(loc2.d) - (loc2.d > 0 ? wall : T.halfW + T.kerbW + T.runoff);
      if (over > 0) {
        const sg = loc2.d > 0 ? 1 : -1;
        ph.x -= T.rx[loc2.i] * sg * (over + 0.05); ph.z -= T.rz[loc2.i] * sg * (over + 0.05);
        const imp = ph.collide(-T.rx[loc2.i] * sg, -T.rz[loc2.i] * sg, 0.15, 0.25);
        if (c.player && imp > 4) { this.shake = Math.min(1, imp / 25); Sound.bad(); }
      }
      c.loc = loc2; c.idx = loc2.i;
      c.pitLane = !!surf.pit;
      this.progress(c, loc2, dt);
      if (c.player) this.playerRules(c, loc2, surf, dt);
    }
    this.collideCars();
    if (this.state === 'run') this.checkFinish();
  }

  rubber(c) {
    if (this.practice || !this.player) return 1;
    const gap = wrapGap(c.prog, this.player.prog);
    const t = gap / 60; // aprox segundos
    return clamp(1 - t * 0.004, 0.97, 1.025);
  }

  nearby(c) {
    const T = this.track, out = [];
    for (const o of this.cars) {
      if (o === c || !o.loc) continue;
      const dd = Math.abs(wrapD(o.loc.s, c.loc ? c.loc.s : 0, T.length));
      if (dd < 40) out.push({ s: o.loc.s, d: o.loc.d, speed: o.phys.speed });
    }
    return out;
  }

  recover(c) {
    const T = this.track, i = c.loc ? c.loc.i : 0;
    const p = T.point(i * T.ds + 6, T.lineOff[i]);
    c.phys.reset(p.x, p.z, p.hdg); c.phys.vx = 12; c.phys.gear = 3; c.ai.stuck = 0; c.ai.mode = 'race';
  }
  resetPlayer() {
    const c = this.player, T = this.track, i = c.loc ? c.loc.i : 0;
    const p = T.point(i * T.ds, 0);
    c.phys.reset(p.x, p.z, p.hdg); c.phys.vx = 3;
    if (!this.practice) { c.pen += 10; this.message('Auto repuesto: +10 s', 2.5, '#ff9d00'); }
  }

  progress(c, loc, dt) {
    const T = this.track;
    const d = wrapD(loc.s, c.lastS, T.length);
    c.prog += d; c.lastS = loc.s;
    const lapIdx = Math.floor(c.prog / T.length);
    if (lapIdx > c.lapIdx) {
      const prev = c.lapIdx; c.lapIdx = lapIdx;
      if (prev >= 0 && this.state === 'run') {
        const lt = this.t - c.lapStart; c.lapTimes.push(lt);
        if (!c.invalid && lt < c.best) { c.best = lt; if (c.player) { this.bestLapTime = lt; this.bestProfile = this.curProfile.slice(); } }
        if (c.player) { this.lastLap = lt; this.message(`Vuelta ${prev + 1}: ${fmtTime(lt)}`, 2.2, lt <= this.bestLapTime ? '#4dff88' : '#fff'); c.invalid = false; this.curProfile.fill(NaN); this.pitRequestPrompted = false; }
      }
      c.lapStart = this.t;
      if (c.player && lapIdx === 0 && this.state === 'run') { c.invalid = false; }
    }
    if (c.player && c.lapIdx >= 0) {
      const b = Math.floor(((c.prog % T.length) / T.length) * 120);
      this.curProfile[b] = this.t - c.lapStart;
    }
  }

  playerRules(c, loc, surf, dt) {
    const T = this.track, ph = c.phys;
    // límites de pista
    const off = Math.abs(loc.d) > T.halfW + 0.9 && !surf.pit;
    if (off) { c.offT += dt; if (!c.wasOff && !this.practice) { c.warns++; if (c.warns % 3 === 0) { c.pen += 5; this.message('LÍMITES DE PISTA: +5 s', 2.5, '#ff5a5a'); } else this.message(`Límites de pista (${c.warns % 3}/3)`, 1.5, '#ff9d00'); } if (c.offT > 0.2 && !this.practice) c.invalid = true; if (this.practice && c.offT > 0.2) c.invalid = true; }
    else c.offT = 0;
    c.wasOff = off;
    // boxes
    const u = T.uOf(loc.i);
    const inZone = T.inPitZone(u);
    if (c.pitLane && !c._inPit) {
      c._inPit = true; c._pitSpeeding = false; c._pitT = 0; ph.limiterOn = true; this.message('LIMITADOR DE BOXES', 1.8, '#ffd400');
    }
    if (!c.pitLane && c._inPit && !(inZone && loc.d > T.halfW + 4)) { c._inPit = false; ph.limiterOn = false; this.pitRequest = false; }
    if (c._inPit) c._pitT += dt;
    if (c._inPit && c._pitT > 2.5 && c.pitLane && ph.speed > PIT_LIMIT + 2 && !c._pitSpeeding && Math.abs(u) < PIT.laneHalf) {
      c._pitSpeeding = true; c.pen += 5; this.message('EXCESO EN BOXES: +5 s', 2.5, '#ff5a5a'); Sound.bad();
    }
    // parada en el box
    const boxU = T.pitBoxU(this.playerBox);
    this.distBox = boxU - u;
    if (c.pitLane && this.pitState == null && Math.abs(u - boxU) < 5 && ph.speed < 1.2 && Math.abs(loc.d - T.pitOffset(u)) < 5.2) this.startPitStop();
  }

  startPitStop() {
    const ph = this.player.phys;
    this.pitState = 'menu';
    const fuelNeed = Math.max(0, Math.round((this.laps - Math.max(0, this.player.lapIdx)) * 3.4 + 4 - ph.fuel));
    this.pitPlan = { tyres: true, fuel: clamp(fuelNeed, 0, 60) };
    this.showPitMenu();
  }
  showPitMenu() {
    const p = this.pitPlan, ph = this.player.phys;
    UI.pit(`<h2>🛠 Parada en boxes</h2><p>Desgaste neumáticos: ${(ph.wear * 100).toFixed(0)}% · Combustible: ${ph.fuel.toFixed(0)} L</p>
      <button class="btn" data-act="tyres">Neumáticos nuevos: <b>${p.tyres ? 'SÍ' : 'NO'}</b></button>
      <div class="row"><button class="btn" data-act="fm">− 10 L</button><button class="btn off">Carga: ${p.fuel} L</button><button class="btn" data-act="fp">+ 10 L</button></div>
      <button class="btn primary" data-act="go">¡COMENZAR PARADA!</button>`, (a) => {
      if (a === 'tyres') p.tyres = !p.tyres; if (a === 'fm') p.fuel = Math.max(0, p.fuel - 10); if (a === 'fp') p.fuel = Math.min(Math.floor(100 - ph.fuel), p.fuel + 10);
      if (a === 'go') return this.runPitService();
      this.showPitMenu();
    });
  }
  runPitService() {
    const p = this.pitPlan; this.pitState = 'stopped'; UI.pitClose();
    this.crew.start(this.player.model, this.player.phys, p);
    this.pitMsgStage = '';
    this.message('🛠 ¡Parada en boxes!', 30, '#ffd400');
  }
  endPitService() {
    const ph = this.player.phys, p = this.pitPlan;
    if (p.tyres) ph.wear = 0; ph.fuel = Math.min(100, ph.fuel + p.fuel); ph.damage = Math.max(0, ph.damage - 0.5);
    this.player.pitStops++; this.pitRequest = false; this.pitState = 'done';
    UI.pitClose(); this.message('¡LISTO! Sal con limitador', 2.5, '#4dff88'); Sound.good(); this.player.model.lift = 0;
    setTimeout(() => { if (this.pitState === 'done') this.pitState = null; }, 6000);
  }

  collideCars() {
    const cs = this.cars;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i].phys, b = cs[j].phys;
      const dx = b.x - a.x, dz = b.z - a.z;
      if (dx * dx + dz * dz > 36) continue;
      const fa = a.fwd, fb = b.fwd;
      for (const oa of [-1.5, 0, 1.5]) for (const ob of [-1.5, 0, 1.5]) {
        const ax = a.x + fa[0] * oa, az = a.z + fa[1] * oa, bx = b.x + fb[0] * ob, bz = b.z + fb[1] * ob;
        let nx = ax - bx, nz = az - bz; const d = Math.hypot(nx, nz), rr = 2.0;
        if (d < rr && d > 1e-4) {
          nx /= d; nz /= d; const pen = (rr - d) / 2;
          a.x += nx * pen; a.z += nz * pen; b.x -= nx * pen; b.z -= nz * pen;
          const [va0, va1] = a.worldVel(), [vb0, vb1] = b.worldVel();
          const vr = (va0 - vb0) * nx + (va1 - vb1) * nz;
          if (vr < 0) {
            const jn = -(1.2) * vr / 2;
            a.setWorldVel(va0 + jn * nx, va1 + jn * nz); b.setWorldVel(vb0 - jn * nx, vb1 - jn * nz);
            if (cs[i].player || cs[j].player) { this.shake = Math.min(1, -vr / 12); if (-vr > 2) Sound.bad(); if (-vr > 6) { (cs[i].player ? a : b).damage = clamp((cs[i].player ? a : b).damage + 0.03, 0, 1); } }
          }
        }
      }
    }
  }

  ranking() {
    return this.cars.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1; if (b.finished) return 1;
      return b.prog - a.prog;
    });
  }

  checkFinish() {
    if (this.practice) {
      const p = this.player;
      if (this.kind === 'qualy' && p.lapTimes.length >= (this.cfg.qLaps || 3) && !this.done) this.finish();
      return;
    }
    for (const c of this.cars) {
      if (!c.finished && c.lapIdx >= this.laps) { c.finished = true; c.finishTime = this.t + c.pen; if (c.player) { this.finishedAt = this.t; this.message('¡BANDERA A CUADROS!', 4, '#fff'); } }
    }
    const p = this.player;
    if (p.finished && this.finishedAt != null && (this.t - this.finishedAt > 5 || this.cars.every((c) => c.finished))) this.finish();
  }

  finish() {
    if (this.done) return;
    this.done = true;
    Sound.stopEngine(); UI.pitClose(); UI.show('r-lights', false);
    const p = this.player;
    let rows = [];
    if (this.kind === 'qualy') {
      const T = this.track;
      const best = Math.min(...p.lapTimes.filter((x, i) => !p.invalidLaps || true), Infinity);
      const aiTimes = this.cfg.qualyField.map((f) => ({ name: f.name, time: T.profile(f.skill, CAR_SPECS.gt3).lapTime * 0.965 * (1 + (this.R() - 0.5) * 0.008) }));
      aiTimes.push({ name: this.cfg.playerName || 'Tú', time: p.best < Infinity ? p.best : best, player: true });
      aiTimes.sort((a, b) => a.time - b.time);
      rows = aiTimes.map((r, i) => ({ ...r, pos: i + 1 }));
      const pos = rows.findIndex((r) => r.player) + 1;
      this.result = { kind: 'qualy', pos, rows, best: p.best, grid: aiTimes.length };
    } else if (this.practice) {
      this.result = { kind: 'practice', best: p.best, laps: p.lapTimes.length };
    } else {
      // penalización por parada obligatoria
      if (this.cfg.mandatoryPit && p.pitStops === 0) { p.pen += 30; p.pitPenalty = true; }
      for (const c of this.cars) { if (!c.finished) c.finishTime = 1e6 - c.prog + c.pen; else if (c.player) c.finishTime = this.finishedAt + c.pen; }
      const sorted = this.cars.slice().sort((a, b) => a.finishTime - b.finishTime);
      let fastest = null;
      for (const c of this.cars) if (c.best < Infinity && (!fastest || c.best < fastest.best)) fastest = c;
      rows = sorted.map((c, i) => ({ pos: i + 1, name: c.name, player: c.player, time: c.finishTime, best: c.best, pen: c.pen, laps: c.lapIdx, color: c.color }));
      const winner = sorted[0].finishTime;
      rows.forEach((r) => { r.gap = r.time - winner; });
      this.result = { kind: this.kind, pos: rows.findIndex((r) => r.player) + 1, rows, best: p.best, fastest: fastest && fastest.name, penalty: p.pen, pitPenalty: !!p.pitPenalty, laps: this.laps };
    }
    if (this.cfg.onFinish) setTimeout(() => this.cfg.onFinish(this.result), 400);
  }

  // ---------------- Visuales ----------------
  updateVisuals(dt) {
    for (const c of this.cars) {
      const ph = c.phys;
      c.model.update({ x: ph.x, z: ph.z, yaw: ph.yaw, ax: ph.ax, ay: ph.ay, wheelRot: ph.wheelRot, steer: ph.steer, braking: ph.brk > 0.1 }, dt);
    }
    const p = this.player, ph = p.phys, m = p.model;
    // volante y pantalla
    const cp = m.cockpit;
    if (cp && cp.userData.roll) cp.userData.roll.rotation.z = -ph.steer * 5.2 * 0.9;
    if (cp && this.camMode === 'cockpit') drawDash(cp, { gear: ph.gear, reverse: ph.reverse, kmh: ph.speed * 3.6, rpm: ph.rpm, redline: ph.spec.redline, tc: ph.tcActive, abs: ph.absActive, limiter: ph.limiter });
    m.group.updateMatrixWorld(true);
    // cámara
    const cam = this.camera;
    const [lx, ly] = Input.consumeLook();
    this.shake = Math.max(0, this.shake - dt * 3);
    const sh = this.shake * 0.04;
    if (this.camMode === 'cockpit' || this.camMode === 'hood') {
      const eye = this.camMode === 'cockpit' ? m.eye.clone() : new THREE.Vector3(0.9, 1.22, 0);
      // movimiento de cabeza por fuerzas G (frenada/curva) para dar sensación de peso
      if (this.camMode === 'cockpit') { eye.x += clamp(ph.ax * 0.0009, -0.05, 0.05); eye.z += clamp(ph.ay * 0.0007, -0.05, 0.05); eye.y -= clamp(Math.abs(ph.ay) * 0.0004, 0, 0.02); }
      const wp = m.body.localToWorld(eye);
      cam.position.copy(wp);
      const q = new THREE.Quaternion();
      m.body.getWorldQuaternion(q);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2));
      const look = clamp(ph.steer * 1.6, -0.25, 0.25) + clamp(ph.slipR * 0.6, -0.15, 0.15);
      this.lookYaw += (-look - this.lookYaw) * Math.min(1, dt * 4);
      const vib = clamp((ph.speed - 25) / 60, 0, 1) * 0.0045 * (0.6 + 0.4 * ph.thr);
      const e = new THREE.Euler((Math.random() - 0.5) * (sh + vib), this.lookYaw + (Math.random() - 0.5) * (sh + vib), (Math.random() - 0.5) * vib * 0.6, 'YXZ');
      q.multiply(new THREE.Quaternion().setFromEuler(e));
      cam.quaternion.copy(q);
      cam.fov = lerp(cam.fov, 76 + clamp(ph.speed / 75, 0, 1) * 24, Math.min(1, dt * 3)); cam.updateProjectionMatrix();
    } else if (this.crew && this.crew.active) {
      // cámara de boxes: desde delante-izquierda del auto para ver al equipo
      const cr = this.crew, w = cr.toW(5.2, -8.2);
      cam.position.set(w[0], 3.0, w[1]);
      cam.lookAt(...(() => { const l = cr.toW(0.4, 0.3); return [l[0], 0.5, l[1]]; })());
      cam.fov = 66; cam.updateProjectionMatrix();
    } else {
      const f = ph.fwd;
      const dist = 7.5;
      const tx = ph.x - f[0] * dist, tz = ph.z - f[1] * dist;
      cam.position.x += (tx - cam.position.x) * Math.min(1, dt * 7); cam.position.z += (tz - cam.position.z) * Math.min(1, dt * 7);
      cam.position.y = 2.4;
      cam.lookAt(ph.x + f[0] * 6, 1.1, ph.z + f[1] * 6);
      cam.fov = lerp(cam.fov, 64 + clamp(ph.speed / 75, 0, 1) * 22, Math.min(1, dt * 3)); cam.updateProjectionMatrix();
    }
    this.drawFx(ph.speed);
    // sonido
    Sound.engine(ph.rpm, ph.thr, ph.speed, clamp(Math.abs(ph.slipR) * 6 + Math.abs(ph.slipF) * 4 - 0.35, 0, 1) * clamp(ph.speed / 15, 0, 1), ph.limiter);
    // cielo sigue a la cámara
    const sky = this.scene.userData.sky.mesh; sky.position.copy(cam.position);
  }

  drawFx(speed) {
    const cv = this.fxEl || (this.fxEl = document.getElementById('fx')); if (!cv) return;
    const W = (cv.width = Math.round(innerWidth / 2)), H = (cv.height = Math.round(innerHeight / 2));
    const x = cv.getContext('2d'); x.clearRect(0, 0, W, H);
    if (speed < 30) return;
    const k = clamp((speed - 30) / 70, 0, 1), cx = W / 2, cy = H * 0.52, R = Math.hypot(W, H) / 2;
    x.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, r0 = R * (0.42 + Math.random() * 0.45), len = R * (0.05 + 0.2 * k) * (0.4 + Math.random());
      x.strokeStyle = `rgba(255,255,255,${(0.05 + 0.16 * k) * Math.random()})`; x.lineWidth = 1 + Math.random() * 1.5;
      x.beginPath(); x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); x.lineTo(cx + Math.cos(a) * (r0 + len), cy + Math.sin(a) * (r0 + len)); x.stroke();
    }
    // viñeta suave en los bordes que crece con la velocidad
    const g = x.createRadialGradient(cx, cy, R * 0.55, cx, cy, R * 1.05); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${0.35 * k})`);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  }

  render() {
    const r = this.r;
    r.setScissorTest(false);
    r.setViewport(0, 0, innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    r.render(this.scene, this.camera);
    const showMirror = S.settings.mirror && this.camMode !== 'chase';
    this.mirrorEl.classList.toggle('hidden', !showMirror);
    if (showMirror) {
      const rc = this.mirrorEl.getBoundingClientRect();
      const p = this.player, m = p.model;
      const ph = p.phys;
      const f = ph.fwd;
      this.rear.position.set(ph.x - f[0] * 0.5, 1.15, ph.z - f[1] * 0.5);
      this.rear.lookAt(ph.x - f[0] * 30, 1.0, ph.z - f[1] * 30);
      this.rear.aspect = rc.width / rc.height; this.rear.updateProjectionMatrix();
      const cpv = m.cockpit.visible, ccv = m.cabinMesh.visible;
      m.cockpit.visible = false; m.cabinMesh.visible = false;
      r.setScissorTest(true);
      const y = innerHeight - rc.bottom;
      r.setViewport(rc.left, y, rc.width, rc.height); r.setScissor(rc.left, y, rc.width, rc.height);
      r.clearDepth(); r.render(this.scene, this.rear);
      r.setScissorTest(false); r.setViewport(0, 0, innerWidth, innerHeight);
      m.cockpit.visible = cpv; m.cabinMesh.visible = ccv;
    }
  }

  updateHud() {
    const p = this.player, ph = p.phys, T = this.track;
    const rank = this.ranking(); const pos = rank.indexOf(p) + 1;
    UI.set('r-pos', this.practice ? (this.kind === 'qualy' ? 'CLASIF.' : 'PRÁCTICA') : `P${pos}/${this.cars.length}`);
    const lapNo = Math.max(1, p.lapIdx + 1);
    UI.set('r-lap', this.practice ? `Vuelta ${lapNo}` : `Vuelta ${Math.min(lapNo, this.laps)}/${this.laps}`);
    const cur = this.state === 'run' && p.lapIdx >= 0 ? this.t - p.lapStart : 0;
    UI.set('r-cur', fmtTime(cur));
    UI.set('r-last', this.lastLap ? 'Última ' + fmtTime(this.lastLap) : '');
    UI.set('r-best', this.bestLapTime < Infinity ? 'Mejor ' + fmtTime(this.bestLapTime) : '');
    const de = document.getElementById('r-delta');
    if (this.bestProfile && p.lapIdx >= 0) {
      const b = Math.floor(((p.prog % T.length) / T.length) * 120); const bt = this.bestProfile[b];
      if (!isNaN(bt)) { const dlt = cur - bt; de.textContent = fmtTime(dlt, true); de.className = dlt > 0 ? 'pos' : 'neg'; }
    } else de.textContent = '';
    UI.set('r-gear', ph.reverse ? 'R' : ph.gear);
    UI.html('r-speed', `${Math.round(ph.speed * 3.6)}<small>km/h</small>`);
    document.getElementById('r-rpm').style.width = clamp(ph.rpm / ph.spec.redline, 0, 1) * 100 + '%';
    const w = document.getElementById('r-wear'); w.style.width = (1 - ph.wear) * 100 + '%'; w.style.background = ph.wear > 0.55 ? '#ff5a5a' : ph.wear > 0.3 ? '#ffd400' : '#4db8ff';
    const fu = document.getElementById('r-fuel'); fu.style.width = clamp(ph.fuel / 60, 0, 1) * 100 + '%';
    let fl = ''; if (ph.tcActive) fl += 'TC '; if (ph.absActive) fl += 'ABS '; if (ph.limiterOn) fl += 'LIM '; if (this.pitRequest) fl += 'BOX '; if (this.cfg.mandatoryPit && p.pitStops === 0 && !this.practice) fl += '⚠PARADA';
    UI.set('r-flags', fl);
    if (!this.practice) {
      const i = rank.indexOf(p);
      const ah = rank[i - 1], bh = rank[i + 1];
      UI.set('r-ahead', ah ? `▲ ${ah.name} ${fmtGap(-(ah.prog - p.prog) / Math.max(30, ph.speed))}` : '');
      UI.set('r-behind', bh ? `▼ ${bh.name} ${fmtGap((p.prog - bh.prog) / Math.max(30, ph.speed))}` : '');
    } else { UI.set('r-ahead', ''); UI.set('r-behind', ''); }
    drawMinimap(this.mmCtx, T, this.cars.map((c) => ({ x: c.phys.x, z: c.phys.z, yaw: c.phys.yaw, player: c.player, color: c.color, pit: c.pitLane })), 190, 160);
    if (this.distBox != null && p.pitLane && this.pitState == null) UI.set('r-msg', Math.abs(this.distBox) < 60 ? `Tu box: ${this.distBox.toFixed(0)} m` : '');
  }

  dispose() {
    const fx = document.getElementById('fx'); if (fx) fx.getContext('2d').clearRect(0, 0, fx.width, fx.height);
    Sound.stopEngine(); UI.pitClose(); UI.show('r-lights', false);
    if (this.pitTick) clearTimeout(this.pitTick);
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    document.getElementById('mirror').classList.add('hidden');
  }
}

function wrapGap(a, b) { return a - b; }
