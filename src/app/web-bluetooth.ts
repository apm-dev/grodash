import {
  chooseDevice,
  PowerStationLink,
  rememberedDevices,
  waitForAdvertisement,
} from '../ble/power-station-link';
import type { BluetoothAdapter } from './connection';

/** The real Bluetooth adapter: Web Bluetooth via the Power Station link module. */
export const webBluetooth: BluetoothAdapter<BluetoothDevice> = {
  async rememberedDevice() {
    return (await rememberedDevices())[0] ?? null;
  },
  choose: chooseDevice,
  waitForAdvertisement,
  connect: (device, events) => PowerStationLink.connect(device, events),
  async forget(device) {
    // forget() exists only with the remembered-devices backend; otherwise the grant ends with the session anyway.
    if (typeof device.forget === 'function') await device.forget();
  },
};
