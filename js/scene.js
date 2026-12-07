// Draws the isometric world in SVG. Devices are isometric icons; every wire of a link is one
// real arrow (an SVG path with its heads built in), named, pointing the way that wire carries
// signal. Live signals are drawn on their own wire: they leave the sender and their steps stand
// perpendicular to the wire. Devices can be dragged; the picture is rebuilt around them.

import { iso, world, pt, UNIT } from './iso.js';
import { DEVICES, LINKS, PROTOCOLS, device } from './world.js';
import { ICONS, defineIcons } from './icons.js';

const NS = 'http://www.w3.org/2000/svg';
const COS30 = Math.cos(Math.PI / 6);
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

/** How far a signal travels along the wire, in ticks (4 ticks = 1 bit). */
export const TRAVEL = 44;
const AMP = 3.5;        // px: height of a "1" above its wire, perpendicular to it
const GAP = { live: 13, wired: 12, single: 7, radio: 7 };
const HEAD = 9;         // arrowhead length (px); waves stop before it

const screenOf = (d) => { const [x, y] = world(d.at); return iso(x, y, d.lift ?? 0); };

// ---- tiny 2D geometry for keeping labels clear of everything
const inflate = (r, m) => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function segHitsRect([x1, y1], [x2, y2], r) {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 - r.x], [dx, r.x + r.w - x1], [-dy, y1 - r.y], [dy, r.y + r.h - y1]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}

/** Screen geometry of a link: start/end at the devices' edges, unit direction and normal. */
function linkGeometry(l) {
  const a = device(l.from);
  const b = device(l.to);
  const A = screenOf(a);
  const B = screenOf(b);
  const dx = B[0] - A[0];
  const dy = B[1] - A[1];
  const len = Math.max(1, Math.hypot(dx, dy));
  const dir = [dx / len, dy / len];
  // normal pointing "up" on screen: highs of a wave rise to this side
  let n = [-dir[1], dir[0]];
  if (n[1] > 0 || (n[1] === 0 && n[0] < 0)) n = [-n[0], -n[1]];
  const ra = ICONS[a.icon].reach;
  const rb = ICONS[b.icon].reach;
  const s = [A[0] + dir[0] * ra, A[1] + dir[1] * ra];
  const e = [B[0] - dir[0] * rb, B[1] - dir[1] * rb];
  return { s, e, dir, n };
}

export class Scene {
  constructor(svg, { onPick, onMoved, zones, onZoneDrawn }) {
    this.svg = svg;
    this.onPick = onPick;
    this.onMoved = onMoved;
    this.zones = zones;
    this.onZoneDrawn = onZoneDrawn;
    this.zoneMode = false;
    this.selected = null;
    this.waves = new Map();
    this.drag = null;
    this.build(true);
    this.listen();
    // text can only be measured once it is laid out: place the labels again when it is
    const again = () => { this.build(true); this.onMoved?.(false); };
    (document.fonts?.ready ?? Promise.resolve()).then(() => requestAnimationFrame(again));
  }

  /** Arrowhead markers, one per colour, plus a faded and a strong variant. */
  marker(color, variant = '') {
    const id = `ah-${color.replace('#', '')}${variant}`;
    if (!this.defs.querySelector(`#${id}`)) {
      const m = el('marker', { id, viewBox: '0 0 10 10', refX: 8.5, refY: 5, markerWidth: HEAD, markerHeight: HEAD, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }, this.defs);
      el('path', { d: 'M0,0.8 L10,5 L0,9.2 L2.2,5 z', fill: variant === '-on' ? '#1c2430' : color, 'fill-opacity': variant === '-dim' ? 0.25 : 1 }, m);
    }
    return `url(#${id})`;
  }

