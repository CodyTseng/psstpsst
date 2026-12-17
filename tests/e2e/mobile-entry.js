// Only the temporary simulator server builds this entry. Do not put E2E
// switches in the application's entry point or production environment.
const { Platform } = require('react-native');
const { createExpoAdapters } = require('../../src/platform/expo');
const { initPlatformAdapters } = require('../../src/platform/registry');
const endpoint = globalThis.localTestRelay;
if (!/^ws:\/\/(127\.0\.0\.1|10\.0\.2\.2):\d+\/[a-f0-9-]+\/$/.test(endpoint)) {
  throw new Error('Missing local relay');
}
globalThis.WebSocket = class extends WebSocket {
  constructor(url, protocols) {
    super(endpoint + encodeURIComponent(String(url)), protocols);
  }
};
globalThis.fetch = async () => {
  throw new Error('Offline test');
};
const open = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (method, url, ...args) {
  if (/^https?:/i.test(String(url))) throw new Error('Offline test');
  return open.call(this, method, url, ...args);
};
const ports = createExpoAdapters();
initPlatformAdapters({
  ...ports,
  localization: { ...ports.localization, preferredLanguageTag: () => 'en-US' },
  keyVault: { ...ports.keyVault, backupIdentity: async () => true },
  pushNotifications: { ...ports.pushNotifications, isAvailable: () => false },
  notifications: { ...ports.notifications, isAvailable: () => false },
});
// Never create an identity before the runner has verified this private route.
new WebSocket('test:ready:' + Platform.OS);
require('../../index');
