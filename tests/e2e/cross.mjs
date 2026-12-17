import { pair, electronUI } from './pairing.mjs';
import { startMobile, onboardMobile, withDevices } from './mobile.mjs';
import {
  addContact,
  createGroup,
  offlineOnboarding,
  onboard,
  openChat,
  received,
  renameGroup,
  send,
} from './scenarios.mjs';
import { declarations, events, until, checkEncryptedMessages } from './checks.mjs';

async function direct({ open, step, relay, privateKey, ios, android }) {
  const owner = await step('Electron onboarding and signed declarations', async () => {
    const account = await onboard(await open('alice'), privateKey);
    await declarations(relay, account.key);
    return account;
  });
  for (const phone of [ios, android]) {
    await step(phone.os + ' + Electron  Search, add contacts and chat privately', async () => {
      await addContact(owner, phone);
      await openChat(owner);
      await phone.contact(owner);
      const ping = phone.os + 'DirectPing';
      const pong = phone.os + 'DirectPong';
      await phone.send(ping);
      await received(owner, ping);
      await send(owner, pong);
      await phone.ui.wait(pong, true);
      checkEncryptedMessages(relay);
      phone.stop();
      await phone.launch();
    });
  }
  return owner;
}

async function team({ step, owner, ios, android }) {
  await step('Three-way group creation and replies', async () => {
    await createGroup(owner, ios, android);
    await send(owner, 'GroupPing');
    for (const phone of [ios, android]) {
      await phone.ui.tap('GroupPing', true);
      await phone.ui.wait('Group info');
      await phone.ui.wait('GroupPing', true);
    }
    for (const [sender, other] of [
      [ios, android],
      [android, ios],
    ]) {
      const message = sender.os + 'GroupReply';
      await sender.send(message);
      await received(owner, message);
      await other.ui.wait(message, true);
    }
  });
}

async function rename({ step, owner, relay }, phone, other) {
  const name = phone.os + 'Team';
  await step(phone.os + ' rename propagates to both peers', async () => {
    relay.watchPlaintext(name);
    await phone.ui.tap('Group info');
    await phone.ui.tap('Rename group');
    await phone.ui.fill(name, { clear: true });
    await phone.ui.tap('Save');
    await owner.page.getByText(name, { exact: true }).last().waitFor();
    // A substring can match the rename notice even when the header is stale.
    await other.ui.wait(name);
    await phone.ui.tap('Back');
    await phone.ui.wait('Group info');
    await phone.ui.wait(name);
  });
}

async function sendWhileOffline(relay, key, sender, message) {
  const deliveries = () =>
    events(relay, 1059).filter((e) => e.tags.some(([tag, target]) => tag === 'p' && target === key))
      .length;
  const before = deliveries();
  await sender.send(message);
  await until(() => deliveries() > before, 'delivery while offline: ' + message);
}

async function desktopRound({ step, owner, relay, ios, android, open, close }) {
  const name = 'desktopTeam';
  await step('Electron rename propagates to both phones', async () => {
    await renameGroup(owner, name);
    for (const phone of [ios, android]) await phone.ui.wait(name);
  });
  return step('Electron recovers missed group messages after restart', async () => {
    await close(owner);
    const message = 'desktopOfflinePing';
    await sendWhileOffline(relay, owner.key, ios, message);
    await android.ui.wait(message, true);
    const restarted = await open('alice');
    await restarted.page
      .getByText(/: desktopOfflinePing$/)
      .first()
      .click({ timeout: 20000 });
    await received(restarted, message);
    await received(restarted, 'GroupPing');
    await restarted.page.getByText(name, { exact: true }).last().waitFor();
    return { ...restarted, key: owner.key, backup: owner.backup };
  });
}

async function offline({ step, owner, relay }, phone, other) {
  await step(phone.os + ' recovers missed group messages after restart', async () => {
    phone.stop();
    const message = phone.os + 'OfflinePing';
    await sendWhileOffline(relay, phone.key, other, message);
    await received(owner, message);
    await phone.launch();
    await phone.ui.tap(message, true);
    await phone.ui.wait('Group info');
    await phone.ui.wait(message, true);
    await phone.ui.wait('GroupPing', true);
  });
}

async function history({ step }, phone, other) {
  // Use the OTHER phone's thread, never one cached by the previous account.
  await step(phone.os + ' decrypts private and group history', async () => {
    const ping = other.os + 'DirectPing',
      pong = other.os + 'DirectPong';
    await phone.ui.tap(pong, true);
    await phone.ui.wait(ping, true);
    await phone.ui.wait(pong, true);
    phone.stop();
    await phone.launch();
    await phone.ui.tap('androidOfflinePing', true);
    await phone.ui.wait('Group info');
    await phone.ui.wait('GroupPing', true);
    await phone.ui.wait('iosOfflinePing', true);
  });
}

export async function cross(context) {
  const ctx = { ...context };
  await offlineOnboarding(ctx);
  return withDevices(ctx, async (cleanup) => {
    for (const os of ['ios', 'android']) {
      ctx[os] = await onboardMobile(await startMobile(os, ctx, cleanup), ctx);
    }
    const { ios, android, step, close, open } = ctx;
    ctx.owner = await direct(ctx);
    await team(ctx);
    const owner = await desktopRound(ctx);
    ctx.owner = owner;
    await rename(ctx, ios, android);
    await rename(ctx, android, ios);
    await offline(ctx, ios, android);
    await offline(ctx, android, ios);
    await pair(ctx, { os: 'Electron', ui: electronUI(owner) }, ios);
    await history(ctx, ios, android);
    // Only the most recently restored device can approve the next request.
    await close(owner);
    await pair(ctx, ios, android);
    await history(ctx, android, ios);
    ios.stop();
    const desktop = await open('restored');
    await pair(ctx, android, { os: 'Electron', ui: electronUI(desktop) });
    await step('Restored Electron decrypts mobile history', async () => {
      await desktop.page.getByText('androidDirectPong', { exact: true }).last().click();
      await received(desktop, 'androidDirectPing');
      await received(desktop, 'androidDirectPong');
      await desktop.page.getByText('androidTeam', { exact: true }).first().waitFor();
      await desktop.page
        .getByText(/androidOfflinePing$/)
        .first()
        .click();
      for (const message of ['GroupPing', 'iosOfflinePing', 'androidOfflinePing'])
        await received(desktop, message);
    });
  });
}
