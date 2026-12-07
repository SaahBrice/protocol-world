// Radio links as packets: what each packet carries, byte by byte. Pure data, no drawing.
//
// A packet is a list of fields; each field has its bytes in the order they go on the air.
// A byte of null means "computed by the radio hardware" (checksums, message integrity codes),
// shown as ·· rather than invented.

export const str = (s) => [...s].map((c) => c.charCodeAt(0));
export const le16 = (v) => [v & 0xff, (v >> 8) & 0xff];
export const be16 = (v) => [(v >> 8) & 0xff, v & 0xff];
const le32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
export const unknown = (n) => Array(n).fill(null);
export const f = (name, bytes, meaning, part = 'body') => ({ name, bytes, meaning, part });

/** Internet checksum (RFC 1071) over 16-bit words. */
export function ipChecksum(bytes) {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 2) sum += (bytes[i] << 8) | (bytes[i + 1] ?? 0);
  while (sum >> 16) sum = (sum & 0xffff) + (sum >> 16);
  return ~sum & 0xffff;
}

// ---------------------------------------------------------------- BLE
export function blePackets() {
  const advA = [0xb2, 0x44, 0x33, 0x22, 0x11, 0xc3]; // C3:11:22:33:44:B2, sent least significant first
  const phoneA = [0x7e, 0x5d, 0x4c, 0x3b, 0x2a, 0xd9];
  const advData = [0x02, 0x01, 0x06, 0x06, 0x09, ...str('MCU-B')];
  const connAA = [0x2d, 0x4c, 0x65, 0x50]; // the new connection's access address 0x50654C2D
  const llData = [...connAA, 0x17, 0xa5, 0x3c, 0x02, 0x00, 0x00, 0x18, 0x00, 0x00, 0x00, 0x48, 0x00, 0xff, 0xff, 0xff, 0xff, 0x1f, 0x0a];
  const att = [0x1b, ...le16(0x002a), ...le16(2540)]; // notification: 25.40 °C as hundredths
  const l2cap = [...le16(att.length), ...le16(0x0004), ...att];
  return [
    { name: 'ADV_IND', by: 'from', summary: 'MCU B advertises: "I am MCU-B, connect to me"', fields: [
      f('Preamble', [0xaa], 'wakes the receiver and lets it lock on', 'phy'),
      f('Access address', [0xd6, 0xbe, 0x89, 0x8e], '0x8E89BED6: the fixed address of all advertising', 'phy'),
      f('Header', [0x40, 6 + advData.length], 'type ADV_IND, random address, payload length'),
      f('AdvA', advA, 'MCU B\'s Bluetooth address'),
      f('AdvData', advData, 'flags + name "MCU-B"'),
      f('CRC', unknown(3), 'checksum, computed by the radio', 'check'),
    ] },
    { name: 'CONNECT_IND', by: 'to', summary: 'the phone answers: "let\'s connect, here are the rules"', fields: [
      f('Preamble', [0xaa], 'lets the receiver lock on', 'phy'),
      f('Access address', [0xd6, 0xbe, 0x89, 0x8e], 'still the advertising address', 'phy'),
      f('Header', [0xc5, 12 + llData.length], 'type CONNECT_IND, payload length'),
      f('InitA', phoneA, 'the phone\'s address'),
      f('AdvA', advA, 'MCU B\'s address'),
      f('LLData', llData, 'new access address, timing (30 ms interval), channel map'),
      f('CRC', unknown(3), 'checksum, computed by the radio', 'check'),
    ] },
    { name: 'NOTIFY', by: 'from', summary: 'MCU B pushes the temperature: 25.40 °C', fields: [
      f('Preamble', [0xaa], 'lets the receiver lock on', 'phy'),
      f('Access address', connAA, 'this connection\'s own address', 'phy'),
      f('Header', [0x02, l2cap.length], 'data packet, payload length'),
      f('L2CAP', l2cap.slice(0, 4), 'length and channel 0x0004 (ATT)'),
      f('ATT', att.slice(0, 3), 'Handle Value Notification, handle 0x002A'),
      f('Value', att.slice(3), '0x09EC = 2540 → 25.40 °C', 'data'),
      f('CRC', unknown(3), 'checksum, computed by the radio', 'check'),
    ] },
  ];
}

