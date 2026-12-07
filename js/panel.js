// The side panel: what you see when you click a wire or a device.

import { DEVICES, LINKS, PROTOCOLS, device } from './world.js';
import { hex } from './protocols/i2c.js';

const NS = 'http://www.w3.org/2000/svg';
const PX = 4;            // pixels per tick in the logic analyzer
const ROW = { fields: 4, scl: 46, sda: 92 };
const HIGH = 16;         // trace height

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export class Panel {
  constructor(root, { onPick, onOption, getSim }) {
    this.root = root;
    this.onPick = onPick;
    this.onOption = onOption;
    this.getSim = getSim;
    this.sel = null;
    this.lastStep = -2;
  }

  open(sel) {
    this.sel = sel;
    this.lastStep = -2;
    if (!sel) { this.root.hidden = true; this.root.innerHTML = ''; return; }
    this.root.hidden = false;
    if (sel.type === 'device') this.renderDevice(device(sel.id));
    else {
      const l = LINKS.find((x) => x.id === sel.id);
      if (l.live) this.renderLiveLink(l);
      else this.renderFutureLink(l);
    }
    this.root.querySelector('.close')?.addEventListener('click', () => this.onPick(null));
    for (const a of this.root.querySelectorAll('[data-pick]')) {
      a.addEventListener('click', () => { const [type, id] = a.dataset.pick.split(':'); this.onPick({ type, id }); });
    }
    this.update();
  }

  head(kicker, title, color) {
    return `<header class="p-head" style="--c:${color}">
      <p class="kicker">${esc(kicker)}</p>
      <h2>${esc(title)}</h2>
      <button class="close" aria-label="Close panel">×</button>
    </header>`;
  }

  renderDevice(d) {
    const links = LINKS.filter((l) => l.from === d.id || l.to === d.id);
    const items = links.map((l) => {
      const p = PROTOCOLS[l.protocol];
      const other = device(l.from === d.id ? l.to : l.from);
      return `<li><button class="chip" style="--c:${p.color}" data-pick="link:${l.id}">${esc(p.name)}</button> ${esc(other.name)}${l.live ? '' : ' <span class="soon">soon</span>'}</li>`;
    }).join('');
    const live = links.some((l) => l.live);
    this.root.innerHTML = `${this.head(d.kind === 'mcu' ? 'Microcontroller' : d.kind === 'sensor' ? 'Sensor' : 'Device', d.name, '#1C2430')}
      <section class="p-body">
        <p class="lead">${esc(d.role)}</p>
        <h3>Connections</h3>
        <ul class="conns">${items}</ul>
        ${live ? '<h3>Right now</h3><p class="now-line" data-now></p>' : ''}
      </section>`;
  }

  renderFutureLink(l) {
    const p = PROTOCOLS[l.protocol];
    const a = device(l.from);
    const b = device(l.to);
    this.root.innerHTML = `${this.head(p.name, `${a.tag} → ${b.tag}`, p.color)}
      <section class="p-body">
        <p class="lead">${esc(p.about)}</p>
        ${l.lines ? `<h3>Wires</h3><p class="mono">${l.lines.map(esc).join(' · ')}</p>` : ''}
        <p class="note">This link is not animated yet. I2C between MCU A and the temperature sensor is live; the other links come one by one.</p>
        <button class="chip" style="--c:${PROTOCOLS.i2c.color}" data-pick="link:i2c">Open the live I2C link</button>
      </section>`;
  }

  renderLiveLink(l) {
    const p = PROTOCOLS[l.protocol];
    const sim = this.getSim();
    const tl = sim.tl;
    const w = tl.duration * PX;
    this.root.style.setProperty('--c', p.color);
    this.root.innerHTML = `${this.head(`${p.name} · register read`, 'MCU A reads the temperature', p.color)}
      <section class="p-body">
        <p class="lead">${esc(p.about)} MCU A drives the clock and asks the sensor at <span class="mono">0x48</span> for register <span class="mono">0x00</span>.</p>

        <h3>Now on the wire</h3>
        <p class="now-line" data-now></p>
        <div class="bits" data-bits></div>

        <h3>Logic analyzer</h3>
        <div class="legend"><span class="sw mcu"></span>MCU talking <span class="sw sensor" style="--c:${p.color}"></span>sensor talking <span class="sw clock"></span>clock</div>
        <div class="scope" data-scope>
          <svg width="${w + 40}" height="${ROW.sda + HIGH + 14}" viewBox="-30 0 ${w + 40} ${ROW.sda + HIGH + 14}" style="--c:${p.color}">${this.scopeSvg(tl)}</svg>
        </div>

        <h3>Result</h3>
        <p class="result" data-result></p>

        <h3>Try an error</h3>
        <label class="toggle"><input type="checkbox" data-unplug ${sim.options.present ? '' : 'checked'}> Unplug the sensor</label>
        <p class="hint">Nobody answers at 0x48, so SDA stays high where the ACK should be.</p>
      </section>`;
    this.root.querySelector('[data-unplug]').addEventListener('change', (e) => this.onOption({ present: !e.target.checked }));
  }

  scopeSvg(tl) {
    const y = (row, level) => row + (level ? 0 : HIGH);
    // SCL
    let scl = '';
    tl.ticks.forEach((t, i) => { scl += `${i ? 'L' : 'M'}${i * PX},${y(ROW.scl, t.scl)} L${(i + 1) * PX},${y(ROW.scl, t.scl)} `; });
    // SDA, one path per run of the same talker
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
    // fields above the traces
    const fields = tl.fields.map((f, i) => {
      const x = f.t0 * PX;
      const fw = (f.t1 - f.t0) * PX;
      const text = f.kind === 'start' || f.kind === 'stop' || f.kind === 'ack' || f.kind === 'rw'
        ? (f.kind === 'rw' ? (f.value ? 'R' : 'W') : f.name === 'NACK' ? 'N' : f.name === 'ACK' ? 'A' : f.name)
        : `${f.kind === 'address' ? 'Addr ' : f.kind === 'register' ? 'Reg ' : ''}${hex(f.value)}`;
      return `<g class="fld ${f.kind} by-${f.by}" data-field="${i}"><rect x="${x + 0.5}" y="${ROW.fields}" width="${fw - 1}" height="20" rx="3"/><text x="${x + fw / 2}" y="${ROW.fields + 14}" text-anchor="middle">${text}</text></g>`;
    }).join('');
    return `<text class="row-name" x="-6" y="${ROW.scl + 12}" text-anchor="end">SCL</text>
      <text class="row-name" x="-6" y="${ROW.sda + 12}" text-anchor="end">SDA</text>
      ${fields}
      <path class="tr clock" d="${scl}"/>
      ${sda}
      <line class="playhead" data-playhead x1="0" x2="0" y1="0" y2="${ROW.sda + HIGH + 8}"/>`;
  }

  /** Called every frame while open. Cheap: only the playhead moves unless the step changed. */
  update() {
    if (!this.sel) return;
    const sim = this.getSim();
    const { idx, step } = sim.current();
    const ph = this.root.querySelector('[data-playhead]');
    if (ph) {
      const x = Math.min(sim.t, sim.tl.duration) * PX;
      ph.setAttribute('x1', x);
      ph.setAttribute('x2', x);
      const scope = this.root.querySelector('[data-scope]');
      const view = scope.clientWidth;
      if (x + 30 < scope.scrollLeft + view * 0.15 || x + 30 > scope.scrollLeft + view * 0.85) scope.scrollLeft = Math.max(0, x + 30 - view * 0.4);
    }
    if (idx === this.lastStep) return;
    this.lastStep = idx;
    const tl = sim.tl;
    for (const e of this.root.querySelectorAll('[data-now]')) e.textContent = step ? step.text : 'The bus is idle: both wires are high, held up by pull-up resistors.';
    for (const g of this.root.querySelectorAll('.fld.on')) g.classList.remove('on');
    if (step) this.root.querySelector(`.fld[data-field="${step.field}"]`)?.classList.add('on');

    const bits = this.root.querySelector('[data-bits]');
    if (bits) {
      const f = step ? tl.fields[step.field] : null;
      if (!f || f.kind === 'start' || f.kind === 'stop') {
        bits.innerHTML = f ? `<p class="cond">${f.kind === 'stop' ? 'STOP condition: SDA rises while SCL is high' : 'START condition: SDA falls while SCL is high'}</p>` : '';
      } else {
        const done = tl.steps.filter((s) => s.field === step.field && s.t0 <= sim.t).length;
        const total = f.kind === 'address' ? 7 : f.kind === 'rw' || f.kind === 'ack' ? 1 : 8;
        const cells = Array.from({ length: total }, (_, i) => {
          const v = i < done ? f.bits[i] : '·';
          return `<span class="cell ${i === done - 1 ? 'cur' : ''} ${i < done ? '' : 'todo'}">${v}</span>`;
        }).join('');
        const who = f.by === 'mcu' ? 'MCU' : 'sensor';
        bits.innerHTML = `<div class="cells by-${f.by}">${cells}</div>
          <p class="meaning"><b>${esc(f.name)}</b> · sent by the ${who}${f.meaning ? ` · ${esc(f.meaning)}` : ''}</p>`;
      }
    }
    const res = this.root.querySelector('[data-result]');
    if (res) {
      const finished = sim.t >= tl.duration - 1;
      if (tl.result === null) res.innerHTML = finished ? 'No reading: <b>the sensor never answered</b>.' : 'Waiting for the conversation to finish…';
      else {
        const [msb, lsb] = tl.fields.filter((f) => f.kind === 'data').map((f) => f.value);
        const raw = (msb << 4) | (lsb >> 4);
        res.innerHTML = finished
          ? `<span class="mono">${hex(msb)} ${hex(lsb)}</span> → 12-bit value <span class="mono">0x${raw.toString(16).toUpperCase()}</span> = ${raw} × 0.0625 °C = <b>${tl.result} °C</b>`
          : 'Waiting for both data bytes…';
      }
    }
  }
}

export { DEVICES };
