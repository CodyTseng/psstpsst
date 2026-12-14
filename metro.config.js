const { getDefaultConfig } = require('expo/metro-config');
const { withUniwindConfig } = require('uniwind/metro');

const config = getDefaultConfig(__dirname);

// expo-sqlite's web adapter loads wa-sqlite as a WebAssembly asset.
config.resolver.assetExts.push('wasm');
// Original third-party notices remain assets, not JavaScript source strings.
config.resolver.assetExts.push('txt');
const developmentBuild = process.env.EXPO_PUBLIC_APP_ENV === 'development';
// Expo inlines the product environment into modules in release-mode exports.
config.cacheVersion = `${config.cacheVersion ?? ''}:pp-${developmentBuild ? 'dev' : 'prod'}`;

if (developmentBuild) {
  // The gallery reads the current design charter as a bundled asset.
  config.resolver.assetExts.push('md');
} else {
  // Metro collects dependencies before pruning dead branches in routes.
  const resolveRequest = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, name, platform) => {
    if (name === '@/components/design-gallery/DesignGallery' || name === '@/i18n/design-gallery') {
      return { type: 'empty' };
    }
    return (
      resolveRequest?.(context, name, platform) ?? context.resolveRequest(context, name, platform)
    );
  };
}

module.exports = withUniwindConfig(config, {
  cssEntryFile: './src/global.css',
  dtsFile: './src/uniwind-types.d.ts',
});