  build(fit) {
    const svg = this.svg;
    if (!this.defs) {
      this.defs = el('defs', {}, svg);
      defineIcons(this.defs);
      this.floor = el('g', { class: 'floor' }, svg);
      for (let col = -8; col <= 32; col += 1.3) {
        for (let row = -10; row <= 10; row += 1.3) {
          const p = iso(...world([col, row]), 0);
          el('circle', { cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: 1.1, class: 'dot' }, this.floor);
        }
      }
    }
    this.root?.remove();
    this.root = el('g', {}, svg);
    this.waves.clear();
    // first visit: zones around the starting layout
    if (!this.zones.loaded && !this.zones.list.length) this.zones.makeDefaults(this.devicePoints());
    this.zoneLayer = el('g', { class: 'zones' }, this.root);
    const links = el('g', { class: 'links' }, this.root);
    this.waveLayer = el('g', { class: 'waves' }, this.root);
    const devices = el('g', { class: 'devices' }, this.root);
    this.labelLayer = el('g', { class: 'labels' }, this.root);

    this.segments = [];
    this.tags = [];
    this.inlineLabels = [];
    const depth = (d) => { const [x, y] = world(d.at); return x + y; };
    const gone = this.zones.removed;
    for (const d of DEVICES.filter((x) => !gone.has(x.id)).sort((p, q) => depth(p) - depth(q))) this.drawDevice(d, devices);
    for (const l of LINKS.filter((x) => !gone.has(x.from) && !gone.has(x.to))) this.drawLink(l, links);
    const zoneLabels = this.drawZones();
    this.placeLabels(zoneLabels);
    if (this.selected) this.select(this.selected);
    if (fit) this.fit();
  }

  // ---------------------------------------------------------------- view: fit, zoom, pan
  fit() {
    const bb = this.root.getBBox();
    const pad = 48;
    this.home = { x: bb.x - pad, y: bb.y - pad, w: bb.width + pad * 2, h: bb.height + pad * 2 };
    this.setView({ ...this.home });
  }

  setView(v) {
    this.view = v;
    this.svg.setAttribute('viewBox', `${v.x.toFixed(1)} ${v.y.toFixed(1)} ${v.w.toFixed(1)} ${v.h.toFixed(1)}`);
  }

  /** Zoom by factor f (>1 = zoom in) keeping the picture point under (clientX, clientY) still. */
  zoom(f, clientX, clientY) {
    const v = this.view;
    const base = this.home ?? v;
    const nw = Math.min(base.w * 4, Math.max(base.w / 8, v.w / f));
    const k = nw / v.w;
    const r = this.svg.getBoundingClientRect();
    const p = new DOMPoint(clientX ?? r.left + r.width / 2, clientY ?? r.top + r.height / 2).matrixTransform(this.svg.getScreenCTM().inverse());
    this.setView({ x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k, w: v.w * k, h: v.h * k });
  }

