import type {OutlineRenderNode,ReaderMapFactory,ReaderMapInstance} from './mindmap.ts';

interface Viewport {x:number;y:number;scale:number}
interface Branch {
  node:OutlineRenderNode;
  label:HTMLElement;
  children:Branch[];
  width:number;height:number;left:number;top:number;
  span:number;
}
const centerX=(n:Branch)=>n.left+n.width/2;
const centerY=(n:Branch)=>n.top+n.height/2;
const count=(n:OutlineRenderNode):number=>n.children?.reduce((total,child)=>total+1+count(child),0)??0;
const buttonSize=20;

// Match the three Reader layout presets. Measure each subtree's footprint
// before placing its children, avoiding repeated shifts of already laid out
// siblings. Horizontal and vertical trees use the same calculation.
function arrange(root:Branch,layout:string,width:number,height:number){
  const horizontal=layout==='logicalStructure',catalog=layout==='catalogOrganization';
  const gap=(n:Branch)=>n===root?44:4;
  const size=(n:Branch)=>horizontal?n.height:n.width;
  const measure=(n:Branch)=>{
    let extra=0,base=gap(n)*(n.children.length-1),widest=0;
    for(const child of n.children){
      measure(child);
      base+=size(child);extra+=child.span-size(child);
      widest=Math.max(widest,child.span);
    }
    n.span=catalog?Math.max(n.width,n.width/2+widest):Math.max(size(n),base)+extra;
  };
  const place=(n:Branch)=>{
    const distance=n===root?104:54;
    const spacing=catalog?distance:gap(n);
    const span=n.children.reduce((s,c)=>s+c.span+spacing,-spacing);
    let cursor=(horizontal?centerY(n):centerX(n))-span/2;
    for(const child of n.children){
      if(horizontal){
        child.left=n.left+n.width+distance;child.top=cursor+(child.span-child.height)/2;
      }else{
        child.left=catalog?cursor:cursor+(child.span-child.width)/2;
        child.top=n.top+n.height+distance;
      }
      cursor+=child.span+spacing;
      if(catalog)column(child);else place(child);
    }
  };
  const column=(n:Branch):number=>{
    let top=n.top+n.height+4+(n.node.children?.length?buttonSize:0);
    for(const child of n.children){
      child.left=centerX(n);child.top=top;top=column(child);
    }
    return top;
  };
  root.left=.15*width;root.top=height/2;
  measure(root);place(root);
}

// Connections have identical paint and no individual interaction. One SVG
// path keeps every branch visible, even when both endpoints lie off screen.
function lines(n:Branch,layout:string,root:boolean){
  if(!n.children.length)return '';
  const x=centerX(n),y=centerY(n),bottom=n.top+n.height;
  const distance=root?104:54;
  if(layout==='logicalStructure'){
    const right=n.left+n.width,bend=right+.6*distance;
    let path='M'+right+','+y+'H'+bend;
    for(const child of n.children){
      const end=centerY(child),r=Math.min(5,Math.abs(end-y))*Math.sign(end-y);
      path+='M'+bend+','+y+'V'+(end-r)+'Q'+bend+','+end+' '+(bend+Math.abs(r))+','+end+'H'+child.left;
    }
    return path;
  }
  if(layout==='catalogOrganization'&&!root){
    const trunk=n.left+n.width*.3;
    let path='M'+trunk+','+bottom+'V'+centerY(n.children.at(-1)!);
    for(const child of n.children)path+='M'+trunk+','+centerY(child)+'H'+child.left;
    return path;
  }
  const branch=bottom+.7*distance;
  let path='M'+x+','+bottom+'V'+branch+'M'+Math.min(x,centerX(n.children[0]))+','+branch+'H'+Math.max(x,centerX(n.children.at(-1)!));
  for(const child of n.children)path+='M'+centerX(child)+','+branch+'V'+child.top;
  return path;
}

type Label=(node:{getData:(key:string)=>unknown})=>HTMLElement;
/** Immutable outlines only. The annotation editor and custom renderer
 * providers retain their own rendering and command lifecycles. */
