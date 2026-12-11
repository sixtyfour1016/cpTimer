import { describe, expect, it } from 'vitest';
import { cameraOptions } from '../src/camera/camera-devices.js';

const device = (deviceId: string, label = '') => ({ deviceId, label, kind: 'videoinput' as const });

describe('camera choices', () => {
  it('keeps Default and the single available camera selectable when labels are hidden', () => {
    expect(cameraOptions([device('laptop')], null)).toEqual([
      { value: '', label: 'Default camera' },
      { value: 'laptop', label: 'Camera 1' },
    ]);
  });

  it('keeps Default selectable when no cameras are reported', () => {
    expect(cameraOptions([], null)).toEqual([{ value: '', label: 'Default camera' }]);
  });

  it('retains an unavailable selected ID as a clear choice beside currently available devices', () => {
    expect(cameraOptions([device('laptop', 'Integrated Webcam')], 'obs-origin-id')).toEqual([
      { value: '', label: 'Default camera' },
      { value: 'laptop', label: 'Integrated Webcam' },
      { value: 'obs-origin-id', label: 'Previously selected camera (unavailable)' },
    ]);
  });

  it('does not add an unavailable placeholder when the selected device is present', () => {
    expect(cameraOptions([device('laptop', 'Integrated Webcam')], 'laptop')).toHaveLength(2);
  });
});
