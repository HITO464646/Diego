// Estado del juego, guardado, torneos, equipos, calendario y mensajes.
import { clamp } from './util.js';

const KEY = 'gt3career.save.v1';

export const TOURNAMENTS = [
  { id: 'novato', name: 'Copa Novato Sim', track: 'costa', rev: false, laps: 3, grid: 10, skill: [0.82, 0.9], prize: [300, 150, 80], rep: [22, 12, 6], needRep: 0, desc: 'Tu primer torneo online. Rivales amateurs.' },
  { id: 'amateur', name: 'Liga Amateur Sim', track: 'sur', rev: false, laps: 4, grid: 12, skill: [0.86, 0.95], prize: [650, 320, 160], rep: [30, 16, 8], needRep: 20, desc: 'Más rivales y más ritmo.' },
  { id: 'pro', name: 'Desafío Pro Sim', track: 'monta', rev: false, laps: 4, grid: 14, skill: [0.92, 1.0], prize: [1300, 650, 320], rep: [45, 25, 12], needRep: 60, desc: 'Los mejores pilotos virtuales.' },
  { id: 'elite', name: 'Sim Masters', track: 'costa', rev: true, laps: 5, grid: 16, skill: [0.96, 1.04], prize: [2600, 1300, 650], rep: [60, 35, 15], needRep: 120, desc: 'La élite del simulador.' },
];

export const TEAMS = [
  { id: 'rookie', name: 'Rookie Racing', tier: 3, color: '#2b8cff', accent: '#ffffff', number: 77, repReq: 20, salary: 400, bonusWin: 700, bonusPodium: 300, power: 0.97, grip: 0.985, field: [0.84, 0.95], desc: 'Equipo joven con ganas de crecer. Auto discreto.' },
  { id: 'velocita', name: 'Velocità Motorsport', tier: 2, color: '#e23c3c', accent: '#ffd400', number: 12, repReq: 70, salary: 1000, bonusWin: 1500, bonusPodium: 600, power: 1.0, grip: 1.0, field: [0.9, 1.0], desc: 'Equipo competitivo de media tabla alta.' },
  { id: 'apex', name: 'Apex Works Team', tier: 1, color: '#15171c', accent: '#00e5a8', number: 1, repReq: 150, salary: 2400, bonusWin: 3500, bonusPodium: 1400, power: 1.025, grip: 1.015, field: [0.95, 1.04], desc: 'El equipo oficial. Pelea por el título.' },
];

export const CALENDAR = [
  { track: 'costa', rev: false, name: 'GP Costa Azul' },
  { track: 'sur', rev: false, name: 'GP del Sur' },
  { track: 'monta', rev: false, name: 'GP Montaña' },
  { track: 'costa', rev: true, name: 'GP Costa Azul (inverso)' },
  { track: 'sur', rev: true, name: 'GP del Sur (inverso)' },
  { track: 'monta', rev: true, name: 'GP Montaña (inverso)' },
];
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export const DRIVERS = ['M. Alvarez', 'T. Brandt', 'K. Nakamura', 'L. Ferreira', 'J. Moreau', 'S. Kowalski', 'D. Ricci', 'A. Haddad', 'P. Okafor', 'E. Lindqvist', 'R. Vidal', 'C. Dupont', 'N. Petrov', 'H. Tanaka', 'B. Silva', 'G. Romano', 'F. Becker', 'O. Costa', 'V. Larsen', 'I. Mendez'];
export const RIVAL_TEAMS = [['#f2b01e', '#111'], ['#2fbf71', '#fff'], ['#9b59d0', '#fff'], ['#ff6a2b', '#111'], ['#e8e8e8', '#c8102e'], ['#17a2b8', '#fff'], ['#7a7f8a', '#ffd400'], ['#d6336c', '#fff'], ['#3b5bdb', '#ffd400'], ['#a0e82b', '#111'], ['#ff9f1a', '#222'], ['#c0392b', '#fff'], ['#1abc9c', '#222'], ['#5d4037', '#f5f5f5'], ['#34495e', '#e74c3c'], ['#f1c40f', '#2c3e50']];

const DEFAULT = () => ({
  v: 1, money: 120, day: 1, minutes: 8 * 60, rep: 0,
  has: { pc: false, wheel: false },
  jobs: { delivery: 0, garage: 0 },
  sim: { t: {}, best: {}, wins: 0 },
  mail: [], offered: {},
  team: null, contract: null,
  trophies: 0,
  stats: { races: 0, wins: 0, podiums: 0 },
  settings: { quality: 1, controls: 'wheel', assist: 'normal', sound: true, mirror: true, cam: 'cockpit', sens: 1, invertTilt: false },
  pos: null, intro: false,
});

export const S = DEFAULT();

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const d = JSON.parse(raw); Object.assign(S, DEFAULT(), d); S.settings = { ...DEFAULT().settings, ...(d.settings || {}) }; return true; }
  } catch (e) { /* sin almacenamiento */ }
  return false;
}
export function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } }
export function reset() { const keep = S.settings; Object.assign(S, DEFAULT()); S.settings = keep; save(); }

export const teamById = (id) => TEAMS.find((t) => t.id === id);

export function addMail(m) {
  const id = 'm' + Date.now() + Math.floor(Math.random() * 999);
  S.mail.unshift({ id, read: false, day: S.day, ...m });
  save();
  return id;
}
export const unreadCount = () => S.mail.filter((m) => !m.read).length;

