// Real systems drawn with the same pieces: a bicycle power meter (M31), a robotic lawn mower
// (STIGA) and a solar smart waste bin. Each has its devices, links and default zones.
// Load one with ?world=m31 | stiga | waste.

const w = (name, dir) => ({ name, dir });
const dev = (id, icon, tag, name, at, role, extra = {}) => ({ id, icon, tag, name, at, role, kind: icon, size: [1, 1, 0.3], ...extra });

export const EXTRA_PROTOCOLS = {
  analog: { name: 'Analog', color: '#2F9E44', kind: 'wired', about: 'A continuous voltage, not bits: here the tiny output of a strain-gauge bridge.' },
  power: { name: 'Power', color: '#E03131', kind: 'wired', about: 'Supply rails: no data, just energy.' },
  antplus: { name: 'ANT+', color: '#E8590C', kind: 'radio', about: 'Low-power 2.4 GHz radio used by sports sensors and bike computers.' },
  gsm: { name: '2G', color: '#7048E8', kind: 'radio', about: 'Cellular data (GPRS) through a SIM card, for coverage far from Wi-Fi.' },
  storage: { name: 'Logging', color: '#868E96', kind: 'wired', about: 'Logs written to local storage.' },
  pulse: { name: 'TRIG / ECHO', color: '#0B7285', kind: 'wired', about: 'Two plain digital lines: a start pulse out, a timed echo pulse back.' },
};

