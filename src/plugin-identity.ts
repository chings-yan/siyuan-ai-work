import manifest from '../plugin.json';

export const publicPluginName = 'siyuan-ai-collab';
export const publicWorkIcon = 'iconSiyuanAICollab';

// Keep the full marketplace title out of compact tabs and toolbar labels.
export const workbenchName = manifest.displayName.default;
const listing = manifest.displayName['zh-CN'] || workbenchName;
export const workbenchSubtitle = listing.startsWith(workbenchName + ' ') ? listing.slice(workbenchName.length + 1) : '';

/** SiYuan assigns Plugin.name from the installation directory before field initialization. */
export function pluginIdentity(runtimeName?: string) {
  const name = runtimeName || manifest.name;
  const key = encodeURIComponent(name);
  const label = manifest.name === publicPluginName ? workbenchName : listing;
  const displayName = name === manifest.name ? label : `${label} · ${name}`;
  const official = name === publicPluginName;
  // SiYuan stores the concatenated dock type and the Work tab's icon in its own layout.
  const dockType = official ? publicPluginName : key + '-chat';
  return {
    name, key, displayName, dockType, dockId: name + dockType,
    iconId: official ? publicWorkIcon : 'icon-' + key, floatingPanelId: key + '-panel',
    dockTitle: displayName + ' · 工作对话', workTitle: displayName + ' · Work', readerTitle: displayName + ' · Reader',
    todosToolbarId: key + '-todos-toolbar', todosIconId: 'icon-' + key + '-todos',
    workToolbarId: official ? undefined : key + '-work-toolbar', readerToolbarId: key + '-reader-toolbar', focusToolbarId: key + '-focus-toolbar', focusIconId: 'icon-' + key + '-pomodoro', readerCommand: key + '-open-reader',
  };
}

export function markPluginRoot(element: HTMLElement, name?: string): void {
  element.dataset.hermesPlugin = pluginIdentity(name).key;
}

/** Bind each authored selector to the element it styles, including body-level dialogs and their roots. */
export function scopePluginStyles(css: string, name?: string): string {
  const {key} = pluginIdentity(name);
  const root = `[data-hermes-plugin="${key}"]`;
  const scopeSelector = (selector: string) => {
    const target = selector.trim();
    const onRoot = target.replace(/^([-\w]+|\*)?/, tag => tag + root);
    return onRoot + ',' + root + ' ' + target;
  };
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\bsac-thinking(?=[ {])/g, key + '-thinking')
    .replace(/[^{}]+(?=\{)/g, prelude => {
      const list = prelude.trim();
      if (list.startsWith('@') || /^(?:from|to|[\d.]+%)(?:\s*[, ]|$)/.test(list)) return prelude;
      // Commas inside functional pseudo-classes or attribute selectors stay in one selector.
      const selectors: string[] = [];
      let start = 0, depth = 0;
      for (let i = 0; i < list.length; i++) {
        if (list[i] === '(' || list[i] === '[') depth++;
        if (list[i] === ')' || list[i] === ']') depth--;
        if (list[i] === ',' && depth === 0) {selectors.push(scopeSelector(list.slice(start, i))); start = i + 1;}
      }
      selectors.push(scopeSelector(list.slice(start)));
      return selectors.join(',\n');
    });
}
