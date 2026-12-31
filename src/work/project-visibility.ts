import {workStatusLabels} from './status-ui.ts';
import type {WorkStatus} from './service.ts';

export type ProjectFilter=WorkStatus|'all';

// A display preference, independent of project status, task scope and owner.
export class ProjectVisibility {
  private value?:boolean;
  private filter?:ProjectFilter;
  private compactValue?:boolean;
  private books?:boolean;
  get showBooks(){
    if(this.books===undefined){
      try{this.books=localStorage.getItem(this.scope+'-show-reading-projects')!=='0';}
      catch{this.books=true;}
    }
    return this.books;
  }
  set showBooks(value:boolean){
    this.books=value;
    try{localStorage.setItem(this.scope+'-show-reading-projects',value?'1':'0');}catch{/* session only */}
  }
  get compact(){
    if(this.compactValue===undefined){
      try{this.compactValue=localStorage.getItem(this.scope+'-compact-projects')==='1';}
      catch{this.compactValue=false;}
    }
    return this.compactValue;
  }
  set compact(value:boolean){
    this.compactValue=value;
    try{localStorage.setItem(this.scope+'-compact-projects',value?'1':'0');}catch{/* session only */}
  }
  get status():ProjectFilter{
    if(this.filter===undefined){
      let saved:string|null=null;
      try{saved=localStorage.getItem(this.scope+'-project-status');}catch{/* session only */}
      this.filter=saved==='all'||saved&&Object.hasOwn(workStatusLabels,saved)?saved as ProjectFilter:'active';
    }
    return this.filter;
  }
  set status(status:ProjectFilter){
    this.filter=status;
    try{localStorage.setItem(this.scope+'-project-status',status);}catch{/* session only */}
  }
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
