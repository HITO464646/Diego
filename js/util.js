// Utilidades matemáticas y de formato (sin dependencias de DOM)
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const sign = (v) => (v < 0 ? -1 : 1);
export const wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
export const damp = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));

// PRNG determinista (mulberry32)
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  return f;
}

export function fmtTime(sec, signed = false) {
  if (sec == null || !isFinite(sec)) return '--:--.---';
  const neg = sec < 0;
  sec = Math.abs(sec);
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  const str = (m > 0 ? m + ':' : '') + (m > 0 && s < 10 ? '0' : '') + s.toFixed(3);
  return (neg ? '-' : signed ? '+' : '') + str;
}
export function fmtGap(sec) {
  if (sec == null || !isFinite(sec)) return '--';
  return (sec >= 0 ? '+' : '-') + Math.abs(sec).toFixed(1);
}
export const fmtMoney = (n) => '$' + Math.round(n).toLocaleString('es-AR');
export function fmtClock(minutes) {
  const m = Math.floor(minutes) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}
export const ordinal = (n) => `P${n}`;
export const KMH = 3.6;

// Ruido de valores tileable (para texturas procedurales)
export function makeNoise(seed, size = 16) {
  const r = rng(seed), g = new Float32Array(size * size);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = sm(x - xi), fy = sm(y - yi);
    const a = g[((yi % size + size) % size) * size + ((xi % size + size) % size)], b = g[((yi % size + size) % size) * size + (((xi + 1) % size + size) % size)];
    const c = g[(((yi + 1) % size + size) % size) * size + ((xi % size + size) % size)], d = g[(((yi + 1) % size + size) % size) * size + (((xi + 1) % size + size) % size)];
    return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
  };
}
/** Rellena un canvas pixel a pixel: fn(u,v,n1,n2,n3) -> [r,g,b] (n* = ruido tileable de 3 escalas, 0..1) */
export function paintNoise(ctx, w, h, seed, fn) {
  const n1 = makeNoise(seed, 4), n2 = makeNoise(seed + 1, 16), n3 = makeNoise(seed + 2, 64);
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    const o = fn(u, v, n1(u * 4, v * 4), n2(u * 16, v * 16), n3(u * 64, v * 64));
    const i = (y * w + x) * 4; d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
