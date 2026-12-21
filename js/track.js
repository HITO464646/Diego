// Datos y matemática de circuitos (sin render). Usado por la física, la IA y la vista.
import * as THREE from './vendor/three.module.js';
import { clamp, smoothstep, wrapAngle } from './util.js';

export const TRACK_DEFS = {
  costa: {
    name: 'Costa Azul', country: 'Rincón Marino', width: 13, sky: 'day',
    pts: [[-330,0],[-110,0],[110,0],[330,0],[440,30],[540,100],[560,190],[490,250],[400,270],[340,320],[380,400],[310,455],[190,450],[110,395],[130,310],[50,265],[-50,300],[-110,385],[-240,405],[-345,350],[-395,250],[-370,150],[-430,70]],
  },
  sur: {
    name: 'Autódromo del Sur', country: 'Pampa Austral', width: 12.5, sky: 'sunset',
    pts: [[-330,0],[-110,0],[110,0],[330,0],[420,50],[395,140],[310,185],[240,150],[170,175],[155,255],[225,315],[205,395],[110,425],[15,385],[-45,315],[-135,335],[-205,405],[-305,385],[-345,290],[-295,205],[-345,130],[-420,60]],
  },
  monta: {
    name: 'Montaña Ring', country: 'Sierra Alta', width: 13.5, sky: 'overcast',
    pts: [[-330,0],[-110,0],[110,0],[330,0],[500,-10],[640,-60],[700,-180],[640,-300],[520,-340],[430,-285],[385,-380],[285,-460],[140,-440],[60,-360],[-40,-400],[-170,-440],[-310,-400],[-390,-300],[-360,-190],[-450,-110],[-440,-30]],
  },
};

const SPACING = 3; // metros entre muestras
export const PIT = { P: 0, halfW: 4.6, ramp: 95, laneHalf: 205, zone: 300, boxes: 12, boxSpacing: 19 };

