// GT3 Career – arranque, bucle principal y flujo del juego (menús, ciudad, casa, simulador, campeonato).
import * as THREE from './vendor/three.module.js';
import { S, load, save, reset, TOURNAMENTS, TEAMS, CALENDAR, DRIVERS, teamById, unreadCount, checkOffers, acceptOffer, declineOffer, applyTournament, applyChampionship, standings, tournamentUnlocked, nextRound } from './career.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { Sound } from './audio.js';
import { World } from './world.js';
import { Race } from './race.js';
import { Jobs } from './jobs.js';
import { drawCityMap, legendHtml, MAP_BOUNDS } from './citymap.js';
import { TRACK_DEFS } from './track.js';
import { fmtMoney, fmtTime, fmtClock, lerp } from './util.js';

const $ = (id) => document.getElementById(id);
const PC_PRICE = 500, WHEEL_PRICE = 150;
const G = { mode: 'title', world: null, race: null, last: performance.now(), saveT: 0, titleT: 0, hudT: 0 };
window.__G = G;

// ---------- Renderer ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
function applyQuality() {
  const q = S.settings.quality;
  renderer.setPixelRatio(q === 0 ? 0.7 : q === 1 ? Math.min(devicePixelRatio, 1.25) : Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight, false);
}
function onResize() {
  applyQuality();
  $('rotate').classList.toggle('hidden', !(innerHeight > innerWidth * 1.05 && 'ontouchstart' in window));
}
addEventListener('resize', onResize); addEventListener('orientationchange', onResize);

// ---------- Arranque ----------
load(); Input.init(); UI.init(); applyQuality(); onResize();
G.world = new World(renderer);
G.world.scene = G.world.city;
registerSW();
titleMenu();
requestAnimationFrame(loop);

