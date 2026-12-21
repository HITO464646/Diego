// Ayudantes de interfaz: paneles modales, avisos, transiciones.
import { Sound } from './audio.js';

const $ = (id) => document.getElementById(id);
let handler = null;

export const UI = {
  open: false,
  /** Muestra un panel. Los elementos con data-act llaman a fn(act, el). */
  panel(html, fn, cls = '') {
    const ov = $('overlay');
    ov.innerHTML = `<div class="panel ${cls}">${html}</div>`;
    ov.classList.remove('hidden');
    this.open = true;
    handler = fn;
    ov.scrollTop = 0;
  },
  close() { const ov = $('overlay'); ov.classList.add('hidden'); ov.innerHTML = ''; this.open = false; handler = null; },
  init() {
    const ov = $('overlay');
    ov.addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el || el.disabled || el.classList.contains('off')) return;
      Sound.resume(); Sound.click();
      if (handler) handler(el.dataset.act, el);
    });
    $('pitui').addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]'); if (el && this.pitHandler) this.pitHandler(el.dataset.act, el);
    });
  },
  pitHandler: null,
  pit(html, fn) { const p = $('pitui'); p.innerHTML = `<div class="panel">${html}</div>`; p.classList.remove('hidden'); this.pitHandler = fn; },
  pitClose() { const p = $('pitui'); p.classList.add('hidden'); p.innerHTML = ''; this.pitHandler = null; },
  toast(msg, ms = 2600) {
    const t = $('toast');
    const d = document.createElement('div'); d.textContent = msg; t.appendChild(d);
    setTimeout(() => d.remove(), ms);
    while (t.children.length > 3) t.firstChild.remove();
  },
  prompt(text) { const p = $('prompt'); if (!text) { p.classList.add('hidden'); return; } p.textContent = text; p.classList.remove('hidden'); },
  fade(mid, ms = 350) {
    const f = $('fade'); f.classList.add('on');
    setTimeout(() => { mid && mid(); setTimeout(() => f.classList.remove('on'), 120); }, ms);
  },
  show(id, v) { const el = $(id); if (el) el.classList.toggle('hidden', !v); },
  set(id, v) { const el = $(id); if (el && el.textContent !== String(v)) el.textContent = v; },
  html(id, v) { const el = $(id); if (el) el.innerHTML = v; },
};
