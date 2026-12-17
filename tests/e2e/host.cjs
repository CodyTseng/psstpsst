// Copied beside the temporary esbuild output. Never load the installed app.
const { Buffer } = require('node:buffer');
const { app, clipboard, dialog, session, Notification, shell } = require('electron');
const { publicEncrypt } = require('node:crypto');
const { writeFileSync } = require('node:fs');
const path = require('node:path');
const profile = process.env.E2E_PROFILE;
if (!profile || !path.isAbsolute(profile)) throw new Error('Missing test profile');
app.setPath('appData', profile);
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.setAsDefaultProtocolClient = () => false;
app.getSystemLocale = () => 'en-US';
app.getLocale = () => 'en-US';
app.getPreferredSystemLanguages = () => ['en-US'];
Notification.isSupported = () => false;
shell.openExternal = async () => {
  throw new Error('External URL blocked');
};
app.on('ready', () => {
  session.defaultSession.webRequest.onBeforeRequest(({ url }, done) => {
    const allowed =
      url.startsWith(process.env.E2E_ENDPOINT) ||
      /^(app:|file:|devtools:|data:|blob:|psstpsst-file:)/.test(url);
    done({ cancel: !allowed });
  });
});
clipboard.readText = () => '';
clipboard.readBuffer = () => Buffer.alloc(0);
clipboard.availableFormats = () => [];
clipboard.writeText = (text) => {
  if (text.startsWith('nsec1'))
    writeFileSync(
      path.join(profile, 'backup.bin'),
      publicEncrypt(process.env.E2E_PUBLIC_KEY, Buffer.from(text)),
      { mode: 0o600 },
    );
};
app.pairingPrompts = 0;
dialog.showMessageBox = async (...args) => {
  const { buttons, detail, cancelId, title } = args.at(-1);
  if (title === 'Copy private key?' && buttons[0] === 'Copy private key') return { response: 0 };
  if (buttons[1] === 'Send key') {
    app.pairingPrompts++;
    if (!detail || detail !== app.expectedPairingCode) return { response: 0 };
    app.expectedPairingCode = null;
    // Keep the dialog pending until the runner checks the relay for premature transfers.
    return new Promise((resolve) => {
      app.answerPairingPrompt = (approve) => {
        delete app.answerPairingPrompt;
        resolve({ response: approve ? 1 : 0 });
      };
    });
  }
  return { response: cancelId ?? 0 };
};
require('./main.js');
