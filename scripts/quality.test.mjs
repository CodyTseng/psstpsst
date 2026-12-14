import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

const staged = (...files) =>
  execFileSync(process.execPath, ['scripts/quality.mjs', 'staged', ...files]);

test('the staged runner formats only the supplied paths, including paths with spaces', (t) => {
  const dir = mkdtempSync('quality-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const selected = join(dir, 'selected file.json');
  const other = join(dir, 'untouched.json');
  const unformatted = '{"active":true}';
  for (const file of [selected, other]) writeFileSync(file, unformatted);
  staged(selected);
  assert.equal(readFileSync(selected, 'utf8'), '{ "active": true }\n');
  assert.equal(readFileSync(other, 'utf8'), unformatted);
});

test('staged checks leave pinned sources, generated assets and migrations alone', (t) => {
  const paths = [
    'src/lib/napp/vendor/ui.ts',
    'src/generated/licenses/assets.ts',
    'src/i18n/native/vault-consent.json',
    'modules/expo-crypto-accelerator/ios/VaultConsent.json',
    'modules/expo-crypto-accelerator/android/src/main/res/raw/psst_vault_consent.json',
    'src/lib/napp/ui.generated.ts',
    'src/db/migrations/migrations.js',
    'modules/expo-noise/vendor/noise-c/src/protocol/errors.c',
    'modules/expo-crypto-accelerator/android/src/main/cpp/secp256k1/src/secp256k1.c',
    'modules/expo-crypto-accelerator/shared/scrypt/sha256.c',
  ];
  // A broken ignore rule must never rewrite real upstream files during a test.
  const dir = mkdtempSync(join(tmpdir(), 'quality-exclusions-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  copyFileSync('.prettierignore', join(dir, '.prettierignore'));
  for (const file of paths) {
    mkdirSync(join(dir, dirname(file)), { recursive: true });
    writeFileSync(join(dir, file), 'unchanged');
  }
  execFileSync(process.execPath, [resolve('scripts/quality.mjs'), 'staged', ...paths], {
    cwd: dir,
    env: { ...process.env, PATH: '' },
  });
  for (const file of paths) assert.equal(readFileSync(join(dir, file), 'utf8'), 'unchanged');
});

test('Git keeps formatted files and the commit hook on LF with autocrlf enabled', () => {
  const paths = [
    'babel.config.js',
    'src/app/example.tsx',
    'scripts/quality.mjs',
    'scripts/windows-build-diagnostics.ps1',
    'desktop/native/proximity/linux/build.sh',
    '.husky/pre-commit',
  ];
  const attributes = execFileSync(
    'git',
    ['-c', 'core.autocrlf=true', 'check-attr', 'eol', '--', ...paths],
    { encoding: 'utf8' },
  );
  assert.deepEqual(
    attributes.trim().split(/\r?\n/),
    paths.map((path) => path + ': eol: lf'),
  );
});
