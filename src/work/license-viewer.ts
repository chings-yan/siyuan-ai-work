const documents = [
  ['软件许可', 'LICENSE'], ['第三方声明', 'THIRD-PARTY-NOTICES.md'],
  ['隐私说明', 'PRIVACY.md'], ['历史版本许可', 'LICENSE-LEGACY.md'],
] as const;

type Desktop = {
  require?: (name: string) => unknown;
  siyuan?: {config?: {system?: {workspaceDir?: string}}};
};

// Only local, fixed package files. No remote Markdown, HTML or user-chosen paths.
export function installLicenseViewer(root: HTMLDetailsElement, pluginName: string) {
  const doc = root.ownerDocument;
  for (const [label, file] of documents) {
    const section = doc.createElement('details');
    const title = doc.createElement('summary');
    title.textContent = label;
    const body = doc.createElement('pre');
    body.tabIndex = 0;
    body.setAttribute('aria-label', label);
    body.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;max-height:40vh;overflow:auto;user-select:text';
    section.append(title, body);
    root.append(section);
    section.addEventListener('toggle', async () => {
      if (!section.open || section.dataset.loaded) return;
      const host = doc.defaultView as Desktop | null;
      const base = host?.siyuan?.config?.system?.workspaceDir;
      try {
        if (!base || !host?.require || !['siyuan-ai-collab', 'siyuan-hermes-workbench'].includes(pluginName)) throw Error();
        const path = host.require('path') as typeof import('node:path');
        const fs = host.require('fs') as typeof import('node:fs');
        const folder = path.join(base, 'data', 'plugins', pluginName);
        const target = path.join(folder, file);
        const info = await fs.promises.lstat(target);
        if (!info.isFile() || !info.size || info.size > 512 * 1024) throw Error();
        body.textContent = await fs.promises.readFile(target, 'utf8');
        section.dataset.loaded = 'yes';
      } catch {
        body.textContent = '未能读取随附文件。请在安装包中打开 ' + file + '。';
      }
    });
  }
}
