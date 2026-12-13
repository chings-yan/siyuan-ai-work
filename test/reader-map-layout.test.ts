import test from 'node:test';
import assert from 'node:assert/strict';
import {mapLayout,CARD_WIDTH,type LayoutCard} from '../src/reader/map-layout.ts';
import {readCanvasViews,type CanvasMode} from '../src/reader/map-canvas-state.ts';
import type {SavedWorkMap} from '../src/reader/work-map-types.ts';

const cards:LayoutCard[]=[{id:'root',height:300},{id:'a',parent:'root',height:360},{id:'aa',parent:'a',height:80},{id:'ab',parent:'a',height:320},{id:'b',parent:'root',height:100},{id:'ba',parent:'b',height:400},{id:'note',parent:'ba',height:240}];
for(const mode of ['structure','tree','outline'] as CanvasMode[])test(mode+' keeps measured cards readable without overlaps or changing parents',()=>{
  const before=JSON.stringify(cards),positions=mapLayout(cards,'root',mode);
  for(const c of cards){const p=positions.get(c.id)!;assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y));
    for(const other of cards){if(c.id===other.id)continue;const q=positions.get(other.id)!;
      assert.ok(p.x+CARD_WIDTH<=q.x||q.x+CARD_WIDTH<=p.x||p.y+c.height<=q.y||q.y+other.height<=p.y,c.id+' overlaps '+other.id);
    }
    if(c.parent){const parent=positions.get(c.parent)!;if(mode==='tree')assert.ok(p.y>parent.y);else assert.ok(p.x>parent.x);}
  }
  assert.equal(JSON.stringify(cards),before);
});
test('views preserve legacy canvas and reject unknown or cross-map records before writing',()=>{
  const map={workId:'work',mapDocumentId:'map',operationId:'operation'} as SavedWorkMap;
  assert.equal(readCanvasViews(undefined,map,true).mode,'free');assert.equal(readCanvasViews(undefined,map).mode,'structure');
  const value=readCanvasViews(undefined,map);value.mode='tree';value.layouts.tree={positions:{root:{x:5,y:9}},view:{x:2,y:3,scale:1}};
  assert.deepEqual(readCanvasViews(value,map),value);
  for(const raw of [{...value,schemaVersion:2},{...value,mapId:'else'},{...value,extra:true},{...value,mode:'constructor'},{...value,layouts:{free:value.layouts.tree}},{...value,layouts:{tree:{...value.layouts.tree,extra:true}}}]){const before=JSON.stringify(raw);assert.throws(()=>readCanvasViews(raw,map));assert.equal(JSON.stringify(raw),before);}
});