// ---------------------------------------------------------------- Wi-Fi carrying MQTT
export function mqttPublish(topic = 'home/temp', payload = '25.4') {
  const body = [...be16(topic.length), ...str(topic), ...str(payload)];
  return [0x30, body.length, ...body]; // PUBLISH, QoS 0
}

export function ipv4Header(payloadLength, src = [192, 168, 1, 23], dst = [203, 0, 113, 10], protocol = 6) {
  const h = [0x45, 0x00, ...be16(20 + payloadLength), 0x1c, 0x46, 0x40, 0x00, 0x40, protocol, 0x00, 0x00, ...src, ...dst];
  const c = ipChecksum(h);
  h[10] = c >> 8;
  h[11] = c & 0xff;
  return h;
}

/**
 * A Wi-Fi data frame carrying TCP/IP and an application message, then the router's ACK.
 * app: { name, bytes, meaning, port } (default: MQTT PUBLISH home/temp = "25.4"); sender names the device.
 */
export function wifiPackets({ retry = false, app, sender = 'MCU B' } = {}) {
  const bssid = [0x02, 0x1a, 0x11, 0xaa, 0xbb, 0x01];
  const me = [0x02, 0x1a, 0x11, 0x00, 0x00, 0xb2];
  const a = app ?? { name: 'MQTT', bytes: mqttPublish(), meaning: 'PUBLISH home/temp = "25.4"', port: 1883 };
  const mqtt = a.bytes;
  const tcp = [...be16(49152), ...be16(a.port), 0x00, 0x00, 0x1a, 0x2b, 0x00, 0x00, 0x3c, 0x4d, 0x50, 0x18, 0x16, 0xd0, null, null, 0x00, 0x00];
  const ip = ipv4Header(tcp.length + mqtt.length);
  const data = (isRetry) => ({
    name: isRetry ? 'DATA (retry)' : 'DATA', by: 'from', summary: isRetry ? `${sender} sends the same frame again, retry bit set` : `${sender} sends an ${a.name} message inside a Wi-Fi frame`,
    fields: [
      f('Frame control', [0x08, isRetry ? 0x09 : 0x01], `data frame, going to the router${isRetry ? ', retry' : ''}`),
      f('Duration', [0x2c, 0x00], 'how long the air stays reserved (44 µs)'),
      f('Router (BSSID)', bssid, 'receiver: the router'),
      f(sender, me, `transmitter: ${sender}`),
      f('Destination', bssid, 'final destination on this network'),
      f('Sequence', [0x10, 0x00], 'frame number 1'),
      f('LLC/SNAP', [0xaa, 0xaa, 0x03, 0x00, 0x00, 0x00, 0x08, 0x00], 'says an IPv4 packet follows'),
      f('IPv4', ip, '192.168.1.23 → 203.0.113.10, protocol TCP', 'layer'),
      f('TCP', tcp, `port 49152 → ${a.port} (${a.name}), push + ack`, 'layer'),
      f(a.name, mqtt, a.meaning, 'data'),
      f('FCS', unknown(4), 'checksum, computed by the radio', 'check'),
    ],
  });
  const ack = { name: 'ACK', by: 'to', summary: 'the router confirms: "got it"', fields: [
    f('Frame control', [0xd4, 0x00], 'acknowledgement frame'),
    f('Duration', [0x00, 0x00], 'nothing more reserved'),
    f(sender, me, `receiver: ${sender}`),
    f('FCS', unknown(4), 'checksum, computed by the radio', 'check'),
  ] };
  return retry ? [{ ...data(false), lost: true }, data(true), ack] : [data(false), ack];
}

// ---------------------------------------------------------------- LoRaWAN uplink
export function loraPackets({ lost = false } = {}) {
  const mac = [
    f('MHDR', [0x40], 'unconfirmed data going up'),
    f('DevAddr', le32(0x260b1f2a), 'device address 0x260B1F2A'),
    f('FCtrl', [0x00], 'no options'),
    f('FCnt', le16(42), 'message number 42'),
    f('FPort', [0x01], 'application port 1'),
    f('FRMPayload', [0x9c, 0x41, 0xe7, 0x02], '"25.4", encrypted with the app key', 'data'),
    f('MIC', unknown(4), 'integrity code, computed with the network key', 'check'),
  ];
  const length = mac.reduce((n, x) => n + x.bytes.length, 0);
  return [{ name: 'UPLINK', by: 'from', lost, summary: 'MCU B sends a tiny reading, kilometres away', fields: [
    f('Preamble', [], '8 rising chirps: lets the gateway lock on', 'phy'),
    f('Header', [length, null, null], `payload length ${length}, coding rate 4/5, CRC on`, 'phy'),
    ...mac,
    f('CRC', unknown(2), 'checksum, computed by the radio', 'check'),
  ] }];
}

