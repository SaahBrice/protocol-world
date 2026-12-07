// The inspector: a small floating window that opens next to what you clicked.
// Links get tabs (Bits, Waveform, Packet, Errors); devices and future links get one view.

import { LINKS, PROTOCOLS, DUPLEX, device } from './world.js';
import { hex } from './protocols/i2c.js';

const PX = 5;                       // waveform: pixels per tick
const ROW = { band: 6, scl: 44, sda: 84 };
const HIGH = 18;
const ARROW = { simplex: '→', half: '↔', full: '⇄' };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const ICONS = {
  bits: '<path d="M2 3h4v10H2zM10 3h4v10h-4z" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  wave: '<path d="M1 11h3V5h4v6h3V5h4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  packet: '<path d="M1.5 4.5h4v7h-4zM6 4.5h5v7H6zM11.5 4.5h3v7h-3z" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  error: '<path d="M8 2l6.5 11.5h-13z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.5v3.2M8 11.3v.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
};
const icon = (name) => `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[name]}</svg>`;

export const SCENARIOS = [
  { id: 'ok', label: 'Normal read', tag: 'ACK', options: { present: true, address: 0x48 } },
  { id: 'unplugged', label: 'Sensor unplugged', tag: 'NACK', options: { present: false, address: 0x48 } },
  { id: 'wrong', label: 'Wrong address 0x49', tag: 'NACK', options: { present: false, address: 0x49 } },
];

export class Inspector {
  constructor(win, { onClose, onPick, onScenario, getSim, scenario }) {
    this.win = win;
    this.onClose = onClose;
    this.onPick = onPick;
    this.onScenario = onScenario;
    this.getSim = getSim;
    this.scenario = scenario;
    this.sel = null;
    this.tab = 'bits';
    this.lastStep = -2;
    this.makeDraggable();
  }

