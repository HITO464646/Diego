// Trabajos para ganar dinero: repartidor de pizzas (mundo abierto) y taller mecánico (minijuego).
import { S, save } from './career.js';
import { UI } from './ui.js';
import { Sound } from './audio.js';
import { clamp, fmtMoney } from './util.js';

const PITCH = 100;

export const Jobs = {
  delivery: null,

  startDelivery(world) {
    const R = Math.random;
    let bx, bz, tries = 0;
    do { bx = Math.round((R() - 0.5) * 6); bz = Math.round((R() - 0.5) * 6); tries++; } while (((bx === 0 && bz === 0) || (bx === 2 && bz === -1)) && tries < 20);
    const north = R() < 0.5;
    const dest = { x: bx * PITCH + (R() - 0.5) * 50, z: bz * PITCH + (north ? -40 : 40) };
    const from = world.playerPos();
    const dist = Math.hypot(dest.x - from.x, dest.z - from.z);
    this.delivery = { dest, dist, timeLeft: dist / 3.6 + 30, total: dist / 3.6 + 30 };
    world.setWaypoint(dest);
    UI.toast('🍕 Pedido recogido. ¡Llévalo a la baliza verde!');
    Sound.good();
  },

  update(dt, world, ui) {
    const d = this.delivery; if (!d) return '';
    d.timeLeft -= dt;
    const pp = world.playerPos();
    const dist = Math.hypot(pp.x - d.dest.x, pp.z - d.dest.z);
    const sp = world.mode === 'car' ? world.carPhys.speed : 0;
    if (dist < 7 && sp < 14) {
      const late = d.timeLeft < 0;
      const pay = Math.round(late ? 25 : 45 + d.dist * 0.12 + d.timeLeft * 0.5);
      S.money += pay; S.jobs.delivery++; S.minutes += 45; save();
      UI.toast(late ? `Llegaste tarde. Pago: ${fmtMoney(pay)}` : `¡Entrega perfecta! +${fmtMoney(pay)}`); Sound.coin();
      this.delivery = null; world.setWaypoint(null);
      return 'done';
    }
    return `🍕 Entrega: ${Math.max(0, d.timeLeft).toFixed(0)} s · ${dist.toFixed(0)} m`;
  },
  cancelDelivery(world) { this.delivery = null; world.setWaypoint(null); },

  // Minijuego del taller: apretar tuercas en orden (patrón de estrella) contra el reloj
  garage(done) {
    const wheels = 3; let w = 0, total = 0, errors = 0;
    const order = [0, 2, 4, 1, 3];
    const next = () => {
      if (w >= wheels) {
        const pay = Math.round(clamp(100 - total * 3 - errors * 8, 35, 100));
        S.money += pay; S.jobs.garage++; S.minutes += 60; save(); Sound.coin();
        UI.panel(`<h2>🔧 Turno terminado</h2><p>Tiempo total: ${total.toFixed(1)} s · Errores: ${errors}</p><h3>Pago: ${fmtMoney(pay)}</h3><button class="btn primary" data-act="ok">Seguir</button>`, () => { UI.close(); done && done(); });
        return;
      }
      let step = 0; const t0 = performance.now();
      const render = () => {
        const pts = [...Array(5).keys()].map((i) => {
          const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
          const idx = order.indexOf(i);
          const cls = idx < step ? 'done' : idx === step ? 'next' : '';
          return `<button class="nut ${cls}" style="position:absolute;width:56px;height:56px;border-radius:50%;left:${110 + Math.cos(a) * 80 - 28}px;top:${110 + Math.sin(a) * 80 - 28}px" data-act="n${i}">${idx < step ? '✔' : i + 1}</button>`;
        }).join('');
        UI.panel(`<h2>🔧 Cambio de rueda ${w + 1}/${wheels}</h2><p>Aprieta las tuercas en el orden <b>1 → 2 → 3 → 4 → 5</b> (patrón de estrella). ¡Rápido!</p><div style="position:relative;width:220px;height:220px;margin:6px auto;border-radius:50%;background:radial-gradient(#333 55%,#111 56%,#555 100%)">${pts}</div>`, (a) => {
          const i = parseInt(a.slice(1), 10);
          if (order.indexOf(i) === step) { step++; Sound.click(); if (step >= 5) { total += (performance.now() - t0) / 1000; w++; next(); return; } } else { errors++; Sound.bad(); }
          render();
        });
      };
      render();
    };
    UI.panel(`<h2>🔧 Taller Ramón</h2><p>Cambia 3 ruedas lo más rápido posible. Pago según velocidad y errores (máx. $100).</p><button class="btn primary" data-act="go">Empezar turno</button><button class="btn" data-act="no">Ahora no</button>`, (a) => { if (a === 'go') next(); else { UI.close(); done && done(); } });
  },
};
