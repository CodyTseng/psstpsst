import assert from 'node:assert/strict';
import { privateDecrypt } from 'node:crypto';
import { events, until } from './checks.mjs';

// Use the public UI to import only the identity. The separate encryption key
// must arrive over the relay before the new client can recover any history.
export function electronUI({ page, app }) {
  const label = (value) => page.getByText(value, { exact: true }).last();
  return {
    tap: (value) => label(value).click(),
    wait: (value) => label(value).waitFor({ timeout: 20000 }),
    hidden: (value) => label(value).waitFor({ state: 'hidden' }),
    fill: (value) => page.locator('input[type=password]').fill(value),
    async approve(code, checkPending) {
      await app.evaluate(({ app }, expected) => {
        app.expectedPairingCode = expected;
      }, code);
      await label('Send key').click();
      await until(
        () => app.evaluate(({ app }) => app.pairingPrompts > 0),
        'Electron key transfer prompt',
      );
      let approve = false;
      try {
        assert.ok(
          await app.evaluate(({ app }) => typeof app.answerPairingPrompt === 'function'),
          'Expected a pending confirmation with a matching code',
        );
        checkPending();
        approve = true;
      } finally {
        await app.evaluate(({ app }, allow) => app.answerPairingPrompt?.(allow), approve);
      }
      await label('Send key').waitFor({ state: 'hidden' });
      const consent = await app.evaluate(({ app }) => ({
        prompts: app.pairingPrompts,
        consumed: app.expectedPairingCode === null,
      }));
      assert.equal(consent.prompts, 1, 'Expected exactly one native key transfer prompt');
      assert.ok(consent.consumed, 'Native confirmation did not consume the pairing code');
    },
  };
}

export async function pair({ owner, relay, privateKey, step }, source, target) {
  const direction = source.os + ' -> ' + target.os;
  const requests = () => events(relay, 4454, owner.key);
  const transfers = () => events(relay, 4455, owner.key);
  const previous = new Set(requests().map((e) => e.id));
  const count = transfers().length;
  const fresh = () => requests().filter((e) => !previous.has(e.id));
  const from = source.ui,
    to = target.ui;
  await step(direction + '  Wait for approval after import', async () => {
    if (target.launch) {
      target.stop();
      await target.launch();
      for (const name of ['Me', 'Switch account', 'Add account']) await to.tap(name);
    }
    await to.tap('Sign in with private key');
    await to.fill(privateDecrypt(privateKey, owner.backup).toString(), { secret: true });
    await to.tap('Continue');
    await to.wait('Send sync request');
    assert.equal(fresh().length, 0);
    assert.equal(transfers().length, count);
  });
  await step(direction + '  Dismiss, retry and verify code', async () => {
    await to.tap('Send sync request');
    await until(() => fresh().length, 'signed key request');
    const first = fresh()[0];
    const client = first.tags.find(([tag]) => tag === 'P')[1];
    assert.match(client, /^[a-f0-9]{64}$/);
    const code = (client.slice(0, 4) + ' ' + client.slice(4, 8)).toUpperCase();
    await to.wait(code);
    await from.wait(code);
    await from.tap('Dismiss');
    await from.hidden('Send key');
    assert.equal(transfers().length, count);
    // A retry signed in the same second can have the same event ID.
    await until(() => Date.now() >= (first.created_at + 1) * 1000, 'next signing second');
    await to.tap('Retry');
    await until(
      () =>
        fresh().some(
          (e) => e.id !== first.id && e.tags.some(([t, v]) => t === 'P' && v === client),
        ),
      'retry with original client',
    );
    await to.wait(code);
    await from.wait(code);
    assert.equal(transfers().length, count);
    assert.equal(fresh().length, 2, 'Expected one initial request and one retry');
    await from.approve(code, () =>
      assert.equal(transfers().length, count, 'Key sent before confirmation'),
    );
    await to.wait('Contacts');
    assert.equal(transfers().length, count + 1);
    assert.equal(
      transfers().filter((e) => e.tags.some(([t, v]) => t === 'p' && v === client)).length,
      1,
    );
  });
}
