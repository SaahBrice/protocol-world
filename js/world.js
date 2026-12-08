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
  { id: 'temp', icon: 'temp', name: 'Temperature sensor', tag: 'TEMP', kind: 'sensor', at: [0.6, -7], size: [1.3, 1.3, 0.35],
    role: 'I2C target at address 0x48, on the shared SCL/SDA bus. It measures the air and keeps the result in register 0x00.' },
  { id: 'j1', icon: 'node', name: 'I2C bus junction', tag: 'BUS', kind: 'junction', at: [4.4, -3.8], size: [0.3, 0.3, 0],
    role: 'A point on the shared I2C bus where a sensor taps onto SCL and SDA. Every device sees every bit; only the one whose address is called answers.' },
  { id: 'j2', icon: 'node', name: 'I2C bus junction', tag: 'BUS', kind: 'junction', at: [0.6, -3.8], size: [0.3, 0.3, 0],
    role: 'A point on the shared I2C bus where a sensor taps onto SCL and SDA. Every device sees every bit; only the one whose address is called answers.' },
  { id: 'hum', icon: 'humidity', name: 'Humidity sensor', tag: 'HUMIDITY', kind: 'sensor', at: [4.4, -7], size: [1.3, 1.3, 0.35],
    role: 'I2C target at address 0x40, on the same two wires as the temperature sensor. Relative humidity is in register 0x01.' },
  { id: 'light', icon: 'light', name: 'Light sensor', tag: 'LIGHT', kind: 'sensor', at: [-3.6, -3.8], size: [1.3, 1.3, 0.35],
    role: 'I2C target at address 0x44, at the end of the same bus. The light level, in lux, is in register 0x00.' },
  { id: 'baro', icon: 'pressure', name: 'Pressure sensor', tag: 'PRESSURE', kind: 'sensor', at: [-3.4, 6], size: [1.3, 1.3, 0.35],
    role: 'Barometer at the end of the SPI bus. It shares SCK, MOSI and MISO with the IMU and the display, and has its own CS line from MCU A.' },
  { id: 's1', icon: 'node', name: 'SPI bus junction', tag: 'BUS', kind: 'junction', at: [5.2, 6], size: [0.3, 0.3, 0],
    role: 'A point on the shared SPI bus (SCK, MOSI, MISO) where a device taps on. Each device is picked by its own CS line, not by an address.' },
  { id: 's2', icon: 'node', name: 'SPI bus junction', tag: 'BUS', kind: 'junction', at: [1.0, 6], size: [0.3, 0.3, 0],
    role: 'A point on the shared SPI bus (SCK, MOSI, MISO) where a device taps on. Each device is picked by its own CS line, not by an address.' },
  { id: 'lcd', icon: 'display', name: 'Colour display (TFT, 320×240)', tag: 'DISPLAY', kind: 'display', at: [10.6, 6], size: [5.6, 4.2, 0.35],
    role: 'A 320×240 colour pixel display (TFT) on the SPI bus, enough for images and graphs. It takes SCK and MOSI from the bus but only listens, so it has no MISO. Its own CS selects it, and a D/C line tells it whether a byte is a command or pixel data.' },
  { id: 'imu', icon: 'imu', name: 'Motion sensor (IMU)', tag: 'IMU', kind: 'sensor', at: [1.0, 2.0], size: [1.3, 1.3, 0.35],
    role: 'Accelerometer and gyroscope on the shared SPI bus, picked by its own CS line. Talks SPI because it has a lot of data to send, fast.' },
  { id: 'gps', icon: 'gps', name: 'GPS module', tag: 'GPS', kind: 'sensor', at: [-3.2, 0.6], size: [1.5, 1.5, 0.35],
    role: 'Sends position sentences as text over UART, once per second.' },
  { id: 'mcuA', icon: 'mcu', name: 'MCU A · sensor hub', tag: 'MCU A', kind: 'mcu', at: [5.2, 0], size: [2.1, 2.1, 0.45],
    role: 'Microcontroller that reads every sensor and drives the display: I2C controller for three sensors, SPI controller for two sensors and the display, UART receiver for the GPS.' },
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
  // one I2C bus: a single SCL/SDA pair leaves MCU A; the sensors tap onto it at junctions
  { id: 'i2c', from: 'mcuA', to: 'j1', protocol: 'i2c', duplex: 'half', live: true, bus: 'i2c', names: false,
    wires: [w('SCL', 'fwd'), w('SDA', 'both')] },
  { id: 'i2c-bus', from: 'j1', to: 'j2', protocol: 'i2c', duplex: 'half', live: true, bus: 'i2c', names: false, quiet: true,
    wires: [w('SCL', 'fwd'), w('SDA', 'both')] },
  { id: 'i2c-temp', from: 'j2', to: 'temp', protocol: 'i2c', duplex: 'half', live: true, bus: 'i2c', quiet: true,
    wires: [w('SCL', 'fwd'), w('SDA', 'both')] },
  { id: 'i2c-hum', from: 'j1', to: 'hum', protocol: 'i2c', duplex: 'half', live: true, bus: 'i2c', quiet: true,
    wires: [w('SCL', 'fwd'), w('SDA', 'both')] },
  { id: 'i2c-light', from: 'j2', to: 'light', protocol: 'i2c', duplex: 'half', live: true, bus: 'i2c', quiet: true,
    wires: [w('SCL', 'fwd'), w('SDA', 'both')] },
  // one SPI bus: SCK, MOSI and MISO are shared; each device has its own CS line from MCU A
  { id: 'spi', from: 'mcuA', to: 's1', protocol: 'spi', duplex: 'full', live: true, bus: 'spi', names: false,
    wires: [w('SCK', 'fwd'), w('MOSI', 'fwd'), w('MISO', 'back')] },
  { id: 'spi-bus', from: 's1', to: 's2', protocol: 'spi', duplex: 'full', live: true, bus: 'spi', names: false, quiet: true,
    wires: [w('SCK', 'fwd'), w('MOSI', 'fwd'), w('MISO', 'back')] },
  { id: 'spi-imu', from: 's2', to: 'imu', protocol: 'spi', duplex: 'full', live: true, bus: 'spi', quiet: true,
    wires: [w('SCK', 'fwd'), w('MOSI', 'fwd'), w('MISO', 'back')] },
  { id: 'spi-baro', from: 's2', to: 'baro', protocol: 'spi', duplex: 'full', live: true, bus: 'spi', quiet: true,
    wires: [w('SCK', 'fwd'), w('MOSI', 'fwd'), w('MISO', 'back')] },
  { id: 'spi-lcd', from: 's1', to: 'lcd', protocol: 'spi', duplex: 'simplex', live: true, bus: 'spi', quiet: true,
    wires: [w('SCK', 'fwd'), w('MOSI', 'fwd')] },
  { id: 'cs-imu', from: 'mcuA', to: 'imu', protocol: 'spi', duplex: 'simplex', live: true, bus: 'spi', quiet: true, wires: [w('CS', 'fwd')] },
  { id: 'cs-baro', from: 'mcuA', to: 'baro', protocol: 'spi', duplex: 'simplex', live: true, bus: 'spi', quiet: true, wires: [w('CS', 'fwd')] },
  { id: 'ctl-lcd', from: 'mcuA', to: 'lcd', protocol: 'spi', duplex: 'simplex', live: true, bus: 'spi', quiet: true, wires: [w('D/C', 'fwd'), w('CS', 'fwd')] },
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
    { name: 'Sensors', ids: ['temp', 'hum', 'light', 'j1', 'j2', 'imu', 'baro', 's2', 'gps'], pad: 62 },
    { name: 'Display', ids: ['lcd'], pad: 58 },
    { name: 'Microcontrollers', ids: ['mcuA', 'mcuB'], pad: 66 },
    { name: 'Gateways', ids: ['phone', 'router', 'lora'], pad: 60 },
    { name: 'Cloud', ids: ['cloud'], pad: 96 },
  ],
  supers: [{ name: 'Local', of: ['Sensors', 'Display', 'Microcontrollers', 'Gateways'] }, { name: 'Online', of: ['Cloud'] }],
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
