// Física de autos (modelo de bicicleta con curva de neumático tipo Pacejka, círculo de fricción,
// transferencia de carga, aerodinámica, caja de cambios y ayudas). Sin dependencias de DOM/Three.
import { clamp, lerp, wrapAngle } from './util.js';

export const CAR_SPECS = {
  gt3: {
    id: 'gt3', name: 'GT3', mass: 1280, a: 1.48, b: 1.22, h: 0.46, wheelR: 0.335, Iz: 2500,
    Cf: 210000, Cr: 340000, mu0: 1.6, clA: 3.3, cdA: 0.95, aeroFront: 0.42, crr: 0.012,
    power: 410000, maxTorque: 600, idle: 1200, redline: 7600, launch: 4300,
    torqueCurve: [[1000, 0.5], [2500, 0.8], [4000, 0.93], [5500, 1], [6800, 0.95], [7600, 0.82]],
    gears: [3.05, 2.3, 1.82, 1.5, 1.27, 1.07], final: 3.3, eff: 0.88,
    brakeMax: 31000, brakeBias: 0.64, maxSteer: 0.5, tank: 100, shiftTime: 0.06,
  },
  hatch: {
    id: 'hatch', name: 'Hatch', mass: 1050, a: 1.05, b: 1.45, h: 0.55, wheelR: 0.30, Iz: 1700,
    Cf: 125000, Cr: 190000, mu0: 1.25, clA: 0, cdA: 0.68, aeroFront: 0.5, crr: 0.013,
    power: 72000, maxTorque: 190, idle: 900, redline: 6400, launch: 3000,
    torqueCurve: [[900, 0.55], [2000, 0.8], [3500, 0.97], [4800, 1], [6000, 0.88], [6400, 0.75]],
    gears: [3.6, 2.1, 1.45, 1.1, 0.9], final: 4.1, eff: 0.88,
    brakeMax: 13000, brakeBias: 0.65, maxSteer: 0.55, tank: 45, shiftTime: 0.15,
  },
};

const RHO = 1.2, G = 9.81;

function curveAt(curve, x) {
  if (x <= curve[0][0]) return curve[0][1] * (x / curve[0][0]);
  for (let i = 1; i < curve.length; i++) {
    if (x <= curve[i][0]) {
      const [x0, y0] = curve[i - 1], [x1, y1] = curve[i];
      return lerp(y0, y1, (x - x0) / (x1 - x0));
    }
  }
  return 0;
}

export const ASSIST_PRESETS = {
  facil: { abs: true, tc: 3, auto: true, stab: 1.0, steerAssist: 1.0 },
  normal: { abs: true, tc: 2, auto: true, stab: 0, steerAssist: 0 },
  pro: { abs: true, tc: 1, auto: false, stab: 0.0, steerAssist: 0.0 },
};

