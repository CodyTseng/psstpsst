import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { globSync } from 'node:fs';
import { readFile, access, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { nip19 } from 'nostr-tools';
import { onboard, addContact, openChat, send, received } from './scenarios.mjs';
import { declarations, events, until, checkEncryptedMessages } from './checks.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const id = 'chat.psstpsst.app.dev';
const sdk = process.env.ANDROID_HOME ?? path.join(homedir(), 'Library/Android/sdk');
const run = (command, args, opts = {}) =>
  execFileSync(command, args, { encoding: 'utf8', timeout: 120000, ...opts }).trim();
const sim = (...args) => run('xcrun', ['simctl', ...args], { stdio: 'pipe' });

const appiumDir = path.resolve(
  process.env.E2E_APPIUM_DIR ?? path.join(homedir(), '.cache/psst-e2e/appium'),
);
const binary = path.join(appiumDir, 'node_modules/.bin/appium');
function resolveTool(variable, pattern) {
  if (process.env[variable]) return path.resolve(process.env[variable]);
  const matches = globSync(pattern);
  if (matches.length !== 1)
    throw new Error('Set ' + variable + ' explicitly (expected one match for ' + pattern + ')');
  return matches[0];
}

async function stop(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const stop = once(child, 'exit');
    child.kill();
    const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
    try {
      await stop;
    } finally {
      clearTimeout(timer);
    }
  }
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
async function port() {
  const server = createServer();
  const free = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return free;
}

async function serve(os, dir, relay, cleanup) {
  const bundle = path.join(dir, os + '.bundle');
  run(
    process.execPath,
    [
      'node_modules/expo/bin/cli',
      'export:embed',
      '--entry-file',
      'tests/e2e/mobile-entry.js',
      '--platform',
      os,
      '--dev',
      'false',
      '--max-workers',
      '3',
      '--bundle-output',
      bundle,
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        EXPO_NO_DOTENV: '1',
        EXPO_OFFLINE: '1',
        EXPO_PUBLIC_APP_ENV: 'development',
        CI: '1',
      },
    },
  );
  const endpoint = relay.endpoint.replace('localhost', os === 'ios' ? '127.0.0.1' : '10.0.2.2');
  const js =
    'globalThis.localTestRelay=' +
    JSON.stringify(endpoint) +
    ';\n' +
    (await readFile(bundle, 'utf8'));
  const server = createServer((req, res) => {
    if (req.url === '/status') return res.end('packager-status:running');
    if (req.url.split('?')[0].endsWith('.bundle')) {
      res.setHeader('Content-Type', 'application/javascript');
      res.end(js);
    } else res.writeHead(404).end();
  });
  cleanup.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return listen(server);
}

async function ios(dir, hostPort, cleanup) {
  const app = resolveTool(
    'E2E_IOS_APP',
    path.join(
      homedir(),
      'Library/Developer/Xcode/DerivedData/PsstPsstDev-*/Build/Products/Debug-iphonesimulator/PsstPsstDev.app',
    ),
  );
  if (!app || !app.endsWith('/Debug-iphonesimulator/PsstPsstDev.app'))
    throw new Error('Set E2E_IOS_APP to the simulator debug build');
  if (
    run('/usr/libexec/PlistBuddy', [
      '-c',
      'Print :CFBundleIdentifier',
      path.join(app, 'Info.plist'),
    ]) !== id
  )
    throw new Error('Expected the iOS development app');
  const udid = sim(
    'create',
    path.basename(dir),
    'com.apple.CoreSimulator.SimDeviceType.iPhone-16-Pro',
  );
  cleanup.push(() => {
    try {
      sim('shutdown', udid);
    } finally {
      sim('delete', udid);
    }
  });
  sim('boot', udid);
  sim('bootstatus', udid, '-b');
  sim('install', udid, app);
  // Headless mode can close a running Simulator UI. Preserve it if present.
  return {
    platformName: 'iOS',
    'appium:automationName': 'XCUITest',
    'appium:udid': udid,
    'appium:bundleId': id,
    'appium:waitForIdleTimeout': 1,
    'appium:useNewWDA': true,
    'appium:isHeadless': !run('ps', ['-A', '-o', 'comm=']).includes(
      '/Simulator.app/Contents/MacOS/Simulator',
    ),
    'appium:derivedDataPath': path.join(dir, 'wda'),
    'appium:wdaLocalPort': await port(),
    'appium:processArguments': { args: ['-RCT_jsLocation', '127.0.0.1:' + hostPort] },
  };
}

