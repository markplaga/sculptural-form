// Display ↔ remote link. One screen shows the sculpture full screen (the
// display); a phone or tablet joins it with a short room code (the remote)
// and drives every setting.
//
// Two transports, one interface:
// - Inside the Claude artifact viewer: the viewer's live `room` capability
//   (a named room per code). Both devices must be signed in to Claude.
// - Anywhere else (local server, GitHub Pages): PeerJS, a direct WebRTC link
//   brokered by the public PeerJS server, as in Face-Tac-Toe.
//
// Messages are plain JSON objects: { t: 'state', s } | { t: 'hello' } |
// { t: 'cmd', c, v }. Everything received is untrusted: the app sanitizes
// every state before using it.

const PEERJS = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js';
const QRLIB = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js';
const PREFIX = 'sculptural-form-';
// PeerJS's own relays only use port 3478, which many networks block; these
// public STUN servers come first and the PeerJS relays stay as a fallback.
const ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
];
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export const inClaude = typeof window !== 'undefined' && window.claude && typeof window.claude.use === 'function';

export function newCode() {
  const a = new Uint8Array(5);
  crypto.getRandomValues(a);
  return [...a].map(x => ALPHABET[x % ALPHABET.length]).join('');
}

export function cleanCode(v) {
  return String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
}

// The address a phone should open to control this display.
export function remoteUrl(code) {
  const base = document.documentElement.dataset.shareUrl || (location.origin + location.pathname);
  return `${base.split('#')[0]}#remote-${code}`;
}

const scripts = {};
function loadScript(src) {
  if (!scripts[src]) {
    scripts[src] = new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.onload = resolve;
      el.onerror = () => { delete scripts[src]; reject(new Error('Could not load ' + src)); };
      document.head.appendChild(el);
    });
  }
  return scripts[src];
}

// Draw a QR code for `text` into a canvas. Resolves false if the QR library
// could not load (the code and link are still shown as text).
export async function drawQr(canvas, text, px = 168) {
  try { await loadScript(QRLIB); } catch { return false; }
  if (!window.qrcode) return false;
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount(), quiet = 2, cell = Math.max(2, Math.floor(px / (n + quiet * 2)));
  const size = cell * (n + quiet * 2);
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#111';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (qr.isDark(r, c)) g.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
  }
  return true;
}

// ------------------------------------------------------------------ link --

// open({ role: 'display' | 'remote', code, onMessage(msg), onStatus(status, detail) })
// status: 'connecting' | 'waiting' (display, no remote yet) | 'connected' | 'error'
export async function open(opts) {
  if (inClaude) {
    const room = await Promise.resolve(window.claude.use('room')).catch(() => null);
    if (room) return openRoom(room, opts);
    opts.onStatus('error', 'Live connection is not available in this view.');
    return null;
  }
  return openPeer(opts);
}

// --- Claude artifact room ---------------------------------------------------

const CHUNK = 3000; // room messages are capped at 4 KiB of JSON

