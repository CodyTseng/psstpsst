import assert from 'node:assert/strict';
import { privateDecrypt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getPublicKey, nip19 } from 'nostr-tools';
import { declarations, events, until, checkEncryptedMessages } from './checks.mjs';

import { pair, electronUI } from './pairing.mjs';

const text = (page, label) => page.getByText(label, { exact: true }).last();
const click = (page, label) => text(page, label).click();
const byLabel = (page, label) => page.getByLabel(label, { exact: true }).last();
const input = (page) =>
  page.getByTestId('composer-text-field').locator('textarea, input, [contenteditable=true]');
const short = ({ npub }) => npub.slice(0, 10) + '…' + npub.slice(-4);

export async function onboard(device, privateKey) {
  const { page, profile } = device;
  await click(page, 'Create new account');
  await click(page, 'Copy private key');
  await click(page, 'I saved it, continue');
  await click(page, 'Skip for now');
  await text(page, 'No conversations yet').waitFor();
  const backup = await readFile(path.join(profile, 'backup.bin'));
  const key = getPublicKey(nip19.decode(privateDecrypt(privateKey, backup).toString()).data);
  return { ...device, key, npub: nip19.npubEncode(key), backup };
}

export async function addContact({ page }, peer) {
  await click(page, 'Contacts');
  await byLabel(page, 'Search user').click();
  await byLabel(page, 'Public key or name@example.com').fill(peer.npub);
  await click(page, 'Search');
  await byLabel(page, peer.npub).waitFor();
  await click(page, 'Add contact');
  await text(page, 'Remove from contacts').waitFor();
}

export async function openChat({ page }) {
  await byLabel(page, 'Message').click();
  await input(page).waitFor();
}

export async function send({ page, relay }, message) {
  relay.watchPlaintext(message);
  await input(page).fill(message);
  await byLabel(page, 'Send').click();
}

// Require the message inside the thread, not just the sidebar preview.
// Chat bubbles include invisible spacing before the timestamp.
export async function received({ page }, message) {
  await page
    .getByText(new RegExp('^' + message + '[\\u200b\\s]'))
    .last()
    .waitFor({ timeout: 20000 });
}

export async function createGroup({ page }, b, c) {
  await click(page, 'Chats');
  await byLabel(page, 'Chat actions').click();
  await click(page, 'New chat');
  await click(page, 'New group chat');
  await text(page, 'Select at least two contacts to create a group chat.').waitFor();
  for (const peer of [b, c]) await click(page, short(peer));
  await click(page, 'Create group with 2 people');
  await page.waitForURL('**/chat/group*');
}

export async function renameGroup({ page, relay }, name) {
  await byLabel(page, 'Group info').click();
  await page.waitForURL('**/group/group*');
  await byLabel(page, 'Rename group').click();
  await text(page, 'Save').waitFor();
  relay.watchPlaintext(name);
  await page.locator('input').last().fill(name);
  await click(page, 'Save');
}

async function group(a, b, c) {
  await addContact(a, c);
  await createGroup(a, b, c);
  await send(a, 'GroupPing');
  for (const peer of [b, c]) {
    await click(peer.page, 'Chats');
    await peer.page
      .getByText(/: GroupPing$/)
      .first()
      .click();
    await peer.page.waitForURL(a.page.url());
    await received(peer, 'GroupPing');
  }
  await send(b, 'GroupPong');
  await received(a, 'GroupPong');
  await received(c, 'GroupPong');
  const name = 'Local team';
  await renameGroup(a, name);
  for (const peer of [b, c]) await text(peer.page, name).waitFor();
}

async function sync(ctx, owner) {
  const { step, open } = ctx;
  const other = await open('second-device');
  const { page } = other;
  await pair(
    { ...ctx, owner },
    { os: 'Electron', ui: electronUI(owner) },
    { os: 'second desktop', ui: electronUI(other) },
  );
  await step('Decrypt history after sync', async () => {
    await click(page, 'DirectPong');
    await received(other, 'DirectPing');
    await received(other, 'DirectPong');
  });
}

export async function offlineOnboarding({ step, relay, open, close, privateKey }) {
  await step('Onboard offline and publish after reconnect', async () => {
    relay.setOffline(true);
    const offline = await onboard(await open('offline'), privateKey);
    assert.equal(events(relay, 10044, offline.key).length, 0);
    relay.setOffline(false);
    await declarations(relay, offline.key);
    await close(offline);
  });
}

export async function scenarios(ctx, suite) {
  const { step, relay, open, close, privateKey } = ctx;
  const create = async (name) => onboard(await open(name), privateKey);
  const a = await step('Skip NIP-05 and verify four new account declarations', async () => {
    const account = await create('alice');
    await declarations(relay, account.key);
    return account;
  });
  if (suite === 'onboarding' || suite === 'desktop') {
    await offlineOnboarding(ctx);
    if (suite === 'onboarding') return;
  }
  const b = await step('Search by public key and add each other', async () => {
    const peer = await create('bob');
    await declarations(relay, peer.key);
    await addContact(a, peer);
    await addContact(peer, a);
    return peer;
  });
  await step('Exchange encrypted direct messages', async () => {
    await openChat(a);
    await openChat(b);
    await send(a, 'DirectPing');
    await received(b, 'DirectPing');
    await send(b, 'DirectPong');
    await received(a, 'DirectPong');
    checkEncryptedMessages(relay);
  });
  if (suite === 'chat' || suite === 'desktop') {
    const c = await step('Create a group, exchange messages and rename it', async () => {
      const peer = await create('carol');
      await declarations(relay, peer.key);
      await addContact(peer, a);
      await group(a, b, peer);
      checkEncryptedMessages(relay);
      return peer;
    });
    await step('Deliver to a closed client and recover on restart', async () => {
      await close(c);
      const deliveries = () =>
        events(relay, 1059).filter((e) =>
          e.tags.some(([name, value]) => name === 'p' && value === c.key),
        ).length;
      const before = deliveries();
      await send(b, 'OfflinePing');
      await until(() => deliveries() > before, 'delivery while offline');
      const restarted = await open('carol');
      await restarted.page
        .getByText(/: OfflinePing$/)
        .first()
        .click({ timeout: 20000 });
      await received(restarted, 'OfflinePing');
      await received(restarted, 'GroupPing');
      await close(restarted);
    });
  }
  if (suite === 'key-sync' || suite === 'desktop') await sync(ctx, a);
}
