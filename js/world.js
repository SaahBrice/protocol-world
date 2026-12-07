// What exists in the world: devices, the links between them, and the protocol each link speaks.
// Positions are on a layout grid (col → right, row → down); iso.js turns them into the
// isometric picture.

import { SYSTEMS, EXTRA_PROTOCOLS } from './systems.js';

const BASE_PROTOCOLS = {
  i2c: { name: 'I2C', color: '#0B8A5E', kind: 'wired', about: 'Two wires (SCL clock, SDA data), many devices, each with an address.' },
  spi: { name: 'SPI', color: '#6741D9', kind: 'wired', about: 'Four wires, one chip-select per device, fast and full-duplex.' },
  uart: { name: 'UART', color: '#D9480F', kind: 'wired', about: 'Two wires (TX, RX), no clock: both sides agree on the speed.' },
  wifi: { name: 'Wi-Fi', color: '#1971C2', kind: 'radio', about: 'Radio link to a router, then the internet.' },
  ble: { name: 'BLE', color: '#0C8599', kind: 'radio', about: 'Bluetooth Low Energy: short range, very little power.' },
  lora: { name: 'LoRa', color: '#C2255C', kind: 'radio', about: 'Long range, tiny packets, years on a battery.' },
  net: { name: 'MQTT / HTTP', color: '#495057', kind: 'internet', about: 'Messages over the internet to the cloud.' },
};

// size: [width (x), depth (y), height (z)] in world units
const IOT_DEVICES = [
  { id: 'temp', icon: 'temp', name: 'Temperature sensor', tag: 'TEMP', kind: 'sensor', at: [-2.4, -4.6], size: [1.3, 1.3, 0.35],
    role: 'I2C target at address 0x48. It measures the air and keeps the result in register 0x00.' },
  { id: 'imu', icon: 'imu', name: 'Motion sensor (IMU)', tag: 'IMU', kind: 'sensor', at: [-2.6, 0.2], size: [1.3, 1.3, 0.35],
    role: 'Accelerometer and gyroscope. Talks SPI because it has a lot of data to send, fast.' },
  { id: 'gps', icon: 'gps', name: 'GPS module', tag: 'GPS', kind: 'sensor', at: [0, 3.2], size: [1.5, 1.5, 0.35],
    role: 'Sends position sentences as text over UART, once per second.' },
  { id: 'mcuA', icon: 'mcu', name: 'MCU A · sensor hub', tag: 'MCU A', kind: 'mcu', at: [5.2, 0], size: [2.1, 2.1, 0.45],
    role: 'Microcontroller that reads every sensor (I2C controller, SPI controller, UART receiver).' },
  { id: 'mcuB', icon: 'mcu', name: 'MCU B · radio', tag: 'MCU B', kind: 'mcu', at: [10.4, 0], size: [2.1, 2.1, 0.45],
    role: 'Microcontroller with radios. Gets sensor data from MCU A and sends it to the cloud.' },
  { id: 'phone', icon: 'phone', name: 'Phone', tag: 'PHONE', kind: 'phone', at: [15.6, -3.6], size: [0.9, 1.6, 0.18],
    role: 'Receives readings over BLE and forwards them through its own internet connection.' },
  { id: 'router', icon: 'router', name: 'Wi-Fi router', tag: 'ROUTER', kind: 'router', at: [15.6, 0], size: [1.9, 1.1, 0.5],
    role: 'Bridges Wi-Fi to the internet.' },
  { id: 'lora', icon: 'gateway', name: 'LoRa gateway', tag: 'LoRa GW', kind: 'gateway', at: [15.6, 3.6], size: [1.1, 1.1, 1.3],
    role: 'Listens for LoRa packets from kilometres away and forwards them to the cloud.' },
  { id: 'cloud', icon: 'cloud', name: 'Cloud', tag: 'CLOUD', kind: 'cloud', at: [22.6, 0], size: [2.6, 2.6, 0], lift: 2.2,
    role: 'An MQTT broker and a web server: where the readings end up.' },
];

