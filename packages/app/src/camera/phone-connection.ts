import { PHONE_CAMERA_PATH } from './phone-protocol.js';

// The server only forwards the offer and answer. No TURN relay or cloud service.
export function phoneConnection(onMessage: (msg: Record<string, unknown>) => void, onLost: (reason: string) => void) {
  const url = new URL(PHONE_CAMERA_PATH, location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const peer = new RTCPeerConnection();
  let socket: WebSocket;
  try { socket = new WebSocket(url); } catch (error) { peer.close(); throw error; }
  let closed = false;
  let disconnectTimer: number | undefined;
  let connectTimer: number | undefined;
  const waitForConnection = (ms: number) => {
    clearTimeout(connectTimer);
    connectTimer = window.setTimeout(() => lost('The phone camera did not connect in time.'), ms);
  };
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(connectTimer);
    clearTimeout(disconnectTimer);
    peer.close();
    socket.close();
  };
  const lost = (reason: string) => {
    if (closed) return;
    close();
    onLost(reason);
  };
  waitForConnection(3 * 60_000 + 5_000);
  peer.onconnectionstatechange = () => {
    clearTimeout(disconnectTimer);
    if (peer.connectionState === 'connected') clearTimeout(connectTimer);
    if (peer.connectionState === 'failed') lost('Could not stream video. Check that both devices are on the same Wi-Fi.');
    if (peer.connectionState === 'disconnected') disconnectTimer = window.setTimeout(() => lost('The phone camera disconnected.'), 7000);
  };
  socket.onclose = ({ reason }) => lost(reason === 'Pairing expired' ? 'The pairing expired. Open a new QR code.' : 'The phone camera disconnected.');
  socket.onerror = () => lost('Could not reach the phone camera pairing service.');
  socket.onmessage = ({ data }) => {
    if (closed || typeof data !== 'string') return;
    try {
      const message = JSON.parse(data);
      if (message && typeof message === 'object') {
        if (message.type === 'joined') waitForConnection(60_000);
        onMessage(message);
      }
    } catch { lost('The pairing service sent an invalid response.'); }
  };
  const send = (message: object) => {
    if (!closed && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const localDescription = async (type: 'offer' | 'answer') => {
    const description = type === 'offer' ? await peer.createOffer() : await peer.createAnswer();
    await peer.setLocalDescription(description);
    // Wait for candidates so only one signaling message is needed per device.
    if (peer.iceGatheringState !== 'complete') await new Promise<void>((resolve) => {
      const stop = () => {
        clearTimeout(timeout);
        peer.removeEventListener('icegatheringstatechange', check);
        resolve();
      };
      const check = () => { if (peer.iceGatheringState === 'complete') stop(); };
      const timeout = window.setTimeout(stop, 4000);
      peer.addEventListener('icegatheringstatechange', check);
    });
    if (!closed && peer.localDescription) send({ type, sdp: peer.localDescription.sdp });
  };
  return { peer, socket, close, send, localDescription, lost };
}
