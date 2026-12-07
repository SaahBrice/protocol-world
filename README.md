# Protocol World

[![Protocol World: sensors, microcontrollers, gateways and the cloud, with signals moving on every link](assets/preview.svg)](https://saahbrice.github.io/protocol-world/)

**[Open the live app →](https://saahbrice.github.io/protocol-world/)** · built by [Saah Brice](https://saahbrice.github.io)

An isometric world where you watch embedded devices talk: sensors → MCU → MCU → gateway → cloud.
Signals travel on the wires bit by bit, from whoever is sending. Arrows show direction: → one way,
↔ both ways one at a time (half-duplex), ⇄ both ways at once (full-duplex). Drag devices around;
click a wire or a device to open the inspector (Bits, Waveform, Packet, Errors).

**Live now:** I2C. MCU A reads the temperature from a sensor at `0x48`: START, address, R/W, ACK,
register, repeated START, two data bytes, NACK, STOP. The Errors tab shows an unplugged sensor and a
wrong address (both NACK).

**SPI** is live too: MCU A reads the IMU's vertical acceleration (register 0x3F) in mode 0 and
gets 0x40 0x00 = 1.000 g. Errors: IMU unplugged (0xFF), wrong clock mode (every bit shifted).

**UART** is live on both links (8N1, 9600 baud): the GPS streams `$GPGLL` to MCU A, and MCU A
sends `25.4` to MCU B while B answers `OK` at the same time (full-duplex). Errors: wrong baud
(garbage), TX wired to TX (nothing arrives).

**Radio** is live as packets flying along the links, with every field and byte in the inspector:
BLE (advertise, connect, notify 25.40 °C), Wi-Fi (an 802.11 frame carrying IPv4 > TCP > MQTT
PUBLISH home/temp = 25.4, then the ACK), LoRa (a LoRaWAN uplink). Errors: out of range, weak
signal with a retry, too far from the gateway. Checksums the radio computes are shown as ··.

**The cloud hop** is live too: the router logs in to an MQTT broker and publishes home/temp with
QoS 1 (CONNECT, CONNACK, PUBLISH, PUBACK); the phone POSTs JSON to a web API (201 Created); the
LoRa gateway forwards the uplink over UDP (PUSH_DATA, PUSH_ACK). Errors: wrong MQTT password,
missing HTTP token (401), gateway offline. Text fields are also shown as readable text.

Every link in the world is now animated.

**Zones** group the canvas: Sensors, Microcontrollers, Gateways and Cloud, inside the super zones
Local and Online. Draw your own with the zone tool (drag a rectangle, then name it). Drag a zone by its
border or name to move it with everything inside; click it to rename it, or to delete just the
zone or all of it (inner zones, devices and their links). Every delete can be undone; reset
restores all.

## Run it

```
npm start        # http://localhost:5173  (no install: plain HTML, CSS and JavaScript)
npm test         # checks the protocol timelines with an independent wire decoder
```

Controls: **Space** play/pause, **→** next bit, **Esc** close the inspector, mouse wheel or **+ / −** zoom, drag empty canvas to pan, **0** fit.

## How it is built

- `js/protocols/` - each protocol turns a message into a timeline of wire levels (pure, tested);
  `index.js` describes each live link the same way for playback, waves and the inspector.
- `js/world.js` - the devices and links.
- `js/scene.js` - the isometric SVG picture and the travelling waves.
- `js/inspector.js` - the floating inspector window and its tabs.
- `js/sim.js`, `js/main.js` - playback. It only animates while playing, so it stays light.