export const SYSTEMS = {
  m31: {
    title: 'Bicycle power meter',
    devices: [
      dev('gauge', 'straingauge', 'GAUGES', 'Strain-gauge bridge', [-2.5, -3.2], 'Strain gauges bonded to the spindle: they stretch with the torque the rider puts through the cranks.'),
      dev('adc', 'adc', 'ADC', 'ADC', [3, -3.2], 'Turns the tiny bridge voltage into numbers and hands them to the MCU over SPI.'),
      dev('imu', 'imu', 'IMU', 'IMU', [-2.5, 2.6], 'Measures the crank motion, for cadence and angle. Read over SPI.'),
      dev('nrf', 'mcu', 'nRF54L15', 'Nordic nRF54L15', [4.6, 1], 'The power meter firmware (C/C++, Zephyr RTOS): reads torque and motion, computes power, and sends it over ANT+ and BLE.'),
      dev('battery', 'battery', 'BATTERY', 'Battery', [4.6, 5.4], 'A small battery powering the whole spindle electronics.'),
      dev('head', 'headunit', 'BIKE COMPUTER', 'Bike computer', [11, -2.4], 'The computer on the handlebar: shows power and cadence received over ANT+.'),
      dev('phone', 'phone', 'PHONE', 'Smartphone', [11, 3.4], 'Receives power over BLE (Cycling Power Service).'),
    ],
    links: [
      { id: 'm31-analog', from: 'gauge', to: 'adc', protocol: 'analog', duplex: 'simplex', live: true, wires: [w('SIG+', 'fwd'), w('SIG-', 'fwd')] },
      { id: 'm31-adc', from: 'nrf', to: 'adc', protocol: 'spi', duplex: 'full', live: true, wires: [w('SCK', 'fwd'), w('MOSI', 'fwd'), w('MISO', 'back'), w('CS', 'fwd')] },
      { id: 'm31-imu', from: 'nrf', to: 'imu', protocol: 'spi', duplex: 'full', live: true, wires: [w('SCK', 'fwd'), w('MOSI', 'fwd'), w('MISO', 'back'), w('CS', 'fwd')] },
      { id: 'm31-power', from: 'battery', to: 'nrf', protocol: 'power', duplex: 'simplex', wires: [w('VBAT', 'fwd'), w('GND', 'none')] },
      { id: 'm31-ant', from: 'nrf', to: 'head', protocol: 'antplus', duplex: 'simplex', live: true, wires: [w(null, 'fwd')] },
      { id: 'm31-ble', from: 'nrf', to: 'phone', protocol: 'ble', duplex: 'half', live: true, wires: [w(null, 'both')] },
    ],
    zones: { groups: [{ name: 'Spindle', ids: ['gauge', 'adc', 'imu', 'nrf', 'battery'], pad: 64 }, { name: 'Displays', ids: ['head', 'phone'], pad: 58 }], supers: [] },
  },

  stiga: {
    title: 'Robotic lawn mower',
    devices: [
      dev('power', 'powerboard', 'POWER BOARD', 'Power board', [-1.5, 0], 'Motor drivers and power stage, commanded by the STM32 over a custom UART link.'),
      dev('stm', 'mcu', 'STM32', 'STM32', [4, 0], 'Main controller on FreeRTOS: path planning, navigation, obstacle avoidance, and the power board.'),
      dev('esp', 'mcu', 'ESP32', 'ESP32', [9.5, 0], 'Wireless and logging: Wi-Fi, BLE, the GPS and the 2G modem. Talks to the STM32 over a custom UART link.'),
      dev('gps', 'gps', 'GPS', 'GPS receiver', [7.5, -4.8], 'Position of the robot, sent as NMEA sentences over UART.'),
      dev('modem', 'modem', '2G MODEM', '2G modem', [12, -4.8], 'SIM-based cellular link for tracking, driven with AT commands over UART.'),
      dev('tower', 'tower', 'CELL TOWER', 'Cell tower', [18, -4.8], '2G network.'),
      dev('sd', 'sdcard', 'LOGS', 'Log storage', [9.5, 4.8], 'Logs kept on the robot for debugging.'),
      dev('phone', 'phone', 'PHONE APP', 'Phone app', [16.5, 1.2], 'The owner\'s app, over BLE.'),
      dev('router', 'router', 'ROUTER', 'Home Wi-Fi', [16.5, 5], 'Home Wi-Fi, to the cloud.'),
      dev('cloud', 'cloud', 'CLOUD', 'Cloud', [24, 0], 'Robot status and tracking.', { lift: 2.2 }),
    ],
    links: [
      { id: 'st-power', from: 'stm', to: 'power', protocol: 'uart', duplex: 'full', live: true, wires: [w('TX', 'fwd'), w('RX', 'back')] },
      { id: 'st-link', from: 'stm', to: 'esp', protocol: 'uart', duplex: 'full', live: true, wires: [w('TX', 'fwd'), w('RX', 'back')] },
      { id: 'st-gps', from: 'gps', to: 'esp', protocol: 'uart', duplex: 'simplex', live: true, wires: [w('TX', 'fwd')] },
      { id: 'st-modem', from: 'esp', to: 'modem', protocol: 'uart', duplex: 'full', live: true, wires: [w('TX', 'fwd'), w('RX', 'back')] },
      { id: 'st-gsm', from: 'modem', to: 'tower', protocol: 'gsm', duplex: 'half', wires: [w(null, 'both')] },
      { id: 'st-gsm-net', from: 'tower', to: 'cloud', protocol: 'net', duplex: 'full', quiet: true, wires: [w(null, 'fwd'), w(null, 'back')] },
      { id: 'st-ble', from: 'esp', to: 'phone', protocol: 'ble', duplex: 'half', wires: [w(null, 'both')] },
      { id: 'st-wifi', from: 'esp', to: 'router', protocol: 'wifi', duplex: 'half', live: true, wires: [w(null, 'both')] },
      { id: 'st-net', from: 'router', to: 'cloud', protocol: 'net', duplex: 'full', live: true, wires: [w(null, 'fwd'), w(null, 'back')] },
      { id: 'st-log', from: 'esp', to: 'sd', protocol: 'storage', duplex: 'simplex', wires: [w(null, 'fwd')] },
    ],
    zones: { groups: [{ name: 'Robot', ids: ['power', 'stm', 'esp', 'gps', 'modem', 'sd'], pad: 62 }, { name: 'Connectivity', ids: ['phone', 'router', 'tower'], pad: 58 }, { name: 'Cloud', ids: ['cloud'], pad: 96 }], supers: [] },
  },

  waste: {
    title: 'Solar smart waste bin',
    devices: [
      dev('sonar', 'ultrasonic', 'ULTRASONIC', 'Ultrasonic sensor', [-1.5, 0], 'Mounted under the lid: measures the distance down to the waste.'),
      dev('esp', 'mcu', 'ESP32', 'ESP32', [4.5, 0], 'Triggers the sensor, turns the echo time into a fill level, and sends it over Wi-Fi.'),
      dev('solar', 'solar', 'SOLAR PANEL', 'Solar panel', [-1.5, 4.8], 'Charges the battery during the day.'),
      dev('battery', 'battery', 'BATTERY', 'Battery', [4.5, 4.8], 'Keeps the bin running at night.'),
      dev('router', 'router', 'ROUTER', 'Wi-Fi access point', [10, 0], 'Wi-Fi, to the server.'),
      dev('cloud', 'cloud', 'SERVER', 'Server', [16, 0], 'Collects the fill levels of every bin.', { lift: 2.2 }),
    ],
    links: [
      { id: 'ws-sonar', from: 'esp', to: 'sonar', protocol: 'pulse', duplex: 'full', live: true, wires: [w('TRIG', 'fwd'), w('ECHO', 'back')] },
      { id: 'ws-solar', from: 'solar', to: 'battery', protocol: 'power', duplex: 'simplex', wires: [w('V+', 'fwd'), w('GND', 'none')] },
      { id: 'ws-battery', from: 'battery', to: 'esp', protocol: 'power', duplex: 'simplex', wires: [w('VBAT', 'fwd'), w('GND', 'none')] },
      { id: 'ws-wifi', from: 'esp', to: 'router', protocol: 'wifi', duplex: 'half', live: true, wires: [w(null, 'both')] },
      { id: 'ws-net', from: 'router', to: 'cloud', protocol: 'net', duplex: 'full', live: true, wires: [w(null, 'fwd'), w(null, 'back')] },
    ],
    zones: { groups: [{ name: 'Smart bin', ids: ['sonar', 'esp', 'solar', 'battery'], pad: 62 }, { name: 'Network', ids: ['router'], pad: 60 }, { name: 'Server', ids: ['cloud'], pad: 96 }], supers: [] },
  },
};
