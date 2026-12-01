import type {Custom, Plugin} from 'siyuan';
import {publicPluginName, publicWorkIcon} from './plugin-identity.ts';

export type NativeTabPlugin = Pick<Plugin,'name'|'models'|'addTab'> & Partial<Pick<Plugin,'app'|'getOpenedTab'>>;
export type NativeTabCallbacks = Omit<Parameters<Plugin['addTab']>[0],'type'>;
const provenance = Symbol.for('hermes-workbench.native-tab.v1');
type NativeCustom = Custom & {[provenance]?: string};

export function hasCompetingTabFactory(plugin: NativeTabPlugin, id: string): boolean {
  return plugin.app?.plugins?.some(other => other.name !== plugin.name && Object.hasOwn(other.models, id)) === true;
}

// 0.3.29 left its live Work panel on the native tab after unloading. It never stored a payload.
function isPublicWorkFromPreviousRelease(model: NativeCustom): boolean {
  if (model.type !== publicPluginName + 'ai-work-home' || model[provenance] !== undefined ||
      model.tab.icon !== publicWorkIcon || model.element !== model.tab.panelElement ||
      !model.element.querySelector(':scope > .sac-work-page > .sac-page-inner > header.sac-page-header')) return false;
  const data = Object.getOwnPropertyDescriptor(model, 'data');
  if (!data) return true;
  if (!Object.hasOwn(data, 'value')) return false;
  return data.value === undefined || (data.value !== null && typeof data.value === 'object' &&
    Object.getPrototypeOf(data.value) === Object.prototype && Reflect.ownKeys(data.value).length === 0);
}

/** Use the native constructor and focus binding under a key that cannot start with an installed plugin name. */
export function registerNativeTab(plugin: NativeTabPlugin, kind: 'reader'|'work', callbacks: NativeTabCallbacks): string {
  const id = ':hermes-' + kind + ':v1:' + encodeURIComponent(plugin.name);
  const type = kind === 'reader' ? 'hermes-reader-v1' : 'ai-work-home';
  function init(this: NativeCustom) {
    this.type = id;
    Object.defineProperty(this, provenance, {value:id});
    callbacks.init.call(this);
  }
  const factory = plugin.addTab({...callbacks, type, init});
  if (typeof factory !== 'function') return id; // Mobile and settings windows have no native center tab factory.
  plugin.models[id] = factory;

  // 3.8.10 keeps live Custom objects on hot reload. Query the host's owned models only.
  // 3.8.4 removed the first occurrence of the plugin name from each getOpenedTab bucket.
  const opened = plugin.getOpenedTab?.();
  const current: NativeCustom[] = opened?.[id] ?? opened?.[id.replace(plugin.name,'')] ?? [];
  const legacy = kind === 'work' && plugin.name === publicPluginName ? opened?.[type] ?? [] : [];
  for (const model of new Set<NativeCustom>([...current, ...legacy])) {
    if (model.tab?.model !== model || model.init === init) continue;
    if (model.type !== id || model[provenance] !== id) {
      if (!legacy.includes(model) || !isPublicWorkFromPreviousRelease(model)) continue;
      // Older hosts selected getOpenedTab entries by key alone. A second active factory makes that key inconclusive.
      if (hasCompetingTabFactory(plugin, model.type)) continue;
      model.data = {};
    }
    // Reuse the native model and its focus listener. Replace every lifecycle hook, including removed hooks.
    for (const event of ['beforeDestroy','destroy','resize','update'] as const) {
      const handler = callbacks[event];
      if (handler) model[event] = handler;
      else Reflect.deleteProperty(model,event);
    }
    model.init = init;
    init.call(model);
  }
  return id;
}
