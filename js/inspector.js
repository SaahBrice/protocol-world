// The inspector: a small floating window that opens next to what you clicked.
// Links get tabs (Bits, Waveform, Packet, Errors); devices and future links get one view.

import { LINKS, PROTOCOLS, DUPLEX, device } from './world.js';
import { SPECS } from './protocols/index.js';
import { ABOUT, SECTIONS } from './about.js';

const PX = 5;                       // waveform: pixels per tick
const BAND = 6;                     // field band at the top
const FIRST = 44;                   // first signal row
const PITCH = 38;                   // distance between rows
const HIGH = 16;
const ARROW = { simplex: '→', half: '↔', full: '⇄' };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const ICONS = {
  bits: '<path d="M2 3h4v10H2zM10 3h4v10h-4z" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  bytes: '<path d="M2 3.5h12M2 8h12M2 12.5h12" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2.2 1.3"/>',
  wave: '<path d="M1 11h3V5h4v6h3V5h4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  packet: '<path d="M1.5 4.5h4v7h-4zM6 4.5h5v7H6zM11.5 4.5h3v7h-3z" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  error: '<path d="M8 2l6.5 11.5h-13z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.5v3.2M8 11.3v.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
};
const ABOUT_ICONS = {
  what: '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 7.2v4M8 4.8v.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  read: '<path d="M1 11h3V5h4v6h3V5h4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  diagnose: '<circle cx="7" cy="7" r="4.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10.2 10.2L14 14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  use: '<path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
};
const icon = (name) => `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[name]}</svg>`;