// `from` is the side that starts the conversation (controller / sender).
// duplex: 'simplex' one way only, 'half' both ways but one at a time, 'full' both ways at once.
// wires: each physical wire (or radio channel) with the way it carries signal:
//   'fwd' from → to, 'back' to → from, 'both' either way (one at a time).
const w = (name, dir) => ({ name, dir });
const IOT_LINKS = [
  { id: 'i2c', from: 'mcuA', to: 'temp', protocol: 'i2c', duplex: 'half', live: true,
    wires: [w('SCL', 'fwd'), w('SDA', 'both')] },
  { id: 'spi', from: 'mcuA', to: 'imu', protocol: 'spi', duplex: 'full', live: true,
    wires: [w('SCK', 'fwd'), w('MOSI', 'fwd'), w('MISO', 'back'), w('CS', 'fwd')] },
  { id: 'uart-gps', from: 'gps', to: 'mcuA', protocol: 'uart', duplex: 'simplex', live: true, wires: [w('TX', 'fwd')] },
  { id: 'uart-ab', from: 'mcuA', to: 'mcuB', protocol: 'uart', duplex: 'full', live: true, wires: [w('TX', 'fwd'), w('RX', 'back')] },
  { id: 'ble', from: 'mcuB', to: 'phone', protocol: 'ble', duplex: 'half', live: true, wires: [w(null, 'both')] },
  { id: 'wifi', from: 'mcuB', to: 'router', protocol: 'wifi', duplex: 'half', live: true, wires: [w(null, 'both')] },
  { id: 'lora', from: 'mcuB', to: 'lora', protocol: 'lora', duplex: 'half', live: true, wires: [w(null, 'both')] },
  { id: 'net-phone', from: 'phone', to: 'cloud', protocol: 'net', duplex: 'full', live: true, quiet: true, wires: [w(null, 'fwd'), w(null, 'back')] },
  { id: 'net-router', from: 'router', to: 'cloud', protocol: 'net', duplex: 'full', live: true, wires: [w(null, 'fwd'), w(null, 'back')] },
  { id: 'net-lora', from: 'lora', to: 'cloud', protocol: 'net', duplex: 'full', live: true, quiet: true, wires: [w(null, 'fwd'), w(null, 'back')] },
];

export const DUPLEX = {
  simplex: 'One way only',
  half: 'Both ways, one at a time (half-duplex)',
  full: 'Both ways at once (full-duplex)',
};

// Which system to show: ?world=m31 | stiga | waste, otherwise the sensor-to-cloud overview.
const IOT_ZONES = {
  groups: [
    { name: 'Sensors', ids: ['temp', 'imu', 'gps'], pad: 62 },
    { name: 'Microcontrollers', ids: ['mcuA', 'mcuB'], pad: 66 },
    { name: 'Gateways', ids: ['phone', 'router', 'lora'], pad: 60 },
    { name: 'Cloud', ids: ['cloud'], pad: 96 },
  ],
  supers: [{ name: 'Local', of: ['Sensors', 'Microcontrollers', 'Gateways'] }, { name: 'Online', of: ['Cloud'] }],
};
const asked = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('world') : null;
export const WORLD_ID = asked && SYSTEMS[asked] ? asked : 'iot';
const SYSTEM = SYSTEMS[WORLD_ID];

export const PROTOCOLS = { ...BASE_PROTOCOLS, ...EXTRA_PROTOCOLS };
export const DEVICES = SYSTEM ? SYSTEM.devices : IOT_DEVICES;
export const LINKS = SYSTEM ? SYSTEM.links : IOT_LINKS;
export const ZONE_PLAN = SYSTEM ? SYSTEM.zones : IOT_ZONES;

export const HOME = Object.fromEntries(DEVICES.map((d) => [d.id, [...d.at]]));

export const device = (id) => DEVICES.find((d) => d.id === id);
