type ChatRuntimeModule = typeof import('./ChatPageRuntime');

let runtimePromise: Promise<ChatRuntimeModule> | null = null;
let loadedRuntime: ChatRuntimeModule['default'] | undefined;

export function getLoadedChatPageRuntime(): ChatRuntimeModule['default'] | undefined {
  return loadedRuntime;
}

export function loadChatPageRuntime(): Promise<ChatRuntimeModule> {
  if (!runtimePromise) {
    runtimePromise = import('./ChatPageRuntime').then((module) => {
      loadedRuntime = module.default;
      return module;
    });
  }
  return runtimePromise;
}
