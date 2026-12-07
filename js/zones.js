// Zones: named rectangles that group devices (and other zones) on the canvas. A zone that
// contains another zone is a super zone. Membership is purely geometric, so moving a device
// into a zone puts it in that zone. Zones and removed devices are saved in the browser.

const STORE = 'protocol-world.zones';
const PALETTE = ['#1971c2', '#0b8a5e', '#d9480f', '#6741d9', '#c2255c', '#0c8599', '#495057'];

const inside = (p, r) => p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h;
const contains = (a, b) => a !== b && b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

export class Zones {
  constructor() {
    this.list = [];
    this.removed = new Set();
    this.next = 1;
    this.load();
  }

  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null');
      if (saved) {
        this.list = saved.zones ?? [];
        this.removed = new Set(saved.removed ?? []);
        this.next = saved.next ?? this.list.length + 1;
        this.loaded = true;
      }
    } catch { /* a broken save means default zones */ }
  }

  save() {
    localStorage.setItem(STORE, JSON.stringify({ zones: this.list, removed: [...this.removed], next: this.next }));
  }

  snapshot() { return JSON.stringify({ zones: this.list, removed: [...this.removed], next: this.next }); }
  restore(s) {
    const o = JSON.parse(s);
    this.list = o.zones;
    this.removed = new Set(o.removed);
    this.next = o.next;
    this.save();
  }

  get(id) { return this.list.find((z) => z.id === id); }

  add(rect, name) {
    const id = `z${this.next++}`;
    const color = PALETTE[(this.next - 2) % PALETTE.length];
    const z = { id, name: name ?? `Zone ${this.next - 1}`, color, ...rect };
    this.list.push(z);
    this.save();
    return z;
  }

  rename(id, name) {
    const z = this.get(id);
    if (z) { z.name = name.trim() || z.name; this.save(); }
  }

  /** Zones fully inside zone `z` (at any depth). */
  innerZones(z) { return this.list.filter((o) => contains(z, o)); }

  /** Devices (by screen point) inside zone `z`. points: [{ id, p: [x, y] }] */
  devicesIn(z, points) { return points.filter((d) => !this.removed.has(d.id) && inside(d.p, z)).map((d) => d.id); }

  isSuper(z) { return this.innerZones(z).length > 0; }

  /** The smallest zone under a point (what a click selects). */
  at(p) {
    const hits = this.list.filter((z) => inside(p, z));
    hits.sort((a, b) => a.w * a.h - b.w * b.h);
    return hits[0] ?? null;
  }

  /**
   * Delete a zone. mode: 'zone' (only the zone; what it groups stays) or
   * 'all' (the zone, the zones inside it, and the devices inside it with their links).
   */
  remove(id, mode, points) {
    const z = this.get(id);
    if (!z) return;
    const gone = new Set([z.id]);
    if (mode === 'all') for (const o of this.innerZones(z)) gone.add(o.id);
    if (mode === 'all') for (const d of this.devicesIn(z, points)) this.removed.add(d);
    this.list = this.list.filter((o) => !gone.has(o.id));
    this.save();
  }

  /** Move a zone by (dx, dy) screen units, starting from saved rectangles. */
  moveTo(start, dx, dy) {
    for (const { id, x, y } of start) {
      const z = this.get(id);
      if (z) { z.x = x + dx; z.y = y + dy; }
    }
  }

  /** Default zones around the current layout: groups, then the super zones around them. */
  makeDefaults(points) {
    this.list = [];
    this.removed = new Set();
    this.next = 1;
    const pt = (id) => points.find((d) => d.id === id)?.p;
    const around = (ids, pad, top) => {
      const ps = ids.map(pt).filter(Boolean);
      const xs = ps.map((p) => p[0]);
      const ys = ps.map((p) => p[1]);
      return { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad - top, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 + top };
    };
    const grow = (r, m, top = 0) => ({ x: r.x - m, y: r.y - m - top, w: r.w + m * 2, h: r.h + m * 2 + top });
    const sensors = this.add(around(['temp', 'imu', 'gps'], 62, 14), 'Sensors');
    const mcus = this.add(around(['mcuA', 'mcuB'], 66, 14), 'Microcontrollers');
    const gws = this.add(around(['phone', 'router', 'lora'], 60, 14), 'Gateways');
    const cloud = this.add(around(['cloud'], 96, 14), 'Cloud');
    const bounds = (zs) => {
      const x = Math.min(...zs.map((z) => z.x));
      const y = Math.min(...zs.map((z) => z.y));
      return { x, y, w: Math.max(...zs.map((z) => z.x + z.w)) - x, h: Math.max(...zs.map((z) => z.y + z.h)) - y };
    };
    this.add(grow(bounds([sensors, mcus, gws]), 22, 18), 'Local');
    this.add(grow(cloud, 22, 18), 'Online');
    this.save();
  }
}
