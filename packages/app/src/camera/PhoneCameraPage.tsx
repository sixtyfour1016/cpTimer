import { useEffect, useRef, useState } from 'react';
import { phoneConnection } from './phone-connection.js';
import { validCode } from './phone-protocol.js';
import { cameraErrorMessage, openCameraWithAudio } from './useCamera.js';

export function PhoneCameraPage({ code }: { code: string }) {
  const [status, setStatus] = useState('');
  const [active, setActive] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const attempt = useRef<AbortController>(null);
  const video = useRef<HTMLVideoElement>(null);

  const stop = (message: string) => {
    attempt.current?.abort();
    attempt.current = null;
    setStream(null);
    setActive(false);
    setStatus(message);
  };
  useEffect(() => {
    const leave = () => stop('Camera sharing stopped.');
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      attempt.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
  }, [stream]);

  const start = async () => {
    if (attempt.current || !navigator.mediaDevices?.getUserMedia || !validCode(code)) return;
    const run = new AbortController();
    attempt.current = run;
    setActive(true);
    setStatus('Waiting for camera and microphone permission…');
    try {
      const capture = await openCameraWithAudio({
        facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 },
      });
      const release = () => capture.getTracks().forEach((track) => track.stop());
      if (run.signal.aborted) { release(); return; }
      run.signal.addEventListener('abort', release, { once: true });
      setStream(capture);
      setStatus('Connecting to cpTimer…');
      const connection = phoneConnection((msg) => {
        if (msg.type === 'unavailable') stop('This QR code is no longer available. Open a new one on the laptop.');
        if (msg.type === 'joined') void connection.localDescription('offer').catch(() => connection.lost('Could not send video to cpTimer.'));
        if (msg.type === 'answer' && typeof msg.sdp === 'string') {
          void connection.peer.setRemoteDescription({ type: 'answer', sdp: msg.sdp })
            .catch(() => connection.lost('Could not start the video connection.'));
        }
      }, stop);
      run.signal.addEventListener('abort', connection.close, { once: true });
      for (const track of capture.getTracks()) {
        connection.peer.addTrack(track, capture);
        if (track.kind === 'video') track.addEventListener('ended', () => connection.lost('The camera stopped. Open a new QR code to try again.'), { once: true });
      }
      connection.peer.addEventListener('connectionstatechange', () => {
        if (!run.signal.aborted && connection.peer.connectionState === 'connected') setStatus(capture.getAudioTracks().length
          ? 'Sharing camera and microphone with cpTimer.' : 'Sharing camera with cpTimer. Microphone unavailable; videos will be silent.');
      });
      connection.socket.onopen = () => connection.send({ type: 'join', code });
    } catch (error) {
      if (!run.signal.aborted) stop(cameraErrorMessage(error));
    }
  };

  const unavailable = !validCode(code) ? 'This pairing link is invalid. Scan a new QR code on the laptop.'
    : !navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined'
      ? 'Open the pairing link over HTTPS in a browser that supports camera sharing.' : '';
  return <main className="phone-camera-page">
    <h1>cpTimer phone camera</h1>
    <p>Point your rear camera at the cube. Keep this page open and your phone unlocked while solving. Allow microphone access to record sound with your solves.</p>
    {stream && <video ref={video} autoPlay muted playsInline aria-label="Phone camera preview" />}
    <p role="status">{unavailable || status}</p>
    {!unavailable && (active
      ? <button type="button" onClick={() => stop('Camera sharing stopped.')}>Stop sharing</button>
      : <button type="button" onClick={() => void start()}>Share rear camera</button>)}
  </main>;
}
