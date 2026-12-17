import { parseArgs, stripVTControlCharacters } from 'node:util';
import { reporter } from './reporter.mjs';
import { cross } from './cross.mjs';
import { mobile } from './mobile.mjs';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { prepare, launch } from './desktop.mjs';
import { startRelay } from './relay.mjs';
import { scenarios } from './scenarios.mjs';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { json: { type: 'boolean' } },
});
const suite = positionals[0] ?? 'cross';
if (
  positionals.length > 1 ||
  !['cross', 'ios', 'android', 'smoke', 'onboarding', 'chat', 'key-sync', 'desktop'].includes(suite)
) {
  throw new Error(
    'Usage: node tests/e2e/run.mjs [cross|ios|android|smoke|onboarding|chat|key-sync|desktop] [--json]',
  );
}
const dir = await mkdtemp(path.join(os.tmpdir(), 'psst-e2e-'));
const output = reporter(suite);
const devices = new Set();
const results = [];
let relay;
let interrupted = false;
let failedStep = false;
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
async function open(name) {
  if (interrupted) throw new Error('Interrupted');
  const device = await launch(dir, name, relay.endpoint, publicKey);
  device.relay = relay;
  devices.add(device);
  if (interrupted) throw new Error('Interrupted');
  return device;
}
async function close({ app }) {
  const device = [...devices].find((d) => d.app === app);
  if (!device) return;
  devices.delete(device);
  const timer = setTimeout(() => app.process().kill('SIGKILL'), 6000);
  try {
    await app.close();
  } finally {
    clearTimeout(timer);
  }
}
function interrupt() {
  if (interrupted) return;
  interrupted = true;
  for (const { app } of devices) app.process().kill();
}
// A disconnected launcher must not leave the suite running unattended.
process.on('message', interrupt);
process.on('disconnect', interrupt);
process.channel?.unref();
process.on('SIGTERM', interrupt);

function reasonFor(error) {
  // Never persist input contents, a DOM dump, traces, headers or signed payloads.
  return interrupted
    ? 'Interrupted'
    : stripVTControlCharacters(String(error?.message ?? error))
        .split(/[\r\n]/)[0]
        .replace(/\b[A-F0-9]{4} [A-F0-9]{4}\b/gi, '[code]')
        .replace(/nsec1\w+/gi, '[redacted]')
        .slice(0, 160);
}

function fail(name, reason) {
  process.exitCode = 1;
  const result = { name, status: 'failed', reason };
  results.push(result);
  output.result(result, results.length);
}

async function step(name, action) {
  if (interrupted) throw new Error('Interrupted');
  const started = Date.now();
  const result = { name, status: 'failed' };
  results.push(result);
  output.start(name);
  try {
    const value = await action();
    if (interrupted) throw new Error('Interrupted');
    if (relay.failures.length) throw new Error(relay.failures[0]);
    result.status = 'passed';
    return value;
  } catch (error) {
    failedStep = true;
    result.reason = reasonFor(error);
    throw error;
  } finally {
    result.ms = Date.now() - started;
    output.result(result, results.length);
  }
}

try {
  relay = await startRelay();

  await step('Build isolated Electron runtime', () => prepare(dir, relay.endpoint));
  const ctx = { dir, open, close, step, fail, relay, privateKey };
  if (suite === 'cross') await cross(ctx);
  else if (suite === 'ios' || suite === 'android') await mobile(suite, ctx);
  else await scenarios(ctx, suite);
} catch (error) {
  process.exitCode = 1;
  if (!failedStep) fail('Test runner', reasonFor(error));
  const location = error?.stack?.match(/tests\/e2e\/[\w.-]+:\d+:\d+/)?.[0];
  if (!interrupted && location) console.log('    ' + location);
} finally {
  const closed = await Promise.allSettled([...devices].map(close));
  if (closed.some((x) => x.status === 'rejected'))
    fail('Electron cleanup', 'Could not close a test window');
  await relay?.close().catch((error) => fail('Relay cleanup', reasonFor(error)));
  // A client can publish during shutdown, after the last UI assertion.
  if (relay?.failures.length && !results.some((r) => r.reason === relay.failures[0])) {
    fail('Relay integrity', relay.failures[0]);
  }
  await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch((error) =>
    fail('Profile cleanup', reasonFor(error)),
  );
  if (interrupted && !results.some((r) => r.reason === 'Interrupted'))
    fail('Test runner', 'Interrupted');
  let report;
  if (values.json) {
    report = dir + '.json';
    try {
      await writeFile(
        report,
        JSON.stringify({ suite, passed: !process.exitCode, results }, null, 2) + '\n',
        { mode: 0o600 },
      );
    } catch (error) {
      report = undefined;
      fail('JSON export', reasonFor(error));
    }
  }
  output.finish(results, !process.exitCode);
  if (report) console.log('JSON  ' + report);
}
