// A display preference, independent of project status, task scope and owner.
export class ProjectVisibility {
  private value?:boolean;
  constructor(private readonly scope:string){}
  private get key(){return this.scope+'-hide-completed-projects';}
  get hidden(){
    if(this.value===undefined){
      try{this.value=localStorage.getItem(this.key)==='1';}catch{this.value=false;}
    }
    return this.value;
  }
  set hidden(value:boolean){
    this.value=value;
    try{localStorage.setItem(this.key,value?'1':'0');}catch{/* Keep the in-session preference. */}
  }
}
