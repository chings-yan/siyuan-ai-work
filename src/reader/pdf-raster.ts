import type {ReaderPdfJsPage} from './pdf-text.ts';

type Operators={fnArray:ArrayLike<number>;argsArray?:ArrayLike<unknown>};
interface Scan {ops:Record<string,number>;list:Operators}

/** Only optimize a single opaque page scan, never infer resolution from a logo,
 * tile, transform chain, text layer or a partial-page image. PDF.js still renders
 * the whole viewport. Tiny scans keep the existing enlargement for small type. */
function scanScale(scan:Scan|undefined,base:{width:number;height:number},standard:number){
  if(!scan)return standard;
  const {ops,list:{fnArray,argsArray}}=scan;
  if(!argsArray||argsArray.length!==fnArray.length||fnArray.length>12)return standard;
  let matrix=false,scale=0,depth=0;
  for(let i=0;i<fnArray.length;i++){
    const op=fnArray[i],args=argsArray[i];
    if(!Number.isInteger(op))return standard;
    if(op===ops.save&&!matrix&&!depth){depth++;continue;}
    if(op===ops.restore&&scale&&depth){depth--;continue;}
    if(op===ops.dependency)continue;
    if(op===ops.transform&&!matrix&&Array.isArray(args)&&args.length===6){
      const [a,b,c,d,x,y]=args;
      if(!args.every(Number.isFinite)||x!==0||y!==0||b!==0||c!==0||Math.abs(a-base.width)>.01||Math.abs(d-base.height)>.01)return standard;
      matrix=true;continue;
    }
    if(op!==ops.paintImageXObject||!matrix||scale||!Array.isArray(args))return standard;
    const [,width,height]=args;
    if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||Math.max(width,height)<1600||Math.min(width,height)<1000)return standard;
    scale=Math.max(width/base.width,height/base.height);
    if(Math.abs(base.width*scale-width)>1||Math.abs(base.height*scale-height)>1)return standard;
  }
  return !depth&&scale>0&&scale<standard*.9?scale:standard;
}

/** Bounded host PDF.js rasterization; no replacement reader or bundled OCR engine. */
export async function renderPdfOcrPage(page:ReaderPdfJsPage,signal:AbortSignal,document:Document=globalThis.document,options:{maxBytes?:number;scan?:Scan}={}):Promise<Blob>{
  const check=()=>{if(signal.aborted)throw Error('OCR 页面渲染已取消。');};check();
  if(!page.getViewport||!page.render)throw Error('当前思源 PDF 渲染器不支持 OCR 取图。');
  const base=page.getViewport({scale:1});
  if(!Number.isFinite(base.width)||!Number.isFinite(base.height)||base.width<=0||base.height<=0)throw Error('PDF 页面尺寸无效。');
  const maxBytes=options.maxBytes??8*1024*1024;
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>8*1024*1024)throw Error('OCR 图片大小预算无效。');
  const initialScale=Math.min(3,3072/base.width,3072/base.height,Math.sqrt(5900000/(base.width*base.height)));
  const minimumScale=Math.min(initialScale,1400/Math.max(base.width,base.height));
  let scale=scanScale(options.scan,base,initialScale);
  const canvas=document.createElement('canvas');
  let task:ReturnType<NonNullable<ReaderPdfJsPage['render']>>|undefined;
  const abort=()=>{try{task?.cancel();}catch{/* PDF.js may already be finished */}};
  signal.addEventListener('abort',abort,{once:true});
  try{
    for(;;){
      check();const viewport=page.getViewport({scale});
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      if(canvas.width>3072||canvas.height>3072||canvas.width*canvas.height>6000000)throw Error('PDF 页面尺寸超过 OCR 处理范围。');
      const context=canvas.getContext('2d');if(!context)throw Error('当前窗口无法创建 OCR 页面图片。');
      task=page.render({canvasContext:context,viewport,background:'#ffffff'});await task.promise;check();
      const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('PDF 页面转图失败。')),'image/png'));
      check();if(blob.size<=maxBytes)return blob;
      // Re-render the whole page, never crop it or reduce it indefinitely to meet a byte budget.
      if(scale<=minimumScale)throw Error(maxBytes<8*1024*1024?
        '此页在可读分辨率下仍超过 Tesseract 的图片上限，请在思源 OCR 设置中改用本地 PaddleOCR。':
        'OCR 单页图片超过 8 MB，无法在可读分辨率下识别此页。');
      scale=Math.max(minimumScale,scale*.8);
    }
  }finally{signal.removeEventListener('abort',abort);canvas.width=canvas.height=0;}
}