async function android(dir, hostPort, cleanup) {
  const apk = path.join(root, 'android/app/build/outputs/apk/debug/app-debug.apk');
  await access(apk);
  const meta = JSON.parse(
    await readFile(path.join(path.dirname(apk), 'output-metadata.json'), 'utf8'),
  );
  if (meta.applicationId !== id || meta.variantName !== 'debug')
    throw new Error('Expected the Android development APK');
  const name = path.basename(dir);
  const env = { ...process.env, ANDROID_HOME: sdk, ANDROID_AVD_HOME: path.join(dir, 'avd') };
  await mkdir(env.ANDROID_AVD_HOME);
  const manager = resolveTool('AVDMANAGER', path.join(sdk, 'cmdline-tools/*/bin/avdmanager'));
  run(
    manager,
    [
      'create',
      'avd',
      '-n',
      name,
      '-k',
      process.env.E2E_ANDROID_IMAGE ?? 'system-images;android-35;google_apis;arm64-v8a',
      '-d',
      'pixel_6',
    ],
    { env, input: 'no\n' },
  );
  const emulator = spawn(
    path.join(sdk, 'emulator/emulator'),
    [
      '-avd',
      name,
      '-partition-size',
      '3072',
      '-no-window',
      '-no-snapshot',
      '-no-audio',
      '-no-boot-anim',
      '-gpu',
      'swiftshader_indirect',
    ],
    { env, stdio: 'ignore' },
  );
  await once(emulator, 'spawn');
  cleanup.push(() => stop(emulator));
  const adb = (args, opts) => run(path.join(sdk, 'platform-tools/adb'), args, opts);
  let serial;
  await until(
    () => {
      if (emulator.exitCode !== null || emulator.signalCode !== null)
        throw new Error('Emulator exited');
      for (const [device] of adb(['devices']).matchAll(/^emulator-\d+(?=\s+device)/gm)) {
        if (adb(['-s', device, 'emu', 'avd', 'name']).split(/\s/)[0] === name) serial = device;
      }
      return serial && adb(['-s', serial, 'shell', 'getprop', 'sys.boot_completed']) === '1';
    },
    'fresh Android emulator',
    120000,
  );
  adb(['-s', serial, 'install', apk]);
  // Only the just-created emulator receives this private developer setting.
  const xml = '<map><string name="debug_http_host">10.0.2.2:' + hostPort + '</string></map>';
  adb(['-s', serial, 'shell', 'run-as', id, 'mkdir', '-p', 'shared_prefs']);
  adb(['-s', serial, 'shell', 'run-as', id, 'tee', 'shared_prefs/' + id + '_preferences.xml'], {
    input: xml,
  });
  return {
    platformName: 'Android',
    'appium:automationName': 'UiAutomator2',
    'appium:udid': serial,
    'appium:appPackage': id,
    'appium:appActivity': '.MainActivity',
    'appium:systemPort': await port(),
  };
}

async function driver(caps, cleanup) {
  const cwd = appiumDir;
  const address = await port();
  const base = 'http://127.0.0.1:' + address;
  const appium = spawn(
    binary,
    ['server', '--address', '127.0.0.1', '--port', String(address), '--log-level', 'error'],
    { cwd, env: { ...process.env, ANDROID_HOME: sdk }, stdio: 'ignore' },
  );
  await once(appium, 'spawn');
  cleanup.push(() => stop(appium));
  const request = async (route, data, method = 'POST') => {
    const result = await fetch(base + route, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(route === '/session' ? 210000 : 45000),
    });
    const { value } = await result.json();
    if (!result.ok) {
      if (value?.error === 'no such element') return null;
      throw new Error('Appium: ' + (value?.error ?? 'Driver failed'));
    }
    return value;
  };
  for (let i = 0; i < 60; i++) {
    if (appium.exitCode !== null) throw new Error('Appium exited');
    if (
      await fetch(base + '/status').then(
        (res) => res.ok,
        () => false,
      )
    )
      break;
    await pause(250);
  }
  const { sessionId } = await request('/session', {
    capabilities: {
      alwaysMatch: { ...caps, 'appium:noReset': true, 'appium:newCommandTimeout': 600 },
      firstMatch: [{}],
    },
  });
  const session = '/session/' + sessionId;
  cleanup.push(() => request(session, undefined, 'DELETE'));
  const isIOS = caps.platformName === 'iOS';
  const selector = (label, partial) =>
    isIOS
      ? {
          using: '-ios predicate string',
          value: partial
            ? 'label CONTAINS "' + label + '"'
            : 'label == "' + label + '" OR name == "' + label + '"',
        }
      : {
          using: 'xpath',
          value: partial
            ? '//*[contains(@text,"' + label + '") or contains(@content-desc,"' + label + '")]'
            : '//*[@text="' + label + '" or @content-desc="' + label + '"]',
        };
  async function find(query, label) {
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      const item = await request(session + '/element', query);
      if (item) return session + '/element/' + item['element-6066-11e4-a52e-4f735466cecf'];
      await pause(300);
    }
    throw new Error('Missing ' + caps.platformName + ' control: ' + label);
  }
  return {
    wait: (label, partial = false) => find(selector(label, partial), label),
    async tap(label, partial = false) {
      const element = await find(selector(label, partial), label);
      await request(element + '/click', {});
    },
    async hidden(label) {
      const deadline = Date.now() + 15000;
      while (await request(session + '/element', selector(label, false))) {
        if (Date.now() > deadline) throw new Error('Control did not close: ' + label);
        await pause(250);
      }
    },
    async approve(code, checkPending) {
      await this.tap('Send key');
      // Match the verification code in the native alert, not in the underlying sheet.
      const detail = isIOS
        ? '//XCUIElementTypeAlert//*[contains(@label,"' + code + '")]'
        : '//*[@resource-id="android:id/message" and contains(@text,"' + code + '")]';
      const button = isIOS
        ? '//XCUIElementTypeAlert//XCUIElementTypeButton[@label="Send key"]'
        : '//*[@resource-id="android:id/button1" and (@text="Send key" or @text="SEND KEY")]';
      await find({ using: 'xpath', value: detail }, 'native pairing code');
      const confirm = await find({ using: 'xpath', value: button }, 'native confirmation');
      checkPending();
      await request(confirm + '/click', {});
      await this.hidden('Send key');
    },
    async fill(value, { secret = false, clear = false } = {}) {
      const query = isIOS
        ? {
            using: '-ios predicate string',
            value: secret
              ? 'type == "XCUIElementTypeSecureTextField" AND visible == 1'
              : '(type == "XCUIElementTypeTextField" OR type == "XCUIElementTypeTextView") AND visible == 1',
          }
        : {
            using: 'xpath',
            value: secret
              ? '//android.widget.EditText[@password="true"]'
              : '//android.widget.EditText',
          };
      const element = await find(query, secret ? 'secure field' : 'text field');
      await request(element + '/click', {});
      if (clear) await request(element + '/clear', {});
      await request(element + '/value', { text: value });
    },
  };
}