async function openRoom(room, { role, code, onMessage, onStatus }) {
  onStatus('connecting');
  let named;
  try {
    named = await room.join('sf-' + code);
  } catch (e) {
    onStatus('error', 'Could not open the room (' + ((e && e.code) || 'error') + ').');
    return null;
  }
  const partial = new Map();
  const unsub = named.on('sf', msg => {
    if (msg.sameTab) return;
    const d = msg.data;
    if (!d || typeof d !== 'object') return;
    if (typeof d.whole === 'string') { deliver(d.whole); return; }
    // reassemble chunked messages
    if (typeof d.id !== 'string' || !Number.isInteger(d.k) || !Number.isInteger(d.n) || d.n > 64 || typeof d.part !== 'string') return;
    let p = partial.get(d.id);
    if (!p) { p = { n: d.n, parts: [], got: 0, at: Date.now() }; partial.set(d.id, p); }
    if (p.parts[d.k] === undefined) { p.parts[d.k] = d.part; p.got++; }
    if (p.got === p.n) { partial.delete(d.id); deliver(p.parts.join('')); }
    for (const [id, q] of partial) if (Date.now() - q.at > 10000) partial.delete(id);
  }, e => onStatus('error', 'The live connection stopped (' + e.code + ').'));
  function deliver(text) {
    try { onMessage(JSON.parse(text)); } catch { /* ignore malformed */ }
  }
  const others = () => named.peers().filter(p => !p.sameTab).length;
  const report = () => {
    if (!named.connected()) onStatus('connecting');
    else if (others() > 0) onStatus('connected', others());
    else onStatus(role === 'display' ? 'waiting' : 'connecting', role === 'remote' ? 'Looking for the display…' : '');
  };
  const unPeers = named.onPeers(change => {
    report();
    // a new device arrived: say hello so the display sends what it shows
    if (role === 'remote' && change.joined.some(p => !p.sameTab)) send({ t: 'hello' });
  });
  const unConn = named.onConnection(report);
  let seq = 0;
  function send(obj) {
    const text = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(text).length;
    if (bytes <= CHUNK) { named.emit('sf', { whole: text }).catch(() => {}); return; }
    const id = Math.random().toString(36).slice(2, 8) + (seq++);
    const parts = [];
    // slices stay well under the cap even after JSON escaping
    for (let i = 0; i < text.length; i += 1200) parts.push(text.slice(i, i + 1200));
    parts.forEach((part, k) => named.emit('sf', { id, k, n: parts.length, part }).catch(() => {}));
  }
  if (role === 'remote') setTimeout(() => send({ t: 'hello' }), 300);
  return {
    send,
    close() { unsub(); unPeers(); unConn(); named.leave().catch(() => {}); },
  };
}

// --- PeerJS -------------------------------------------------------------------

async function openPeer({ role, code, onMessage, onStatus }) {
  onStatus('connecting');
  try { await loadScript(PEERJS); } catch {
    onStatus('error', 'The connection library could not load. Check the internet connection.');
    return null;
  }
  const conns = new Set();
  let peer, closed = false;
  const report = () => {
    if (closed) return;
    if (conns.size) onStatus('connected', conns.size);
    else onStatus(role === 'display' ? 'waiting' : 'connecting');
  };
  const bind = c => {
    c.on('open', () => {
      conns.add(c);
      report();
      if (role === 'remote') c.send({ t: 'hello' });
    });
    c.on('data', d => { if (d && typeof d === 'object') onMessage(d); });
    c.on('close', () => { conns.delete(c); report(); });
    c.on('error', () => { conns.delete(c); report(); });
  };
  const errorText = e => (e.type === 'unavailable-id'
    ? 'That room code is already in use. Start the display again for a new code.'
    : e.type === 'peer-unavailable'
      ? 'No display with that code. Check the code, and that the display page is open.'
      : 'Connection problem (' + (e.type || 'network') + ').');

  if (role === 'display') {
    peer = new window.Peer(PREFIX + code, { config: { iceServers: ICE } });
    peer.on('open', report);
    peer.on('connection', bind);
  } else {
    peer = new window.Peer({ config: { iceServers: ICE } });
    let tries = 0;
    const connect = () => bind(peer.connect(PREFIX + code, { reliable: true }));
    peer.on('open', connect);
    peer.on('error', e => {
      // the display may still be starting: retry a few times
      if (e.type === 'peer-unavailable' && tries++ < 5 && !closed) { setTimeout(connect, 2000); return; }
      onStatus('error', errorText(e));
    });
  }
  if (role === 'display') peer.on('error', e => onStatus('error', errorText(e)));
  peer.on('disconnected', () => { if (!closed) peer.reconnect(); });
  return {
    send(obj) { for (const c of conns) if (c.open) c.send(obj); },
    close() { closed = true; peer.destroy(); },
  };
}
