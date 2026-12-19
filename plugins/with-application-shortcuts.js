const { withMainActivity } = require('@expo/config-plugins');

const marker = '// @generated begin with-application-shortcuts';

function applyApplicationShortcuts(source) {
  if (source.includes(marker)) return source;
  const declaration = /class MainActivity\s*:\s*ReactActivity\(\)\s*\{/;
  if (!declaration.test(source) || /override fun onNewIntent\s*\(/.test(source))
    throw new Error('with-application-shortcuts: check MainActivity.onNewIntent');
  return source.replace(
    declaration,
    (match) => `${match}
  ${marker}
  override fun onNewIntent(intent: android.content.Intent) {
    // React may still be starting. Keep the latest shortcut for the first foreground read.
    if (intent.action == chat.psstpsst.app.napplet.APPLICATION_SHORTCUT_ACTION) setIntent(intent)
    super.onNewIntent(intent)
  }
  // @generated end with-application-shortcuts
`,
  );
}

module.exports = (config) =>
  withMainActivity(config, (result) => {
    if (result.modResults.language !== 'kt')
      throw new Error('with-application-shortcuts: expected Kotlin MainActivity');
    result.modResults.contents = applyApplicationShortcuts(result.modResults.contents);
    return result;
  });
module.exports.applyApplicationShortcuts = applyApplicationShortcuts;
