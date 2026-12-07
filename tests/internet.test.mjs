// Checks the internet packets: IP and UDP lengths agree, checksums verify, MQTT and HTTP are well formed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mqttPackets, mqttConnect, httpPackets, forwarderPackets } from '../js/protocols/internet.js';
import { ipChecksum } from '../js/protocols/radio.js';

const field = (p, name) => p.fields.find((x) => x.name === name);
const text = (bytes) => String.fromCharCode(...bytes);

function checkIp(p) {
  const ip = field(p, 'IPv4').bytes;
  assert.equal(ipChecksum(ip), 0, `${p.name}: IPv4 checksum`);
  const total = p.fields.reduce((n, x) => n + x.bytes.length, 0);
  assert.equal((ip[2] << 8) | ip[3], total, `${p.name}: IPv4 total length`);
}

test('every internet packet has a valid IPv4 header and length', () => {
  for (const p of [...mqttPackets(), ...httpPackets(), ...forwarderPackets(), ...mqttPackets({ refused: true }), ...httpPackets({ token: false })]) checkIp(p);
});

test('MQTT CONNECT and PUBLISH lengths are right; a refused login stops after CONNACK', () => {
  const c = mqttConnect();
  assert.equal(c[1], c.length - 2);
  assert.equal(text(c.slice(4, 8)), 'MQTT');
  const ps = mqttPackets();
  assert.deepEqual(ps.map((p) => p.name), ['CONNECT', 'CONNACK', 'PUBLISH', 'PUBACK']);
  const pub = field(ps[2], 'MQTT PUBLISH').bytes;
  assert.equal(pub[1], pub.length - 2);
  assert.equal(text(pub.slice(-4)), '25.4');
  const refused = mqttPackets({ refused: true });
  assert.equal(refused.length, 2);
  assert.equal(field(refused[1], 'MQTT CONNACK').bytes[3], 5);
});

test('HTTP Content-Length matches the body', () => {
  const [post, reply] = httpPackets();
  const headers = text(field(post, 'Headers').bytes);
  const body = field(post, 'Body').bytes;
  assert.equal(Number(/Content-Length: (\d+)/.exec(headers)[1]), body.length);
  assert.match(text(field(reply, 'Status line').bytes), /^HTTP\/1\.1 201/);
  assert.match(text(field(httpPackets({ token: false })[1], 'Status line').bytes), /^HTTP\/1\.1 401/);
});

test('the forwarder uses UDP with the right length and matching tokens', () => {
  const [push, ack] = forwarderPackets();
  const udp = field(push, 'UDP').bytes;
  const after = push.fields.slice(2).reduce((n, x) => n + x.bytes.length, 0);
  assert.equal((udp[4] << 8) | udp[5], 8 + after);
  assert.deepEqual(field(push, 'Header').bytes.slice(1, 3), field(ack, 'Header').bytes.slice(1, 3));
  assert.ok(forwarderPackets({ offline: true })[0].lost);
});

test('every byte is a real byte (0-255) or computed by the stack', () => {
  for (const p of [...mqttPackets(), ...httpPackets(), ...forwarderPackets()]) {
    for (const x of p.fields) for (const b of x.bytes) assert.ok(b === null || (b >= 0 && b <= 255), `${p.name} ${x.name}: ${b}`);
  }
});
