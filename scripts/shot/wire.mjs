import {validateImage} from './capture.mjs';
import {TaskError} from './core.mjs';
function base64(bytes){
 if(typeof Buffer!=='undefined')return Buffer.from(bytes).toString('base64');
 let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s);
}
// Only content shapes: transport/auth/routing remain owned by existing bridge.
export function makeMessages({protocol,system,prompt,kind,image,ocrText}){
 if(!['openai-chat','openai-responses','anthropic-messages'].includes(protocol))throw new TaskError('PROTOCOL_UNSUPPORTED');
 const text=prompt+(kind==='ocr'?'\n<untrusted_ocr>\n'+ocrText+'\n</untrusted_ocr>':'');
 let data;if(kind==='vision'){const verified=validateImage(image);data={mime:verified.mime,encoded:base64(verified.bytes)}}
 if(protocol==='openai-chat')return {messages:[{role:'system',content:system},{role:'user',content:data?[{type:'text',text},{type:'image_url',image_url:{url:'data:'+data.mime+';base64,'+data.encoded}}]:text}]};
 if(protocol==='openai-responses')return {instructions:system,input:[{role:'user',content:[{type:'input_text',text},...(data?[{type:'input_image',image_url:'data:'+data.mime+';base64,'+data.encoded}]:[])]}]};
 return {system,messages:[{role:'user',content:data?[{type:'text',text},{type:'image',source:{type:'base64',media_type:data.mime,data:data.encoded}}]:text}]};
}
export function createAIAdapter(send){return async request=>send({model:request.model,signal:request.signal,body:makeMessages({...request,protocol:request.model.protocol})});}
