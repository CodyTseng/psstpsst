import { build } from 'esbuild';
import { _electron as electron } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdir, copyFile, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

export async function prepare(dir, endpoint) {
  const dist = path.join(dir, 'desktop/dist');
  const renderer = path.join(dist, 'renderer');
  await symlink(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  await symlink(path.join(root, 'assets'), path.join(dir, 'assets'), 'junction');
  await build({
    absWorkingDir: root,
    entryPoints: [
      'main',
      'preload',
      'database-worker',
      'key-vault-worker',
      'noise-worker',
      'security-input-preload',
      'napplet-preload',
    ].map((f) => 'desktop/' + f + '.ts'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    outdir: dist,
    external: ['electron', 'electron-updater', 'better-sqlite3', 'sharp'],
  });
  await copyFile(new URL('./host.cjs', import.meta.url), path.join(dist, 'host.cjs'));
  execFileSync(
    process.execPath,
    [
      'node_modules/expo/bin/cli',
      'export',
      '--platform',
      'web',
      '--max-workers',
      '3',
      '--output-dir',
      renderer,
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        EXPO_NO_BUNDLE_SPLITTING: '1',
        EXPO_NO_DOTENV: '1',
        EXPO_OFFLINE: '1',
        EXPO_PUBLIC_APP_ENV: 'development',
        CI: '1',
      },
      timeout: 180000,
    },
  );
  const index = path.join(renderer, 'index.html');
  const html = await readFile(index, 'utf8');
  await writeFile(index, html.replace('<head>', '<head><script src="/local-network.js"></script>'));
  await writeFile(
    path.join(renderer, 'local-network.js'),
    `
    globalThis.WebSocket=class extends WebSocket {
      constructor(url,protocols){super(${JSON.stringify(endpoint)}+encodeURIComponent(String(url)),protocols)}
    };
    Object.defineProperty(navigator,'language',{value:'en-US'});
    Object.defineProperty(navigator,'languages',{value:['en-US']});
  `,
  );
}

export async function launch(dir, name, endpoint, publicKey) {
  const profile = path.join(dir, name);
  await mkdir(profile, { recursive: true });
  const app = await electron.launch({
    args: [
      '--lang=en-US',
      '--use-mock-keychain',
      '--user-data-dir=' + profile,
      path.join(dir, 'desktop/dist/host.cjs'),
    ],
    cwd: dir,
    env: {
      ...process.env,
      PSSTPSST_RENDERER_URL: '',
      E2E_PROFILE: profile,
      E2E_ENDPOINT: endpoint,
      E2E_PUBLIC_KEY: publicKey,
    },
    timeout: 20000,
  });
  try {
    const page = await app.firstWindow({ timeout: 15000 });
    page.setDefaultTimeout(10000);
    return { app, page, profile };
  } catch (error) {
    await app.close();
    throw error;
  }
}
