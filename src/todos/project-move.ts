import type {TodoState} from './service.ts';
import type {NativeTodo} from './types.ts';

// Only run at the point of reassignment. The receiving endpoint can be off
// the current page, and a plain link is stored on just one of its endpoints.
export function projectMoveImpact({items}:TodoState,rows:readonly Pick<NativeTodo,'id'>[],target?:string,edges?:string[]){
  const moving=new Set<string>();
  for(const {id} of rows)if(items[id]?.workId&&items[id].workId!==target)moving.add(id);
  if(!moving.size)return;
  const lost=(a:string,b:string)=>{
    const left=moving.has(a),right=moving.has(b);
    if(!left&&!right)return false;
    // The inbox has no project. Even moving both ends there breaks the link.
    return !target||(!left&&items[a]?.workId!==target)||(!right&&items[b]?.workId!==target);
  };
  let dependencies=0,links=0;
  for(const id in items){
    const m=items[id];
    if(m.dependsOn)for(const before of m.dependsOn)if(lost(id,before)){dependencies++;edges?.push(id+'>'+before);}
    if(m.related)for(const peer of m.related)if(lost(id,peer)){links++;edges?.push(id+'~'+peer);}
  }
  if(!dependencies&&!links)return;
  return [dependencies&&dependencies+' 条任务依赖',links&&links+' 条普通关联'].filter(Boolean).join('和');
}