export class Track {
  constructor(id, reverse = false) {
    const def = TRACK_DEFS[id];
    this.id = id;
    this.reverse = reverse;
    this.name = def.name + (reverse ? ' (inverso)' : '');
    this.baseName = def.name;
    this.sky = def.sky;
    this.halfW = def.width / 2;
    this.kerbW = 1.4;
    this.runoff = 14; // distancia del borde de pista a la barrera
    let pts = def.pts.map((p) => new THREE.Vector3(p[0], 0, p[1]));
    if (reverse) pts = pts.reverse();
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const L = curve.getLength();
    const n = Math.round(L / SPACING);
    const sp = curve.getSpacedPoints(n);
    sp.pop();
    // rotar para que S/F quede en x=0 (centro de la recta principal)
    let best = 0, bd = 1e9;
    for (let i = 0; i < sp.length; i++) {
      const d = Math.hypot(sp[i].x, sp[i].z);
      if (d < bd) { bd = d; best = i; }
    }
    const arr = sp.slice(best).concat(sp.slice(0, best));
    this.n = arr.length;
    this.ds = L / this.n;
    this.length = L;
    const N = this.n;
    this.x = new Float32Array(N); this.z = new Float32Array(N);
    this.tx = new Float32Array(N); this.tz = new Float32Array(N);
    this.rx = new Float32Array(N); this.rz = new Float32Array(N);
    this.k = new Float32Array(N);
    for (let i = 0; i < N; i++) { this.x[i] = arr[i].x; this.z[i] = arr[i].z; }
    const hdg = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz);
      this.tx[i] = dx / l; this.tz[i] = dz / l;
      this.rx[i] = -this.tz[i]; this.rz[i] = this.tx[i];
      hdg[i] = Math.atan2(dz, dx);
    }
    // curvatura firmada (positiva = giro a la derecha) con suavizado
    const raw = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 2 + N) % N, b = (i + 2) % N;
      raw[i] = wrapAngle(hdg[b] - hdg[a]) / (4 * this.ds);
    }
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let j = -3; j <= 3; j++) s += raw[(i + j + N) % N];
      this.k[i] = s / 7;
    }
    PIT.P = this.halfW + 8.5 + PIT.halfW;
    this._buildRacingLine();
    this._profiles = {};
    this.startIdx = 0;
  }

  // ---------- Utilidades de coordenadas ----------
  idx(s) { return ((Math.round(s / this.ds) % this.n) + this.n) % this.n; }
  /** u = distancia con signo respecto a la línea de meta (−L/2..L/2) */
  uOf(i) { let u = i * this.ds; if (u > this.length / 2) u -= this.length; return u; }
  point(s, d = 0) {
    const f = ((s / this.ds) % this.n + this.n) % this.n;
    const i = Math.floor(f), j = (i + 1) % this.n, t = f - i;
    const cx = this.x[i] + (this.x[j] - this.x[i]) * t, cz = this.z[i] + (this.z[j] - this.z[i]) * t;
    let tx = this.tx[i] + (this.tx[j] - this.tx[i]) * t, tz = this.tz[i] + (this.tz[j] - this.tz[i]) * t;
    const l = Math.hypot(tx, tz); tx /= l; tz /= l;
    return { x: cx - tz * d, z: cz + tx * d, tx, tz, hdg: Math.atan2(tz, tx) };
  }
  /** Desplazamiento lateral del carril de boxes en la posición u. */
  pitOffset(u) {
    const au = Math.abs(u);
    const inner = PIT.laneHalf, outer = PIT.laneHalf + PIT.ramp;
    if (au >= outer) return 0;
    if (au <= inner) return PIT.P;
    return PIT.P * (1 - smoothstep(inner, outer, au));
  }
  inPitZone(u) { return Math.abs(u) < PIT.laneHalf + PIT.ramp; }
  pitBoxU(i) { return -((PIT.boxes - 1) * PIT.boxSpacing) / 2 + i * PIT.boxSpacing; }

  /** Busca la muestra más cercana. hint acelera la búsqueda. */
  locate(px, pz, hint = -1) {
    const N = this.n;
    let bi = 0, bd = 1e18;
    if (hint >= 0) {
      for (let k = -30; k <= 30; k++) {
        const i = (hint + k + N) % N;
        const dx = px - this.x[i], dz = pz - this.z[i];
        const d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; bi = i; }
      }
      if (bd < 40 * 40) return this._loc(px, pz, bi);
    }
    bd = 1e18;
    for (let i = 0; i < N; i += 3) {
      const dx = px - this.x[i], dz = pz - this.z[i];
      const d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; bi = i; }
    }
    let bj = bi; bd = 1e18;
    for (let k = -4; k <= 4; k++) {
      const i = (bi + k + N) % N;
      const dx = px - this.x[i], dz = pz - this.z[i];
      const d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; bj = i; }
    }
    return this._loc(px, pz, bj);
  }
  _loc(px, pz, i) {
    const dx = px - this.x[i], dz = pz - this.z[i];
    const d = dx * this.rx[i] + dz * this.rz[i];
    const along = dx * this.tx[i] + dz * this.tz[i];
    return { i, d, s: i * this.ds + along };
  }

  /** Superficie en el punto (índice i, lateral d). */
  surface(i, d) {
    const u = this.uOf(i);
    const ad = Math.abs(d);
    let wall = this.halfW + this.kerbW + this.runoff;
    let pit = false;
    if (this.inPitZone(u)) {
      const po = this.pitOffset(u);
      if (po > 0.5) {
        wall = Math.max(wall, po + PIT.halfW + 7 + (d > 0 ? 0 : 0));
        if (d > 0 && Math.abs(d - po) <= PIT.halfW) pit = true;
      }
    }
    if (d < 0) wall = this.halfW + this.kerbW + this.runoff;
    if (pit) return { type: 'pit', grip: 1, drag: 0, wall, pit: true };
    if (ad <= this.halfW) return { type: 'road', grip: 1, drag: 0, wall };
    if (ad <= this.halfW + this.kerbW) return { type: 'kerb', grip: 0.93, drag: 0.1, wall };
    if (ad <= this.halfW + this.kerbW + 7) return { type: 'gravel', grip: 0.55, drag: 1, wall };
    return { type: 'grass', grip: 0.45, drag: 0.8, wall };
  }

  // ---------- Línea de carrera ----------
  _buildRacingLine() {
    const N = this.n;
    const lim = this.halfW - 1.7;
    const off = new Float32Array(N);
    const px = new Float32Array(N), pz = new Float32Array(N);
    const K = 4;
    const P = (j) => { const q = ((j % N) + N) % N; return [this.x[q] + this.rx[q] * off[q], this.z[q] + this.rz[q] * off[q]]; };
    for (let it = 0; it < 2500; it++) {
      for (let i = 0; i < N; i++) {
        const a = P(i - K), b = P(i + K), a2 = P(i - 2 * K), b2 = P(i + 2 * K);
        // paso de curvatura mínima (estencil biarmónico)
        const mx = (4 * (a[0] + b[0]) - (a2[0] + b2[0])) / 6 - this.x[i];
        const mz = (4 * (a[1] + b[1]) - (a2[1] + b2[1])) / 6 - this.z[i];
        const target = mx * this.rx[i] + mz * this.rz[i];
        off[i] = clamp(off[i] + (target - off[i]) * 0.5, -lim, lim);
      }
    }
    // suavizado final
    const sm = new Float32Array(N);
    for (let r = 0; r < 4; r++) {
      for (let i = 0; i < N; i++) sm[i] = (off[(i - 1 + N) % N] + 2 * off[i] + off[(i + 1) % N]) / 4;
      off.set(sm);
    }
    this.lineOff = off;
    this.lx = new Float32Array(N); this.lz = new Float32Array(N); this.lk = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      this.lx[i] = this.x[i] + this.rx[i] * off[i];
      this.lz[i] = this.z[i] + this.rz[i] * off[i];
    }
    for (let i = 0; i < N; i++) {
      const a = (i - 4 + N) % N, b = (i + 4) % N;
      const h1 = Math.atan2(this.lz[i] - this.lz[a], this.lx[i] - this.lx[a]);
      const h2 = Math.atan2(this.lz[b] - this.lz[i], this.lx[b] - this.lx[i]);
      const d = Math.hypot(this.lx[b] - this.lx[a], this.lz[b] - this.lz[a]) / 2;
      this.lk[i] = wrapAngle(h2 - h1) / Math.max(d, 1);
    }
  }

  /** Perfil de velocidad objetivo para la IA. skill ~0.85..1.0 */
  profile(skill, car) {
    const key = skill.toFixed(3) + car.id;
    if (this._profiles[key]) return this._profiles[key];
    const N = this.n, g = 9.81, rho = 1.2;
    const m = car.mass + 40;
    const c = (0.5 * rho * car.clA) / m;
    const mu = car.mu0 * 0.84 * skill;
    const muB = car.mu0 * 0.6 * skill;
    const vmax = 78;
    const v = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const kap = Math.abs(this.lk[i]);
      const denom = kap - mu * c;
      v[i] = denom <= 1e-5 ? vmax : Math.min(vmax, Math.sqrt((mu * g) / denom));
    }
    const ds = this.ds;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = N * 2 - 1; i >= 0; i--) { // frenado hacia atrás (con círculo de fricción)
        const j = i % N, nx = (j + 1) % N;
        const vn = v[nx];
        const f = Math.min(0.97, (vn * vn * Math.abs(this.lk[nx])) / (mu * (g + c * vn * vn)));
        const ab = muB * (g + c * vn * vn) * Math.sqrt(1 - f * f) + (0.5 * rho * car.cdA * vn * vn) / m;
        const vb = Math.sqrt(v[nx] * v[nx] + 2 * ab * ds);
        if (vb < v[j]) v[j] = vb;
      }
      for (let i = 0; i < N * 2; i++) { // aceleración hacia adelante
        const j = i % N, nx = (j + 1) % N;
        const vv = Math.max(v[j], 8);
        const aPow = (car.power * 0.85) / (m * vv) - (0.5 * rho * car.cdA * vv * vv) / m;
        const f = Math.min(0.97, (vv * vv * Math.abs(this.lk[j])) / (mu * (g + c * vv * vv)));
        const aTrac = mu * g * 0.62 * 0.85 * Math.sqrt(1 - f * f);
        const a = Math.max(0.3, Math.min(aPow, aTrac));
        const va = Math.sqrt(v[j] * v[j] + 2 * a * ds);
        if (va < v[nx]) v[nx] = va;
      }
    }
    // tiempo de vuelta estimado
    let t = 0;
    for (let i = 0; i < N; i++) t += ds / Math.max(v[i], 5);
    const out = { v, lapTime: t * 1.04 };
    this._profiles[key] = out;
    return out;
  }
}
