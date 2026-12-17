import assert from 'node:assert/strict';
import {ReaderKernel} from '../../src/reader/kernel.ts';
import {fixture} from './reader-native-fixture.ts';

export function nativePdf(initialNotes?:'outline'){
  const f=fixture(initialNotes), assets=new Map<string,{file:File;name:string}>(), uploads:string[]=[];
  const response=(data:unknown)=>new Response(JSON.stringify({code:0,msg:'',data}));
  const state={lostUpload:false,lostUpdate:0,wrongBytes:false,wrongReceipt:'',rawStatus:200,afterUpload:()=>{}};
  const transport=new ReaderKernel(async(input,init)=>{
    const url=String(input);
    if(url==='/api/asset/upload'){
      assert.equal(init?.method,'POST');
      assert.equal(init?.credentials,'same-origin');
      assert.equal(init?.redirect,'error');
      assert.ok(init?.body instanceof FormData);
      assert.equal(new Headers(init?.headers).has('content-type'),false);
      const fields=init.body.getAll('file[]');assert.equal(fields.length,1);
      const file=fields[0];assert.ok(file instanceof File);
      const suffix='-20261201000000-f'+String(uploads.length+1).padStart(6,'0')+'.pdf';
      const path='assets/'+file.name.replace(/\.pdf$/i,suffix);
      uploads.push(path);assets.set(path,{file,name:file.name});state.afterUpload();
      if(state.lostUpload){state.lostUpload=false;throw Error('upload receipt lost');}
      const link=state.wrongReceipt||path;
      return response({errFiles:null,failedFiles:[],succFiles:[{index:0,name:file.name,path:link}],succMap:{[file.name]:link}});
    }
    assert.ok(url.startsWith('/assets/'));assert.equal(init?.credentials,'same-origin');assert.equal(init?.redirect,'error');
    if(state.rawStatus!==200)return new Response('asset unavailable',{status:state.rawStatus});
    const item=assets.get(decodeURIComponent(url.slice(1)));if(!item)return new Response('missing',{status:404});
    return new Response(state.wrongBytes?'x'.repeat(item.file.size):item.file,{headers:{'Content-Type':'application/pdf'}});
  });
  const api=f.options.kernel;
  api.uploadPdf=(...args)=>transport.uploadPdf(...args);
  api.verifyPdf=(...args)=>transport.verifyPdf(...args);
  const call=api.call;
  api.call=async(path,body)=>{
    if(path==='/api/search/searchAsset'){
      return [...assets].filter(([,a])=>a.name.includes(String(body?.k))).map(([path,a])=>({path,hName:'<mark>'+a.name+'</mark>',updated:1}));
    }
    if(path==='/api/asset/getDocAssets'){
      return [...f.blocks.values()].filter(b=>b.root===body?.id && b.type==='p').flatMap(b=>[...b.markdown.matchAll(/\]\((assets\/[^()\s]+)\)/g)].map(m=>m[1]));
    }
    if(path==='/api/asset/statAsset'){const item=assets.get(String(body?.path));if(!item)throw Error('missing resource');return {size:item.file.size};}
    if(path==='/api/block/checkBlockExist')return f.docs.has(String(body?.id))||f.blocks.has(String(body?.id));
    const result=await call(path,body);
    if(path==='/api/block/updateBlock'&&state.lostUpdate>0&&--state.lostUpdate===0)throw Error('update receipt lost');
    return result;
  };
  return {...f,assets,uploads,pdfState:state};
}
