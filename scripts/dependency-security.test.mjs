import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import decode from 'decode-uri-component';

const require = createRequire(import.meta.url);
const queryString = require('query-string');
const root = fileURLToPath(new URL('../', import.meta.url));

test('the SVG selector compiler can load the ESM parser and match attributes', () => {
  const svgRequire = createRequire(require.resolve('react-native-svg'));
  const { compile } = svgRequire('css-select');
  const matches = compile('circle[fill].active');
  const circle = { type: 'tag', name: 'circle', attribs: { fill: 'blue', class: 'active' } };
  assert.equal(matches(circle), true);
  assert.equal(matches({ ...circle, name: 'rect' }), false);
});

test('the Drizzle TypeScript loader transforms modules with the root esbuild', async () => {
  const drizzleRequire = createRequire(require.resolve('drizzle-kit'));
  const loaderRequire = createRequire(drizzleRequire.resolve('@esbuild-kit/esm-loader'));
  const utilsRequire = createRequire(loaderRequire.resolve('@esbuild-kit/core-utils'));
  assert.equal(utilsRequire.resolve('esbuild'), require.resolve('esbuild'));
  const { transform } = loaderRequire('@esbuild-kit/core-utils');
  const { code } = await transform('export const value: number = 42;', 'sample.ts');
  const result = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  assert.equal(result.value, 42);
});

// A missing patch must fail the test rather than hang the test runner or CI.
function bounded(source) {
  const result = spawnSync(process.execPath, ['--max-old-space-size=128', '-e', source], {
    cwd: root,
    timeout: 3000,
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
}

test('URI decoding preserves query-string behavior and valid UTF-8', () => {
  assert.equal(queryString.parse('q=hello+world%2B').q, 'hello world+');
  assert.equal(decode('%E4%BD%A0%E5%A5%BD%20%F0%9F%98%80'), '你好 😀');
  assert.equal(decode('%25E4'), '%E4');
  assert.equal(decode('%25C2%FF'), '%C2%FF');
  assert.equal(decode('%C2'), '\uFFFD');
  assert.equal(decode('%FE%FF'), '\uFFFD\uFFFD');
  assert.equal(decode('%FF%41%E2%82%AC%'), '%FFA€%');
  assert.throws(() => decode(null), TypeError);
  assert.deepEqual(
    { ...queryString.parse('q=hello+world&tag=%E4%BD%A0&tag=%F0%9F%98%80&empty=&flag') },
    {
      empty: '',
      flag: null,
      q: 'hello world',
      tag: ['你', '😀'],
    },
  );
});

test('malformed percent-encoded URLs finish within a bounded time', () => {
  bounded(`
    const assert = require('node:assert/strict');
    const queryString = require('query-string');
    const input = '%FF'.repeat(20000) + '%41';
    assert.equal(queryString.parse('q=' + input).q, '%FF'.repeat(20000) + 'A');
    const runs = Array.from({ length: 10000 }, (_, index) => '%FF%41' + index).join('-');
    assert.equal(queryString.parse('q=' + runs).q, runs.replace(/%41/g, 'A'));
  `);
});