/** Revisa si algún equipo envía una oferta. Devuelve true si llegó una nueva. */
export function checkOffers() {
  let got = false;
  const curTier = S.team ? teamById(S.team).tier : 99;
  for (const t of TEAMS) {
    if (S.rep >= t.repReq && t.tier < curTier && !S.offered[t.id]) {
      S.offered[t.id] = true;
      addMail({
        type: 'offer', teamId: t.id, from: t.name, subject: `Oferta de contrato: ${t.name}`,
        body: `Hemos seguido tus resultados en el simulador. Queremos ficharte para la temporada GT3: ${CALENDAR.length} carreras, sueldo de ${'$' + t.salary} por carrera, bono de $${t.bonusWin} por victoria y $${t.bonusPodium} por podio.`,
      });
      got = true;
    }
  }
  return got;
}

export function acceptOffer(mailId) {
  const m = S.mail.find((x) => x.id === mailId);
  if (!m || m.answered) return false;
  m.answered = 'accepted'; m.read = true;
  const t = teamById(m.teamId);
  S.team = t.id;
  S.contract = { teamId: t.id, round: 0, points: 0, results: [], rivals: initRivals(t), season: (S.contract?.season || 0) + 1 };
  save();
  return true;
}
export function declineOffer(mailId) {
  const m = S.mail.find((x) => x.id === mailId);
  if (m) { m.answered = 'declined'; m.read = true; save(); }
}

function initRivals(team) {
  const r = {};
  const names = DRIVERS.slice(0, 15);
  names.forEach((n) => { r[n] = 0; });
  return r;
}

export function nextRound() { return S.contract ? CALENDAR[S.contract.round] : null; }

/** Aplica el resultado de una carrera del campeonato. res: [{name, pos, player}] */
export function applyChampionship(res, playerPos, fastest) {
  const c = S.contract, t = teamById(c.teamId);
  const pts = POINTS[playerPos - 1] || 0;
  c.points += pts;
  for (const r of res) if (!r.player) c.rivals[r.name] = (c.rivals[r.name] || 0) + (POINTS[r.pos - 1] || 0);
  c.results.push(playerPos);
  let money = t.salary;
  if (playerPos === 1) money += t.bonusWin; else if (playerPos <= 3) money += t.bonusPodium;
  S.money += money;
  S.stats.races++; if (playerPos === 1) S.stats.wins++; if (playerPos <= 3) S.stats.podiums++;
  const repGain = playerPos === 1 ? 30 : playerPos <= 3 ? 16 : playerPos <= 5 ? 8 : 3;
  S.rep += repGain;
  c.round++;
  let seasonOver = false, champion = false, finalPos = 0;
  if (c.round >= CALENDAR.length) {
    seasonOver = true;
    const table = standings();
    finalPos = table.findIndex((x) => x.player) + 1;
    champion = finalPos === 1;
    if (champion) { S.trophies++; S.rep += 40; S.money += t.bonusWin * 2; }
    addMail({ type: 'info', from: t.name, subject: `Fin de temporada ${c.season}`, body: `Terminaste ${finalPos}º en el campeonato con ${c.points} puntos.${champion ? ' ¡ERES CAMPEÓN GT3!' : ''} Tu contrato ha concluido; puedes renovar eligiendo una oferta.` });
    S.offered = {}; // permite renovar/mejorar
    S.team = null; S.contract = { ...c, ended: true };
    // el equipo actual vuelve a ofrecer renovación
    const curTier = t.tier;
    for (const tm of TEAMS) {
      if ((tm.tier <= curTier && S.rep >= tm.repReq) || tm.id === t.id) {
        S.offered[tm.id] = true;
        addMail({ type: 'offer', teamId: tm.id, from: tm.name, subject: `Contrato temporada ${c.season + 1}: ${tm.name}`, body: `Te ofrecemos continuar. Sueldo $${tm.salary} por carrera, bono victoria $${tm.bonusWin}, podio $${tm.bonusPodium}.` });
      }
    }
  }
  checkOffers();
  save();
  return { money, pts, repGain, seasonOver, champion, finalPos };
}

export function standings() {
  const c = S.contract; if (!c) return [];
  const arr = Object.entries(c.rivals).map(([name, pts]) => ({ name, pts }));
  arr.push({ name: 'Tú', pts: c.points, player: true });
  arr.sort((a, b) => b.pts - a.pts);
  return arr;
}

/** Resultado de torneo de simulador */
export function applyTournament(t, pos) {
  const rec = S.sim.t[t.id] || (S.sim.t[t.id] = { plays: 0, wins: 0, best: 99 });
  rec.plays++; rec.best = Math.min(rec.best, pos);
  let prize = 0, rep = 0;
  if (pos <= 3) { prize = t.prize[pos - 1]; rep = t.rep[pos - 1]; }
  else if (pos <= 6) { prize = 30; rep = 2; }
  if (pos === 1) { rec.wins++; S.sim.wins++; S.trophies += 0; }
  S.money += prize; S.rep += rep;
  S.minutes += 60;
  const offered = checkOffers();
  save();
  return { prize, rep, offered };
}

export function tournamentUnlocked(t) { return S.rep >= t.needRep; }
