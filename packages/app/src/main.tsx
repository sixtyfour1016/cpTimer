import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/outfit';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/roboto-mono';
import '@fontsource/roboto/300.css';
import '@fontsource/anton/400.css';
import { registerLcdFonts } from './theme/lcdFonts.js';
import { App } from './App.js';
import { PHONE_CAMERA_HASH } from './camera/phone-protocol.js';
import './styles.css';

registerLcdFonts();
const PhoneCameraPage = lazy(() => import('./camera/PhoneCameraPage.js').then((m) => ({ default: m.PhoneCameraPage })));
const phoneCode = location.hash.startsWith(PHONE_CAMERA_HASH) ? location.hash.slice(PHONE_CAMERA_HASH.length) : null;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {phoneCode === null ? <App /> : <Suspense fallback={<p>Loading phone camera…</p>}><PhoneCameraPage code={phoneCode} /></Suspense>}
  </StrictMode>,
);
