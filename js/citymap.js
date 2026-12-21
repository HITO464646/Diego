// Mapa de la ciudad: minimapa en el HUD y mapa completo con todos los lugares.
import { CITY } from './world.js';

const { PITCH, SLAB, NB } = CITY;
export const MAP_BOUNDS = { x0: -(NB + 1) * PITCH, x1: (NB + 0.5) * PITCH + 160, z0: -(NB + 1) * PITCH, z1: (NB + 1) * PITCH };

/** Dibuja el mapa. view = {cx, cz, span} (metros visibles en horizontal). opts.labels muestra nombres. */
export function drawCityMap(ctx, w, h, view, world, opts = {}) {
  const sc = w / view.span;
  const X = (x) => w / 2 + (x - view.cx) * sc, Z = (z) => h / 2 + (z - view.cz) * sc;
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#1a2a1e'; ctx.fillRect(0, 0, w, h);
  // calles
  ctx.fillStyle = '#4a4e57';
  const x0 = -(NB + 1) * PITCH, x1 = (NB + 0.5) * PITCH + 160;
  for (let k = -NB; k <= NB + 1; k++) {
    const c = (k - 0.5) * PITCH;
    ctx.fillRect(X(c - 8), Z(-(NB + 1.5) * PITCH), 16 * sc, (NB + 1.5) * PITCH * 2 * sc);
    ctx.fillRect(X(x0), Z(c - 8), (x1 - x0) * sc, 16 * sc);
  }
  // avenida al autódromo
  ctx.fillRect(X((NB + 0.5) * PITCH), Z(-11), 160 * sc, 22 * sc);
  // manzanas
  for (let i = -NB; i <= NB; i++) for (let j = -NB; j <= NB; j++) {
    const park = world.parks.some(([px, pz]) => px === i * PITCH && pz === j * PITCH);
    ctx.fillStyle = park ? '#3f8a3a' : '#8d9099';
    ctx.fillRect(X(i * PITCH - SLAB), Z(j * PITCH - SLAB), SLAB * 2 * sc, SLAB * 2 * sc);
  }
  // lugares
  const icons = [];
  for (const l of world.locs) {
    const bx = l.id === 'track' ? l.x : l.x, bz = l.id === 'track' ? l.z : l.z - 22;
    icons.push({ x: bx, z: bz, l });
  }
  const fs = opts.labels ? 15 : 12;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const it of icons) {
    const px = X(it.x), pz = Z(it.z), r = (opts.labels ? 15 : 10);
    ctx.fillStyle = it.l.color || '#ffd400'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, pz, r, 0, 7); ctx.fill(); ctx.stroke();
    ctx.font = `${fs}px Arial`; ctx.fillStyle = '#000'; ctx.fillText(it.l.icon || '•', px, pz + 1);
    if (opts.labels) { ctx.font = 'bold 12px Arial'; ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.fillStyle = '#fff'; ctx.strokeText(it.l.name, px, pz + r + 9); ctx.fillText(it.l.name, px, pz + r + 9); }
  }
  // destino de reparto
  if (world.wp) {
    const px = X(world.wp.x), pz = Z(world.wp.z), pulse = 1 + 0.2 * Math.sin(performance.now() / 180);
    ctx.fillStyle = '#35e06f'; ctx.strokeStyle = '#04200c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px, pz, 8 * pulse, 0, 7); ctx.fill(); ctx.stroke();
    ctx.font = '11px Arial'; ctx.fillStyle = '#000'; ctx.fillText('📦', px, pz + 1);
  }
  // auto del jugador
  const cp = world.carPhys;
  if (cp && world.where === 'city' && world.mode !== 'car') {
    ctx.font = `${opts.labels ? 18 : 13}px Arial`; ctx.fillStyle = '#fff'; ctx.fillText('🚗', X(cp.x), Z(cp.z));
  }
  // jugador (flecha con rumbo)
  const pp = world.playerPos();
  ctx.save(); ctx.translate(X(pp.x), Z(pp.z)); ctx.rotate(pp.yaw || 0);
  ctx.fillStyle = '#ffd400'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
  const s = opts.labels ? 11 : 8;
  ctx.beginPath(); ctx.moveTo(s, 0); ctx.lineTo(-s * 0.7, s * 0.7); ctx.lineTo(-s * 0.3, 0); ctx.lineTo(-s * 0.7, -s * 0.7); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  // norte
  ctx.font = 'bold 12px Arial'; ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText('N ↑', 8, 12);
  ctx.restore();
}

export function legendHtml(world) {
  return world.locs.map((l) => `<span class="lg">${l.icon || '•'} ${l.name}</span>`).join(' · ');
}
