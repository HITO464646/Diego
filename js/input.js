// Entrada unificada: controles táctiles (joystick, volante, pedales, botones), teclado y giroscopio.
import { clamp, damp } from './util.js';
import { S } from './career.js';

const $ = (id) => document.getElementById(id);

export const Input = {
  steer: 0, throttle: 0, brake: 0, moveX: 0, moveY: 0, lookDX: 0, lookDY: 0,
  mode: 'off', edges: new Set(), keys: {}, held: { gas: false, brk: false, left: false, right: false },
  wheelAngle: 0, wheelHeld: false, tilt: 0, tiltOn: false, tiltZero: null, joy: { id: null, x: 0, y: 0, cx: 0, cy: 0 },
  limiter: false, tcPress: false,

  init() {
    const press = (name) => () => { this.edges.add(name); };
    const bindTap = (el, name) => { if (!el) return; el.addEventListener('pointerdown', (e) => { e.preventDefault(); this.edges.add(name); el.classList.add('down'); }); const up = () => el.classList.remove('down'); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up); };
    const bindHold = (el, key) => {
      if (!el) return;
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); this.held[key] = true; el.classList.add('down'); });
      const up = () => { this.held[key] = false; el.classList.remove('down'); };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    };
    bindHold($('gas'), 'gas'); bindHold($('brk'), 'brk'); bindHold($('stL'), 'left'); bindHold($('stR'), 'right');
    bindTap($('b-up'), 'shiftUp'); bindTap($('b-dn'), 'shiftDown'); bindTap($('b-cam'), 'camera'); bindTap($('b-pit'), 'pit');
    bindTap($('b-lim'), 'limiter'); bindTap($('b-act'), 'interact'); bindTap($('b-act2'), 'interact'); bindTap($('b-phone'), 'phone'); bindTap($('b-pause'), 'pause');
    bindTap($('b-pause2'), 'pause'); bindTap($('b-map'), 'map'); bindTap($('b-map2'), 'map'); bindTap($('b-reset'), 'reset');

    // volante táctil
    const wheel = $('wheel');
    let wId = null, last = 0, cx = 0, cy = 0;
    const ang = (e) => Math.atan2(e.clientY - cy, e.clientX - cx);
    wheel.addEventListener('pointerdown', (e) => {
      e.preventDefault(); wheel.setPointerCapture(e.pointerId); wId = e.pointerId;
      const r = wheel.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      last = ang(e); this.wheelHeld = true;
    });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== wId) return;
      let a = ang(e), d = a - last;
      if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      this.wheelAngle = clamp(this.wheelAngle + d, -1.9, 1.9); last = a;
    });
    const wup = (e) => { if (e.pointerId === wId) { wId = null; this.wheelHeld = false; } };
    wheel.addEventListener('pointerup', wup); wheel.addEventListener('pointercancel', wup);

    // joystick
    const joy = $('joy'), knob = $('joyKnob');
    joy.addEventListener('pointerdown', (e) => { e.preventDefault(); joy.setPointerCapture(e.pointerId); this.joy.id = e.pointerId; const r = joy.getBoundingClientRect(); this.joy.cx = r.left + r.width / 2; this.joy.cy = r.top + r.height / 2; this._joyMove(e, knob); });
    joy.addEventListener('pointermove', (e) => { if (e.pointerId === this.joy.id) this._joyMove(e, knob); });
    const jup = (e) => { if (e.pointerId === this.joy.id) { this.joy.id = null; this.moveX = this.moveY = 0; knob.style.transform = 'translate(0,0)'; } };
    joy.addEventListener('pointerup', jup); joy.addEventListener('pointercancel', jup);

    // mirada (arrastrar a la derecha)
    const look = $('lookzone');
    let lid = null, lx = 0, ly = 0;
    look.addEventListener('pointerdown', (e) => { lid = e.pointerId; look.setPointerCapture(e.pointerId); lx = e.clientX; ly = e.clientY; });
    look.addEventListener('pointermove', (e) => { if (e.pointerId !== lid) return; this.lookDX += e.clientX - lx; this.lookDY += e.clientY - ly; lx = e.clientX; ly = e.clientY; });
    const lup = (e) => { if (e.pointerId === lid) lid = null; };
    look.addEventListener('pointerup', lup); look.addEventListener('pointercancel', lup);
    // ratón en escritorio
    const cv = $('game');
    let md = false;
    cv.addEventListener('mousedown', () => { md = true; });
    window.addEventListener('mouseup', () => { md = false; });
    window.addEventListener('mousemove', (e) => { if (md && this.mode === 'foot') { this.lookDX += e.movementX; this.lookDY += e.movementY; } });

    // teclado
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys[e.code] = true;
      const m = { KeyE: 'interact', Enter: 'interact', KeyC: 'camera', KeyP: 'pit', KeyL: 'limiter', KeyM: 'phone', Escape: 'pause', KeyR: 'reset', KeyX: 'shiftUp', KeyZ: 'shiftDown', ShiftLeft: 'shiftUp', ControlLeft: 'shiftDown' };
      if (m[e.code]) this.edges.add(m[e.code]);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });

    window.addEventListener('deviceorientation', (e) => {
      if (!this.tiltOn || e.beta == null) return;
      const a = (screen.orientation && screen.orientation.angle) || window.orientation || 90;
      let raw = Math.abs(a) === 90 && a !== 270 && a !== -90 ? e.beta : -e.beta;
      if (a === 0 || a === 180) raw = e.gamma;
      if (this.tiltZero == null) this.tiltZero = raw;
      this.tilt = clamp((raw - this.tiltZero) / 28, -1, 1) * (S.settings.invertTilt ? -1 : 1);
    });
  },

  _joyMove(e, knob) {
    const dx = e.clientX - this.joy.cx, dy = e.clientY - this.joy.cy;
    const R = 50, l = Math.hypot(dx, dy), k = l > R ? R / l : 1;
    knob.style.transform = `translate(${dx * k}px,${dy * k}px)`;
    this.moveX = (dx * k) / R; this.moveY = -(dy * k) / R;
  },

  async enableTilt() {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') return false;
      }
    } catch (e) { return false; }
    this.tiltOn = true; this.tiltZero = null; return true;
  },
  calibrate() { this.tiltZero = null; },

  setMode(mode) {
    this.mode = mode;
    const show = (id, v) => { const el = $(id); if (el) el.classList.toggle('hidden', !v); };
    show('t-foot', mode === 'foot'); show('t-drive', mode === 'drive');
    const c = S.settings.controls;
    show('wheel', mode === 'drive' && c === 'wheel');
    show('stL', mode === 'drive' && c === 'buttons'); show('stR', mode === 'drive' && c === 'buttons');
    if (c === 'tilt' && mode === 'drive' && !this.tiltOn) this.enableTilt();
    this.moveX = this.moveY = 0; this.steer = 0; this.wheelAngle = 0;
  },
  take(name) { const v = this.edges.has(name); this.edges.delete(name); return v; },
  clearEdges() { this.edges.clear(); },
  consumeLook() { const r = [this.lookDX, this.lookDY]; this.lookDX = this.lookDY = 0; return r; },

  update(dt) {
    const k = this.keys;
    if (this.mode === 'drive') {
      const c = S.settings.controls;
      let tgt = 0;
      const keyS = (k.ArrowRight || k.KeyD ? 1 : 0) - (k.ArrowLeft || k.KeyA ? 1 : 0);
      if (c === 'wheel') {
        if (!this.wheelHeld) this.wheelAngle = damp(this.wheelAngle, 0, 9, dt);
        tgt = this.wheelAngle / 1.2;
        const wheel = document.getElementById('wheel'); if (wheel) wheel.style.transform = `rotate(${(this.wheelAngle * 57.3).toFixed(1)}deg)`;
      } else if (c === 'buttons') {
        tgt = (this.held.right ? 1 : 0) - (this.held.left ? 1 : 0);
      } else tgt = this.tilt;
      if (keyS) tgt = keyS;
      tgt = clamp(tgt, -1, 1);
      const rate = Math.abs(tgt) > Math.abs(this.steer) ? 5 : 8;
      this.steer = c === 'wheel' && !keyS ? tgt : damp(this.steer, tgt, rate, dt);
      const gas = this.held.gas || k.ArrowUp || k.KeyW, brk = this.held.brk || k.ArrowDown || k.KeyS || k.Space;
      this.throttle = damp(this.throttle, gas ? 1 : 0, gas ? 7 : 14, dt);
      this.brake = damp(this.brake, brk ? 1 : 0, brk ? 10 : 18, dt);
      if (!gas && this.throttle < 0.02) this.throttle = 0;
      if (!brk && this.brake < 0.02) this.brake = 0;
    } else if (this.mode === 'foot') {
      const kx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
      const ky = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
      if (!this.joy.id && (kx || ky)) { this.moveX = kx; this.moveY = ky; } else if (!this.joy.id) { this.moveX = this.moveY = 0; }
    }
  },
};
