# Embedded protocol visualizer

[![A sensor-to-cloud system with signals moving on every link](assets/preview.svg)](https://saahbrice.github.io/protocol-world/)

An interactive visualizer that shows how the devices of an embedded system talk to each other: which protocol each link uses, which way the data flows, and what actually travels on the wire or over the air.

- **On the wires:** I²C, SPI and UART, bit by bit, with the clock, the data lines and who is driving them.
- **Over the air and to the cloud:** BLE, Wi-Fi, LoRa, MQTT and HTTP, as packets you can open field by field and byte by byte.
- **Click any link or device** to inspect it, see a logic-analyzer view, or trigger common faults (missing ACK, wrong baud rate, lost packet...). Devices can be dragged and grouped into zones.

**[Open it in your browser →](https://saahbrice.github.io/protocol-world/)**

## Run it locally

Plain HTML, CSS and JavaScript: nothing to install besides [Node.js](https://nodejs.org).

```
git clone https://github.com/SaahBrice/protocol-world.git
cd protocol-world
npm start      # then open http://localhost:5173
npm test       # checks every protocol frame against the specification
```

Keys: **Space** play / pause · **→** next bit · **+ / −** zoom · **0** fit · **Esc** close.

---

Made by [Saah Brice](https://saahbrice.github.io).
