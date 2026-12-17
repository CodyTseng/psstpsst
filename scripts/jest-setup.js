/* global jest */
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

// Page tests don't run the Android UI thread. Keep the scroll ref and callbacks
// intact without requiring every page's mock to implement animated scroll hooks.
// The indicator tests opt back into the real component.
jest.mock('@/components/common/AnimatedPageScroll', () => {
  const { Platform, ScrollView } = jest.requireActual('react-native');
  if (Platform.OS !== 'android')
    return jest.requireActual('@/components/common/AnimatedPageScroll');
  const { createElement } = jest.requireActual('react');
  return {
    AndroidScroll: ({ form: Form = ScrollView, ...props }) => createElement(Form, props),
  };
});
