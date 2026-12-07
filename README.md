# Protocol World

An isometric world where you watch embedded devices talk: sensors → MCU → MCU → gateway → cloud.
Signals travel on the wires bit by bit; click any wire or device to look inside (bits, logic levels,
packet fields, errors).

**Live now:** I2C. MCU A reads the temperature from a sensor at `0x48`: START, address, R/W, ACK,
register, repeated START, two data bytes, NACK, STOP. Try "Unplug the sensor" to see a NACK.

**Coming next:** SPI, UART, Wi-Fi + MQTT, HTTP, BLE, LoRa.

## Run it

```
npm start        # http://localhost:5173  (no install: plain HTML, CSS and JavaScript)
npm test         # checks the protocol timelines with an independent wire decoder
```

Controls: **Space** play/pause, **→** next bit, **Esc** close the panel.

## How it is built

- `js/protocols/` - each protocol turns a message into a timeline of wire levels (pure, tested).
- `js/world.js` - the devices and links.
- `js/scene.js` - the isometric SVG picture and the travelling waves.
- `js/panel.js` - the inspector: bits, logic analyzer, packet fields.
- `js/sim.js`, `js/main.js` - playback. It only animates while playing, so it stays light.