export class Inspector {
  /** getSim(linkId) returns the playback of a live link (its timeline, time and scenario). */
  constructor(win, { onClose, onPick, onScenario, getSim, zoneInfo, onZoneRename, onZoneDelete, removed }) {
    this.removed = removed ?? (() => new Set());
    this.zoneInfo = zoneInfo;
    this.onZoneRename = onZoneRename;
    this.onZoneDelete = onZoneDelete;
    this.win = win;
    this.onClose = onClose;
    this.onPick = onPick;
    this.onScenario = onScenario;
    this.simOf = getSim;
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

  /** The live link being inspected, if any. */
  get live() {
    const l = this.sel?.type === 'link' ? LINKS.find((x) => x.id === this.sel.id) : null;
    return l?.live ? l : null;
  }

  getSim() { return this.simOf(this.live.id); }
  get spec() { return SPECS[this.live.id]; }

  /** Open for a selection, next to the screen rectangle `near`. */
  open(sel, near) {
    const wasOpen = !this.win.hidden;
    this.sel = sel;
    this.lastStep = -2;
    if (!sel) { this.win.hidden = true; return; }
    if (sel.type !== 'link' || sel.id !== this.aboutFor) this.about = false;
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
    let help = '';
    if (sel.type === 'zone') {
      const info = this.zoneInfo(sel.id);
      if (!info) { this.onClose(); return; }
      color = info.color;
      title = `${esc(info.zone.name)} <span class="w-route">${info.super ? 'super zone' : 'zone'}</span>`;
      body = this.zoneView(info);
    } else if (sel.type === 'device') {
      const d = device(sel.id);
      title = esc(d.name);
      body = this.deviceView(d);
    } else {
      const l = LINKS.find((x) => x.id === sel.id);
      const p = PROTOCOLS[l.protocol];
      color = p.color;
      title = `${esc(p.name)} <span class="w-route">${esc(device(l.from).tag)} ${ARROW[l.duplex]} ${esc(device(l.to).tag)}</span>`;
      help = `<button class="w-help" aria-pressed="${!!this.about}" title="What is ${esc(p.name)}?" aria-label="About ${esc(p.name)}">?</button>`;
      if (this.about) body = this.aboutView(l.protocol);
      else if (l.live) {
        const radio = !!this.spec.radio;
        const list = radio ? [['packet', 'Packets'], ['bytes', 'Bytes'], ['error', 'Errors']] : [['bits', 'Bits'], ['wave', 'Waveform'], ['packet', 'Packet'], ['error', 'Errors']];
        if (!list.some(([id]) => id === this.tab)) this.tab = list[0][0];
        tabs = `<nav class="w-tabs" role="tablist">${list
          .map(([id, name]) => `<button role="tab" data-tab="${id}" aria-selected="${this.tab === id}">${icon(id)}<span>${name}</span></button>`).join('')}</nav>`;
        if (radio) body = this.tab === 'bytes' ? this.bytesView() : this.tab === 'error' ? this.errorView() : this.packetsView();
        else body = this.tab === 'wave' ? this.waveView(p) : this.tab === 'packet' ? this.packetView() : this.tab === 'error' ? this.errorView() : this.bitsView();
      } else body = this.futureView(l, p);
      if (this.about) tabs = '';
    }
    this.win.style.setProperty('--c', color);
    this.win.innerHTML = `<div class="w-bar"><span class="w-dot"></span><h2>${title}</h2>${help}<button class="w-close" aria-label="Close">×</button></div>${tabs}<div class="w-body">${body}</div>`;
    this.win.querySelector('.w-close').addEventListener('click', () => this.onClose());
    this.win.querySelector('.w-help')?.addEventListener('click', () => {
      this.about = !this.about;
      this.aboutFor = this.sel.id;
      this.lastStep = -2;
      this.render();
    });
    for (const b of this.win.querySelectorAll('[data-tab]')) b.addEventListener('click', () => { this.tab = b.dataset.tab; this.lastStep = -2; this.render(); });
    for (const b of this.win.querySelectorAll('[data-pick]')) b.addEventListener('click', () => { const [type, id] = b.dataset.pick.split(':'); this.onPick({ type, id }); });
    for (const b of this.win.querySelectorAll('[data-scenario]')) b.addEventListener('click', () => this.onScenario(this.live.id, b.dataset.scenario));
    const name = this.win.querySelector('[data-zone-name]');
    if (name) {
      const commit = () => this.onZoneRename(sel.id, name.value);
      name.addEventListener('change', commit);
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } e.stopPropagation(); });
      if (this.focusName) { this.focusName = false; requestAnimationFrame(() => { name.focus(); name.select(); }); }
    }
    for (const b of this.win.querySelectorAll('[data-delete]')) b.addEventListener('click', () => this.onZoneDelete(sel.id, b.dataset.delete));
    if (sel.type === 'zone') return;
    this.update(true);
  }

  // ------------------------------------------------------------------ views
  /** A zone: its name, what it groups, and the three ways to delete it. */
  zoneView({ zone, devices, inner }) {
    const chips = devices.map((id) => `<button class="member" data-pick="device:${id}">${esc(device(id).tag)}</button>`).join('');
    const zchips = inner.map((z) => `<button class="member zone-chip" style="--z:${z.color}" data-pick="zone:${z.id}">${esc(z.name)}</button>`).join('');
    const del = [
      ['zone', 'Delete zone only', 'what it groups stays'],
      ...(inner.length ? [['zones', 'Delete with inner zones', `${inner.length} zone${inner.length > 1 ? 's' : ''} inside go too`]] : []),
      ...(devices.length ? [['all', 'Delete with everything inside', `${devices.length} device${devices.length > 1 ? 's' : ''} and their links go too`]] : []),
    ];
    return `<label class="zname"><span>Name</span><input data-zone-name value="${esc(zone.name)}" maxlength="40" spellcheck="false"></label>
      ${inner.length ? `<div class="members"><span class="mk">Zones</span>${zchips}</div>` : ''}
      <div class="members"><span class="mk">Devices</span>${chips || '<span class="none">none yet: drag devices in</span>'}</div>
      <div class="deletes">${del.map(([mode, label, hint]) => `<button class="del${mode === 'all' ? ' danger' : ''}" data-delete="${mode}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="dl">${label}</span><span class="dh">${hint}</span></button>`).join('')}</div>`;
  }

  deviceView(d) {
    const gone = this.removed();
    const links = LINKS.filter((l) => (l.from === d.id || l.to === d.id) && !gone.has(l.from) && !gone.has(l.to));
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

  /** What the protocol is, how to read it, how to diagnose it, when to use it. */
  aboutView(protocol) {
    const a = ABOUT[protocol];
    return `<div class="about">${SECTIONS.map(([k, name]) => `
      <section class="ab">
        <span class="ab-k"><svg viewBox="0 0 16 16" aria-hidden="true">${ABOUT_ICONS[k]}</svg>${name}</span>
        <p>${esc(a[k])}</p>
      </section>`).join('')}</div>`;
  }

  futureView(l, p) {
    return `<div class="future">
      <span class="duplex" title="${esc(DUPLEX[l.duplex])}">${ARROW[l.duplex]}</span><span>${esc(DUPLEX[l.duplex])}</span>
    </div>
    ${l.wires.some((w) => w.name) ? `<div class="wires">${l.wires.map((w) => `<span>${esc(w.name)} ${w.dir === 'both' ? '↔' : w.dir === 'fwd' ? '→' : '←'}</span>`).join('')}</div>` : ''}
    <p class="soon">Animation coming soon</p>`;
  }

  key(extra = '') {
    const k = this.spec.key;
    return `<div class="key"><span class="k mcu"></span>${k.from} <span class="k sensor"></span>${k.to}${extra}</div>`;
  }

  /** Every byte of the conversation as a row of bit cells, filling in as it happens. */
  bitsView() {
    const tl = this.getSim().tl;
    const rows = [];
    let row = null;
    tl.fields.forEach((f, i) => {
      if (f.kind === 'start' || f.kind === 'stop') {
        rows.push(`<div class="cond" data-field="${i}">${esc(f.label === 'S' ? 'START' : f.label === 'Sr' ? 'REPEATED START' : f.label === 'P' ? 'STOP' : f.label)}</div>`);
        row = null;
        return;
      }
      if (f.row) { row = { tag: f.tag, cells: [], head: f }; rows.push(row); }
      if (!row) return;
      f.bits.forEach((_, b) => row.cells.push({ field: i, bit: b, by: f.by, kind: f.bitKinds?.[b] ?? f.kind }));
    });
    const html = rows.map((r) => {
      if (typeof r === 'string') return r;
      const cells = r.cells.map((c) => `<span class="cell ${c.kind} by-${c.by}" data-cell="${c.field}:${c.bit}"></span>`).join('');
      return `<div class="byte" style="--n:${r.cells.length}"><span class="tag">${esc(r.tag)}</span><span class="cells">${cells}</span><span class="hex">${esc(r.head.display)}</span></div>`;
    }).join('');
    const hasAck = tl.fields.some((f) => f.kind === 'ack');
    return `<div class="bytes">${html}</div>${this.key(hasAck ? ' <span class="k ack"></span>ACK bit' : '')}<p class="step" data-step></p>`;
  }

  /** A logic analyzer: one row per wire, coloured by who drives it, fields on top. */
  waveView() {
    const tl = this.getSim().tl;
    const rows = this.spec.rows;
    const w = tl.duration * PX;
    // fields that belong to one line (UART TX / RX) get their own band above that line
    const perLine = tl.fields.some((f) => f.line !== undefined);
    const first = perLine ? 30 : FIRST;
    const pitch = perLine ? 58 : PITCH;
    let traces = '';
    rows.forEach((r, ri) => {
      const top = first + ri * pitch;
      const y = (level, who) => (who === null ? top + HIGH / 2 : top + (level ? 0 : HIGH));
      let run = null;
      tl.ticks.forEach((t, i) => {
        const who = r.who(t);
        const cls = who ?? 'z';
        const yy = y(r.level(t), who);
        if (!run || run.cls !== cls) {
          if (run) traces += `<path class="tr ${run.cls}" d="${run.d}"/>`;
          run = { cls, d: `M${i * PX},${run ? run.y : yy} ` };
        }
        run.d += `L${i * PX},${yy} L${(i + 1) * PX},${yy} `;
        run.y = yy;
      });
      if (run) traces += `<path class="tr ${run.cls}" d="${run.d}"/>`;
      traces += `<text class="rn" x="-8" y="${top + 12}" text-anchor="end">${esc(r.name)}</text>`;
    });
    const band = tl.fields.map((f, i) => {
      const x = f.t0 * PX;
      const fw = (f.t1 - f.t0) * PX;
      const y = f.line !== undefined ? first + f.line * pitch - 24 : BAND;
      return `<g class="fld by-${f.by}" data-field="${i}"><rect x="${x + 0.5}" y="${y}" width="${Math.max(1, fw - 1)}" height="18" rx="4"/><text x="${x + fw / 2}" y="${y + 12.5}" text-anchor="middle">${esc(f.short)}</text></g>`;
    }).join('');
    const h = first + rows.length * pitch - (perLine ? 18 : 8);
    return `<div class="scope" data-scope><svg width="${w + 52}" height="${h}" viewBox="-44 0 ${w + 52} ${h}">
        ${band}${traces}<line class="playhead" data-playhead x1="0" x2="0" y1="0" y2="${h}"/></svg></div>
      ${this.key(rows.some((r) => r.who(tl.ticks[0]) === 'clock') ? ' <span class="k clock"></span>Clock' : '')}<p class="step" data-step></p>`;
  }

  // ------------------------------------------------------------------ radio views
  /** Every packet of the conversation, each as a row of field blocks. */
  packetsView() {
    const tl = this.getSim().tl;
    const k = this.spec.key;
    const html = tl.packets.map((p, i) => {
      const blocks = p.fields.map((x) => `<span class="pf ${x.part}" title="${esc(x.meaning)}"><span class="n">${esc(x.name)}</span><span class="v">${x.bytes.length ? `${x.bytes.length} B` : '—'}</span></span>`).join('');
      return `<div class="pk by-${p.by === 'from' ? 'mcu' : 'sensor'}${p.lost ? ' lost' : ''}" data-field="${i}">
        <div class="pk-head"><span class="dir">${p.by === 'from' ? `${esc(k.from)} →` : `← ${esc(k.to)}`}</span><span class="pk-name">${esc(p.name)}</span><span class="pk-size">${p.size} bytes</span>${p.lost ? '<span class="pk-lost">LOST</span>' : ''}</div>
        <div class="pk-fields">${blocks}</div></div>`;
    }).join('');
    return `<div class="pks">${html}</div><p class="step" data-step></p><div class="reading" data-result></div>`;
  }

  /** The bytes of the packet on the air right now (or the last one), coloured by field. */
  bytesView() {
    return `<div data-bytes></div><p class="step" data-step></p>`;
  }

  bytesHtml(p) {
    if (!p) return '<p class="soon">Waiting for the first packet…</p>';
    let cells = '';
    const legend = [];
    p.fields.forEach((x, fi) => {
      const shade = fi % 2 ? 'b' : 'a';
      legend.push(`<span class="lg ${x.part} ${shade}" title="${esc(x.meaning)}">${esc(x.name)}</span>`);
      for (const b of x.bytes) {
        const ch = b !== null && b >= 32 && b < 127 ? ` '${String.fromCharCode(b)}'` : '';
        cells += `<span class="hx ${x.part} ${shade}" title="${esc(x.name)}${esc(ch)}: ${esc(x.meaning)}">${b === null ? '··' : b.toString(16).toUpperCase().padStart(2, '0')}</span>`;
      }
    });
    // fields that are plain text (HTTP, JSON, MQTT topics) are also shown as text
    const readable = p.fields.filter((x) => x.bytes.length > 3 && x.bytes.filter((b) => b !== null && ((b >= 32 && b < 127) || b === 10 || b === 13)).length / x.bytes.length > 0.8);
    const asChar = (b) => (b === null ? '·' : b === 13 ? '' : b === 10 ? '\n' : b >= 32 && b < 127 ? String.fromCharCode(b) : '·');
    const text = readable.map((x) => `<div class="tx"><span class="tx-k">${esc(x.name)}</span><pre>${esc(x.bytes.map(asChar).join('').trimEnd())}</pre></div>`).join('');
    return `<div class="hx-head"><span class="pk-name">${esc(p.name)}</span><span class="pk-size">${p.size} bytes</span>${p.lost ? '<span class="pk-lost">LOST</span>' : ''}</div>
      <div class="hex">${cells}</div><div class="legend-row">${legend.join('')}</div>${text ? `<div class="texts">${text}</div>` : ''}`;
  }

  packetView() {
    const tl = this.getSim().tl;
    const blocks = tl.fields.map((f, i) => {
      const val = f.kind === 'start' || f.kind === 'stop' ? '' : f.kind === 'ack' ? String(f.value) : f.kind === 'rw' ? (f.value ? 'R' : 'W') : f.display ?? '';
      const dir = f.by === 'mcu' ? '→' : '←';
      return `<div class="blk ${f.kind} by-${f.by}" data-field="${i}" title="${esc(f.meaning ?? '')}"><span class="n">${esc(f.label)}</span><span class="v">${esc(val)}</span><span class="d">${dir}</span></div>`;
    }).join('');
    const k = this.spec.key;
    return `<div class="packet">${blocks}</div>
      <div class="key"><span class="k mcu"></span>→ ${k.from} sends <span class="k sensor"></span>← ${k.to} sends</div>
      <div class="reading" data-result></div>`;
  }

  errorView() {
    const current = this.getSim().scenario;
    return `<div class="scenarios" role="radiogroup">${this.spec.scenarios.map((s) => `
      <button role="radio" aria-checked="${current === s.id}" data-scenario="${s.id}">
        <span class="radio"></span><span class="lbl">${esc(s.label)}</span><span class="tag ${s.good ? 'ack' : 'nack'}">${esc(s.tag)}</span>
      </button>`).join('')}</div>`;
  }

  // ------------------------------------------------------------------ live update
  update(force = false) {
    if (!this.sel || this.win.hidden || !this.live) return;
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
    const res = this.win.querySelector('[data-result]');
    if (res) {
      const finished = sim.t >= tl.duration - 1;
      const r = this.spec.result(tl);
      const html = !finished ? '<span class="big wait">…</span>'
        : r.bad ? `<span class="big bad">${esc(r.bad)}</span><span class="calc">${esc(r.calc)}</span>`
        : `<span class="big">${esc(r.big)}</span><span class="calc">${esc(r.calc)}</span>`;
      if (res.dataset.html !== html) { res.innerHTML = html; res.dataset.html = html; }
    }
    const { idx, step } = sim.current();
    if (idx === this.lastStep && !force) return;
    this.lastStep = idx;
    const bytes = this.win.querySelector('[data-bytes]');
    if (bytes) bytes.innerHTML = this.bytesHtml(tl.packets?.[Math.max(0, idx)] && idx >= 0 ? tl.packets[idx] : null);

    for (const e of this.win.querySelectorAll('[data-step]')) {
      const k = this.spec.key;
      e.innerHTML = step ? `<span class="who by-${step.by}">${step.by === 'mcu' ? `${k.from} →` : `← ${k.to}`}</span>${esc(step.short)}` : '<span class="who">Idle</span>bus free';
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

  }
}
