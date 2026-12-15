// jsdom reads window globals during teardown, when Jest no longer permits
// Expo's lazy getters to load modules. Resolve them inside the test runtime.
if (typeof document !== 'undefined') {
  for (const name of [
    'TextEncoderStream',
    'TextDecoderStream',
    'URL',
    'URLSearchParams',
    'DOMException',
    '__ExpoImportMetaRegistry',
    'structuredClone',
    'fetch',
  ]) {
    Reflect.get(globalThis, name);
  }
}
