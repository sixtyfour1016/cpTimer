export interface CameraOption {
  value: string;
  label: string;
}

/** Keep recovery choices visible even when enumeration returns zero/one camera. */
export function cameraOptions(devices: readonly Pick<MediaDeviceInfo, 'deviceId' | 'label'>[], selectedId: string | null): CameraOption[] {
  const options: CameraOption[] = [{ value: '', label: 'Default camera' }];
  const available = new Set<string>();
  let index = 0;
  for (const device of devices) {
    if (!device.deviceId || available.has(device.deviceId)) continue;
    available.add(device.deviceId);
    index++;
    options.push({ value: device.deviceId, label: device.label || `Camera ${index}` });
  }
  if (selectedId && !available.has(selectedId)) {
    options.push({ value: selectedId, label: 'Previously selected camera (unavailable)' });
  }
  return options;
}
