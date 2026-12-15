import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);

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
