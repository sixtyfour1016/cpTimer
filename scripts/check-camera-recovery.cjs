const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.CPTIMER_PLAYWRIGHT_MODULE || 'playwright');

const port = 38831;
const base = `http://127.0.0.1:${port}`;
const root = path.resolve(process.argv[2] || 'packages/app/dist');
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', root], { stdio: 'ignore' });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function seedSettings(page, settings) {
  await page.evaluate((value) => new Promise((resolve, reject) => {
    const req = indexedDB.open('cube-timer');
    req.onupgradeneeded = () => {
      const db = req.result;
      const store = (name, keyPath, indexes = []) => {
        const table = db.createObjectStore(name, { keyPath });
        for (const [name, key] of indexes) table.createIndex(name, key, { unique: false });
      };
      store('sessions', 'id', [['createdAt', 'createdAt'], ['event', 'event']]);
      store('solves', 'id', [['sessionId', 'sessionId'], ['[sessionId+finishedAt]', ['sessionId', 'finishedAt']]]);
      store('settings', 'key');
      store('algSheet', 'caseId');
      store('drills', 'id', [['caseId', 'caseId'], ['at', 'at']]);
      store('videos', 'solveId', [['createdAt', 'createdAt']]);
      store('cubes', 'id', [['event', 'event'], ['createdAt', 'createdAt']]);
      store('lubes', 'id', [['createdAt', 'createdAt']]);
      store('wallpapers', 'id', [['createdAt', 'createdAt']]);
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('settings', 'readwrite');
      tx.objectStore('settings').put({ key: 'app', value });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }), settings);
}

