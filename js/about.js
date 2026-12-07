// Short explanations behind the "?" button of each protocol: what it is, how to read it on
// the wires, how to diagnose it, and when / why to use it. Keep every line brief.

export const ABOUT = {
  i2c: {
    what: ['2 wires: SCL (clock) and SDA (data), shared by many devices.', 'Open-drain with pull-up resistors; half-duplex; 100 kHz to 1 MHz.', 'Each target has a 7-bit address; the controller starts every exchange.'],
    read: ['START: SDA falls while SCL is high.', 'Address + R/W, then one ACK (SDA low) after every byte.', 'SDA only changes while SCL is low; STOP: SDA rises while SCL is high.'],
    diagnose: ['NACK after the address: wrong address, or the device is missing or unpowered.', 'A line stuck low: a device is holding the bus (toggle SCL 9 times).', 'Rounded, slow edges: pull-ups too weak or the bus too long.'],
    use: ['Many slow sensors on just two pins: temperature, EEPROM, RTC, small displays.', 'Short distances, on one board.'],
  },
  spi: {
    what: ['4 wires: SCK (clock), MOSI, MISO, and one CS per device.', 'Full-duplex: a bit goes each way on every clock; tens of MHz.', 'No addresses: pulling CS low picks the device.'],
    read: ['CS low starts the frame, CS high ends it.', 'One bit per clock on MOSI and MISO, most significant bit first.', 'The mode (CPOL, CPHA) says which clock edge samples the data.'],
    diagnose: ['Only 0xFF or 0x00: the device is not driving MISO (CS, power, wiring).', 'Values shifted by one bit: wrong SPI mode.', 'Errors at high speed only: clock too fast or wires too long.'],
    use: ['Fast data: IMUs, displays, flash memory, SD cards, ADCs.', 'When speed matters more than pin count.'],
  },
  uart: {
    what: ['2 wires crossed: TX of one side to RX of the other, plus ground.', 'No clock: both sides agree on the speed (baud), e.g. 9600 or 115200.', 'Point-to-point, full-duplex; the line idles high.'],
    read: ['Start bit (low), 8 data bits least significant first, optional parity, stop bit (high).', 'Bit length = 1 / baud.'],
    diagnose: ['Garbage characters: baud rates do not match.', 'Nothing at all: TX and RX not crossed, or no common ground.', 'Framing errors: noise, or wrong parity / stop bit settings.'],
    use: ['GPS modules, modems, debug consoles, MCU to MCU.', 'Simple links between exactly two devices.'],
  },
  wifi: {
    what: ['IEEE 802.11 radio to an access point (router), 2.4 or 5 GHz.', 'Carries normal IP traffic: TCP and UDP.'],
    read: ['Radio frames between the device and the router; inside them, IP packets.', 'Capture with Wireshark (monitor mode) or log on the router.'],
    diagnose: ['Weak signal (RSSI), wrong password or channel.', 'Connected but no IP address: DHCP failed.', 'High power use: Wi-Fi is hungry for batteries.'],
    use: ['Devices with mains power or a big battery that need the internet and speed.'],
  },
  ble: {
    what: ['Bluetooth Low Energy: 2.4 GHz, about 10 to 50 m, very low power.', 'Data lives in GATT services and characteristics.'],
    read: ['Advertising packets announce the device.', 'After connecting, the phone reads, writes or gets notified of characteristics.'],
    diagnose: ['Not seen: not advertising, or out of range.', 'Connects then drops: pairing or bonding problems.', 'Use a phone app (nRF Connect) or a BLE sniffer.'],
    use: ['Battery sensors and wearables talking to a phone.', 'Setting up a device from an app.'],
  },
  lora: {
    what: ['Long-range radio (kilometres), very low power, very low data rate.', 'Sub-GHz chirp modulation; LoRaWAN adds gateways and a network server.'],
    read: ['Uplink packets: device address, frame counter, encrypted payload.', 'The gateway forwards them over the internet to the network server.'],
    diagnose: ['Low RSSI or SNR: too far, or a bad antenna.', 'Wrong spreading factor or frequency plan.', 'Rejected packets: frame counter or key mismatch; duty-cycle limits.'],
    use: ['Remote battery sensors sending small readings rarely: farms, meters, cities.'],
  },
  net: {
    what: ['Internet protocols on top of TCP/IP.', 'MQTT: publish / subscribe through a broker, by topic.', 'HTTP: request and response to a web server.'],
    read: ['MQTT: CONNECT, PUBLISH (topic, payload), acknowledgements by QoS level.', 'HTTP: method, URL, headers, body, then a status code.'],
    diagnose: ['Timeouts or connection refused: network, port or firewall.', 'TLS errors: certificate or clock problems.', 'MQTT: wrong topic or credentials; HTTP: 4xx (request) or 5xx (server) codes.'],
    use: ['MQTT: many devices sending small updates all the time.', 'HTTP: occasional requests and web APIs.'],
  },
};

export const SECTIONS = [
  ['what', 'What'],
  ['read', 'Read'],
  ['diagnose', 'Diagnose'],
  ['use', 'Use'],
];
