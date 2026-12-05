// What a device page may ask VS Code for. The Permissions-Policy header refuses what `allow` does not name: Chromium
// enforces it, though VS Code may still show its camera or microphone question first, whose answer then changes nothing.
// What `allow` names, VS Code's integrated browser still asks the user about, or lets them choose

/** The device APIs VS Code's integrated browser grants, by their Permissions-Policy names. */
export const DeviceFeature = {
  CAMERA: "camera",
  MICROPHONE: "microphone",
  GEOLOCATION: "geolocation",
  CLIPBOARD_READ: "clipboard-read",
  USB: "usb",
  SERIAL: "serial",
  HID: "hid",
  BLUETOOTH: "bluetooth"
} as const;

/** One of `DeviceFeature`'s values. */
export type DeviceFeature = (typeof DeviceFeature)[keyof typeof DeviceFeature];

/** Features nothing here offers, refused whatever `allow` says. */
const REFUSED = [
  "display-capture",
  "midi",
  "accelerometer",
  "gyroscope",
  "magnetometer",
  "ambient-light-sensor",
  "idle-detection",
  "window-management",
  "local-fonts"
] as const;

/** The `Permissions-Policy` header that leaves a page `allow` and nothing else. */
export function permissionsPolicy(allow: readonly DeviceFeature[]) {
  const allowed = new Set(allow);
  return [
    ...Object.values(DeviceFeature).map(feature => `${feature}=${allowed.has(feature) ? "(self)" : "()"}`),
    ...REFUSED.map(feature => `${feature}=()`)
  ].join(", ");
}
