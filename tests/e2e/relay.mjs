import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { matchFilter, verifyEvent } from 'nostr-tools';

// A separate history and subscription set for each original destination.
// Never forward a frame to the requested host.
export async function startRelay() {
  const token = randomUUID();
  const server = new WebSocket.Server({ host: '127.0.0.1', port: 0, maxPayload: 2 ** 20 });
  await once(server, 'listening');
  const endpoint = 'ws://localhost:' + server.address().port + '/' + token + '/';
  const stores = new Map();
  const sessions = new Map();
  const failures = [];
  const markers = new Set();
  let offline = false;
  const boots = new Map();
  server.on('connection', (socket, req) => {
    if (!req.url.startsWith('/' + token + '/') || offline) return socket.close();
    let url;
    try {
      url = decodeURIComponent(req.url.slice(token.length + 2));
    } catch {
      return socket.close();
    }
    if (url.startsWith('test:ready:')) {
      const os = url.slice('test:ready:'.length);
      boots.set(os, (boots.get(os) ?? 0) + 1);
      return socket.close();
    }
    if (!url.startsWith('wss://')) return socket.close();
    if (!stores.has(url)) stores.set(url, new Map());
    const events = stores.get(url);
    const subscriptions = new Map();
    const send = (...frame) => {
      if (socket.readyState === 1) socket.send(JSON.stringify(frame));
    };
    sessions.set(socket, { events, subscriptions, send });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => sessions.delete(socket));
    socket.on('message', (raw) => {
      try {
        const frame = JSON.parse(raw);
        // Check before filtering, deduplication or replacement. Never log a leaked value.
        const wire = JSON.stringify(frame);
        if (wire.includes('nsec1') || [...markers].some((marker) => wire.includes(marker))) {
          if (!failures.length) failures.push('Plaintext detected in a relay frame');
          return socket.close();
        }
        const [op, value, ...filters] = frame;
        if (op === 'CLOSE') return subscriptions.delete(value);
        if (op === 'REQ') {
          subscriptions.set(value, filters);
          const ordered = [...events.values()].sort((a, b) => b.created_at - a.created_at);
          const seen = new Set();
          for (const filter of filters) {
            const matching = ordered
              .filter((e) => matchFilter(filter, e))
              .slice(0, filter.limit ?? ordered.length);
            for (const event of matching) {
              if (!seen.has(event.id)) send('EVENT', value, event);
              seen.add(event.id);
            }
          }
          return send('EOSE', value);
        }
        if (op !== 'EVENT') return;
        if (!verifyEvent(value)) {
          failures.push('Invalid event signature');
          return send('OK', value.id, false, 'invalid: signature');
        }
        if (events.has(value.id)) return send('OK', value.id, true, 'duplicate:');
        const { kind, pubkey } = value;
        if (kind === 0 || kind === 3 || (kind >= 10000 && kind < 20000)) {
          for (const prior of events.values()) {
            if (prior.kind !== kind || prior.pubkey !== pubkey) continue;
            if (
              prior.created_at > value.created_at ||
              (prior.created_at === value.created_at && prior.id < value.id)
            )
              return send('OK', value.id, false, 'invalid: older');
            events.delete(prior.id);
          }
        }
        events.set(value.id, value);
        send('OK', value.id, true, '');
        for (const peer of sessions.values()) {
          if (peer.events !== events) continue;
          for (const [id, queries] of peer.subscriptions) {
            if (queries.some((f) => matchFilter(f, value))) peer.send('EVENT', id, value);
          }
        }
      } catch {
        failures.push('Malformed relay frame');
        socket.close();
      }
    });
  });
  return {
    endpoint,
    stores,
    failures,
    watchPlaintext(marker) {
      markers.add(marker);
    },
    boots(os) {
      return boots.get(os) ?? 0;
    },
    setOffline(value) {
      offline = value;
      if (value) for (const client of server.clients) client.terminate();
    },
    async close() {
      for (const client of server.clients) client.terminate();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