/** Lay packets out in time: each one flies for `fly` ticks, with a pause between. */
export function schedule(packets, { fly = 34, gap = 12, lead = 6 } = {}) {
  let t = lead;
  const steps = [];
  packets.forEach((p, i) => {
    p.t0 = t;
    p.t1 = t + fly;
    p.size = p.fields.reduce((n, x) => n + x.bytes.length, 0);
    steps.push({ t0: p.t0, t1: p.t1, kind: 'packet', field: i, by: p.by === 'from' ? 'mcu' : 'sensor', short: p.name, text: p.summary });
    t = p.t1 + gap;
  });
  return { packets, fields: packets, steps, duration: t + lead, ticks: [] };
}

// ---------------------------------------------------------------- cycling power: ANT+ and BLE
/** XOR of every byte of an ANT message, sync byte included. */
export const antChecksum = (bytes) => bytes.reduce((x, b) => x ^ b, 0);

/**
 * ANT+ Bicycle Power, standard power-only data page 0x10, as an ANT broadcast message
 * (sync, length, message id 0x4E, channel, 8 data bytes, checksum).
 */
export function antPowerMessage({ event = 0x2a, cadence = 85, accumulated = 0x1f40, power = 250 } = {}) {
  const data = [0x10, event, 0xff, cadence, ...le16(accumulated), ...le16(power)];
  const head = [0xa4, 0x09, 0x4e, 0x00];
  return { head, data, checksum: antChecksum([...head, ...data]) };
}

export function antPowerPackets() {
  const pkt = (n, power, cadence, event, accumulated) => {
    const m = antPowerMessage({ power, cadence, event, accumulated });
    return { name: `POWER ${n}`, by: 'from', summary: `${power} W at ${cadence} rpm, broadcast to the bike computer`, fields: [
      f('Sync', [m.head[0]], 'start of an ANT message', 'phy'),
      f('Length', [m.head[1]], '9 bytes: channel + 8 data bytes'),
      f('Message ID', [m.head[2]], '0x4E: broadcast data'),
      f('Channel', [m.head[3]], 'ANT channel 0'),
      f('Data page', [m.data[0]], '0x10: standard power-only page', 'data'),
      f('Event count', [m.data[1]], 'goes up with every new power event', 'data'),
      f('Pedal power', [m.data[2]], '0xFF: not used', 'data'),
      f('Cadence', [m.data[3]], `${cadence} rpm`, 'data'),
      f('Accumulated power', m.data.slice(4, 6), 'running total, in watts', 'data'),
      f('Instantaneous power', m.data.slice(6, 8), `${power} W`, 'data'),
      f('Checksum', [m.checksum], 'XOR of all bytes', 'check'),
    ] };
  };
  return [pkt(1, 250, 85, 0x2a, 0x1f40), pkt(2, 262, 86, 0x2b, 0x203a)];
}

/** BLE Cycling Power Measurement notification (characteristic 0x2A63): flags, then power in watts. */
export function blePowerPackets() {
  const value = [...le16(0x0000), ...le16(250)];
  const att = [0x1b, ...le16(0x0012), ...value];
  const l2cap = [...le16(att.length), ...le16(0x0004), ...att];
  return [{ name: 'NOTIFY', by: 'from', summary: 'the power meter pushes the power to the phone: 250 W', fields: [
    f('Preamble', [0xaa], 'lets the receiver lock on', 'phy'),
    f('Access address', [0x9a, 0x3c, 0x71, 0x5e], "this connection's own address", 'phy'),
    f('Header', [0x02, l2cap.length], 'data packet, payload length'),
    f('L2CAP', l2cap.slice(0, 4), 'length and channel 0x0004 (ATT)'),
    f('ATT', att.slice(0, 3), 'Handle Value Notification of Cycling Power Measurement (0x2A63)'),
    f('Flags', value.slice(0, 2), 'no optional fields', 'data'),
    f('Power', value.slice(2), '0x00FA = 250 W', 'data'),
    f('CRC', unknown(3), 'checksum, computed by the radio', 'check'),
  ] }];
}
