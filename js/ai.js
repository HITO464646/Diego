// Piloto de IA: sigue la línea de carrera con pursuit + perfil de velocidades. Pura lógica (sin render).
import { clamp, wrapAngle, lerp } from './util.js';

export class AIDriver {
  constructor(track, skill, spec, opts = {}) {
    this.track = track;
    this.skill = skill;
    this.spec = spec;
    this.prof = track.profile(skill, spec);
    this.idx = 0;
    this.extra = 0; // desplazamiento lateral extra (adelantamientos)
    this.stuck = 0;
    this.aggr = opts.aggr ?? 0.5;
    this.rubber = 1;
    this.pitPath = null; // {uStart, uEnd, speedLimit, box}
    this.mode = 'race';
    this.pitTimer = 0;
    this.pitDone = false;
    this.pitLap = opts.pitLap ?? 3;
    this.box = opts.box ?? 0;
  }

  /** Devuelve {steer, throttle, brake}. others: [{id, s, d, speed}] */
  drive(car, dt, ctx = {}) {
    const t = this.track, N = t.n;
    const loc = t.locate(car.x, car.z, this.idx);
    this.idx = loc.i;
    const v = Math.max(car.vx, 0);
    const look = clamp(7 + 0.32 * v, 9, 42);
    const ti = (loc.i + Math.round(look / t.ds)) % N;
    let tx, tz, vLimit;

    if (this.mode === 'pit') {
      const r = this._pitTarget(car, loc, look);
      tx = r.x; tz = r.z; vLimit = r.v;
      if (r.stop) return { steer: this._steer(car, tx, tz, look), throttle: 0, brake: 1, shiftUp: false, noCorr: true };
    } else {
      // desplazamiento lateral por adelantamiento
      let want = 0;
      if (ctx.others) {
        for (const o of ctx.others) {
          let ds = o.s - loc.s;
          if (ds < -t.length / 2) ds += t.length; else if (ds > t.length / 2) ds -= t.length;
          if (ds > 1 && ds < 26 && Math.abs(o.d - (t.lineOff[loc.i] + this.extra)) < 2.6 && o.speed < v + 6) {
            const room = t.halfW - 1.5;
            const side = o.d > t.lineOff[loc.i] ? -1 : 1;
            let tgt = o.d + side * 3.4;
            if (Math.abs(tgt) > room) tgt = o.d - side * 3.4;
            want = clamp(tgt - t.lineOff[loc.i], -room * 1.6, room * 1.6);
            this._blockAhead = ds;
            this._blockSpeed = o.speed;
            break;
          } else { this._blockAhead = 0; }
        }
      }
      this.extra += (want - this.extra) * Math.min(1, dt * 2.5);
      const base = t.lineOff[ti] + this.extra;
      const lim = t.halfW - 1.1;
      const off = clamp(base, -lim, lim);
      tx = t.x[ti] + t.rx[ti] * off; tz = t.z[ti] + t.rz[ti] * off;
      let vm = Infinity;
      const nA = Math.max(2, Math.round((v * 0.4) / t.ds));
      for (let k = 0; k <= nA; k++) vm = Math.min(vm, this.prof.v[(loc.i + k) % N]);
      vLimit = vm * this.rubber * Math.sqrt(Math.max(0.6, car.gripFactor()));
      // no embestir al de adelante si no hay espacio
      if (this._blockAhead && this._blockAhead < 9) vLimit = Math.min(vLimit, this._blockSpeed + 1.5);
    }
    const steer = this._steer(car, tx, tz, look);
    const err = vLimit - v;
    let throttle = 0, brake = 0;
    if (err > 0) throttle = clamp(0.5 + err * 0.4, 0, 1);
    else if (err > -1.2) throttle = clamp(0.35 + err * 0.3, 0, 1);
    else {
      brake = clamp((-err - 1.2) * 0.22, 0, 1);
    }
    // salida de pista / auto atascado
    if (v < 1.5 && ctx.running) this.stuck += dt; else this.stuck = 0;
    return { steer, throttle, brake, stuck: this.stuck > 4, noCorr: true };
  }

  _steer(car, tx, tz, look) {
    const ang = wrapAngle(Math.atan2(tz - car.z, tx - car.x) - car.yaw);
    const L = car.spec.a + car.spec.b;
    const dist = Math.max(4, Math.hypot(tx - car.z * 0 - car.x, tz - car.z));
    let delta = Math.atan2(2 * L * Math.sin(ang), dist);
    // contravolante ante derrapes
    if (car.vx > 6) {
      const beta = Math.atan2(car.vy, car.vx);
      const ab = Math.abs(beta);
      if (ab > 0.05) delta += Math.sign(beta) * (ab - 0.05) * 1.3;
    }
    return clamp(delta / Math.max(car.steerLimit(), 0.02), -1, 1);
  }

  // Camino en boxes: sigue el carril; se detiene en su box.
  _pitTarget(car, loc, look) {
    const t = this.track;
    const su = loc.s > t.length / 2 ? loc.s - t.length : loc.s;
    const boxU = t.pitBoxU(this.box);
    const uT = su + look * 0.9;
    const iT = t.idx(((uT % t.length) + t.length) % t.length);
    const P = t.pitOffset(uT) - (t.pitOffset(uT) > 1 ? 1.6 : 0);
    const bx = t.x[iT] + t.rx[iT] * P, bz = t.z[iT] + t.rz[iT] * P;
    let v = 21, stop = false;
    const dBox = boxU - su;
    if (!this.pitDone && dBox > -2 && dBox < 45) v = Math.min(v, Math.max(0, dBox * 0.5));
    if (!this.pitDone && Math.abs(dBox) < 2.2 && car.speed < 2.5) {
      stop = true;
      this.pitTimer += 1 / 60;
      if (this.pitTimer > this.pitStopTime) { this.pitDone = true; car.wear = 0; car.fuel = Math.min(100, car.fuel + 20); }
    }
    if (su > 262) this.mode = 'race';
    return { x: bx, z: bz, v, stop: stop && !this.pitDone };
  }
}
