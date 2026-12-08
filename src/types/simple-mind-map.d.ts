declare module 'simple-mind-map/index.js' {
  export default class MindMap {
    constructor(options:Record<string,unknown>);
    on(event:string,callback:(...args:any[])=>void):void;
    off(event:string,callback:(...args:any[])=>void):void;
    resize():void;
    destroy():void;
    setThemeConfig(options:Record<string,unknown>):void;
    renderer:{root:unknown;moveNodeToCenter(node:unknown,resetScale?:boolean):void};
    view:{fit():void;enlarge():void;narrow():void};
  }
}
