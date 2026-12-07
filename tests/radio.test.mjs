// Checks the radio packets byte by byte: lengths agree with their headers, checksums verify.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blePackets, wifiPackets, loraPackets, mqttPublish, ipv4Header, ipChecksum, schedule } from '../js/protocols/radio.js';

const field = (p, name) => p.fields.find((x) => x.name === name);

test('BLE headers state the real payload length', () => {
  for (const p of blePackets()) {
    const header = field(p, 'Header');
    const after = p.fields.slice(p.fields.indexOf(header) + 1).filter((x) => x.name !== 'CRC');
    const length = after.reduce((n, x) => n + x.bytes.length, 0);
    assert.equal(header.bytes[1], length, `${p.name}: header says ${header.bytes[1]}, payload is ${length}`);
  }
});

test('BLE notification carries 25.40 °C and the advertising access address is 0x8E89BED6', () => {
  const [adv, , notify] = blePackets();
  assert.deepEqual(field(adv, 'Access address').bytes, [0xd6, 0xbe, 0x89, 0x8e]);
  const [lo, hi] = field(notify, 'Value').bytes;
  assert.equal(((hi << 8) | lo) / 100, 25.4);
  assert.equal(field(notify, 'ATT').bytes[0], 0x1b);
});

test('MQTT PUBLISH remaining length and topic are right', () => {
  const m = mqttPublish('home/temp', '25.4');
  assert.equal(m[0], 0x30);
  assert.equal(m[1], m.length - 2);
  assert.equal(String.fromCharCode(...m.slice(4, 13)), 'home/temp');
});

test('the IPv4 header checksum verifies and the total length matches', () => {
  const h = ipv4Header(37);
  assert.equal(ipChecksum(h), 0);
  assert.equal((h[2] << 8) | h[3], 57);
  const [data] = wifiPackets();
  const ip = field(data, 'IPv4').bytes;
  const rest = field(data, 'TCP').bytes.length + field(data, 'MQTT').bytes.length;
  assert.equal((ip[2] << 8) | ip[3], 20 + rest);
});

test('a weak Wi-Fi link loses the first frame and retries with the retry bit', () => {
  const ps = wifiPackets({ retry: true });
  assert.equal(ps.length, 3);
  assert.ok(ps[0].lost);
  assert.equal(field(ps[1], 'Frame control').bytes[1] & 0x08, 0x08);
  assert.equal(ps[2].name, 'ACK');
});

test('LoRa header length matches the MAC payload', () => {
  const [up] = loraPackets();
  const header = field(up, 'Header');
  const mac = up.fields.filter((x) => !['Preamble', 'Header', 'CRC'].includes(x.name));
  assert.equal(header.bytes[0], mac.reduce((n, x) => n + x.bytes.length, 0));
  assert.deepEqual(field(up, 'FCnt').bytes, [42, 0]);
});

test('scheduled packets do not overlap and steps follow them', () => {
  const tl = schedule(blePackets());
  for (let i = 1; i < tl.packets.length; i++) assert.ok(tl.packets[i].t0 >= tl.packets[i - 1].t1);
  assert.equal(tl.steps.length, 3);
});
