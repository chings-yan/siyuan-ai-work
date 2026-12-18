import {HermesSessionDirectory} from '../hermes-directory.ts';
import type {BotRoomListing} from '../work/hermes-bot-rooms.ts';
import type {HermesBotRoomPort} from '../work/hermes-bot-room-panel.ts';
import type {ReaderAiConnectionChoice,ReaderAiService} from './ai-service.ts';
import type {ReaderAiChat} from './ai-store.ts';

type Options={
 host:HTMLElement;
 workId:string;
 service:ReaderAiService;
 current:()=>boolean;
 selected:()=>ReaderAiConnectionChoice|undefined;
 checking:()=>boolean;
 opened:(chat:ReaderAiChat)=>void;
 enterRoom:(room:BotRoomListing)=>void;
 back?:()=>void;
 busy:(value:boolean)=>void;
};

/** Reader owns draft and lifecycle, the shared directory only owns the visible list. */
export class ReaderSessionDirectory {
 private choice?:ReaderAiConnectionChoice;
 private port?:HermesBotRoomPort;
 private readonly view:HermesSessionDirectory;
 private binding=false;
 constructor(private readonly options:Options){
  const {service,workId,host,back}=options;
  this.view=new HermesSessionDirectory({
   mode:'open',host,back,linkedHeading:'本工作区',
   current:()=>options.current()&&this.choice===options.selected(),
   busy:value=>{this.binding=value;options.busy(value);},
   open:async(item,live)=>{
    if(item.kind==='group'){
     if(!item.linked)await this.port!.link(item.room,live);
     if(live())options.enterRoom(item.room);
    }else{
     const chat=await service.bindExisting(workId,this.choice!,item.id,live);
     if(live())options.opened(chat);
    }
   }
  });
  this.sync(true);
 }
 focus(){this.view.focus();}
 dispose(){this.view.dispose();}
 sync(force=false){
  const {service,workId}=this.options;
  const choice=this.options.selected();
  if(choice&&this.choice===choice&&(!force||this.binding))return;
  this.choice=choice;
  if(!choice){this.view.wait(this.options.checking());return;}
  const botRooms=service.botRooms;
  void this.view.load({
   connection:choice,
   rooms:botRooms?(live,signal)=>this.port=botRooms(workId,live,signal,choice.id==='hermes-local'):undefined,
   chats:()=>service.directorySessions(workId,choice)
  });
 }
}
