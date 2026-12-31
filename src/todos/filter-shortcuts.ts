import {journalId} from '../work/local-journal.ts';
import {filterName,filterStatus,type FilterSnapshot,type SavedFilter,type SavedFilters} from './saved-filters.ts';

// Compare only the conditions, never the cursor, draft or task results.
function equal(a:FilterSnapshot,b:FilterSnapshot){
  const x=a.filters,y=b.filters;
  return a.view===b.view && filterStatus(a)===filterStatus(b) && a.category===b.category && (a.keyword||'')===(b.keyword||'') &&
    x?.source===y?.source && x?.day===y?.day && x?.period===y?.period &&
    !!x?.important===!!y?.important && !!x?.hasReminder===!!y?.hasReminder && !!x?.repeating===!!y?.repeating;
}

// Mounted only inside the expanded filter row. All actions use the panel's
// existing delegated listeners. A preset never supplies a new work or group.
export class FilterShortcuts {
  private readonly scope:string;
  private readonly picker:HTMLSelectElement;
  private readonly edit:HTMLButtonElement;
  private items:SavedFilter[]=[];
  private current?:SavedFilter;
  private form?:HTMLFormElement;
  private same=false;
  private failed=false;

  constructor(private readonly box:HTMLElement,private readonly store:SavedFilters,readonly area:string){
    this.scope=journalId(['task-filters',area]);
    const doc=box.ownerDocument;
    this.picker=doc.createElement('select');
    this.picker.setAttribute('aria-label','常用筛选');
    this.picker.dataset.savedFilter='';
    this.edit=doc.createElement('button');
    this.edit.type='button';this.edit.dataset.to='edit-filter';
    this.edit.setAttribute('aria-expanded','false');
    box.prepend(this.picker);box.append(this.edit);
    this.read();
  }
  private read(){
    try{
      this.items=this.store.list(this.scope);
      this.failed=false;
    }catch{
      this.items=[];
      this.failed=true;
    }
    this.picker.replaceChildren();
    this.picker.hidden=!this.items.length;
    if(!this.items.length)return;
    for(const [i,name] of ['常用筛选',...this.items.map(x=>x.name)].entries()){
      const option=this.box.ownerDocument.createElement('option');
      option.value=String(i);option.textContent=name;option.disabled=!i;
      this.picker.append(option);
    }
  }
  private selected(){
    const item=this.items[this.picker.selectedIndex-1];
    if(!item)throw Error('请重新选择常用筛选。');
    return item;
  }
  choose(inbox:boolean,check:(state:FilterSnapshot)=>void):FilterSnapshot{
    const chosen=this.selected();
    const latest=this.store.list(this.scope).find(x=>x.name===chosen.name);
    if(!latest||!equal(latest.state,chosen.state)||(latest.state.view==='inbox')!==inbox){
      this.current=undefined;this.read();
      throw Error('常用筛选已更改，请重新选择。');
    }
    check(chosen.state);
    this.current=chosen;
    return chosen.state;
  }
  clear(){this.current=undefined;}
  update(state:FilterSnapshot,expired:boolean){
    if(this.form)return;
    const match=this.current&&equal(this.current.state,state)?this.current:this.items.find(x=>equal(x.state,state));
    // A fixed date that elapsed can still be removed or renamed.
    const exact=match??(expired&&this.current?.state.filters?.day?this.current:undefined);
    this.same=!!exact;
    if(exact)this.current=exact;
    this.picker.value=String(exact?this.items.indexOf(exact)+1:0);
    this.picker.title=exact?.name??'常用筛选';
    this.edit.textContent=exact?'编辑':'保存筛选';
    this.edit.disabled=expired&&!exact;
    this.edit.title=exact?'管理常用筛选「'+exact.name+'」':'将当前条件保存在本机';
  }
  get editing(){return !!this.form;}
  start(){
    if(this.failed)throw Error('无法读取常用筛选，请重新展开筛选后再试。');
    if(this.form)return;
    const form=this.form=this.box.ownerDocument.createElement('form');
    form.dataset.filterEditor='';
    form.className='to-line';
    form.innerHTML='<input data-filter-name autocomplete="off" maxlength="24" aria-label="筛选名称" placeholder="筛选名称，例如 本周阅读">'+
      '<button type="button" data-to="remove-filter" title="只移除常用筛选，保留所有任务">移除</button>'+
      '<button type="button" data-to="cancel-filter">取消</button><button class="to-primary" type="submit">保存</button>';
    this.edit.setAttribute('aria-expanded','true');
    this.box.append(form);
    form.querySelector<HTMLButtonElement>('[data-to=remove-filter]')!.hidden=!this.same;
    const input=form.querySelector('input')!;
    input.value=this.current?.name??'';
    this.typing();
    input.focus();input.select();
  }
  typing(){
    if(!this.form)return;
    const value=filterName(this.form.querySelector('input')!.value);
    const sameName=value===this.current?.name;
    const submit=this.form.querySelector<HTMLButtonElement>('[type=submit]')!;
    submit.disabled=!value||this.same&&sameName;
    submit.textContent=this.same?'改名':sameName?'更新筛选':this.current?'另存':'保存';
    this.form.querySelector<HTMLButtonElement>('[data-to=remove-filter]')!.textContent='移除';
  }
  async save(state:FilterSnapshot){
    if(!this.form)return;
    const name=filterName(this.form.querySelector('input')!.value);
    const expected=this.same||name===this.current?.name?this.current:undefined;
    await this.store.put(this.scope,{name,state:this.same?this.current!.state:state},expected);
    if(!this.form)return;
    this.read();
    this.current=this.items.find(x=>x.name===name);
    this.cancel();
  }
  async remove(){
    if(!this.form||!this.same||!this.current)return;
    const btn=this.form.querySelector<HTMLButtonElement>('[data-to=remove-filter]')!;
    if(btn.textContent==='移除'){
      btn.textContent='确认移除';btn.focus();return false;
    }
    await this.store.remove(this.scope,this.current);
    if(!this.form)return;
    this.read();this.current=undefined;this.cancel();
    return true;
  }
  cancel(){
    this.form?.remove();this.form=undefined;
    this.edit.setAttribute('aria-expanded','false');
    this.edit.focus({preventScroll:true});
  }
  dispose(){
    this.form?.remove();this.form=undefined;this.picker.remove();this.edit.remove();
  }
}
