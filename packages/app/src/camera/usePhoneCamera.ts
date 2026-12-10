import { useEffect, useRef, useState } from 'react';
import { PHONE_CAMERA_HASH, validCode } from './phone-protocol.js';
import { phoneConnection } from './phone-connection.js';

// Keep localhost for the timer and its IndexedDB. Only the phone needs the
// configured HTTPS origin, which the signaling server also allows.
declare const __PHONE_CAMERA_ORIGIN__: string;

type Pairing = { state: 'idle' | 'starting' | 'connecting' } | { state: 'waiting'; url: string }
  | { state: 'ready'; stream: MediaStream } | { state: 'error'; error: string };

export function usePhoneCamera(enabled: boolean) {
  const [pairing, setPairing] = useState<Pairing>({ state: 'idle' });
  const current = useRef<ReturnType<typeof phoneConnection>>(null);
  const stop = () => {
    current.current?.close();
    current.current = null;
    setPairing({ state: 'idle' });
  };
  useEffect(() => {
    if (!enabled) { stop(); return; }
    window.addEventListener('pagehide', stop);
    return () => {
      window.removeEventListener('pagehide', stop);
      current.current?.close();
      current.current = null;
    };
  }, [enabled]);

  const start = () => {
    if (!enabled) return;
    if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
      setPairing({ state: 'error', error: 'Open cpTimer on localhost to start phone pairing.' });
      return;
    }
    stop();
    const phoneOrigin = __PHONE_CAMERA_ORIGIN__;
    if (!phoneOrigin || typeof RTCPeerConnection === 'undefined') {
      setPairing({ state: 'error', error: 'Phone pairing needs an HTTPS address your phone can reach. Set CPTIMER_PHONE_ORIGIN on the laptop, then restart cpTimer.' });
      return;
    }
    setPairing({ state: 'starting' });
    try {
      const session = phoneConnection((msg) => {
        if (msg.type === 'created' && validCode(msg.code)) {
          const url = new URL(location.pathname, phoneOrigin);
          url.hash = PHONE_CAMERA_HASH + msg.code;
          setPairing({ state: 'waiting', url: url.href });
        } else if (msg.type === 'joined') {
          setPairing({ state: 'connecting' });
        } else if (msg.type === 'offer' && typeof msg.sdp === 'string') {
          void session.peer.setRemoteDescription({ type: 'offer', sdp: msg.sdp })
            .then(() => session.localDescription('answer'))
            .catch(() => session.lost('Could not start the phone video. Try a new QR code.'));
        }
      }, (error) => {
        current.current = null;
        setPairing({ state: 'error', error });
      });
      current.current = session;
      session.socket.onopen = () => session.send({ type: 'create' });
      const stream = new MediaStream();
      const ready = () => {
        if (current.current === session && session.peer.connectionState === 'connected' && stream.getVideoTracks().some((track) => !track.muted)) {
          setPairing({ state: 'ready', stream });
        }
      };
      session.peer.addEventListener('connectionstatechange', ready);
      session.peer.ontrack = ({ track }) => {
        stream.addTrack(track);
        if (track.kind !== 'video') return;
        if (track.muted) track.addEventListener('unmute', ready, { once: true });
        else ready();
        track.addEventListener('ended', () => session.lost('The phone camera disconnected.'), { once: true });
      };
    } catch { setPairing({ state: 'error', error: 'Could not open phone pairing in this browser.' }); }
  };
  return { pairing: enabled ? pairing : { state: 'idle' } as const, start, stop };
}
