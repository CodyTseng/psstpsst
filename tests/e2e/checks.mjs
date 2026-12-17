import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';

// Deliberately independent of the app defaults. A routing change should require review.
const write = ['nos.lol', 'relay.primal.net', 'relay.ditto.pub', 'offchain.pub'].map(
  (host) => 'wss://' + host + '/',
);
const inbox = ['relay.psstpsst.chat', 'nos.lol', 'nip17.com', 'relay.ditto.pub'].map(
  (host) => 'wss://' + host + '/',
);
const expected = new Map([
  [10002, write.map((url) => ['r', url, 'write'])],
  [10050, inbox.map((url) => ['relay', url])],
  [10063, [['server', 'https://blossom.jumble.social/']]],
  [10044, null],
]);

export function events(relay, kind, account) {
  const unique = new Map();
  for (const store of relay.stores.values()) {
    for (const event of store.values()) {
      if (event.kind === kind && (!account || event.pubkey === account))
        unique.set(event.id, event);
    }
  }
  return [...unique.values()];
}

export async function until(check, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() >= deadline) throw new Error('Timeout: ' + label);
    await pause(100);
  }
}

export async function declarations(relay, key) {
  for (const [kind, tags] of expected) {
    const targets = new Set(kind === 10044 ? [...write, ...inbox] : write);
    const destinations = () =>
      [...relay.stores]
        .filter(([, store]) => [...store.values()].some((e) => e.pubkey === key && e.kind === kind))
        .map(([url]) => url);
    await until(() => destinations().length >= targets.size, 'relay delivery for ' + kind);
    assert.deepEqual(new Set(destinations()), targets);
    const signed = events(relay, kind, key);
    assert.equal(signed.length, 1, 'different signatures for ' + kind);
    const [event] = signed;
    assert.equal(event.content, '');
    if (tags) assert.deepEqual(event.tags, tags);
    else {
      assert.equal(event.tags[0][0], 'n');
      assert.match(event.tags[0][1], /^[0-9a-f]{64}$/);
      assert.notEqual(event.tags[0][1], key);
    }
  }
  assert.equal(
    events(relay, 0, key).some((e) => JSON.parse(e.content).nip05),
    false,
  );
}

export function checkEncryptedMessages(relay) {
  assert.ok(events(relay, 1059).length > 0, 'missing encrypted messages');
}