export class CarPhys {
  constructor(spec, opts = {}) {
    this.spec = spec;
    this.powerMul = opts.powerMul ?? 1;
    this.gripMul = opts.gripMul ?? 1;
    this.assists = { ...ASSIST_PRESETS.normal, ...(opts.assists || {}) };
    this.fuel = opts.fuel ?? 40;
    this.wear = 0;
    this.damage = 0;
    this.wearRate = opts.wearRate ?? 1;
    this.reset(0, 0, 0);
  }
  reset(x, z, yaw) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.vx = 0; this.vy = 0; this.r = 0;
    this.steer = 0; this.gear = 1; this.rpm = this.spec.idle;
    this.shiftTimer = 0; this.shiftCool = 0;
    this.ax = 0; this.ay = 0; this.axf = 0;
    this.slipF = 0; this.slipR = 0; this.tcActive = false; this.absActive = false;
    this.thr = 0; this.brk = 0; this.cut = false; this.wheelSpin = 0;
    this.limiter = false; this.reverse = false;
    this.revHold = 0;
    this.distance = 0;
    this.wheelRot = 0;
    this.usage = 0;
  }
  get speed() { return Math.hypot(this.vx, this.vy); }
  get mass() { return this.spec.mass + this.fuel * 0.74; }
  get fwd() { return [Math.cos(this.yaw), Math.sin(this.yaw)]; }
  worldVel() {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return [this.vx * c - this.vy * s, this.vx * s + this.vy * c];
  }
  setWorldVel(wx, wz) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    this.vx = wx * c + wz * s;
    this.vy = -wx * s + wz * c;
  }
  gripFactor() {
    const w = this.wear;
    return (1 - 0.28 * Math.pow(w, 1.3) - 0.12 * Math.max(0, (w - 0.8) / 0.2)) * (1 - 0.18 * this.damage);
  }

  /** Aplica una colisión: n = normal unitaria que apunta hacia el auto. */
  collide(nx, nz, e = 0.25, fric = 0.15) {
    let [wx, wz] = this.worldVel();
    const vn = wx * nx + wz * nz;
    if (vn < 0) {
      const jn = -(1 + e) * vn;
      wx += jn * nx; wz += jn * nz;
      // fricción tangencial
      const tx = -nz, tz = nx;
      const vt = wx * tx + wz * tz;
      wx -= vt * fric * tx; wz -= vt * fric * tz;
      this.setWorldVel(wx, wz);
      this.damage = clamp(this.damage + Math.max(0, -vn - 6) * 0.012, 0, 1);
      return -vn;
    }
    return 0;
  }

  step(dt, inp, env = {}) {
    const s = this.spec;
    const gf = env.gripF ?? 1, gr = env.gripR ?? 1, extraDrag = env.drag ?? 0;
    const m = this.mass;
    const L = s.a + s.b;
    const vxa = Math.abs(this.vx);
    const speed = this.speed;
    const fwdSign = this.vx >= 0 ? 1 : -1;

    // ---- Entradas ----
    let thr = clamp(inp.throttle || 0, 0, 1);
    let brk = clamp(inp.brake || 0, 0, 1);
    // marcha atrás automática: freno sostenido a baja velocidad
    if (inp.noRev) { this.revHold = 0; this.reverse = false; }
    else if (this.vx < 0.8 && brk > 0.5 && thr < 0.1) this.revHold += dt; else if (thr > 0.1 || this.vx > 1.5) this.revHold = 0;
    if (this.revHold > 0.45) this.reverse = true;
    if (this.reverse && (thr > 0.3 && this.vx > -0.5)) { this.reverse = false; }
    let revDrive = 0;
    if (this.reverse) { revDrive = brk; brk = thr; thr = 0; if (this.vx > 1) { brk = Math.max(brk, 0.6); } }
    this.thr = lerp(this.thr, thr, Math.min(1, dt * 14));
    this.brk = lerp(this.brk, brk, Math.min(1, dt * 20));

    // ---- Dirección ----
    const dMax = this.steerLimit(speed) * (this.reverse ? 0.7 : 1);
    let dTarget = clamp(inp.steer || 0, -1, 1) * dMax;
    // corrección automática del volante: contravolante suave cuando el auto se cruza
    if (!inp.noCorr && this.assists.stab > 0 && !this.reverse && this.vx > 6) {
      const bt = Math.atan2(this.vy, Math.max(this.vx, 0.6));
      const kC = 1.6 * this.assists.stab;
      const ov = Math.max(0, Math.abs(bt) - 0.045);
      dTarget += clamp(Math.sign(bt) * ov * kC * 1.6, -0.16, 0.16) * Math.min(1, this.vx / 18);
    }
    // el volante se centra más rápido de lo que se gira (más estable en pantalla táctil)
    const sRate = Math.abs(dTarget) < Math.abs(this.steer) ? 16 : 10;
    this.steer += (dTarget - this.steer) * Math.min(1, dt * sRate);
    const delta = this.steer;

    // ---- Caja de cambios ----
    const gears = s.gears, ng = gears.length;
    const R = s.wheelR;
    if (this.shiftCool > 0) this.shiftCool -= dt;
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    const wheelRpm = (g) => (Math.max(this.vx, 0) / R) * gears[g - 1] * s.final * 9.5493;
    if (!this.reverse) {
      if (this.assists.auto) {
        if (this.shiftCool <= 0) {
          const rpmw = wheelRpm(this.gear);
          if (this.gear < ng && rpmw > s.redline * 0.935 && this.thr > 0.05) this.shiftGear(1);
          else if (this.gear > 1) {
            const lowRpm = wheelRpm(this.gear - 1);
            const brakingDown = this.brk > 0.2 && lowRpm < s.redline * 0.88;
            const lugging = rpmw < s.redline * 0.42 && lowRpm < s.redline * 0.82;
            if (brakingDown || lugging) this.shiftGear(-1);
          }
        }
      } else {
        if (inp.shiftUp && this.gear < ng && this.shiftCool <= 0) this.shiftGear(1);
        if (inp.shiftDown && this.gear > 1 && this.shiftCool <= 0) this.shiftGear(-1);
      }
    }
    const ratio = (this.reverse ? 3.2 : gears[this.gear - 1]) * s.final;
    const rpmw = this.reverse ? (Math.abs(Math.min(this.vx, 0)) / R) * ratio * 9.5493 : wheelRpm(this.gear);
    let rpmTarget = Math.max(rpmw, s.idle);
    const clutchSlip = (this.gear === 1 || this.reverse) && rpmw < s.launch;
    if (clutchSlip) rpmTarget = Math.max(rpmw, lerp(s.idle, s.launch, Math.max(this.thr, revDrive)));
    this.rpm += (rpmTarget - this.rpm) * Math.min(1, dt * (rpmTarget > this.rpm ? 16 : 9));
    this.limiter = false;
    let engineCut = 1;
    if (this.rpm > s.redline) { engineCut = 0; this.limiter = true; }
    if (this.shiftTimer > 0) engineCut = 0;
    if (this.fuel <= 0) engineCut = 0;

    // ---- Fuerzas verticales ----
    const v2 = speed * speed;
    const down = 0.5 * RHO * s.clA * v2;
    const Wf0 = (m * G * s.b) / L, Wr0 = (m * G * s.a) / L;
    const dT = (m * this.axf * s.h) / L;
    const Fzf = Math.max(0.25 * Wf0, Wf0 - dT + down * s.aeroFront);
    const Fzr = Math.max(0.25 * Wr0, Wr0 + dT + down * (1 - s.aeroFront));
    const grip = this.gripMul * this.gripFactor();
    const muF = s.mu0 * grip * gf, muR = s.mu0 * grip * gr * (s.rearMu || 1.12);
    const FmF = muF * Fzf, FmR = muR * Fzr;

    // ---- Fuerza longitudinal ----
    const tq = curveAt(s.torqueCurve, this.rpm) * s.maxTorque * this.powerMul * (1 - 0.35 * this.damage);
    let Fdrive = ((tq * ratio * s.eff) / R) * Math.max(this.thr, revDrive) * engineCut;
    // freno motor
    const eb = this.reverse ? 0 : (1 - Math.max(this.thr, 0.0)) * 0.12 * s.maxTorque * ratio * (rpmw / s.redline) / R * (this.fuel > 0 ? 1 : 0.3);
    const brkF = this.brk * s.brakeMax;
    const motionDir = vxa < 0.35 ? this.vx / 0.35 : fwdSign; // suaviza el signo cerca de 0
    let bF = brkF * s.brakeBias, bR = brkF * (1 - s.brakeBias);
    let lockF = 1, lockR = 1;
    this.absActive = false;
    const cap = 0.97;
    if (this.assists.abs) {
      // el ABS/ESC reserva agarre lateral en cada eje según la aceleración lateral actual
      const latNeed = Math.abs(this.vx * this.r) * m;
      const needF = (latNeed * s.b) / L * 1.05, needR = (latNeed * s.a) / L * 1.05;
      const capF = Math.sqrt(Math.max(0, (FmF * 0.94) ** 2 - needF * needF));
      const capR = Math.sqrt(Math.max(0, (FmR * 0.78) ** 2 - needR * needR));
      if (bF > capF) { bF = capF; this.absActive = true; }
      if (bR > Math.min(capR, FmR * 0.74)) { bR = Math.min(capR, FmR * 0.74); this.absActive = true; }
    } else {
      if (bF > FmF * 1.02) { bF = FmF * 0.8; lockF = 0.4; }
      if (bR > FmR * 1.02) { bR = FmR * 0.8; lockR = 0.4; }
    }
    // TC
    this.tcActive = false;
    const tcLim = [1.2, 0.8, 0.7, 0.6][this.assists.tc | 0];
    let spinR = 1;
    if (Fdrive > FmR * tcLim) {
      if (this.assists.tc > 0) { Fdrive = FmR * tcLim; this.tcActive = true; }
      else if (Fdrive > FmR) { Fdrive = FmR * 0.9; spinR = 0.55; }
    }
    this.wheelSpin = spinR < 1 ? 1 : 0;
    if (this.reverse) Fdrive = -Fdrive;
    const FxF = -bF * motionDir;
    const FxR = Fdrive - bR * motionDir - eb * Math.sign(this.vx || 1) * (this.thr < 0.05 ? 1 : 0);
    const FxFc = clamp(FxF, -FmF, FmF), FxRc = clamp(FxR, -FmR, FmR);

    // ---- Fuerzas laterales ----
    const vxs = Math.max(vxa, 0.6);
    const alF = Math.atan2(this.vy + s.a * this.r, vxs) - delta * fwdSign;
    const alR = Math.atan2(this.vy - s.b * this.r, vxs);
    this.slipF = alF; this.slipR = alR;
    const C = 1.35;
    const stiffF = s.Cf * Math.pow(Fzf / Wf0, 0.8) * grip * gf, stiffR = s.Cr * Math.pow(Fzr / Wr0, 0.8) * grip * gr;
    const DyF = Math.sqrt(Math.max(0.16 * FmF * FmF, FmF * FmF - FxFc * FxFc)) * lockF;
    const DyR = Math.sqrt(Math.max(0.2 * FmR * FmR, FmR * FmR - FxRc * FxRc)) * lockR * spinR;
    const BF = stiffF / (C * Math.max(FmF, 1)), BR = stiffR / (C * Math.max(FmR, 1));
    const FyF = -DyF * Math.sin(C * Math.atan(BF * alF));
    const FyR = -DyR * Math.sin(C * Math.atan(BR * alR));

    // ---- Resistencias ----
    const cd = 0.5 * RHO * s.cdA;
    const sp = Math.max(speed, 1e-3);
    let FdragX = -cd * sp * this.vx;
    let FdragY = -cd * 2.8 * sp * this.vy;
    const roll = s.crr * m * G * Math.tanh(this.vx * 2);
    FdragX -= roll;
    const ground = extraDrag * m * G * 0.42 * Math.tanh(speed * 0.6);
    FdragX -= (ground * this.vx) / sp; FdragY -= (ground * this.vy) / sp;

    // ---- Dinámica del cuerpo ----
    const cd_ = Math.cos(delta), sd_ = Math.sin(delta);
    const Fxb = FxRc + FxFc * cd_ - FyF * sd_ + FdragX;
    const Fyb = FyR + FyF * cd_ + FxFc * sd_ + FdragY;
    let Mz = s.a * (FyF * cd_ + FxFc * sd_) - s.b * FyR;
    // ayuda de estabilidad: contragiro cuando el auto se cruza
    const beta = Math.atan2(this.vy, vxs);
    Mz -= this.r * 900 * (s.Iz / 2500) * Math.min(1, speed / 18); // amortiguación física de guiñada (sin ayuda)
    if (this.assists.stab > 0 && speed > 5) {
      const thresh = 0.09;
      const over = Math.abs(beta) - thresh;
      if (over > 0) Mz -= Math.sign(beta) * over * 14000 * this.assists.stab * Math.min(1, speed / 25);
      Mz -= this.r * 700 * this.assists.stab * Math.min(1, speed / 20);
    }
    this.dbg = { Fzf, Fzr, FmF, FmR, FxF: FxFc, FxR: FxRc, FyF, FyR, Mz, alF, alR };
    const ax = Fxb / m, ay = Fyb / m;
    this.vx += (ax + this.vy * this.r) * dt;
    this.vy += (ay - this.vx * this.r) * dt;
    this.r += (Mz / s.Iz) * dt;
    // estabilización a baja velocidad (modelo cinemático)
    if (speed < 5) {
      const k = clamp(1 - speed / 5, 0, 1);
      const rKin = (this.vx * Math.tan(delta)) / L;
      this.r += (rKin - this.r) * k * Math.min(1, dt * 12);
      this.vy -= this.vy * k * Math.min(1, dt * 9);
    }
    if (speed < 0.15 && this.thr < 0.02 && revDrive < 0.02) { this.vx *= 1 - Math.min(1, dt * 6); this.vy = 0; this.r *= 0.8; }
    this.yaw = wrapAngle(this.yaw + this.r * dt);
    const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    this.x += (this.vx * c - this.vy * sn) * dt;
    this.z += (this.vx * sn + this.vy * c) * dt;
    this.distance += speed * dt;
    this.wheelRot += (this.vx / R) * dt;
    this.axf += (ax - this.axf) * Math.min(1, dt * 8);
    this.ax = ax; this.ay = ay;

    // ---- Desgaste y combustible ----
    const use = (Math.abs(FyF) / Math.max(FmF, 1) + Math.abs(FyR) / Math.max(FmR, 1) + Math.abs(FxRc) / Math.max(FmR, 1) + Math.abs(FxFc) / Math.max(FmF, 1)) / 3;
    this.usage = lerp(this.usage, use, Math.min(1, dt * 6));
    if (s.id === 'gt3') this.wear = clamp(this.wear + use * use * speed * dt * 1.5e-4 * this.wearRate, 0, 1);
    this.fuel = Math.max(0, this.fuel - dt * (0.018 + 0.05 * this.thr * (this.rpm / s.redline)));
    return this;
  }

  steerLimit(spd = this.speed) {
    const s = this.spec, L = s.a + s.b;
    const assistK = 1 - 0.28 * this.assists.steerAssist;
    return Math.min(s.maxSteer, ((L * 17) / (spd * spd + 4) + 0.105) * (1.15 - 0.15 * this.assists.steerAssist) * assistK);
  }

  shiftGear(dir) {
    const ng = this.spec.gears.length;
    const g = clamp(this.gear + dir, 1, ng);
    if (g === this.gear) return;
    this.gear = g;
    this.shiftTimer = this.spec.shiftTime;
    this.shiftCool = 0.35;
  }
}
