import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import ignore from 'ignore';

const [mode, ...args] = process.argv.slice(2);
const staged = mode === 'staged';
const review = mode === 'review';
const lint = mode === 'lint' || mode === 'lint:fix' || review || staged;
const format = mode === 'format' || mode === 'format:check' || mode === 'lint:fix' || staged;
const write = format && mode !== 'format:check';
const groups = ['web', 'rust', 'swift', 'native'];
const group = staged ? undefined : args.shift();
if ((!format && !lint) || (!staged && (args.length || (group && !groups.includes(group))))) {
  throw new Error(
    'Expected format, format:check, lint, lint:fix or review and optional group: ' +
      groups.join(', '),
  );
}

// Use the same exclusions for the hook and full checks, including non-JS tools.
const excluded = ignore().add(readFileSync('.prettierignore', 'utf8'));
const paths = staged
  ? args
  : execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    }).split('\0');
const files = paths.filter(
  (path) => path && !excluded.ignores(path) && lstatSync(path, { throwIfNoEntry: false })?.isFile(),
);
const select = (pattern) => files.filter((file) => pattern.test(file));
const enabled = (name) => (group ? group === name : !review || name === 'web');

function run(command, ...params) {
  const result = spawnSync(command, params, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error(`Failed: ${command} ${params.slice(0, 3).join(' ')}`);
    process.exit(result.status ?? 1);
  }
}
const tool = (...params) => run('mise', 'exec', '--', ...params);

function nodeTool(bin, options, inputs) {
  // Windows limits the entire command line to 32K characters.
  const size = process.platform === 'win32' ? 100 : 1000;
  for (let i = 0; i < inputs.length; i += size) {
    run(
      process.execPath,
      resolve('node_modules', bin),
      ...options,
      '--',
      ...inputs.slice(i, i + size),
    );
  }
}

if (enabled('web')) {
  if (review) process.env.PSST_LINT_REVIEW = '1';
  if (lint)
    nodeTool(
      'eslint/bin/eslint.js',
      mode === 'lint:fix' ? ['--fix'] : [],
      select(/\.(?:[cm]?js|tsx?)$/),
    );
  if (format)
    nodeTool(
      'prettier/bin/prettier.cjs',
      write ? ['--write', '--log-level', 'warn'] : ['--check'],
      select(/\.(?:[cm]?js|tsx?|css|md|json|ya?ml)$/),
    );
}

if (enabled('rust')) {
  const manifests = new Set();
  for (const file of select(/\.rs$/)) {
    const manifest = file.split('/src/')[0] + '/Cargo.toml';
    manifests.add(manifest);
    if (staged) {
      const edition = readFileSync(manifest, 'utf8').match(/^edition\s*=\s*"(\d+)"/m)[1];
      run('rustfmt', '--edition', edition, '--config', 'skip_children=true', file);
    }
  }
  for (const manifest of manifests) {
    if (format && !staged)
      run('cargo', 'fmt', '--manifest-path', manifest, ...(write ? [] : ['--', '--check']));
    const host = process.platform === 'win32' ? 'windows' : process.platform;
    if (lint && dirname(manifest).endsWith('/' + host)) {
      run(
        'cargo',
        'clippy',
        '--manifest-path',
        manifest,
        '--locked',
        '--all-targets',
        '--',
        '-D',
        'warnings',
      );
    }
  }
}

if (enabled('swift')) {
  const swift = select(/\.swift$/);
  if (swift.length && process.platform === 'darwin') {
    if (format)
      run(
        'xcrun',
        'swift-format',
        ...(write ? ['format', '--in-place'] : ['lint', '--strict']),
        ...swift,
      );
    if (lint) tool('swiftlint', 'lint', '--quiet', ...swift);
  } else if (swift.length) {
    console.warn('Swift checks run on macOS in CI.');
  }
}

if (enabled('native')) {
  const clang = select(/\.(?:c|cc|cpp|h|hpp|m|mm)$/);
  if (clang.length && format)
    tool('uvx', 'clang-format@20.1.8', ...(write ? ['-i'] : ['--dry-run', '--Werror']), ...clang);
  // Analyze portable C with its real headers. JNI and Apple targets need their SDK build flags.
  const portable = clang.filter((file) => /\/(common|shared)\/[^/]+\.c$/.test(file));
  if (portable.length && lint) {
    const sdk =
      process.platform === 'darwin'
        ? [
            '-isysroot',
            execFileSync('xcrun', ['--sdk', 'macosx', '--show-sdk-path'], {
              encoding: 'utf8',
            }).trim(),
          ]
        : [];
    tool(
      'uvx',
      'clang-tidy@20.1.0',
      ...portable,
      '--',
      '-std=c11',
      '-Imodules/expo-noise/vendor/noise-c/include',
      ...sdk,
    );
  }
  const kotlin = select(/\.kt$/);
  if (kotlin.length) {
    tool('ktlint', '--relative', ...(write ? ['-F'] : []), ...kotlin);
    if (lint) tool('detekt-cli', '--config', 'detekt.yml', '--input', kotlin.join(','));
  }
  const python = select(/\.py$/);
  if (python.length) {
    if (lint) tool('ruff', 'check', ...(mode === 'lint:fix' ? ['--fix'] : []), ...python);
    if (format) tool('ruff', 'format', ...(write ? [] : ['--check']), ...python);
  }
  const shell = select(/\.sh$/);
  if (shell.length) {
    if (format) tool('shfmt', '-i', '2', write ? '-w' : '-d', ...shell);
    if (lint) tool('shellcheck', '--severity=warning', ...shell);
  }
  const ps = select(/\.ps1$/);
  if (ps.length) tool('pwsh', '-NoProfile', '-File', 'scripts/quality.ps1', mode, ...ps);
}
