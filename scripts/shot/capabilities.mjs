// Consume provider capability metadata only for the exact paired connection and model.
// Known provider documentation may be mapped by the host against its genuine endpoint;
// do not guess by substring (proxy aliases may target another model).
export function declaredImageSupport(row,modelId){
 if(!row||row.id!==modelId)return 'unknown';
 const v=row.capabilities?.image_input??row.capabilities?.vision??row.image_input;
 if(typeof v==='boolean')return v?'yes':'no';
 const inputs=row.architecture?.input_modalities??row.input_modalities;
 if(Array.isArray(inputs)&&inputs.length&&inputs.every(x=>typeof x==='string'))return inputs.some(x=>['image','images','image_url','input_image'].includes(x.toLowerCase()))?'yes':'no';
 return 'unknown';
}
export const capabilityCacheKey=model=>JSON.stringify([model.connectionId,model.provider,model.protocol,model.modelId]);
// Map only explicit provider error codes already extracted by existing bridge.
export function isImageUnsupported(code){return ['unsupported_image_input','image_input_not_supported','vision_not_supported','unsupported_modality_image'].includes(code)}
