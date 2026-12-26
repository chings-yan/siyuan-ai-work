import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {CanvasPalette} from '../src/reader/map-studio.ts';
import {scopePluginStyles} from '../src/plugin-identity.ts';
import {READER_CSS} from '../src/reader/styles.ts';
import {READER_GENERATION_SETTINGS_CSS} from '../src/reader/generation-settings-styles.ts';
import {GUIDE_REVISION_CSS} from '../src/reader/guide-revision-dialog.ts';
import {PDF_JOBS_CSS} from '../src/reader/pdf-jobs-panel.ts';

test('the Reader, dialogs and both canvas surfaces share live host colors without shadowing theme variables',()=>{
  const css=scopePluginStyles(READER_CSS+READER_GENERATION_SETTINGS_CSS+GUIDE_REVISION_CSS+PDF_JOBS_CSS,'siyuan-ai-collab');
  assert.doesNotMatch(css,/#[a-f0-9]{3,8}\b|\b(?:rgba?|hsla?)\(|\bcolor-scheme\s*:|--b3-[\w-]+\s*:/i);
  assert.match(css,/--reading-tint:\s*var\(--b3-theme-primary\)/);
  assert.match(css,/--desk:\s*color-mix\(in srgb,var\(--b3-theme-primary\)/);
  assert.match(css,/--desk:\s*var\(--b3-theme-background\)/);
  assert.doesNotMatch(css,/\.hermes-reader\s+\*\s*\{|\.reader-toolbar-more[^{}]*summary::before/);
});

test('canvas tone still restores and saves the original per-user setting',async()=>{
  const dom=new JSDOM('<main><div class="reader-canvas-tools"></div></main>');
  try{
    const host=dom.window.document.querySelector('main')!;
    const data=new Map<string,unknown>([['reader-canvas-color-v1',{version:1,dark:false}]]);
    const palette=new CanvasPalette(host,{loadData:k=>data.get(k),saveData:(k,v)=>data.set(k,v)});
    palette.mount(host);
    const button=host.querySelector('button')!;
    await new Promise<void>(resolve=>setImmediate(resolve));
    assert.equal(host.dataset.canvasPalette,'paper');
    assert.equal(button.getAttribute('aria-pressed'),'false');
    button.click();
    await new Promise<void>(resolve=>setImmediate(resolve));
    assert.equal(host.dataset.canvasPalette,'ink');
    assert.equal(button.getAttribute('aria-pressed'),'true');
    assert.deepEqual([...data],[['reader-canvas-color-v1',{version:1,dark:true}]]);
  }finally{dom.window.close();}
});
