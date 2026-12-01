import {registerNativeTab, type NativeTabCallbacks, type NativeTabPlugin} from '../native-tab.ts';

export function registerReaderTab(plugin: NativeTabPlugin, callbacks: NativeTabCallbacks): string {
  return registerNativeTab(plugin,'reader',callbacks);
}