  // ---------------------------------------------------------------- links
  drawLink(l, parent) {
    const p = PROTOCOLS[l.protocol];
    const g = el('g', { class: `link ${l.live ? 'live' : 'idle'} ${p.kind}`, 'data-id': l.id, tabindex: 0, role: 'button', 'aria-label': `${p.name} link` }, parent);
    g.style.setProperty('--c', p.color);
    const geo = linkGeometry(l);
    const gap = l.live ? GAP.live : p.kind !== 'wired' ? GAP.radio : l.wires.length > 1 ? GAP.wired : GAP.single;
    const k = l.wires.length;
    // a wide invisible band makes the whole bundle easy to click
    el('path', { d: `M${pt(geo.s)} L${pt(geo.e)}`, class: 'hit', 'stroke-width': Math.max(18, gap * k + 10) }, g);
    const wires = l.wires.map((w, i) => {
      const off = (i - (k - 1) / 2) * gap;
      let a = [geo.s[0] + geo.n[0] * off, geo.s[1] + geo.n[1] * off];
      let b = [geo.e[0] + geo.n[0] * off, geo.e[1] + geo.n[1] * off];
      if (w.name) {
        // the name is part of the arrow, written along the wire next to the sensor
        const room = w.name.length * 5.3 + 8;
        // always at the sensor's end of the link (between two MCUs: at the receiving one)
        const toSensor = device(l.to).kind === 'sensor';
        const fromSensor = device(l.from).kind === 'sensor';
        const tailAtStart = fromSensor || (!toSensor && w.dir === 'back');
        const [tx, ty] = tailAtStart ? a : b;
        const sgn = tailAtStart ? 1 : -1;
        const c = [tx + geo.dir[0] * sgn * (room / 2 - 1), ty + geo.dir[1] * sgn * (room / 2 - 1)];
        if (tailAtStart) a = [a[0] + geo.dir[0] * room, a[1] + geo.dir[1] * room];
        else b = [b[0] - geo.dir[0] * room, b[1] - geo.dir[1] * room];
        let ang = (Math.atan2(geo.dir[1], geo.dir[0]) * 180) / Math.PI;
        if (ang > 90) ang -= 180;
        if (ang < -90) ang += 180;
        const t = el('text', { class: 'wire-name', x: c[0].toFixed(1), y: c[1].toFixed(1), 'text-anchor': 'middle', 'dominant-baseline': 'central', transform: `rotate(${ang.toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)})` }, g);
        t.textContent = w.name;
        this.inlineLabels.push(c);
      }
      const path = el('path', { d: `M${pt(a)} L${pt(b)}`, class: p.kind === 'wired' ? 'wire' : 'air' }, g);
      if (w.dir === 'fwd' || w.dir === 'both') path.setAttribute('marker-end', this.marker(p.color));
      if (w.dir === 'back' || w.dir === 'both') path.setAttribute('marker-start', this.marker(p.color));
      this.segments.push([a, b]);
      return { ...w, a, b, off, path };
    });

    if (!l.quiet) this.tags.push({ text: p.name, cls: 'link-tag', color: p.color, id: l.id, geo, side: 0, at: [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74], dist: [(gap * (k - 1)) / 2 + 14, (gap * (k - 1)) / 2 + 24, (gap * (k - 1)) / 2 + 36] });

    g.addEventListener('click', (e) => this.onPick({ type: 'link', id: l.id }, e));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onPick({ type: 'link', id: l.id }, e); } });
    if (l.live && p.kind === 'wired') this.makeWave(l, geo, wires);
    else if (l.live) this.makePackets(l, geo, wires);
  }

  /** A few envelope shapes that fly along a radio link. */
  makePackets(l, geo, wires) {
    const p = PROTOCOLS[l.protocol];
    const g = el('g', { class: 'envelopes' }, this.waveLayer);
    g.style.setProperty('--c', p.color);
    const pool = Array.from({ length: 3 }, () => {
      const e = el('g', { class: 'envelope', style: 'display:none' }, g);
      el('rect', { x: -5.5, y: -4, width: 11, height: 8, rx: 1.5, class: 'env' }, e);
      el('path', { d: 'M-4.8 -3.3 L0 0.6 L4.8 -3.3', class: 'flap' }, e);
      el('path', { d: 'M-2.5 -2.5 L2.5 2.5 M2.5 -2.5 L-2.5 2.5', class: 'lost-x' }, e);
      return e;
    });
    this.waves.set(l.id, { geo, wires, color: p.color, pool, radio: true });
  }

  /** Packets in flight at time T: each leaves its sender and travels to the other end. */
  drawPackets(linkId, tl, T) {
    const w = this.waves.get(linkId);
    if (!w?.radio) return;
    const wire = w.wires[0];
    // on a two-wire link (full-duplex), each packet rides the wire pointing its way
    const wireFor = (by) => w.wires.find((x) => x.dir === (by === 'from' ? 'fwd' : 'back')) ?? wire;
    let n = 0;
    let active = '';
    for (const p of tl.packets) {
      if (T < p.t0 || T > p.t1 || n >= w.pool.length) continue;
      const f = (T - p.t0) / (p.t1 - p.t0);
      const lostAt = 0.55;
      const along = p.lost ? Math.min(f, lostAt) : f;
      const u = p.by === 'from' ? along : 1 - along;
      const ww = wireFor(p.by);
      const x = ww.a[0] + (ww.b[0] - ww.a[0]) * u;
      const y = ww.a[1] + (ww.b[1] - ww.a[1]) * u;
      const e = w.pool[n++];
      e.style.display = '';
      e.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)})`);
      const gone = !!p.lost && f > lostAt;
      e.classList.toggle('lost', gone);
      e.style.opacity = gone ? String(Math.max(0, 1 - (f - lostAt) / (1 - lostAt))) : '1';
      if (!gone) active = p.by;
    }
    for (; n < w.pool.length; n++) w.pool[n].style.display = 'none';
    if (wire.dir === 'both' && wire.active !== active) {
      wire.active = active;
      wire.path.setAttribute('marker-end', this.marker(w.color, active === 'from' ? '-on' : active === 'to' ? '-dim' : ''));
      wire.path.setAttribute('marker-start', this.marker(w.color, active === 'to' ? '-on' : active === 'from' ? '-dim' : ''));
    }
  }

  makeWave(l, geo, wires) {
    const p = PROTOCOLS[l.protocol];
    const g = el('g', { class: 'wave' }, this.waveLayer);
    g.style.setProperty('--c', p.color);
    this.waves.set(l.id, {
      geo, wires, color: p.color,
      paths: wires.map(() => ({ from: el('path', { class: 'trace from' }, g), to: el('path', { class: 'trace to' }, g) })),
    });
  }

  // ---------------------------------------------------------------- devices
  drawDevice(d, parent) {
    const [x, y] = screenOf(d);
    const g = el('g', { class: `device ${d.kind}`, 'data-id': d.id, tabindex: 0, role: 'button', 'aria-label': d.name }, parent);
    el('use', { href: `#ic-${d.icon}`, x: x.toFixed(1), y: y.toFixed(1) }, g);
    g.addEventListener('pointerdown', (e) => this.startDrag(e, d));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onPick({ type: 'device', id: d.id }, e); } });
  }

  /** Screen point of every device still in the world. */
  devicePoints() {
    return DEVICES.filter((d) => !this.zones.removed.has(d.id)).map((d) => ({ id: d.id, p: screenOf(d) }));
  }

  // ---------------------------------------------------------------- zones
  /** Draw zones (largest first, so smaller ones sit on top); return their label rectangles. */
  drawZones() {
    const rects = [];
    const devBoxes = [...this.root.querySelectorAll('.device')].map((g) => g.getBBox());
    const zs = [...this.zones.list].sort((a, b) => b.w * b.h - a.w * a.h);
    for (const z of zs) {
      const sup = this.zones.isSuper(z);
      const g = el('g', { class: `zone${sup ? ' super' : ''}`, 'data-zone': z.id }, this.zoneLayer);
      g.style.setProperty('--z', sup ? '#5c6672' : z.color);
      el('rect', { x: z.x, y: z.y, width: z.w, height: z.h, rx: sup ? 22 : 16, class: 'zone-area' }, g);
      // only the border is clickable, so the space inside stays free for panning
      el('rect', { x: z.x, y: z.y, width: z.w, height: z.h, rx: sup ? 22 : 16, class: 'zone-hit' }, g);
      const t = el('text', { class: `zone-label${sup ? ' super' : ''}`, 'data-zone': z.id }, this.labelLayer);
      t.style.setProperty('--z', sup ? '#5c6672' : z.color);
      t.textContent = sup ? z.name.toUpperCase() : z.name;
      // a corner of the zone where the name touches no line and no device
      const corners = [['start', z.x + 14, z.y + 20], ['end', z.x + z.w - 14, z.y + 20], ['start', z.x + 14, z.y + z.h - 10], ['end', z.x + z.w - 14, z.y + z.h - 10]];
      let best = corners[0];
      let bestHits = Infinity;
      for (const c of corners) {
        t.setAttribute('text-anchor', c[0]);
        t.setAttribute('x', c[1]);
        t.setAttribute('y', c[2]);
        const b = t.getBBox();
        const r = inflate({ x: b.x, y: b.y, w: b.width, h: b.height }, 3);
        const h = this.segments.filter(([a, bb]) => segHitsRect(a, bb, r)).length
          + devBoxes.filter((d) => overlap(r, { x: d.x, y: d.y, w: d.width, h: d.height })).length * 2
          + rects.filter((q) => overlap(r, q)).length * 3;
        if (h < bestHits) { best = c; bestHits = h; }
        if (h === 0) break;
      }
      t.setAttribute('text-anchor', best[0]);
      t.setAttribute('x', best[1]);
      t.setAttribute('y', best[2]);
      const b = t.getBBox();
      rects.push({ x: b.x, y: b.y, w: b.width, h: b.height });
    }
    return rects;
  }

  setZoneMode(on) {
    this.zoneMode = on;
    this.svg.classList.toggle('zoning', on);
  }

  svgPoint(e) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(this.svg.getScreenCTM().inverse());
    return [p.x, p.y];
  }

  // ---------------------------------------------------------------- labels that never touch a line
  placeLabels(zoneLabels = []) {
    // wire names already sit on their arrows, zone names in their corners: other labels keep clear
    const placed = [...this.inlineLabels.map(([x, y]) => ({ x: x - 12, y: y - 6, w: 24, h: 12 })), ...zoneLabels];
    const devBoxes = [...this.root.querySelectorAll('.device')].map((g) => {
      const b = g.getBBox();
      return { id: g.dataset.id, r: { x: b.x, y: b.y, w: b.width, h: b.height } };
    });
    const hits = (r, pad = 3) => {
      const rr = inflate(r, pad);
      return this.segments.filter(([a, b]) => segHitsRect(a, b, rr)).length
        + devBoxes.filter((d) => overlap(inflate(r, 1), d.r)).length * 2
        + placed.filter((q) => overlap(inflate(r, 5), q)).length * 3;
    };
    const put = (text, cls, candidates, extra = {}, pad = 3) => {
      const t = el('text', { class: cls, 'text-anchor': 'middle', ...extra }, this.labelLayer);
      t.textContent = text;
      let best = candidates[0];
      let bestHits = Infinity;
      for (const c of candidates) {
        t.setAttribute('x', c[0].toFixed(1));
        t.setAttribute('y', c[1].toFixed(1));
        const b = t.getBBox();
        const h = hits({ x: b.x, y: b.y, w: b.width, h: b.height }, pad);
        if (h < bestHits) { best = c; bestHits = h; }
        if (h === 0) break;
      }
      t.setAttribute('x', best[0].toFixed(1));
      t.setAttribute('y', best[1].toFixed(1));
      const b = t.getBBox();
      placed.push({ x: b.x, y: b.y, w: b.width, h: b.height });
      return t;
    };

    for (const d of DEVICES.filter((x) => !this.zones.removed.has(x.id))) {
      const r = devBoxes.find((b) => b.id === d.id).r;
      const cx = r.x + r.w / 2;
      const half = d.tag.length * 3.8;
      const t = put(d.tag, 'label', [
        [cx, r.y + r.h + 13], [r.x + r.w + 6 + half, r.y + r.h / 2 + 4], [r.x - 6 - half, r.y + r.h / 2 + 4],
        [cx, r.y - 6], [cx + 34, r.y + r.h + 13], [cx - 34, r.y + r.h + 13], [cx, r.y + r.h + 28],
      ], { 'data-id': d.id });
      t.addEventListener('pointerdown', (e) => this.startDrag(e, d));
    }
    // wire names first (they belong right next to their wire), then protocol names
    const order = [...this.tags].sort((a, b) => (a.wire ? 0 : 1) - (b.wire ? 0 : 1));
    for (const tag of order) {
      const { geo } = tag;
      const cands = [];
      for (const u of tag.at) {
        const base = tag.wire
          ? [tag.wire.a[0] + (tag.wire.b[0] - tag.wire.a[0]) * u, tag.wire.a[1] + (tag.wire.b[1] - tag.wire.a[1]) * u]
          : [geo.s[0] + (geo.e[0] - geo.s[0]) * u, geo.s[1] + (geo.e[1] - geo.s[1]) * u];
        const sides = tag.side ? [tag.side] : [1, -1];
        const lift = tag.wire ? 3.2 : 4;
        for (const dist of tag.dist) for (const s of sides) cands.push([base[0] + geo.n[0] * dist * s, base[1] + geo.n[1] * dist * s + lift]);
      }
      const t = put(tag.text, tag.cls, cands, { 'data-id': tag.id }, tag.pad ?? 3);
      t.style.setProperty('--c', tag.color);
      t.addEventListener('click', (e) => this.onPick({ type: 'link', id: tag.id }, e));
    }
  }

  // ---------------------------------------------------------------- dragging
  toLayout(e) {
    const m = this.svg.getScreenCTM().inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x / (COS30 * UNIT), p.y / UNIT];
  }

  startDrag(e, d) {
    if (e.button !== 0 || this.zoneMode) return;
    e.preventDefault();
    try { this.svg.setPointerCapture(e.pointerId); } catch { /* synthetic events have no real pointer */ }
    this.drag = { d, start: [e.clientX, e.clientY], grab: this.toLayout(e), at0: [...d.at], moved: false };
  }

  listen() {
    let pending = false;
    // wheel or trackpad pinch zooms around the pointer
    this.svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
    }, { passive: false });
    // dragging empty canvas pans; a click on empty canvas closes the inspector
    this.svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      // zone tool: drag out a rectangle anywhere
      if (this.zoneMode) {
        e.preventDefault();
        try { this.svg.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
        const p = this.svgPoint(e);
        this.drawing = { p0: p, rect: el('rect', { class: 'zone-preview', x: p[0], y: p[1], width: 0, height: 0, rx: 16 }, this.root) };
        return;
      }
      if (this.drag || e.target.closest('.device, .link, .label, .link-tag')) return;
      try { this.svg.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
      const zone = e.target.closest('[data-zone]')?.dataset.zone ?? null;
      if (zone) {
        // grabbing a zone's border or name: it moves with everything inside it
        const z = this.zones.get(zone);
        const inner = [z, ...this.zones.innerZones(z)];
        const devs = this.zones.devicesIn(z, this.devicePoints()).map((id) => DEVICES.find((d) => d.id === id));
        this.zoneDrag = {
          id: zone, start: this.svgPoint(e), moved: false, client: [e.clientX, e.clientY],
          rects: inner.map((o) => ({ id: o.id, x: o.x, y: o.y })),
          devs: devs.map((d) => ({ d, at: [...d.at] })),
        };
        return;
      }
      this.pan = { start: [e.clientX, e.clientY], view: { ...this.view }, scale: 1 / this.svg.getScreenCTM().a, moved: false };
    });
    this.svg.addEventListener('pointermove', (e) => {
      const zd = this.zoneDrag;
      if (zd) {
        if (!zd.moved && Math.hypot(e.clientX - zd.client[0], e.clientY - zd.client[1]) < 4) return;
        zd.moved = true;
        this.svg.classList.add('dragging');
        const p = this.svgPoint(e);
        const dx = p[0] - zd.start[0];
        const dy = p[1] - zd.start[1];
        this.zones.moveTo(zd.rects, dx, dy);
        // screen → layout grid: one column is COS30·UNIT pixels across, one row is UNIT pixels down
        for (const { d, at } of zd.devs) d.at = [at[0] + dx / (COS30 * UNIT), at[1] + dy / UNIT];
        if (!pending) {
          pending = true;
          requestAnimationFrame(() => { pending = false; this.build(false); this.onMoved?.(false); });
        }
        return;
      }
      if (this.drawing) {
        const [x0, y0] = this.drawing.p0;
        const [x1, y1] = this.svgPoint(e);
        const r = { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
        for (const [k, v] of Object.entries(r)) this.drawing.rect.setAttribute(k, v.toFixed(1));
        this.drawing.last = r;
        return;
      }
      const pn = this.pan;
      if (pn) {
        const dx = e.clientX - pn.start[0];
        const dy = e.clientY - pn.start[1];
        if (!pn.moved && Math.hypot(dx, dy) < 4) return;
        pn.moved = true;
        this.svg.classList.add('panning');
        this.setView({ ...pn.view, x: pn.view.x - dx * pn.scale, y: pn.view.y - dy * pn.scale });
        return;
      }
      const g = this.drag;
      if (!g) return;
      if (!g.moved && Math.hypot(e.clientX - g.start[0], e.clientY - g.start[1]) < 4) return;
      g.moved = true;
      this.svg.classList.add('dragging');
      const p = this.toLayout(e);
      g.d.at = [g.at0[0] + p[0] - g.grab[0], g.at0[1] + p[1] - g.grab[1]];
      if (!pending) {
        pending = true;
        requestAnimationFrame(() => { pending = false; this.build(false); this.onMoved?.(false); });
      }
    });
    const end = (e) => {
      if (this.zoneDrag) {
        const { id, moved } = this.zoneDrag;
        this.zoneDrag = null;
        this.svg.classList.remove('dragging');
        if (moved) { this.zones.save(); this.onMoved?.(true); } else this.onPick({ type: 'zone', id });
        return;
      }
      if (this.drawing) {
        const r = this.drawing.last;
        this.drawing.rect.remove();
        this.drawing = null;
        this.setZoneMode(false);
        if (r && r.width > 24 && r.height > 24) this.onZoneDrawn?.({ x: r.x, y: r.y, w: r.width, h: r.height });
        else this.onZoneDrawn?.(null);
        return;
      }
      if (this.pan) {
        const { moved } = this.pan;
        this.pan = null;
        this.svg.classList.remove('panning');
        if (!moved) this.onPick(null);
        return;
      }
      const g = this.drag;
      if (!g) return;
      this.drag = null;
      this.svg.classList.remove('dragging');
      if (g.moved) this.onMoved?.(true);
      else this.onPick({ type: 'device', id: g.d.id }, e);
    };
    this.svg.addEventListener('pointerup', end);
    this.svg.addEventListener('pointercancel', end);
  }

  select(sel) {
    this.selected = sel;
    for (const e of this.svg.querySelectorAll('.selected')) e.classList.remove('selected');
    if (!sel) return;
    const attr = sel.type === 'zone' ? 'data-zone' : 'data-id';
    for (const e of this.svg.querySelectorAll(`[${attr}="${sel.id}"]`)) e.classList.add('selected');
  }

  /** Screen rectangle of a device or link, to open the inspector next to it. */
  rectOf(sel) {
    if (sel.type === 'zone') return this.root.querySelector(`.zone[data-zone="${sel.id}"] .zone-area`)?.getBoundingClientRect();
    const e = this.root.querySelector(`.${sel.type === 'device' ? 'device' : 'link'}[data-id="${sel.id}"]`);
    return e?.getBoundingClientRect();
  }

  // ---------------------------------------------------------------- live signals
  /**
   * Draw the signals of a live link at time T (ticks), each on its own wire: every tick leaves
   * the side that drives that wire and travels toward the other end. Low sits on the wire, high
   * is a step away from it, perpendicular. `signals[i]` describes wire i:
   *   { level(tick) -> 0|1, driver(tick) -> 'from' | 'to' | null, active() -> 'from' | 'to' | '' }
   */
  drawWave(linkId, tl, T, signals) {
    const w = this.waves.get(linkId);
    if (!w || w.radio) return;
    const pad = HEAD + 2;
    w.wires.forEach((wire, i) => {
      const sig = signals[i];
      const len = Math.hypot(wire.b[0] - wire.a[0], wire.b[1] - wire.a[1]);
      const ux = (wire.b[0] - wire.a[0]) / len;
      const uy = (wire.b[1] - wire.a[1]) / len;
      const span = Math.max(1, len - pad * 2);
      const n = w.geo.n;
      const at = (fromStart, f, level) => {
        const d = pad + (fromStart ? f : 1 - f) * span;
        return [wire.a[0] + ux * d + n[0] * AMP * level, wire.a[1] + uy * d + n[1] * AMP * level];
      };
      w.paths[i].from.classList.toggle('clock', !!sig.clock);
      for (const side of ['from', 'to']) {
        const segs = [];
        const k0 = Math.max(0, Math.floor(T - TRAVEL) - 1);
        const k1 = Math.min(tl.ticks.length - 1, Math.floor(T));
        for (let k = k0; k <= k1; k++) {
          const tk = tl.ticks[k];
          if (sig.driver(tk) !== side) continue;
          const a = Math.max(0, (T - k - 1) / TRAVEL);
          const b = Math.min(1, (T - k) / TRAVEL);
          if (b > a) segs.push([a, b, sig.level(tk)]);
        }
        segs.sort((p, q) => p[0] - q[0]);
        let d = '';
        let end = -1;
        for (const [a, b, lv] of segs) {
          d += (Math.abs(a - end) < 1e-6 ? ' L' : ' M') + pt(at(side === 'from', a, lv));
          d += ' L' + pt(at(side === 'from', b, lv));
          end = b;
        }
        w.paths[i][side].setAttribute('d', d.trim());
      }
      // on a two-way wire, the head pointing where the signal is going right now gets strong
      if (wire.dir === 'both') {
        const active = sig.active();
        if (wire.active !== active) {
          wire.active = active;
          wire.path.setAttribute('marker-end', this.marker(w.color, active === 'from' ? '-on' : active === 'to' ? '-dim' : ''));
          wire.path.setAttribute('marker-start', this.marker(w.color, active === 'to' ? '-on' : active === 'from' ? '-dim' : ''));
        }
      }
    });
  }
}