async function freshPage(browser, { cameraId = 'obs-origin-id', devices = [], outcome = 'success', noFrames = false, disableFrameCallback = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(({ initialDevices, initialOutcome, freezeFrames, noFrameCallback }) => {
    if (noFrameCallback) Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', { configurable: true, value: undefined });
    if (noFrameCallback && freezeFrames) Object.defineProperty(HTMLVideoElement.prototype, 'currentTime', { configurable: true, get: () => 0 });
    const test = window.cameraTest = { devices: initialDevices, outcome: initialOutcome, calls: [], tracks: [] };
    const media = navigator.mediaDevices;
    Object.defineProperty(media, 'enumerateDevices', { configurable: true, value: async () => test.devices.map((d) => ({
      deviceId: d.deviceId, groupId: '', kind: 'videoinput', label: d.label,
      toJSON() { return this; },
    })) });
    Object.defineProperty(media, 'getUserMedia', { configurable: true, value: async (constraints) => {
      const exact = constraints.video && constraints.video.deviceId && constraints.video.deviceId.exact;
      test.calls.push({ exact: exact || null, audio: constraints.audio });
      const mode = test.outcome;
      if (mode === 'denied') throw new DOMException('Permission denied', 'NotAllowedError');
      if (exact && !test.devices.some((d) => d.deviceId === exact)) throw new DOMException('No matching device', 'OverconstrainedError');
      if (!test.devices.length) throw new DOMException('No camera', 'NotFoundError');
      const selected = exact || test.devices[0].deviceId;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 80;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#234'; ctx.fillRect(0, 0, 80, 80);
      const stream = canvas.captureStream(freezeFrames ? 0 : 30);
      const track = stream.getVideoTracks()[0];
      const nativeSettings = track.getSettings.bind(track);
      track.getSettings = () => ({ ...nativeSettings(), deviceId: selected });
      test.tracks.push(track);
      return stream;
    }});
    test.setDevices = (next) => { test.devices = next; media.dispatchEvent(new Event('devicechange')); };
  }, { initialDevices: devices, initialOutcome: outcome, freezeFrames: noFrames, noFrameCallback: disableFrameCallback });
  const page = await context.newPage();
  await page.goto(base);
  await seedSettings(page, { cameraId, features: { camera: true }, inputMode: 'timer' });
  await page.reload();
  await page.locator('.camera-panel').waitFor();
  return { context, page };
}

async function choose(page, label) {
  await page.getByRole('button', { name: /^Camera:/ }).click();
  await page.getByRole('option', { name: label, exact: true }).click();
}

async function main() {
  let browser;
  try {
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
      await pause(150);
    }
    assert(ready, 'Build the app first; the production artifact is not being served');
    browser = await chromium.launch({ executablePath: process.env.CPTIMER_CHROMIUM });

    // One real camera, no device label: the visible choice and placeholder still let the user recover.
    let { context, page } = await freshPage(browser, { devices: [{ deviceId: 'laptop', label: '' }] });
    await page.getByText('The chosen camera is not connected. Pick another camera.').waitFor();
    await page.getByRole('button', { name: 'Camera: Previously selected camera (unavailable)' }).waitFor();
    await page.getByRole('button', { name: 'Use default camera', exact: true }).click();
    await page.getByLabel('Camera preview', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.cameraTest.calls.at(-1).exact), null, 'Recovery must explicitly request the browser default');
    await page.getByRole('button', { name: 'Camera: Default camera' }).waitFor();
    await choose(page, 'Camera 1');
    await page.getByLabel('Camera preview', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.cameraTest.calls.at(-1).exact), 'laptop');
    await context.close();

    // The available laptop camera can also be selected directly from the stale-ID error.
    ({ context, page } = await freshPage(browser, { devices: [{ deviceId: 'laptop', label: '' }] }));
    await page.getByText('The chosen camera is not connected. Pick another camera.').waitFor();
    await choose(page, 'Camera 1');
    await page.getByLabel('Camera preview', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.cameraTest.calls.at(-1).exact), 'laptop');
    await context.close();

    // OBS disappearing/reappearing refreshes choices but never reopens or steals the selected laptop feed.
    ({ context, page } = await freshPage(browser, { cameraId: 'laptop', devices: [
      { deviceId: 'laptop', label: 'Integrated Webcam' }, { deviceId: 'obs', label: 'OBS Virtual Camera' },
    ] }));
    await page.getByLabel('Camera preview', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Camera: Integrated Webcam' }).waitFor();
    const requestsBefore = await page.evaluate(() => window.cameraTest.calls.length);
    await page.evaluate(() => window.cameraTest.setDevices([{ deviceId: 'laptop', label: 'Integrated Webcam' }]));
    await page.getByRole('button', { name: 'Camera: Integrated Webcam' }).waitFor();
    await page.evaluate(() => window.cameraTest.setDevices([
      { deviceId: 'laptop', label: 'Integrated Webcam' }, { deviceId: 'obs', label: 'OBS Virtual Camera' },
    ]));
    await page.getByRole('button', { name: 'Camera: Integrated Webcam' }).waitFor();
    await page.getByRole('button', { name: /^Camera:/ }).click();
    await page.getByRole('option', { name: 'OBS Virtual Camera', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.cameraTest.calls.length), requestsBefore, 'devicechange must refresh choices without switching the stream');
    assert.equal(await page.evaluate(() => window.cameraTest.calls.at(-1).exact), 'laptop');
    await context.close();

    // A stale OBS ID gets a recovery path even if no device is reported; no-device and denied remain distinct.
    ({ context, page } = await freshPage(browser, { devices: [] }));
    await page.getByText('The chosen camera is not connected. Pick another camera.').waitFor();
    await page.getByRole('button', { name: 'Camera: Previously selected camera (unavailable)' }).waitFor();
    await page.getByRole('button', { name: 'Use default camera', exact: true }).click();
    await page.getByText('No camera found.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Use default camera', exact: true }).count(), 0);
    await context.close();

    ({ context, page } = await freshPage(browser, { cameraId: null, devices: [{ deviceId: 'laptop', label: 'Webcam' }], outcome: 'denied' }));
    await page.getByText('Camera permission was refused. Allow it in the address bar, then try again.').waitFor();
    assert.equal(await page.getByText('No camera found.').count(), 0, 'Permission denial must not be reported as disconnection');
    assert.equal(await page.getByRole('button', { name: 'Use default camera', exact: true }).count(), 0);
    await context.close();

    // A mute can recover; a persistent mute is confirmed loss and is not left Ready indefinitely.
    ({ context, page } = await freshPage(browser, { cameraId: 'laptop', devices: [{ deviceId: 'laptop', label: 'Webcam' }] }));
    await page.getByLabel('Camera preview', { exact: true }).waitFor();
    await page.evaluate(() => window.cameraTest.tracks[0].dispatchEvent(new Event('mute')));
    await page.getByText('Camera is temporarily paused; waiting for it to resume. The timer is unaffected.').waitFor();
    await page.evaluate(() => window.cameraTest.tracks[0].dispatchEvent(new Event('unmute')));
    await pause(2200);
    await page.getByText('Ready', { exact: true }).waitFor();
    await page.evaluate(() => window.cameraTest.tracks[0].dispatchEvent(new Event('mute')));
    await page.getByText(/Camera stayed paused and stopped sending video/).waitFor({ timeout: 5000 });
    assert.equal(await page.getByRole('button', { name: 'Use default camera', exact: true }).count(), 0, 'A mute is not the stale-device OverconstrainedError path');
    await context.close();

    // A live track that stops delivering frames is eventually declared unavailable, not Ready forever.
    ({ context, page } = await freshPage(browser, { cameraId: 'laptop', devices: [{ deviceId: 'laptop', label: 'Webcam' }], noFrames: true, disableFrameCallback: true }));
    await page.getByText(/Camera stopped sending video/).waitFor({ timeout: 9000 });
    await context.close();

    // Confirmed track end makes capture unavailable without changing the running timer.
    ({ context, page } = await freshPage(browser, { cameraId: 'laptop', devices: [{ deviceId: 'laptop', label: 'Webcam' }] }));
    await page.getByLabel('Camera preview', { exact: true }).waitFor();
    await page.keyboard.down('Space');
    await pause(350);
    await page.keyboard.up('Space');
    await page.locator('.timer-display.tone-running').waitFor();
    const beforeLoss = Number.parseFloat(await page.locator('.timer-digits').textContent());
    await page.evaluate(() => window.cameraTest.tracks[0].dispatchEvent(new Event('ended')));
    await page.getByText(/Camera disconnected/).waitFor();
    assert.equal(await page.getByLabel('Camera preview', { exact: true }).count(), 0);
    await page.waitForFunction(() => !document.querySelector('.camera-bar .rec')?.classList.contains('on'));
    await pause(500);
    assert(await page.locator('.timer-display.tone-running').count(), 'Camera loss must not stop an active solve timer');
    const afterLoss = Number.parseFloat(await page.locator('.timer-digits').textContent());
    assert(afterLoss > beforeLoss, 'The solve clock must continue advancing after camera loss');
    assert.equal(await page.evaluate(() => window.cameraTest.calls.length), 1, 'The app must not silently join a replacement camera');
    await context.close();

    console.log('Passed: stale OBS ID/default recovery, one hidden-label webcam, empty enumeration, permission distinction, devicechange without switching, mute recovery/loss, ended/stalled tracks.');
  } finally {
    await browser?.close();
    server.kill();
  }
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