export const createReadonlyOutline:ReaderMapFactory=options=>{
  const el=options.el as HTMLElement,doc=el.ownerDocument,win=doc.defaultView!;
  const label=options.customCreateNodeContent as Label;
  const make=<K extends keyof SVGElementTagNameMap>(name:K,attrs:Record<string,string|number>={})=>{
    const item=doc.createElementNS('http://www.w3.org/2000/svg',name);
    for(const key in attrs)item.setAttribute(key,String(attrs[key]));
    return item;
  };
  const svg=make('svg',{class:'reader-outline-svg',width:'100%',height:'100%'}),world=make('g',{class:'smm-container'});
  const styles=make('style');
  styles.textContent=`
    .reader-outline-svg .smm-node:hover foreignObject {outline:1px solid color-mix(in srgb, var(--b3-theme-primary, currentColor) 60%, transparent);outline-offset:2px;}
    .reader-outline-svg .smm-expand-btn {cursor:pointer;user-select:none;}
    .reader-outline-svg .smm-node:not(:hover) .smm-expand-btn[aria-expanded=true] {display:none;}
  `;
  svg.append(styles,world);el.append(svg);
  let layout=String(options.layout),tree=options.data as OutlineRenderNode;
  let theme=options.themeConfig as Record<string,unknown>;
  const saved=options.viewData as {state:Viewport}|undefined;
  const view:Viewport=saved?{...saved.state}:{x:0,y:0,scale:1};
  const nodes=new Map<string,Branch>();
  const events=new Map<string,(...args:unknown[])=>void>();
  let width=0,height=0,root:Branch;
  let drag:{x:number;y:number}|undefined,inside=false;
  const transform=()=>{
    world.setAttribute('transform','matrix('+[view.scale,0,0,view.scale,view.x,view.y].join(',')+')');
  };
  function center(n:Branch,reset=false){
    if(reset)view.scale=1;
    view.x=width/2-centerX(n)*view.scale;view.y=height/2-centerY(n)*view.scale;
    transform();
  }
  function zoom(step:number,x=width/2,y=height/2){
    const next=step>0?Math.min(4,view.scale+step):Math.max(.2,view.scale+step);
    view.x=x-(x-view.x)*next/view.scale;
    view.y=y-(y-view.y)*next/view.scale;
    view.scale=next;transform();
  }
  function fit(){
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(const n of nodes.values()){
      const pad=n!==root&&n.node.children?.length?buttonSize:0;
      left=Math.min(left,n.left);top=Math.min(top,n.top);
      right=Math.max(right,n.left+n.width+(layout==='logicalStructure'?pad:0));
      bottom=Math.max(bottom,n.top+n.height+(layout==='logicalStructure'?0:pad));
    }
    view.scale=Math.min(1,Math.max(1,width-100)/(right-left),Math.max(1,height-100)/(bottom-top));
    view.x=(width-(left+right)*view.scale)/2;view.y=(height-(top+bottom)*view.scale)/2;
    transform();
  }
  function expander(n:Branch,group:SVGGElement){
    const open=n.node.data.expand!==false,horizontal=layout==='logicalStructure';
    const x=horizontal?n.width+10:n.width*(layout==='catalogOrganization'?.3:.5);
    const y=horizontal?n.height/2:n.height+10;
    group.append(make('rect',{x:horizontal?n.width:0,y:horizontal?0:n.height,
      width:horizontal?buttonSize:n.width,height:horizontal?n.height:buttonSize,fill:'transparent'}));
    const toggle=make('g',{class:'smm-expand-btn',transform:'translate('+x+','+y+')',
      role:'button','aria-label':open?'收起分支':'展开分支','aria-expanded':String(open)});
    toggle.append(make('circle',{r:9,stroke:'currentColor',fill:String(theme.backgroundColor)}));
    if(open)toggle.append(make('path',{d:'M-5,0H5',stroke:'currentColor'}));
    else{
      const text=make('text',{'text-anchor':'middle','dominant-baseline':'central','font-size':13,fill:'currentColor'});
      text.textContent=String(count(n.node));toggle.append(text);
    }
    group.append(toggle);
  }
  function paint(){
    arrange(root,layout,width,height);
    const border=String(theme.lineColor),background=String(theme.backgroundColor);
    el.style.backgroundColor=background;
    const groups=make('g',{class:'smm-node-container'});
    let path='';
    for(const n of nodes.values()){
      path+=lines(n,layout,n===root);
      const group=make('g',{class:'smm-node','data-outline-id':n.node.data.uid,transform:'matrix(1,0,0,1,'+n.left+','+n.top+')'});
      if(n.node.data.readerDepth===1){
        group.append(make('rect',{x:.5,y:.5,width:n.width-1,height:n.height-1,rx:5,fill:background,stroke:border}));
      }
      const box=make('foreignObject',{width:n.width,height:n.height});
      box.append(n.label);group.append(box);
      if(n!==root&&n.node.children?.length)expander(n,group);
      groups.append(group);
    }
    world.replaceChildren(make('path',{class:'smm-line-container',d:path,stroke:border,fill:'none'}),groups);
    transform();
    // The adapter installs its completion callback just after construction.
    queueMicrotask(()=>events.get('node_tree_render_end')?.());
  }
  function rebuild(){
    nodes.clear();
    // Use the actual plain labels in a single, unscaled measurement pass.
    // All geometry reads precede the writes to SVG, including for long text.
    const row=doc.createElement('div');
    row.style.cssText='position:absolute;visibility:hidden;left:0;top:0;display:flex;flex-direction:column;align-items:flex-start;width:max-content';
    function append(node:OutlineRenderNode):Branch{
      const content=label({getData:key=>node.data[key]});
      const n:Branch={node,label:content,width:0,height:0,left:0,top:0,children:[],span:0};
      nodes.set(node.data.uid,n);row.append(content);
      if(node.data.expand!==false&&node.children)n.children=node.children.map(append);
      return n;
    }
    root=append(tree);el.append(row);
    const bounds=el.getBoundingClientRect();width=bounds.width;height=bounds.height;
    for(const n of nodes.values()){
      const rect=n.label.getBoundingClientRect();
      n.width=Math.max(28,rect.width);n.height=Math.max(33,rect.height);
    }
    row.remove();
    paint();
  }
  function expand(n:Branch,open:boolean){
    if(n===root||!n.node.children?.length)return;
    n.node.data.expand=open;rebuild();
  }
  const mousemove=(e:MouseEvent)=>{
    if(!drag||e.ctrlKey||e.metaKey)return;
    e.preventDefault();view.x=drag.x+e.clientX;view.y=drag.y+e.clientY;transform();
  };
  const mouseup=()=>{
    drag=undefined;
    win.removeEventListener('mousemove',mousemove);win.removeEventListener('mouseup',mouseup);
    win.removeEventListener('blur',mouseup);
  };
  const keydown=(e:KeyboardEvent)=>{
    if(!inside||e.target!==doc.body||!e.ctrlKey&&!e.metaKey||e.shiftKey||e.altKey||e.isComposing)return;
    switch(e.key.toLowerCase()){
      case '=':zoom(.2);break;
      case '-':zoom(-.2);break;
      case 'i':fit();break;
      case 'enter':center(root);break;
      default:return;
    }
    e.stopPropagation();e.preventDefault();
  };
  rebuild();
  svg.onmouseenter=()=>{inside=true;};
  svg.onmouseleave=()=>{inside=false;};
  svg.oncontextmenu=e=>e.preventDefault();
  svg.onmousedown=e=>{
    if(e.button!==0&&e.button!==1)return;
    drag={x:view.x-e.clientX,y:view.y-e.clientY};
    win.addEventListener('mousemove',mousemove);win.addEventListener('mouseup',mouseup);
    win.addEventListener('blur',mouseup);
  };
  svg.onclick=e=>{
    const target=e.target as Element,uid=target.closest('[data-outline-id]')?.getAttribute('data-outline-id');
    const n=uid&&nodes.get(uid);if(!n)return;
    if(target.closest('.smm-expand-btn')){
      e.stopPropagation();expand(n,n.node.data.expand===false);
    }else events.get('node_click')?.({nodeData:n.node});
  };
  svg.onwheel=e=>{
    e.preventDefault();e.stopPropagation();
    const fine=Math.abs(e.deltaY)<=10;
    if(e.ctrlKey||e.metaKey){
      const bounds=svg.getBoundingClientRect();
      if(e.deltaY)zoom(-Math.sign(e.deltaY)*(fine?.04:.2),e.clientX-bounds.left,e.clientY-bounds.top);
    }else{
      const wheel=e as WheelEvent&{wheelDeltaX?:number;wheelDeltaY?:number};
      view.x-=Math.sign(e.deltaX)*(fine?Math.abs(wheel.wheelDeltaX??e.deltaX):100);
      view.y-=Math.sign(e.deltaY)*(fine?Math.abs(wheel.wheelDeltaY??e.deltaY):100);
      transform();
    }
  };
  win.addEventListener('keydown',keydown);
  const instance:ReaderMapInstance={
    on(event,fn){events.set(event,fn);},
    off(event,fn){if(events.get(event)===fn)events.delete(event);},
    renderer:{
      get root(){return root;},get renderTree(){return tree;},
      findNodeByUid:id=>nodes.get(id),
      moveNodeToCenter:(node,reset)=>center(node as Branch,reset)
    },
    view:{fit,enlarge:()=>zoom(.2),narrow:()=>zoom(-.2),getTransformData:()=>({state:{...view}})},
    setThemeConfig(next){theme=next;rebuild();},
    setData(data){tree=data as OutlineRenderNode;rebuild();},
    getLayout:()=>layout,
    setLayout(next){layout=next;paint();},
    resize(){
      const bounds=el.getBoundingClientRect();
      if(width===bounds.width&&height===bounds.height)return;
      width=bounds.width;height=bounds.height;paint();
    },
    destroy(){
      mouseup();win.removeEventListener('keydown',keydown);
      svg.onmouseenter=svg.onmouseleave=svg.oncontextmenu=svg.onmousedown=svg.onclick=svg.onwheel=null;
      events.clear();nodes.clear();world.replaceChildren();svg.remove();
    }
  };
  return instance;
};
