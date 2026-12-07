// The last hop: packets over the internet to the cloud. Every packet is an IPv4 packet carrying
// TCP or UDP, and inside that the application message (MQTT, HTTP, LoRa packet forwarder).
// Pure data, no drawing. Checksums the network stack computes are null (shown as ··).

import { str, be16, unknown, f, ipv4Header } from './radio.js';

/** TCP header (20 bytes). flags: 0x18 = PSH+ACK, 0x10 = ACK. */
export function tcpHeader(src, dst, seq, ack, flags = 0x18) {
  const u32 = (v) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
  return [...be16(src), ...be16(dst), ...u32(seq), ...u32(ack), 0x50, flags, ...be16(64240), null, null, 0x00, 0x00];
}

/** UDP header (8 bytes); the checksum is left to the stack. */
export function udpHeader(src, dst, payloadLength) {
  return [...be16(src), ...be16(dst), ...be16(8 + payloadLength), null, null];
}

/** One internet packet: IPv4 + TCP/UDP + the application fields. */
function packet(name, by, summary, { src, dst, sport, dport, udp = false, seq = 0, ack = 0 }, app) {
  const appLen = app.reduce((n, x) => n + x.bytes.length, 0);
  const l4 = udp ? udpHeader(sport, dport, appLen) : tcpHeader(sport, dport, seq, ack);
  const ip = ipv4Header(l4.length + appLen, src, dst, udp ? 17 : 6);
  const ipText = `${src.join('.')} → ${dst.join('.')}`;
  return { name, by, summary, fields: [
    f('IPv4', ip, `${ipText}, ${udp ? 'UDP' : 'TCP'}`, 'layer'),
    f(udp ? 'UDP' : 'TCP', l4, `port ${sport} → ${dport}`, 'layer'),
    ...app,
  ] };
}

// ---------------------------------------------------------------- MQTT: router → broker
const ROUTER = [198, 51, 100, 7];
const BROKER = [203, 0, 113, 10];

export function mqttConnect(clientId = 'mcu-b') {
  const body = [...be16(4), ...str('MQTT'), 0x04, 0xc2, ...be16(60), ...be16(clientId.length), ...str(clientId)];
  return [0x10, body.length, ...body];
}

export function mqttPackets({ refused = false, topic = 'home/temp', payload = '25.4', client = 'mcu-b', sender = 'MCU B', what = 'the temperature' } = {}) {
  const up = { src: ROUTER, dst: BROKER, sport: 51022, dport: 1883 };
  const down = { src: BROKER, dst: ROUTER, sport: 1883, dport: 51022 };
  const connect = mqttConnect(client);
  const publish = (() => {
    const body = [...be16(topic.length), ...str(topic), ...be16(1), ...str(payload)];
    return [0x32, body.length, ...body]; // PUBLISH, QoS 1
  })();
  const list = [
    packet('CONNECT', 'from', `${sender} logs in to the broker, through the router`, { ...up, seq: 1, ack: 1 }, [
      f('MQTT CONNECT', connect, `client "${client}", user + password, keep alive 60 s`, 'data'),
    ]),
    packet('CONNACK', 'to', refused ? 'the broker refuses: not authorized' : 'the broker accepts the login', { ...down, seq: 1, ack: 1 + connect.length }, [
      f('MQTT CONNACK', [0x20, 0x02, 0x00, refused ? 0x05 : 0x00], refused ? 'return code 5: not authorized' : 'return code 0: accepted', 'data'),
    ]),
  ];
  if (refused) return list;
  return [...list,
    packet('PUBLISH', 'from', `${what} goes out on topic ${topic}`, { ...up, seq: 1 + connect.length, ack: 5 }, [
      f('MQTT PUBLISH', publish, `topic ${topic}, QoS 1, message id 1, payload "${payload}"`, 'data'),
    ]),
    packet('PUBACK', 'to', 'the broker confirms message 1', { ...down, seq: 5, ack: 1 + connect.length + publish.length }, [
      f('MQTT PUBACK', [0x40, 0x02, 0x00, 0x01], 'message id 1 received', 'data'),
    ]),
  ];
}

// ---------------------------------------------------------------- HTTP: phone → web API
const PHONE = [100, 64, 12, 9];
const API = [203, 0, 113, 20];

export function httpPackets({ token = true, body = '{"temp":25.4}', path = '/api/readings', sender = 'the phone', what = 'the reading' } = {}) {
  const headers = `Host: api.example.com\r\nContent-Type: application/json\r\n${token ? 'Authorization: Bearer 3f9c...\r\n' : ''}Content-Length: ${body.length}\r\n\r\n`;
  const status = token ? 'HTTP/1.1 201 Created\r\n' : 'HTTP/1.1 401 Unauthorized\r\n';
  return [
    packet('POST', 'from', `${sender} sends ${what} to the web API`, { src: PHONE, dst: API, sport: 49733, dport: 80, seq: 1, ack: 1 }, [
      f('Request line', str(`POST ${path} HTTP/1.1\r\n`), 'method, path, version', 'data'),
      f('Headers', str(headers), token ? 'host, JSON body, access token, body length' : 'host, JSON body, body length (no token!)'),
      f('Body', str(body), `${what} as JSON`, 'data'),
    ]),
    packet(token ? '201' : '401', 'to', token ? 'the server saved it: 201 Created' : 'the server refuses: 401 Unauthorized', { src: API, dst: PHONE, sport: 80, dport: 49733, seq: 1, ack: 200 }, [
      f('Status line', str(status), token ? 'success: a new reading was created' : 'no valid access token', 'data'),
      f('Headers', str('Content-Length: 0\r\n\r\n'), 'no body'),
    ]),
  ];
}

// ---------------------------------------------------------------- LoRa gateway → network server
const GATEWAY = [198, 51, 100, 9];
const NETSERVER = [203, 0, 113, 30];

export function forwarderPackets({ offline = false } = {}) {
  const eui = [0xa8, 0x40, 0x41, 0xff, 0xfe, 0x12, 0x34, 0x56];
  const json = '{"rxpk":[{"freq":868.1,"datr":"SF7BW125","rssi":-97,"lsnr":7.5,"size":17,"data":"QCofCyYAKgABnEHnAg..."}]}';
  const push = packet('PUSH_DATA', 'from', 'the gateway forwards the uplink, with how strong it was', { src: GATEWAY, dst: NETSERVER, sport: 1700, dport: 1700, udp: true }, [
    f('Header', [0x02, 0x7a, 0x31, 0x00], 'protocol 2, token 0x7A31, PUSH_DATA'),
    f('Gateway EUI', eui, 'which gateway heard it'),
    f('JSON', str(json), 'frequency, data rate, RSSI -97 dBm, SNR 7.5 dB, the packet in base64', 'data'),
  ]);
  if (offline) return [{ ...push, lost: true }];
  return [push,
    packet('PUSH_ACK', 'to', 'the network server got it', { src: NETSERVER, dst: GATEWAY, sport: 1700, dport: 1700, udp: true }, [
      f('Header', [0x02, 0x7a, 0x31, 0x01], 'same token 0x7A31, PUSH_ACK', 'data'),
    ]),
  ];
}

export { unknown };
