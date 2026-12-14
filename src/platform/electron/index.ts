import { electronNappletAdapter } from './napplet';
import { electronImageCacheAdapter } from './image-cache';
import { getDialogPresenter } from '../dialog-presenter';
import { electronBundledNoticesAdapter } from './bundled-notices';
import { base64 } from '@scure/base';
import type { PlatformAdapters } from '../ports';
import { getElectronBridge } from './bridge';
import { electronDatabaseAdapter } from './database';
import { electronFileSystemAdapter } from './file-system';
import { electronFileSaverAdapter } from './file-saver';
import { electronVideoThumbnailAdapter } from './video-thumbnail';

export { installElectronScrollbarVisibility } from './scrollbar-visibility';

export function createElectronAdapters(): PlatformAdapters {
  const bridge = getElectronBridge();
  let appState: 'active' | 'background' = document.hidden ? 'background' : 'active';
  const appStateListeners = new Set<(state: 'active' | 'background') => void>();
  document.addEventListener('visibilitychange', () => {
    appState = document.hidden ? 'background' : 'active';
    for (const listener of appStateListeners) listener(appState);
  });

  const notifyNetwork = (listener: (state: { isConnected: boolean }) => void) =>
    listener({ isConnected: navigator.onLine });

  return {
    pushNotifications: {
      isAvailable: () => false,
      getDevice: async () => null,
      unregister: async () => {},
      addTokenChangedListener: () => () => {},
    },
    screenOrientation: { setVideoActive: async () => {} },
    napplet: electronNappletAdapter,
    bundledNotices: electronBundledNoticesAdapter,
    appUpdate: {
      isHost: bridge.appUpdate?.isHost ?? false,
      openWindow: () => bridge.appUpdate.openWindow(),
      closeWindow: () => bridge.appUpdate.closeWindow(),
      skipVersion: () => bridge.appUpdate.skipVersion(),
      check: () => bridge.appUpdate.check(),
      getStatus: () => bridge.appUpdate.getStatus(),
      download: () => bridge.appUpdate.download(),
      install: () => bridge.appUpdate.install(),
      addStatusListener: (listener) => bridge.appUpdate.onStatus(listener),
    },
    confirmationDialog: {
      // Prefer the renderer presenter (design-system dialog with role-styled
      // buttons); the native main-process message box remains the fallback
      // before the root dialog host mounts.
      confirm: (options) =>
        getDialogPresenter()?.confirm(options) ?? bridge.dialogs.confirm(options),
      notify: (options) => getDialogPresenter()?.notify(options) ?? bridge.dialogs.notify(options),
    },
    database: electronDatabaseAdapter,
    get localRelayEvents() {
      return getElectronBridge().localRelayEvents;
    },
    security: bridge.security,
    keyVault: bridge.keyVault,
    imageCache: electronImageCacheAdapter,
    fileSystem: electronFileSystemAdapter,
    fileDrop: {
      registerTarget: () => ({ remove() {} }),
    },
    fileSaver: electronFileSaverAdapter,
    videoThumbnail: electronVideoThumbnailAdapter,
    deviceCrypto: bridge.deviceCrypto,
    noise: bridge.noise,
    deepLink: {
      takePendingUrl: () => bridge.deepLink.takePendingUrl(),
      addListener: (listener) => bridge.deepLink.onAvailable(listener),
    },
    unreadIndicator: {
      async setCount(count) {
        return bridge.tray.setUnreadCount(count).then(
          () => true,
          () => false,
        );
      },
    },
    windowChrome: {
      getAppearance: () => bridge.windowChrome.getAppearance(),
      addAppearanceListener: (listener) => bridge.windowChrome.onAppearance(listener),
      getFocusState: async () => bridge.windowFocus.isFocused(),
      addFocusListener: (listener) => bridge.windowFocus.onChange(listener),
      setTitle: (title) => bridge.windowChrome.setTitle(title),
      setTheme: (theme) => bridge.windowChrome.setTheme(theme),
      setScreenshotPreview: (enabled) => bridge.windowChrome.setScreenshotPreview(enabled),
    },
    proximityTransport: {
      isAvailable: () => bridge.proximity.isAvailable(),
      requestPermissions: () => bridge.proximity.requestPermissions(),
      startAdvertisingAsync: (profile) => bridge.proximity.startAdvertising(base64.encode(profile)),
      updateProfileAsync: (profile) => bridge.proximity.updateProfile(base64.encode(profile)),
      preferPeripheralAsync: (endpointId) => bridge.proximity.preferPeripheral(endpointId),
      disconnectAsync: (endpointId) => bridge.proximity.disconnect(endpointId),
      startScanAsync: (scanDurationMs) => bridge.proximity.startScan(scanDurationMs),
      stopScanAsync: () => bridge.proximity.stopScan(),
      stopSessionAsync: () => bridge.proximity.stopSession(),
      refreshPeerProfileAsync: (endpointId) => bridge.proximity.refreshPeerProfile(endpointId),
      sendAsync: (endpointId, payload) => bridge.proximity.send(endpointId, base64.encode(payload)),
      addListener(name, listener) {
        const remove = bridge.proximity.onEvent((eventName, event) => {
          if (eventName !== name) return;
          if (name === 'onPeer' && typeof event.profile === 'string') {
            listener({ ...event, profile: base64.decode(event.profile) });
            return;
          }
          if (name === 'onMessage' && typeof event.payload === 'string') {
            listener({ ...event, payload: base64.decode(event.payload) });
            return;
          }
          listener(event);
        });
        return { remove };
      },
    },
    cryptoAccelerator: {
      isAvailable: () => false,
      getNip44ConversationKey: () => Promise.resolve(null),
      verifySchnorr: () => null,
    },
    notifications: {
      isAvailable: () => bridge.notifications.isSupported(),
      // Notify whenever the user isn't looking at the app: the window hidden
      // (tray) or visible but unfocused. The cached bridge value combines both
      // states even though its legacy API name refers only to focus.
      shouldNotifyNow: () => !bridge.windowFocus.isFocused(),
      addUserReturnedListener(listener) {
        return bridge.windowFocus.onChange((focused) => {
          if (focused) listener();
        });
      },
      hasPermission: () => bridge.notifications.hasPermission(),
      ensurePermission: () => bridge.notifications.ensurePermission(),
      openSettings: () => bridge.notifications.openSettings(),
      setDefaultHandler() {},
      present: (content) => bridge.notifications.show(content),
      dismissAll: () => bridge.notifications.dismissAll(),
    },
    backgroundTask: {
      defineTasks(_names, run) {
        bridge.backgroundTask.setRunner(() => run({ signal: new AbortController().signal }));
      },
      register: (minimumIntervalMinutes) => bridge.backgroundTask.register(minimumIntervalMinutes),
      unregister: () => bridge.backgroundTask.unregister(),
    },
    backgroundMessaging: {
      isAvailable: () => false,
      isBatteryOptimizationExempt: () => Promise.resolve(true),
      requestBatteryOptimizationExemption: () => Promise.resolve(false),
      addPulseListener: () => () => {},
      schedulePulse: async () => {},
      start: () => Promise.resolve(false),
      stop: () => Promise.resolve(),
    },
    zipArchive: {
      isAvailable: () => Promise.resolve(true),
      zip: (sourcePath, targetPath) => bridge.zip.create(sourcePath, targetPath),
      unzip: (sourcePath, targetPath) => bridge.zip.extract(sourcePath, targetPath),
      getUncompressedSize: (archivePath) => bridge.zip.uncompressedSize(archivePath),
      addProgressListener(listener) {
        const remove = bridge.zip.onProgress(listener);
        return { remove };
      },
    },

    mediaLibrary: {
      requestWritePermission: () => Promise.resolve(true),
      saveToLibrary: (uri) => bridge.dialogs.saveMedia(uri),
    },
    clipboard: {
      writeText: (text) => bridge.clipboard.writeText(text),
      readText: () => bridge.clipboard.readText(),
      canCopyAttachment: () => true,
      copyAttachment: (uri, options) => bridge.clipboard.copyAttachment(uri, options),
    },
    sharing: {
      isAvailable: () => Promise.resolve(true),
      async share(uri) {
        const encodedName = uri.split('/').pop() ?? 'psstpsst-export';
        let name = encodedName;
        try {
          name = decodeURIComponent(encodedName);
        } catch {
          // Keep malformed external filenames opaque instead of failing sharing.
        }
        await bridge.dialogs.shareFile(uri, name);
      },
    },
    networkState: {
      getState: () => Promise.resolve({ isConnected: navigator.onLine }),
      addStateListener(listener) {
        window.addEventListener('online', () => notifyNetwork(listener));
        window.addEventListener('offline', () => notifyNetwork(listener));
      },
    },
    imageManipulator: {
      async getDimensions(uri) {
        const image = new Image();
        image.src = uri;
        await image.decode();
        return { width: image.naturalWidth, height: image.naturalHeight };
      },
      async renderAndSave(uri, options) {
        if (uri.startsWith('psstpsst-file://')) return bridge.image.renderAndSave(uri, options);
        const cacheUri = `${await bridge.fileSystem.cacheDirectoryUri()}image-input-${await bridge.deviceCrypto.randomUUID()}`;
        const response = await fetch(uri);
        if (!response.ok) throw new Error(`Unable to stage image (${response.status})`);
        await bridge.fileSystem.writeBytes(cacheUri, new Uint8Array(await response.arrayBuffer()));
        try {
          return await bridge.image.renderAndSave(cacheUri, options);
        } finally {
          await bridge.fileSystem.delete(cacheUri, true);
        }
      },
    },
    documentPicker: {
      pickDocument: ({ type }) => bridge.dialogs.pickDocument(type),
    },
    appState: {
      currentState: () => appState,
      addChangeListener(listener) {
        appStateListeners.add(listener);
        return () => appStateListeners.delete(listener);
      },
    },
    urlOpener: {
      openApprovedBrowserUrl: (url) =>
        bridge.system.openApprovedBrowserUrl(url).then(
          () => true,
          () => false,
        ),
      openExternalUrl: (url) =>
        bridge.system.openExternalUrl(url).then(
          () => true,
          () => false,
        ),
    },
    localization: {
      dateTimeSettings: () => bridge.system.dateTimeSettings(),
      addChangeListener: (listener) =>
        bridge.windowFocus.onChange((focused) => {
          if (focused) listener();
        }),
      preferredLanguageTag: () => navigator.languages[0] ?? null,
    },
    audioSession: {
      setPlaybackMode: () => Promise.resolve(),
      setRecordingMode: () => Promise.resolve(),
    },
  };
}
