# grodash

A local-only web app for monitoring, and later controlling, a Growatt INFINITY 1000 portable power station over Bluetooth, from a MacBook and an Android phone.

## Hardware

**Power Station**:
The Growatt INFINITY 1000 unit being monitored and controlled.
_Avoid_: device, inverter, battery, unit

**BLE Module**:
The YICHU radio module inside the Power Station that carries all Bluetooth traffic to and from it.
_Avoid_: dongle, adapter, chip

## Protocol

**Frame**:
One complete, checksummed message exchanged with the Power Station: a **Request Frame** when sent to it, a **Response Frame** when received from it.
_Avoid_: packet, message

**Telemetry**:
Readings the Power Station streams by itself once subscribed, such as switch states, port power and battery state.
_Avoid_: data, status, stats

**Query**:
A Request Frame that asks the Power Station for information and changes nothing on it.
_Avoid_: read command, poll

**Device Info**:
The Power Station's model code, firmware and hardware versions, and serial number, returned only in reply to Queries.
_Avoid_: version info, system info, identity

**Write**:
A Request Frame that changes the Power Station's state or configuration, such as toggling an output or setting a timer.
_Avoid_: command, action, setting

**Request Allowlist**:
The reviewed set of Request Frames, Queries and Writes alike, that grodash is permitted to send; any Request Frame not on it is refused.
_Avoid_: Write Allowlist, whitelist, permitted commands

## Connecting

**Chooser**:
The browser's own device picker, in which the user selects the Power Station to grant grodash access to it.
_Avoid_: picker, scan dialog, pairing screen

**Auto-reconnect**:
Connecting to a previously granted Power Station when grodash opens, without showing the Chooser.
_Avoid_: persistence, remember device, auto-pair

## Outside world

**Vendor App**:
The manufacturer's MyEnergy Android app, which grodash replaces.
_Avoid_: official app, MyEnergy

**Vendor Cloud**:
The manufacturer's internet service that the Power Station reports to when its Wi-Fi is on.
_Avoid_: Growatt server, cloud
