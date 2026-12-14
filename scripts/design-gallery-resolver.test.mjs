import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

test('production Metro excludes development gallery and locale modules on every platform', () => {
  execFileSync(
    process.execPath,
    [
      '-e',
      `
    const assert = require('node:assert/strict');
    const path = require('node:path');
    const { resolver } = require('./metro.config');
    const modules = ['@/components/design-gallery/DesignGallery', '@/i18n/design-gallery'];
    for (const platform of ['android', 'ios', 'web']) {
      for (const name of modules) {
        const context = {
          originModulePath: path.resolve(name.startsWith('@/i18n/')
            ? 'src/i18n/core.ts' : 'src/app/(app)/design-gallery.tsx'),
          resolveRequest() {
            assert.fail('Production gallery dependency reached the default resolver: ' + name);
          },
        };
        assert.deepEqual(resolver.resolveRequest(context, name, platform), { type: 'empty' });
      }
    }
    assert.ok(!resolver.assetExts.includes('md'));
  `,
    ],
    {
      cwd: projectRoot,
      env: { ...process.env, EXPO_PUBLIC_APP_ENV: 'production', NODE_ENV: 'production' },
      stdio: 'pipe',
    },
  );
});
