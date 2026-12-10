import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import type { Http2SecureServer } from 'node:http2';
import { WebSocket, WebSocketServer } from 'ws';
import { PHONE_CAMERA_PATH, validCode } from '../src/camera/phone-protocol.js';

const PAIRING_MS = 3 * 60_000;
const NEGOTIATION_MS = 60_000;
const MAX_CLIENTS = 64;

type Pair = {
  laptop: WebSocket;
  phone?: WebSocket;
  expires: number;
  stage: 'offer' | 'answer' | 'done';
};

export function attachPhoneCamera(server: Server | Http2SecureServer, publicOrigin?: string) {
  const peers = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const pairs = new Map<string, Pair>();
  const pong = new WeakSet<WebSocket>();
  const laptopClients = new Set<WebSocket>();
  const send = (ws: WebSocket | undefined, data: object) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
  };
  const end = (code: string, reason: string) => {
    const pair = pairs.get(code);
    if (!pair) return;
    pairs.delete(code);
    for (const ws of [pair.laptop, pair.phone]) ws?.close(4000, reason);
  };

  const sweep = setInterval(() => {
    for (const [code, pair] of pairs) if (pair.expires <= Date.now()) end(code, 'Pairing expired');
    for (const ws of peers.clients) {
      if (!pong.delete(ws)) ws.terminate();
      else if (ws.readyState === WebSocket.OPEN) ws.ping();
    }
  }, 15_000).unref();

  server.on('close', () => {
    clearInterval(sweep);
    for (const ws of peers.clients) ws.terminate();
    peers.close();
  });
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== PHONE_CAMERA_PATH) return;
    const origin = req.headers.origin;
    const loopback = origin && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin)
      && origin.split('//')[1] === req.headers.host;
    const full = loopback ? laptopClients.size >= MAX_CLIENTS / 2 : peers.clients.size - laptopClients.size >= MAX_CLIENTS / 2;
    if (!origin || (!loopback && origin !== publicOrigin) || full) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    peers.handleUpgrade(req, socket, head, (ws) => {
      if (loopback) laptopClients.add(ws);
      peers.emit('connection', ws);
    });
  });

  peers.on('connection', (ws: WebSocket) => {
    let code: string | undefined;
    const handshake = setTimeout(() => ws.close(4000, 'No pairing requested'), 10_000).unref();
    pong.add(ws);
    ws.on('pong', () => pong.add(ws));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      laptopClients.delete(ws);
      clearTimeout(handshake);
      if (code) end(code, 'Other device disconnected');
    });
    ws.on('message', (raw, binary) => {
      if (binary) return;
      let message: unknown;
      try { message = JSON.parse(String(raw)); } catch { return; }
      if (!message || typeof message !== 'object' || !('type' in message)) return;
      if (!code && message.type === 'create') {
        if (!laptopClients.has(ws)) { ws.close(1008, 'Start pairing on the laptop'); return; }
        code = randomBytes(16).toString('hex');
        pairs.set(code, { laptop: ws, expires: Date.now() + PAIRING_MS, stage: 'offer' });
        clearTimeout(handshake);
        send(ws, { type: 'created', code });
      } else if (!code && message.type === 'join' && 'code' in message && validCode(message.code)) {
        const pair = pairs.get(message.code);
        if (!pair || pair.phone || pair.expires <= Date.now() || pair.laptop.readyState !== WebSocket.OPEN) {
          send(ws, { type: 'unavailable' });
          ws.close();
          return;
        }
        code = message.code;
        pair.phone = ws;
        pair.expires = Date.now() + NEGOTIATION_MS;
        clearTimeout(handshake);
        send(ws, { type: 'joined' });
        send(pair.laptop, { type: 'joined' });
      } else if (code && 'sdp' in message && typeof message.sdp === 'string') {
        const pair = pairs.get(code);
        if (!pair?.phone) return;
        if (pair.expires <= Date.now()) return end(code, 'Pairing expired');
        if (pair.stage === 'offer' && ws === pair.phone && message.type === 'offer') {
          pair.stage = 'answer';
          send(pair.laptop, { type: 'offer', sdp: message.sdp });
        } else if (pair.stage === 'answer' && ws === pair.laptop && message.type === 'answer') {
          pair.stage = 'done';
          pair.expires = Infinity;
          send(pair.phone, { type: 'answer', sdp: message.sdp });
        }
      }
    });
  });
}
