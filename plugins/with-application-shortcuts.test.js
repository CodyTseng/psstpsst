const { expect, it } = require('@jest/globals');
const { applyApplicationShortcuts } = require('./with-application-shortcuts');

it('retains shortcut launches before React receives the new intent and patches only once', () => {
  const source = 'class MainActivity : ReactActivity() {\n}';
  const result = applyApplicationShortcuts(source);
  expect(result).toContain(
    'APPLICATION_SHORTCUT_ACTION) setIntent(intent)\n    super.onNewIntent(intent)',
  );
  expect(applyApplicationShortcuts(result)).toBe(result);
  expect(() =>
    applyApplicationShortcuts(source.replace('{', '{ override fun onNewIntent(')),
  ).toThrow('onNewIntent');
});