  // ------------------------------------------------------------------ window
  makeDraggable() {
    let grab = null;
    this.win.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('.w-bar') || e.target.closest('button')) return;
      grab = { x: e.clientX - this.win.offsetLeft, y: e.clientY - this.win.offsetTop };
      this.win.setPointerCapture(e.pointerId);
      this.win.classList.add('moving');
    });
    this.win.addEventListener('pointermove', (e) => {
      if (!grab) return;
      this.moveTo(e.clientX - grab.x, e.clientY - grab.y);
    });
    const end = () => { grab = null; this.win.classList.remove('moving'); };
    this.win.addEventListener('pointerup', end);
    this.win.addEventListener('pointercancel', end);
  }

  moveTo(x, y) {
    const host = this.win.offsetParent.getBoundingClientRect();
    const w = this.win.offsetWidth;
    const h = this.win.offsetHeight;
    this.win.style.left = `${Math.max(8, Math.min(host.width - w - 8, x))}px`;
    this.win.style.top = `${Math.max(8, Math.min(host.height - h - 8, y))}px`;
  }

  /** Open for a selection, next to the screen rectangle `near`. */
  open(sel, near) {
    const wasOpen = !this.win.hidden;
    this.sel = sel;
    this.lastStep = -2;
    if (!sel) { this.win.hidden = true; return; }
    const link = sel.type === 'link' ? LINKS.find((l) => l.id === sel.id) : null;
    if (link && !link.live) this.tab = null;
    else if (link && !this.tab) this.tab = 'bits';
    this.win.hidden = false;
    this.render();
    if (!wasOpen && near) {
      const host = this.win.offsetParent.getBoundingClientRect();
      const right = near.right - host.left + 16;
      const fitsRight = right + this.win.offsetWidth < host.width - 8;
      this.moveTo(fitsRight ? right : near.left - host.left - this.win.offsetWidth - 16, near.top - host.top - 20);
    }
  }

  render() {
    const { sel } = this;
    let color = '#1c2430';
    let title;
    let body;
    let tabs = '';
    if (sel.type === 'device') {
      const d = device(sel.id);
      title = esc(d.name);
      body = this.deviceView(d);
    } else {
      const l = LINKS.find((x) => x.id === sel.id);
      const p = PROTOCOLS[l.protocol];
      color = p.color;
      title = `${esc(p.name)} <span class="w-route">${esc(device(l.from).tag)} ${ARROW[l.duplex]} ${esc(device(l.to).tag)}</span>`;
      if (l.live) {
        tabs = `<nav class="w-tabs" role="tablist">${[['bits', 'Bits'], ['wave', 'Waveform'], ['packet', 'Packet'], ['error', 'Errors']]
          .map(([id, name]) => `<button role="tab" data-tab="${id}" aria-selected="${this.tab === id}">${icon(id)}<span>${name}</span></button>`).join('')}</nav>`;
        body = this.tab === 'wave' ? this.waveView(p) : this.tab === 'packet' ? this.packetView() : this.tab === 'error' ? this.errorView() : this.bitsView();
      } else body = this.futureView(l, p);
    }
    this.win.style.setProperty('--c', color);
    this.win.innerHTML = `<div class="w-bar"><span class="w-dot"></span><h2>${title}</h2><button class="w-close" aria-label="Close">×</button></div>${tabs}<div class="w-body">${body}</div>`;
    this.win.querySelector('.w-close').addEventListener('click', () => this.onClose());
    for (const b of this.win.querySelectorAll('[data-tab]')) b.addEventListener('click', () => { this.tab = b.dataset.tab; this.lastStep = -2; this.render(); });
    for (const b of this.win.querySelectorAll('[data-pick]')) b.addEventListener('click', () => { const [type, id] = b.dataset.pick.split(':'); this.onPick({ type, id }); });
    for (const b of this.win.querySelectorAll('[data-scenario]')) b.addEventListener('click', () => { this.scenario = b.dataset.scenario; this.onScenario(this.scenario); });
    this.update(true);
  }

  // ------------------------------------------------------------------ views
  deviceView(d) {
    const links = LINKS.filter((l) => l.from === d.id || l.to === d.id);
    const rows = links.map((l) => {
      const p = PROTOCOLS[l.protocol];
      const out = l.from === d.id;
      const other = device(out ? l.to : l.from);
      const arrow = l.duplex === 'simplex' ? (out ? '→' : '←') : ARROW[l.duplex];
      return `<button class="conn${l.live ? ' live' : ''}" style="--c:${p.color}" data-pick="link:${l.id}">
        <span class="proto">${esc(p.name)}</span><span class="arrow">${arrow}</span><span class="peer">${esc(other.tag)}</span>${l.live ? '<span class="live-dot" title="Live"></span>' : ''}</button>`;
    }).join('');
    return `<p class="role">${esc(d.role)}</p><div class="conns">${rows}</div>`;
  }

  futureView(l, p) {
    return `<div class="future">
      <span class="duplex" title="${esc(DUPLEX[l.duplex])}">${ARROW[l.duplex]}</span><span>${esc(DUPLEX[l.duplex])}</span>
    </div>
    ${l.wires.some((w) => w.name) ? `<div class="wires">${l.wires.map((w) => `<span>${esc(w.name)} ${w.dir === 'both' ? '↔' : w.dir === 'fwd' ? '→' : '←'}</span>`).join('')}</div>` : ''}
    <p class="soon">Animation coming soon</p>`;
  }

  /** Every byte of the conversation as a row of bit cells, filling in as it happens. */
  bitsView() {
    const tl = this.getSim().tl;
    const rows = [];
    let row = null;
    tl.fields.forEach((f, i) => {
      if (f.kind === 'start' || f.kind === 'stop') { rows.push(`<div class="cond" data-field="${i}">${f.name === 'S' ? 'START' : f.name === 'Sr' ? 'REPEATED START' : 'STOP'}</div>`); return; }
      if (f.kind === 'address' || f.kind === 'register' || f.kind === 'data') {
        row = { label: f.kind === 'address' ? 'ADDR' : f.kind === 'register' ? 'REG' : 'DATA', cells: [], value: f.kind === 'address' ? null : f.value, addr: f.kind === 'address' ? f.value : null };
        rows.push(row);
      }
      if (!row || typeof row === 'string') return;
      if (f.kind === 'rw') row.rw = f.value;
      f.bits.forEach((_, b) => row.cells.push({ field: i, bit: b, by: f.by, kind: f.kind }));
      if (f.kind === 'ack') row.done = true;
    });
    const html = rows.map((r) => {
      if (typeof r === 'string') return r;
      const cells = r.cells.map((c) => `<span class="cell ${c.kind} by-${c.by}" data-cell="${c.field}:${c.bit}"></span>`).join('');
      const val = r.addr !== null ? `${hex(r.addr)} ${r.rw ? 'R' : 'W'}` : hex(r.value);
      return `<div class="byte"><span class="tag">${r.label}</span><span class="cells">${cells}</span><span class="hex">${val}</span></div>`;
    }).join('');
    return `<div class="bytes">${html}</div>
      <div class="key"><span class="k mcu"></span>MCU <span class="k sensor"></span>Sensor <span class="k ack"></span>ACK bit</div>
      <p class="step" data-step></p>`;
  }

  waveView() {
    const tl = this.getSim().tl;
    const w = tl.duration * PX;
    const y = (row, level) => row + (level ? 0 : HIGH);
    let scl = '';
    tl.ticks.forEach((t, i) => { scl += `${i ? 'L' : 'M'}${i * PX},${y(ROW.scl, t.scl)} L${(i + 1) * PX},${y(ROW.scl, t.scl)} `; });
    let sda = '';
    let run = null;
    tl.ticks.forEach((t, i) => {
      const who = t.talker === 'sensor' ? 'sensor' : 'mcu';
      if (!run || run.who !== who) {
        if (run) sda += `<path class="tr ${run.who}" d="${run.d}"/>`;
        const prev = i ? tl.ticks[i - 1].sda : t.sda;
        run = { who, d: `M${i * PX},${y(ROW.sda, prev)} ` };
      }
      run.d += `L${i * PX},${y(ROW.sda, t.sda)} L${(i + 1) * PX},${y(ROW.sda, t.sda)} `;
    });
    if (run) sda += `<path class="tr ${run.who}" d="${run.d}"/>`;
    const band = tl.fields.map((f, i) => {
      const x = f.t0 * PX;
      const fw = (f.t1 - f.t0) * PX;
      const t = f.kind === 'rw' ? (f.value ? 'R' : 'W') : f.kind === 'ack' ? (f.value ? 'N' : 'A') : f.kind === 'start' || f.kind === 'stop' ? f.name : hex(f.value);
      return `<g class="fld by-${f.by}" data-field="${i}"><rect x="${x + 0.5}" y="${ROW.band}" width="${fw - 1}" height="22" rx="4"/><text x="${x + fw / 2}" y="${ROW.band + 15}" text-anchor="middle">${t}</text></g>`;
    }).join('');
    const h = ROW.sda + HIGH + 10;
    return `<div class="scope" data-scope><svg width="${w + 44}" height="${h}" viewBox="-36 0 ${w + 44} ${h}">
        <text class="rn" x="-8" y="${ROW.scl + 13}" text-anchor="end">SCL</text><text class="rn" x="-8" y="${ROW.sda + 13}" text-anchor="end">SDA</text>
        ${band}<path class="tr clock" d="${scl}"/>${sda}
        <line class="playhead" data-playhead x1="0" x2="0" y1="0" y2="${h}"/></svg></div>
      <div class="key"><span class="k mcu"></span>MCU <span class="k sensor"></span>Sensor <span class="k clock"></span>Clock</div>
      <p class="step" data-step></p>`;
  }

  packetView() {
    const tl = this.getSim().tl;
    const blocks = tl.fields.map((f, i) => {
      const name = { start: f.name, stop: 'P', address: 'Address', rw: 'R/W', ack: f.value ? 'NACK' : 'ACK', register: 'Register', data: f.name.replace('Data ', '') }[f.kind];
      const val = f.kind === 'rw' ? (f.value ? 'R' : 'W') : f.kind === 'ack' ? (f.value ? '1' : '0') : f.kind === 'start' || f.kind === 'stop' ? '' : hex(f.value);
      const dir = f.by === 'mcu' ? '→' : '←';
      return `<div class="blk ${f.kind} by-${f.by}" data-field="${i}" title="${esc(f.meaning ?? '')}"><span class="n">${esc(name)}</span><span class="v">${val}</span><span class="d">${dir}</span></div>`;
    }).join('');
    return `<div class="packet">${blocks}</div>
      <div class="key"><span class="k mcu"></span>→ MCU sends <span class="k sensor"></span>← Sensor sends</div>
      <div class="reading" data-result></div>`;
  }

  errorView() {
    return `<div class="scenarios" role="radiogroup">${SCENARIOS.map((s) => `
      <button role="radio" aria-checked="${this.scenario === s.id}" data-scenario="${s.id}">
        <span class="radio"></span><span class="lbl">${esc(s.label)}</span><span class="tag ${s.tag.toLowerCase()}">${s.tag}</span>
      </button>`).join('')}</div>`;
  }

  // ------------------------------------------------------------------ live update
  update(force = false) {
    if (!this.sel || this.win.hidden) return;
    const sim = this.getSim();
    const tl = sim.tl;
    const ph = this.win.querySelector('[data-playhead]');
    if (ph) {
      const x = Math.min(sim.t, tl.duration) * PX;
      ph.setAttribute('x1', x);
      ph.setAttribute('x2', x);
      const scope = this.win.querySelector('[data-scope]');
      const view = scope.clientWidth;
      const sx = x + 36;
      if (sx < scope.scrollLeft + view * 0.1 || sx > scope.scrollLeft + view * 0.85) scope.scrollLeft = Math.max(0, sx - view * 0.35);
    }
    const { idx, step } = sim.current();
    if (idx === this.lastStep && !force) return;
    this.lastStep = idx;

    for (const e of this.win.querySelectorAll('[data-step]')) {
      e.innerHTML = step ? `<span class="who by-${step.by}">${step.by === 'mcu' ? 'MCU →' : '← Sensor'}</span>${esc(step.short)}` : '<span class="who">Idle</span>bus free';
      e.title = step?.text ?? '';
    }
    for (const e of this.win.querySelectorAll('.on')) e.classList.remove('on');
    if (step) for (const e of this.win.querySelectorAll(`[data-field="${step.field}"]`)) e.classList.add('on');

    // bits filled so far
    const cells = this.win.querySelectorAll('[data-cell]');
    if (cells.length) {
      const seen = new Map();
      for (const s of tl.steps) {
        if (s.t0 > sim.t) break;
        seen.set(s.field, (seen.get(s.field) ?? 0) + 1);
      }
      for (const c of cells) {
        const [fi, b] = c.dataset.cell.split(':').map(Number);
        const shown = b < (seen.get(fi) ?? 0);
        c.textContent = shown ? tl.fields[fi].bits[b] : '';
        c.classList.toggle('empty', !shown);
        c.classList.toggle('cur', !!step && step.field === fi && b === (seen.get(fi) ?? 0) - 1);
      }
    }
    const res = this.win.querySelector('[data-result]');
    if (res) {
      const finished = sim.t >= tl.duration - 1;
      if (tl.result === null) res.innerHTML = finished ? '<span class="big bad">No answer</span>' : '<span class="big wait">…</span>';
      else if (!finished) res.innerHTML = '<span class="big wait">…</span>';
      else {
        const [msb, lsb] = tl.fields.filter((f) => f.kind === 'data').map((f) => f.value);
        const raw = (msb << 4) | (lsb >> 4);
        res.innerHTML = `<span class="big">${tl.result} °C</span><span class="calc">${hex(msb)} ${hex(lsb)} → 0x${raw.toString(16).toUpperCase()} × 0.0625</span>`;
      }
    }
  }
}
