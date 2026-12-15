import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = path.join(projectRoot, 'desktop', 'dist', 'renderer');
const expoCli = path.join(projectRoot, 'node_modules', 'expo', 'bin', 'cli');

await fs.rm(outputDirectory, { recursive: true, force: true });
await fs.mkdir(outputDirectory, { recursive: true });

execFileSync(
  process.execPath,
  [expoCli, 'export', '--platform', 'web', '--output-dir', outputDirectory],
  {
    cwd: projectRoot,
    stdio: 'inherit',
    env: { ...process.env, EXPO_NO_BUNDLE_SPLITTING: '1' },
  },
);

// Keep the desktop entry and its hashed workers from the same Metro export.
// A second export:embed pass generates different worker URLs.
const htmlPath = path.join(outputDirectory, 'index.html');
const html = await fs.readFile(htmlPath, 'utf8');
const entries = [
  ...html.matchAll(/<script src="(\/_expo\/static\/js\/web\/[^"]+)" defer><\/script>/g),
];
if (entries.length !== 1) throw new Error('Expected one Expo renderer entry');
const entry = entries[0][1];
await fs.rename(path.join(outputDirectory, entry), path.join(outputDirectory, 'renderer.js'));
await fs.writeFile(htmlPath, html.replace(entry, '/renderer.js'));
