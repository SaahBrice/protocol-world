// The story behind the "?" button of each protocol: what it is, how to read it on the wires,
// how to diagnose it, and when / why you would pick it. Plain paragraphs, explained the way
// you would explain it to a friend at the bench.

export const ABOUT = {
  i2c: {
    what: `I2C lets one microcontroller talk to many small chips using only two wires. One wire, SCL, carries the clock, and the other, SDA, carries the data. Every chip on the bus has its own address, so the microcontroller calls out the address of the chip it wants and only that chip answers. Nobody ever pushes a wire high: each side can only pull it low, and two pull-up resistors bring it back up. That is why two devices can share the same wire without fighting.`,
    read: `Look for the moment SDA drops while SCL is still high: that is the START, and it means a conversation is beginning. After that, read one bit each time SCL goes high. The first seven bits are the address, the eighth says whether the microcontroller wants to write (0) or read (1), and the ninth is the answer: if the chip pulls SDA low, it heard you. The conversation ends when SDA rises while SCL is high, which is the STOP.`,
    diagnose: `If the ninth bit after the address stays high, nobody answered. Usually the address is wrong, or the chip has no power or is not wired. If one of the lines sits low and never comes back up, some chip is still holding the bus; sending a few clock pulses on SCL usually frees it. If the edges on the scope look rounded instead of square, the pull-up resistors are too weak or the wires are too long for the speed.`,
    use: `Pick I2C when you have several slow sensors and very few pins to spare: temperature sensors, memory chips, clocks and small screens all speak it. It is made for short distances on the same board, not for long cables, and it is not fast, but two wires for a dozen chips is hard to beat.`,
  },
  spi: {
    what: `SPI is the fast lane between a microcontroller and a chip. It uses four wires: a clock (SCK), one data line from the microcontroller to the chip (MOSI), one data line back (MISO), and a chip-select line (CS) for each chip. There are no addresses: the microcontroller simply pulls the CS of the chip it wants low, and only that chip listens. Because data goes out and comes back on separate wires at the same time, SPI is full-duplex and can run at tens of megahertz.`,
    read: `Start where CS goes low; everything until CS goes high again is one transfer. Then, on every clock tick, read one bit from MOSI and one bit from MISO, most significant bit first. Eight ticks make a byte in each direction. Which edge of the clock you read on depends on the SPI mode, so check the chip's datasheet: in mode 0, the most common one, you read when SCK goes up.`,
    diagnose: `If every byte you read is 0xFF or 0x00, the chip is not answering at all: check that its CS really goes low, that it has power, and that MISO is connected. If the values look almost right but shifted by one bit, the two sides are using different SPI modes. If things work slowly but break at full speed, the clock is too fast for your wires, so shorten them or slow down.`,
    use: `Use SPI when speed matters: motion sensors streaming lots of samples, displays, flash memory, SD cards and fast converters. It costs more pins than I2C, one extra CS per chip, but it is simple, fast and very reliable on a board.`,
  },
  uart: {
    what: `UART is the oldest and simplest way for two devices to talk. Each side has a TX pin to send and an RX pin to receive, and you cross them: my TX goes to your RX, and your TX to my RX. There is no clock wire, so both sides must agree on the speed in advance, called the baud rate, for example 9600 or 115200 bits per second. When nothing is being sent, the line just stays high.`,
    read: `Wait for the line to drop: that first low bit is the start bit, and it tells the receiver a character is coming. Then read eight data bits at fixed intervals, starting with the least significant one. Sometimes there is a parity bit for checking, and at the end the line goes high again for the stop bit. Each bit lasts exactly one divided by the baud rate, so at 9600 baud a bit is about 104 microseconds.`,
    diagnose: `If you receive strange characters, the two sides are almost always set to different baud rates. If you receive nothing at all, check that TX and RX are crossed and that both devices share a ground wire. Occasional broken characters usually mean noise on a long cable, or a mismatch in the parity or stop bit settings.`,
    use: `UART is perfect for a simple link between exactly two devices: GPS modules, cellular modems, debug consoles and two microcontrollers chatting. It needs no setup beyond agreeing on the speed, which is why almost every chip has one.`,
  },
  wifi: {
    what: `Wi-Fi connects your device to a router by radio, on the 2.4 or 5 GHz band, and through the router to the whole internet. Once connected, the device gets an IP address and can use the same protocols as a computer: TCP, UDP, HTTP, MQTT and everything else.`,
    read: `On the air, Wi-Fi is a stream of radio frames between the device and the router. Inside those frames are ordinary internet packets. To look at them you use a tool like Wireshark, either on a computer in monitor mode or by capturing on the router itself.`,
    diagnose: `If the device cannot connect, check the signal strength, the password and the band, because many small chips only support 2.4 GHz. If it connects but gets no IP address, the router's DHCP is the problem. If the battery drains fast, that is normal: Wi-Fi is the most power-hungry option here.`,
    use: `Choose Wi-Fi when the device has mains power or a big battery and needs real internet access with good speed, such as a camera, a smart plug or a home hub.`,
  },
  ble: {
    what: `Bluetooth Low Energy is a short-range radio, about ten to fifty metres, built to use as little power as possible. A device exposes its data as small named values, called characteristics, grouped into services, and a phone connects to read them, change them or be notified when they change.`,
    read: `Before any connection, the device sends short advertising packets that say who it is. Once the phone connects, everything is about characteristics: the phone reads a value, writes a new one, or subscribes so that the device pushes updates by itself, which is how a heart-rate belt sends a beat every second.`,
    diagnose: `If the phone cannot see the device, it is either not advertising or out of range. If it connects and then drops, pairing or bonding is usually the issue. A free app like nRF Connect lets you see the advertising packets and browse every characteristic, which solves most problems quickly.`,
    use: `Use BLE for battery-powered gadgets that talk to a phone: fitness bands, small sensors, smart locks, and for setting up a device from an app. It is not meant for long range or large amounts of data.`,
  },
  lora: {
    what: `LoRa is a radio made to reach very far, often several kilometres, while using so little power that a sensor can run for years on one battery. The price is speed: only a few small messages, a few bytes each, now and then. LoRaWAN is the network on top: gateways listen for these messages and pass them over the internet to a server.`,
    read: `Each message, called an uplink, carries the device's address, a counter that goes up with every message, and the data itself, encrypted. The gateway does not open the data; it simply forwards the whole packet, along with how strong the signal was, to the network server, which checks and decrypts it.`,
    diagnose: `Weak signal numbers (low RSSI or SNR) mean the device is too far away or the antenna is poor. If messages never arrive, the frequency plan or spreading factor may not match the gateway. If the server rejects them, the keys or the message counter are out of sync. Remember that each region limits how often you may transmit.`,
    use: `Pick LoRa for sensors spread over big areas with no Wi-Fi around, such as farms, water meters, parking spots or rivers, where you only need to send a small reading every few minutes or hours.`,
  },
  net: {
    what: `MQTT and HTTP are the languages devices use once they are on the internet. With MQTT, devices publish small messages to named topics on a central server called a broker, and anyone subscribed to a topic receives them. HTTP is the language of the web: a device asks a server for something, or sends it something, and waits for a reply.`,
    read: `An MQTT session starts with a CONNECT, then each message is a PUBLISH with a topic, such as home/kitchen/temperature, and a small payload. Depending on the quality-of-service level, the broker confirms it received it. An HTTP exchange is a request, made of a method like GET or POST, an address, some headers and maybe a body, followed by a response with a status code such as 200 for success.`,
    diagnose: `Timeouts or refused connections point to the network, the port or a firewall. Security errors usually mean a certificate problem or a device whose clock is wrong. With MQTT, check the topic name and the login; with HTTP, codes starting with 4 mean your request is wrong, and codes starting with 5 mean the server failed.`,
    use: `MQTT shines when many devices send small updates all the time, because it keeps one light connection open. HTTP is the better fit for occasional requests and for talking to existing web services.`,
  },
};

export const SECTIONS = [
  ['what', 'What'],
  ['read', 'Read'],
  ['diagnose', 'Diagnose'],
  ['use', 'Use'],
];