function registerSW() { if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {}); }
async function goFullscreen() {
  try { if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen(); if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (e) { /* no soportado */ }
}

// ---------- Título ----------
function titleMenu() {
  G.mode = 'title'; Input.setMode('off'); UI.show('hud', false);
  const has = S.intro;
  UI.panel(`<p class="big-title">GT3 CAREER</p><p class="sub">De repartidor a piloto de carreras</p>
    ${has ? `<button class="btn primary" data-act="continue">▶ Continuar<small>Día ${S.day} · ${fmtMoney(S.money)}${S.team ? ' · ' + teamById(S.team).name : ''}</small></button>` : ''}
    <button class="btn ${has ? '' : 'primary'}" data-act="new">${has ? 'Nueva carrera' : '▶ Empezar'}</button>
    <button class="btn" data-act="settings">⚙ Ajustes y controles</button>
    <p style="text-align:center;font-size:12px;color:#7d8aa3">Pantalla completa y horizontal recomendado</p>`, (a) => {
    Sound.resume(); goFullscreen();
    if (a === 'continue') startGame(true);
    if (a === 'new') { if (has) confirmNew(); else { reset(); startGame(false); } }
    if (a === 'settings') settingsMenu(titleMenu);
  });
}
function confirmNew() {
  UI.panel(`<h2>¿Borrar tu progreso?</h2><p>Se perderá la carrera guardada.</p><div class="row"><button class="btn" data-act="no">Cancelar</button><button class="btn primary" data-act="yes">Sí, empezar de cero</button></div>`, (a) => { if (a === 'yes') { reset(); startGame(false); } else titleMenu(); });
}

function startGame(cont) {
  UI.close();
  if (!cont || !S.intro) {
    UI.panel(`<h2>🏁 Tu sueño: ser piloto GT3</h2>
      <p>Empiezas sin nada: <b>${fmtMoney(S.money)}</b> y un viejo hatchback.</p>
      <h3>El camino</h3>
      <p>1️⃣ <b>Trabaja</b>: reparte pizzas por la ciudad o cambia ruedas en el taller.<br>
      2️⃣ <b>Compra tu PC</b> y un volante en TechZone.<br>
      3️⃣ <b>Practica</b> en el simulador de tu casa y <b>gana torneos</b>.<br>
      4️⃣ Los equipos te ficharán: corre el <b>campeonato GT3</b> con clasificación, boxes y estrategia.</p>
      <p>Mundo abierto: camina (joystick izquierdo, arrastra a la derecha para mirar) o sube a tu auto.</p>
      <button class="btn primary" data-act="go">¡Vamos!</button>`, () => { S.intro = true; save(); UI.close(); enterCity(S.pos ? 'saved' : 'start'); });
  } else enterCity('saved');
}

// ---------- Ciudad ----------
function enterCity(at = 'start') {
  const w = G.world;
  G.mode = 'city';
  document.body.classList.remove('inrace');
  w.spawnCity(at === 'saved' && !S.pos ? 'start' : at);
  UI.show('hud', true); UI.show('hud-city', true); UI.show('hud-race', false);
  w.setTime(S.minutes); refreshHud();
}
function refreshHud() {
  UI.set('h-money', fmtMoney(S.money));
  UI.set('h-time', `Día ${S.day} · ${fmtClock(S.minutes)}`);
  const n = unreadCount(); const b = $('mailbadge'); b.textContent = n; b.classList.toggle('hidden', !n);
  if (!Jobs.delivery) UI.set('h-goal', goalText());
}
function goalText() {
  if (S.team) { const r = nextRound(); return r ? `🏁 Ve al autódromo: ${r.name}` : '📱 Revisa tus ofertas de contrato'; }
  if (!S.has.pc) return `💰 Ahorra ${fmtMoney(PC_PRICE)} para el PC (tienes ${fmtMoney(S.money)})`;
  if (!S.has.wheel) return `🎮 Compra volante y pedales (${fmtMoney(WHEEL_PRICE)})`;
  if (S.mail.some((m) => m.type === 'offer' && !m.answered)) return '📱 ¡Tienes una oferta de equipo!';
  return '🖥 Practica y gana torneos en el simulador (en casa)';
}

function cityInteract(loc) {
  const w = G.world;
  switch (loc.id) {
    case 'car': w.enterCar(); return;
    case 'exitcar': w.exitCar(); return;
    case 'home': fadeTo(() => { w.spawnHome(); UI.show('hud-city', true); }); return;
    case 'pizza':
      if (Jobs.delivery) UI.panel(`<h2>🍕 Pizzería Roma</h2><p>Ya tienes un pedido en curso.</p><button class="btn" data-act="cancel">Cancelar el pedido</button><button class="btn primary" data-act="ok">Seguir</button>`, (a) => { if (a === 'cancel') { Jobs.cancelDelivery(w); } UI.close(); });
      else UI.panel(`<h2>🍕 Pizzería Roma</h2><p>¡Necesitamos un repartidor! Cobras ≈ $60–$130 según distancia y rapidez. Puedes ir a pie o en tu auto.</p><button class="btn primary" data-act="go">Tomar un pedido</button><button class="btn" data-act="no">Ahora no</button>`, (a) => { UI.close(); if (a === 'go') Jobs.startDelivery(w); });
      return;
    case 'garage': Jobs.garage(() => refreshHud()); return;
    case 'tech': shopMenu(); return;
    case 'track': weekendMenu(); return;
  }
}

function shopMenu() {
  const item = (id, name, desc, price, owned, locked) => `<button class="btn ${owned || locked ? 'off' : ''}" data-act="buy_${id}">${owned ? '✔ ' : ''}${name} — ${fmtMoney(price)}<small>${locked ? 'Primero compra el PC' : desc}</small></button>`;
  UI.panel(`<h2>💻 TechZone</h2><p>Tu dinero: <b>${fmtMoney(S.money)}</b></p>
    ${item('pc', 'PC gamer', 'Necesario para el simulador de carreras', PC_PRICE, S.has.pc)}
    ${item('wheel', 'Volante y pedales', 'Necesario para los torneos online', WHEEL_PRICE, S.has.wheel, !S.has.pc)}
    <button class="btn primary" data-act="close">Salir</button>`, (a) => {
    if (a === 'close') { UI.close(); return; }
    const id = a.replace('buy_', '');
    const price = id === 'pc' ? PC_PRICE : WHEEL_PRICE;
    if (S.has[id]) return;
    if (id === 'wheel' && !S.has.pc) return;
    if (S.money < price) { UI.toast('No te alcanza el dinero. ¡Sigue trabajando!'); Sound.bad(); return; }
    S.money -= price; S.has[id] = true; save(); Sound.coin(); UI.toast(id === 'pc' ? '¡Compraste el PC! Ya puedes usar el simulador en casa.' : '¡Volante instalado! Ya puedes entrar a torneos.'); refreshHud(); shopMenu();
  });
}

// ---------- Casa ----------
function homeInteract(loc) {
  const w = G.world;
  if (loc.id === 'door') fadeTo(() => { w.spawnCity('start'); w.foot.x = -19; w.foot.z = 46; w.foot.yaw = -Math.PI / 2; });
  else if (loc.id === 'bed') UI.panel(`<h2>🛏 Descansar</h2><p>Dormir pasa al día siguiente y guarda la partida.</p><button class="btn primary" data-act="sleep">Dormir</button><button class="btn" data-act="no">Cancelar</button>`, (a) => { UI.close(); if (a === 'sleep') fadeTo(() => { S.day++; S.minutes = 8 * 60; save(); UI.toast(`Día ${S.day}. Partida guardada.`); refreshHud(); }); });
  else if (loc.id === 'pc') { if (!S.has.pc) UI.panel(`<h2>🖥 Escritorio vacío</h2><p>Aún no tienes PC. Gana dinero trabajando y cómpralo en TechZone (${fmtMoney(PC_PRICE)}).</p><button class="btn primary" data-act="ok">Ok</button>`, () => UI.close()); else simMenu(); }
}

function fadeTo(fn) { Input.clearEdges(); UI.fade(() => { fn(); refreshHud(); }, 330); }

// ---------- Simulador ----------
function simMenu(tab = 'prac') {
  const tabs = `<div class="tabs"><div class="tab ${tab === 'prac' ? 'on' : ''}" data-act="t_prac">Práctica</div><div class="tab ${tab === 'tour' ? 'on' : ''}" data-act="t_tour">Torneos</div><div class="tab ${tab === 'rank' ? 'on' : ''}" data-act="t_rank">Récords</div></div>`;
  let body = '';
  if (tab === 'prac') {
    body = `<p>Práctica libre con un GT3 del simulador. Mejora tus tiempos sin riesgo.</p>` + Object.entries(TRACK_DEFS).map(([id, d]) => `<div class="row"><button class="btn" data-act="p_${id}_0">${d.name}<small>Récord: ${S.sim.best[id + '0'] ? fmtTime(S.sim.best[id + '0']) : '—'}</small></button><button class="btn" data-act="p_${id}_1">Inverso<small>Récord: ${S.sim.best[id + '1'] ? fmtTime(S.sim.best[id + '1']) : '—'}</small></button></div>`).join('');
  } else if (tab === 'tour') {
    body = (S.has.wheel ? '' : '<p style="color:#ff9d00">Necesitas volante y pedales (TechZone) para competir en torneos.</p>') + TOURNAMENTS.map((t) => {
      const ok = tournamentUnlocked(t) && S.has.wheel; const rec = S.sim.t[t.id];
      return `<button class="btn ${ok ? '' : 'off'}" data-act="${ok ? 'T_' + t.id : ''}">${t.name} — ${TRACK_DEFS[t.track].name}${t.rev ? ' (inv.)' : ''}<small>${tournamentUnlocked(t) ? `${t.laps} vueltas · ${t.grid + 1} pilotos · 1º ${fmtMoney(t.prize[0])} · Mejor: ${rec ? 'P' + rec.best : '—'} · Ganados: ${rec ? rec.wins : 0}` : `🔒 Requiere reputación ${t.needRep} (tienes ${S.rep})`}</small></button>`;
    }).join('');
  } else {
    body = `<h3>Tus estadísticas</h3><p>Reputación: <b>${S.rep}</b> · Torneos ganados: <b>${S.sim.wins}</b> · Trofeos: <b>${S.trophies}</b></p>` + Object.entries(TRACK_DEFS).map(([id, d]) => `<p>${d.name}: ${S.sim.best[id + '0'] ? fmtTime(S.sim.best[id + '0']) : '—'} · inverso: ${S.sim.best[id + '1'] ? fmtTime(S.sim.best[id + '1']) : '—'}</p>`).join('');
  }
  UI.panel(`<h2>🖥 Simulador GT3</h2>${tabs}${body}<button class="btn primary" data-act="close">Levantarme del PC</button>`, (a) => {
    if (a === 'close') { UI.close(); return; }
    if (a.startsWith('t_')) return simMenu(a.slice(2));
    if (a.startsWith('p_')) { const [, id, rv] = a.split('_'); UI.close(); startRace({ kind: 'practice', trackId: id, rev: rv === '1', back: 'home', trackKey: id + rv, onFinish: practiceDone }); }
    if (a.startsWith('T_')) { const t = TOURNAMENTS.find((x) => 'T_' + x.id === a); UI.close(); startRace({ kind: 'tournament', trackId: t.track, rev: t.rev, laps: t.laps, grid: t.grid, skill: t.skill, mandatoryPit: false, aiPits: false, back: 'home', tourney: t, startPos: Math.min(t.grid, 6 + Math.floor(Math.random() * 4)), wearRate: 0.8, onFinish: (r) => tournamentDone(t, r) }); }
  });
}
function gapTxt(x, r) { if (x.laps < r.laps) return `+${r.laps - x.laps} vuelta${r.laps - x.laps > 1 ? 's' : ''}`; return x.pos === 1 ? fmtTime(x.time) : '+' + x.gap.toFixed(1); }
function practiceDone(r) {
  const cfgKey = G.race.cfg.trackKey;
  if (r.best < Infinity && (!S.sim.best[cfgKey] || r.best < S.sim.best[cfgKey])) { S.sim.best[cfgKey] = r.best; save(); }
  leaveRace('home');
}
function tournamentDone(t, r) {
  const res = applyTournament(t, r.pos);
  const rows = r.rows.slice(0, 8).map((x) => `<tr class="${x.player ? 'me' : ''}"><td>${x.pos}</td><td>${x.player ? 'Tú' : x.name}</td><td>${gapTxt(x, r)}</td></tr>`).join('');
  UI.panel(`<h2>🏆 ${t.name}</h2><p>Terminaste <b>P${r.pos}</b> de ${r.rows.length}${r.penalty ? ` (penalización ${r.penalty}s)` : ''}</p><table>${rows}</table>
    <h3>Recompensas</h3><p>Premio: <b>${fmtMoney(res.prize)}</b> · Reputación: <b>+${res.rep}</b> (total ${S.rep})</p>${res.offered ? '<p style="color:#4dff88">📩 ¡Un equipo te ha enviado una oferta! Revisa el teléfono en la ciudad.</p>' : ''}
    <button class="btn primary" data-act="ok">Continuar</button>`, () => { UI.close(); leaveRace('home'); });
}

// ---------- Campeonato ----------
function weekendMenu() {
  if (!S.team || !S.contract || S.contract.ended) {
    UI.panel(`<h2>🏁 Autódromo Nacional</h2><p>Solo los pilotos con contrato pueden entrar al paddock. ${S.rep >= 20 ? 'Revisa tus mensajes: puede que tengas una oferta.' : 'Gana torneos en el simulador para que los equipos te vean.'}</p><button class="btn primary" data-act="ok">Ok</button>`, () => UI.close()); return;
  }
  const c = S.contract, team = teamById(c.teamId), rd = CALENDAR[c.round];
  const qp = c.qualyPos;
  UI.panel(`<h2>🏁 Ronda ${c.round + 1}/${CALENDAR.length}: ${rd.name}</h2><p>Equipo: <b>${team.name}</b> · Puntos: <b>${c.points}</b></p>
    <button class="btn" data-act="qualy">⏱ Clasificación<small>${qp ? 'Posición de salida: P' + qp : '3 vueltas lanzadas · define tu parrilla'}</small></button>
    <button class="btn primary" data-act="race">🏎 Carrera (6 vueltas, parada obligatoria)<small>Entra a boxes con el botón BOXES y detente en tu box verde</small></button>
    <button class="btn" data-act="table">📊 Campeonato</button><button class="btn" data-act="close">Salir</button>`, (a) => {
    if (a === 'close') { UI.close(); return; }
    if (a === 'table') { standingsPanel(weekendMenu); return; }
    UI.close();
    const field = DRIVERS.slice(0, 14).map((n, i) => ({ name: n, skill: lerp(team.field[0], team.field[1], i / 13) }));
    const base = { trackId: rd.track, rev: rd.rev, team, playerName: 'Tú', back: 'track' };
    if (a === 'qualy') startRace({ ...base, kind: 'qualy', qLaps: 3, qualyField: field, onFinish: (r) => { c.qualyPos = r.pos; save(); UI.panel(`<h2>⏱ Clasificación</h2><p>Mejor vuelta: <b>${fmtTime(r.best)}</b></p><h3>Saldrás desde P${r.pos}</h3><button class="btn primary" data-act="ok">Continuar</button>`, () => { UI.close(); leaveRace('track'); }); } });
    if (a === 'race') startRace({ ...base, kind: 'race', laps: 6, grid: 14, skill: team.field, mandatoryPit: true, aiPits: true, startPos: (c.qualyPos || 15) - 1, onFinish: championshipDone });
  });
}
function championshipDone(r) {
  const c = S.contract;
  const res = applyChampionship(r.rows.map((x) => ({ name: x.name, pos: x.pos, player: x.player })), r.pos, r.fastest);
  delete c.qualyPos;
  const rows = r.rows.slice(0, 10).map((x) => `<tr class="${x.player ? 'me' : ''}"><td>${x.pos}</td><td>${x.player ? 'Tú' : x.name}</td><td>${gapTxt(x, r)}</td><td>${x.best < Infinity ? fmtTime(x.best) : '—'}</td></tr>`).join('');
  let extra = '';
  if (res.seasonOver) extra = res.champion ? '<h3 style="color:#4dff88">🏆 ¡ERES EL CAMPEÓN GT3! 🏆</h3><p>Has completado el sueño. Puedes seguir compitiendo en una nueva temporada con las ofertas de tu teléfono.</p>' : `<h3>Fin de temporada: ${res.finalPos}º</h3><p>Revisa tu teléfono: hay ofertas de contrato.</p>`;
  UI.panel(`<h2>🏁 Resultado de carrera</h2><p>Terminaste <b>P${r.pos}</b>${r.penalty ? ` · penalización ${r.penalty}s${r.pitPenalty ? ' (sin parada obligatoria)' : ''}` : ''} · Vuelta rápida: ${r.fastest || '—'}</p>
    <table><tr><th>#</th><th>Piloto</th><th>Tiempo</th><th>Mejor</th></tr>${rows}</table>
    <h3>Premios</h3><p>Puntos: <b>+${res.pts}</b> · Dinero: <b>${fmtMoney(res.money)}</b> · Reputación +${res.repGain}</p>${extra}
    <button class="btn primary" data-act="ok">Continuar</button>`, () => { UI.close(); leaveRace('track'); });
}
function standingsPanel(back) {
  const rows = standings().slice(0, 12).map((x, i) => `<tr class="${x.player ? 'me' : ''}"><td>${i + 1}</td><td>${x.player ? 'Tú' : x.name}</td><td>${x.pts}</td></tr>`).join('');
  UI.panel(`<h2>📊 Campeonato</h2><table>${rows}</table><button class="btn primary" data-act="ok">Volver</button>`, () => back());
}

// ---------- Carreras ----------
function startRace(cfg) {
  cfg.team = cfg.team || { color: '#2b8cff', accent: '#ffffff', number: 7, power: 1, grip: 1 };
  UI.close(); Sound.resume();
  UI.fade(() => {
    G.back = cfg.back;
    G.race = new Race(renderer, cfg);
    G.mode = 'race';
    document.body.classList.add('inrace');
    UI.show('hud', true); UI.show('hud-city', false); UI.show('hud-race', true); UI.show('prompt', false);
    Input.setMode('drive'); Input.clearEdges();
    G.world.setTime(S.minutes);
    UI.toast(cfg.kind === 'race' || cfg.kind === 'tournament' ? 'Parrilla de salida: espera las luces' : cfg.kind === 'qualy' ? 'Clasificación: 3 vueltas, la mejor cuenta' : 'Práctica libre · ☰ para salir', 3200);
  }, 350);
}
function leaveRace(where) {
  UI.fade(() => {
    if (G.race) { G.race.dispose(); G.race = null; }
    document.body.classList.remove('inrace');
    UI.show('hud-race', false);
    const w = G.world;
    if (where === 'home') { G.mode = 'city'; w.spawnHome(); UI.show('hud-city', true); } else { enterCity('track'); }
    refreshHud(); save();
  });
}

// ---------- Teléfono / ajustes / pausa ----------
function phoneMenu(tab = 'mail') {
  const tabs = `<div class="tabs"><div class="tab ${tab === 'mail' ? 'on' : ''}" data-act="t_mail">✉ Mensajes${unreadCount() ? ' (' + unreadCount() + ')' : ''}</div><div class="tab ${tab === 'career' ? 'on' : ''}" data-act="t_career">🏁 Carrera</div><div class="tab ${tab === 'me' ? 'on' : ''}" data-act="t_me">👤 Perfil</div></div>`;
  let body = '';
  if (tab === 'mail') {
    S.mail.forEach((m) => { if (m.type !== 'offer' || m.answered) m.read = true; });
    body = S.mail.length ? S.mail.map((m) => `<div class="mail ${m.read ? '' : 'unread'}"><b>${m.subject}</b><p>${m.body}</p>${m.type === 'offer' && !m.answered ? `<div class="row"><button class="btn" data-act="no_${m.id}">Rechazar</button><button class="btn primary" data-act="ok_${m.id}">Aceptar</button></div>` : m.answered ? `<small>${m.answered === 'accepted' ? '✔ Aceptada' : '✖ Rechazada'}</small>` : ''}</div>`).join('') : '<p>Sin mensajes todavía. Gana torneos para que los equipos te contacten.</p>';
  } else if (tab === 'career') {
    if (S.team) { const c = S.contract, t = teamById(S.team); body = `<p>Equipo: <b>${t.name}</b> · Temporada ${c.season}</p><p>Próxima ronda: <b>${CALENDAR[c.round] ? CALENDAR[c.round].name : '—'}</b> (${c.round}/${CALENDAR.length})</p><table>${standings().slice(0, 10).map((x, i) => `<tr class="${x.player ? 'me' : ''}"><td>${i + 1}</td><td>${x.player ? 'Tú' : x.name}</td><td>${x.pts}</td></tr>`).join('')}</table>`; }
    else body = '<p>Aún no tienes equipo. Reputación: <b>' + S.rep + '</b>. Gana torneos del simulador para recibir ofertas.</p>' + TEAMS.map((t) => `<p>• ${t.name}: reputación ${t.repReq}</p>`).join('');
  } else {
    body = `<p>💰 ${fmtMoney(S.money)} · ⭐ Reputación ${S.rep}</p><p>🏆 Trofeos ${S.trophies} · Torneos ganados ${S.sim.wins}</p><p>Entregas: ${S.jobs.delivery} · Turnos taller: ${S.jobs.garage}</p><p>Carreras: ${S.stats.races} · Victorias: ${S.stats.wins} · Podios: ${S.stats.podiums}</p><p>PC: ${S.has.pc ? '✔' : '✖'} · Volante: ${S.has.wheel ? '✔' : '✖'}</p>`;
  }
  UI.panel(`<h2>📱 Teléfono</h2>${tabs}${body}<button class="btn primary" data-act="close">Cerrar</button>`, (a) => {
    if (a === 'close') { UI.close(); refreshHud(); return; }
    if (a.startsWith('t_')) return phoneMenu(a.slice(2));
    if (a.startsWith('ok_')) { acceptOffer(a.slice(3)); UI.toast('¡Contrato firmado! Ve al autódromo.'); Sound.good(); }
    if (a.startsWith('no_')) declineOffer(a.slice(3));
    phoneMenu(tab);
  });
}
function settingsMenu(back) {
  const st = S.settings;
  const opt = (key, label, vals) => `<h3>${label}</h3><div class="row">${vals.map(([v, t]) => `<button class="btn ${st[key] === v ? 'primary' : ''}" data-act="${key}:${v}">${t}</button>`).join('')}</div>`;
  UI.panel(`<h2>⚙ Ajustes</h2>${opt('controls', 'Dirección (táctil)', [['wheel', 'Volante'], ['buttons', 'Botones'], ['tilt', 'Giroscopio']])}
    ${opt('assist', 'Ayudas de conducción', [['facil', 'Fácil'], ['normal', 'Normal'], ['pro', 'Pro (manual)']])}
    ${opt('quality', 'Gráficos', [[0, 'Bajo'], [1, 'Medio'], [2, 'Alto']])}
    ${opt('mirror', 'Retrovisor', [[true, 'Sí'], [false, 'No']])}
    ${opt('sound', 'Sonido', [[true, 'Sí'], [false, 'No']])}
    <button class="btn" data-act="calib">Calibrar giroscopio</button><button class="btn" data-act="inv">Invertir giroscopio: ${st.invertTilt ? 'SÍ' : 'NO'}</button>
    <button class="btn primary" data-act="back">Listo</button>`, (a) => {
    if (a === 'back') { save(); if (back) back(); else UI.close(); return; }
    if (a === 'calib') { Input.calibrate(); UI.toast('Giroscopio calibrado: sostén el teléfono recto'); return; }
    if (a === 'inv') { st.invertTilt = !st.invertTilt; settingsMenu(back); return; }
    const [k, v] = a.split(':'); let val = v === 'true' ? true : v === 'false' ? false : /^\d$/.test(v) ? parseInt(v, 10) : v;
    st[k] = val; if (k === 'quality') applyQuality(); if (k === 'sound') Sound.setEnabled(val); if (k === 'controls' && val === 'tilt') Input.enableTilt();
    settingsMenu(back);
  });
}
function pauseMenu() {
  if (G.mode === 'race') {
    const r = G.race; if (!r || r.done) return; r.paused = true;
    UI.panel(`<h2>⏸ Pausa</h2><button class="btn primary" data-act="resume">Continuar</button><button class="btn" data-act="cam">Cambiar cámara</button><button class="btn" data-act="settings">⚙ Ajustes</button>
      ${r.practice ? '<button class="btn" data-act="quit">Salir de la sesión</button>' : '<button class="btn" data-act="quit">Abandonar carrera (sin premios)</button>'}`, (a) => {
      if (a === 'resume') { UI.close(); r.paused = false; }
      if (a === 'cam') { r.cycleCamera(); }
      if (a === 'settings') settingsMenu(() => { UI.close(); pauseMenu(); });
      if (a === 'quit') { UI.close(); if (r.practice) { r.done = false; r.finish(); r.cfg.onFinish && 0; } else { leaveRace(G.back); } }
    });
  } else if (G.mode === 'city') {
    UI.panel(`<h2>⏸ Menú</h2><button class="btn primary" data-act="resume">Continuar</button><button class="btn" data-act="phone">📱 Teléfono</button><button class="btn" data-act="settings">⚙ Ajustes</button><button class="btn" data-act="save">💾 Guardar y salir al título</button>`, (a) => {
      if (a === 'resume') UI.close();
      if (a === 'phone') phoneMenu();
      if (a === 'settings') settingsMenu(() => { UI.close(); pauseMenu(); });
      if (a === 'save') { savePos(); UI.close(); titleMenu(); }
    });
  }
}
function savePos() { const w = G.world; if (w.where === 'city') { const p = w.mode === 'car' ? w.carPhys : w.foot; S.pos = { x: p.x, z: p.z, yaw: w.mode === 'car' ? p.yaw : w.foot.yaw }; } save(); }

// ---------- Bucle ----------
function loop(now) {
  const dt = Math.min(0.1, (now - G.last) / 1000); G.last = now;
  requestAnimationFrame(loop);
  Input.update(dt);
  try {
    if (G.mode === 'title') {
      G.titleT += dt; const w = G.world; const a = G.titleT * 0.05;
      w.camera.position.set(Math.cos(a) * 160, 60, Math.sin(a) * 160); w.camera.lookAt(0, 15, 0); w.scene = w.city; w.setTime(10 * 60);
      w.render(); Input.clearEdges();
    } else if (G.mode === 'city') {
      cityFrame(dt);
    } else if (G.mode === 'race' && G.race) {
      const r = G.race;
      if (Input.take('pause') && !UI.open) pauseMenu();
      Input.take('phone');
      r.update(dt); r.render();
    }
  } catch (e) { console.error(e); window.__err = String(e && e.stack || e); }
}
function mapMenu() {
  UI.panel(`<h2>🗺 Mapa de la ciudad</h2><canvas id="mapc" width="640" height="560" style="display:block;margin:0 auto;max-width:100%;max-height:58vh;border-radius:10px"></canvas><p class="small" style="margin:6px 0">${legendHtml(G.world)} · 🟡 tú · 📦 entrega</p><button class="btn primary" data-act="x">Cerrar</button>`, () => UI.close(), 'wide');
  const cv = $('mapc'), w = G.world, pp = w.playerPos();
  const bw = MAP_BOUNDS.x1 - MAP_BOUNDS.x0, bh = MAP_BOUNDS.z1 - MAP_BOUNDS.z0;
  const span = Math.max(bw, bh * cv.width / cv.height);
  const draw = () => { if (!UI.open || !$('mapc')) return; drawCityMap(cv.getContext('2d'), cv.width, cv.height, { cx: (MAP_BOUNDS.x0 + MAP_BOUNDS.x1) / 2, cz: (MAP_BOUNDS.z0 + MAP_BOUNDS.z1) / 2, span }, w, { labels: true }); requestAnimationFrame(draw); };
  void pp; draw();
}
function cityFrame(dt) {
  const w = G.world;
  if (Input.take('pause')) { if (UI.open) UI.close(); else pauseMenu(); }
  if (Input.take('phone') && !UI.open) phoneMenu();
  if (Input.take('map') && !UI.open && w.where === 'city') mapMenu();
  const cmEl = $('citymap'); cmEl.classList.toggle('hidden', w.where !== 'city');
  if (w.where === 'city') {
    G.mapT = (G.mapT || 0) + dt;
    if (G.mapT > 0.1 && !UI.open) { G.mapT = 0; const pp = w.playerPos(); drawCityMap(cmEl.getContext('2d'), cmEl.width, cmEl.height, { cx: pp.x, cz: pp.z, span: 320 }, w); }
  }
  if (!UI.open) {
    w.update(dt);
    if (w.where === 'city') { S.minutes += dt * 1.6; G.saveT += dt; w.setTime(S.minutes); }
    const jobMsg = Jobs.update(dt, w);
    if (jobMsg === 'done') refreshHud();
    G.hudT += dt; if (G.hudT > 0.25) { G.hudT = 0; refreshHud(); if (jobMsg) UI.set('h-goal', jobMsg); }
    const near = w.near;
    UI.prompt(near ? (near.id === 'car' || near.id === 'exitcar' ? near.name : near.name) : null);
    $('b-act').classList.toggle('hidden', !near || w.mode === 'car');
    $('b-act2').classList.toggle('hidden', !near || w.mode !== 'car');
    const act = Input.take('interact');
    if (near && act) {
      if (w.where === 'home') homeInteract(near); else cityInteract(near);
    }
    if (G.saveT > 20) { G.saveT = 0; savePos(); }
  } else Input.clearEdges();
  w.render();
}

// Pausar al ocultar la pestaña
document.addEventListener('visibilitychange', () => { if (document.hidden && G.mode === 'race' && G.race && !G.race.done && !UI.open) pauseMenu(); });
Object.assign(G, { startRace, enterCity, simMenu, weekendMenu, phoneMenu, S, Input });
window.__booted = true; if (window.__bootOk) window.__bootOk();