export async function startMobile(os, { dir, relay, step }, cleanup) {
  return step(os + ' disposable device and local bundle', async () => {
    await access(binary);
    const hostPort = await serve(os, dir, relay, cleanup);
    const caps = await (os === 'ios' ? ios : android)(dir, hostPort, cleanup);
    const udid = caps['appium:udid'];
    const adb = (...args) =>
      run(path.join(sdk, 'platform-tools/adb'), ['-s', udid, 'shell', 'am', ...args]);
    const boot = () => relay.boots(os);
    const before = boot();
    const ui = await driver(caps, cleanup);
    await until(() => boot() > before, os + ' isolated session', 60000);
    return {
      os,
      ui,
      stop() {
        if (os === 'ios') sim('terminate', udid, id);
        else adb('force-stop', id);
      },
      async launch() {
        const previous = boot();
        if (os === 'ios') sim('launch', udid, id, ...caps['appium:processArguments'].args);
        else adb('start', '-n', id + '/.MainActivity');
        await until(() => boot() > previous, os + ' isolated relaunch', 60000);
        await ui.wait('Chats');
      },
      async send(message) {
        relay.watchPlaintext(message);
        await ui.fill(message);
        await ui.tap('Send');
      },
      async contact(peer) {
        await ui.tap('Contacts');
        await ui.tap('Search user');
        await ui.fill(peer.npub);
        await ui.tap('Search');
        await ui.tap('Add contact');
        await ui.wait('Remove from contacts');
        await ui.tap('Message');
      },
    };
  });
}

export async function onboardMobile(device, { step, relay }) {
  const { os, ui } = device;
  return step(os + ' onboarding and signed declarations', async () => {
    const existing = new Set(events(relay, 10044).map((e) => e.pubkey));
    for (const label of [
      'Create new account',
      'Copy private key',
      'I saved it, continue',
      'Skip for now',
    ])
      await ui.tap(label);
    await ui.wait('No conversations yet');
    const fresh = () => events(relay, 10044).find((e) => !existing.has(e.pubkey));
    await until(fresh, 'new ' + os + ' announcement');
    const key = fresh().pubkey;
    await declarations(relay, key);
    return { ...device, key, npub: nip19.npubEncode(key) };
  });
}

export async function withDevices({ fail }, action) {
  const cleanup = [];
  try {
    await action(cleanup);
  } finally {
    for (const fn of cleanup.reverse()) {
      try {
        await fn();
      } catch {
        fail('Mobile cleanup', 'Could not release a test resource');
      }
    }
  }
}

export async function mobile(os, ctx) {
  const { relay, step, open, privateKey } = ctx;
  return withDevices(ctx, async (cleanup) => {
    const peer = await onboardMobile(await startMobile(os, ctx, cleanup), ctx);
    const desktop = await step(os + ' search and add contacts with Electron', async () => {
      const account = await onboard(await open('peer'), privateKey);
      await declarations(relay, account.key);
      await addContact(account, peer);
      await openChat(account);
      await peer.contact(account);
      return account;
    });
    await step(os + ' encrypted messages with Electron', async () => {
      await peer.send('MobilePing');
      await received(desktop, 'MobilePing');
      await send(desktop, 'DesktopPong');
      await peer.ui.wait('DesktopPong', true);
      checkEncryptedMessages(relay);
    });
  });
}
