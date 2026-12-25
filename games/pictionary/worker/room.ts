import {DurableObject} from 'cloudflare:workers';
import {MAX_INK_SHAPES,parseClientMessage,type BoardCommand,type ClientMessage,type Drawing,type FeedItem,type LinkCheck,type LiveProviderKind,type ServerMessage,type Via} from '../src/shared/protocol';
import {painted,type BoardShape} from '../src/shared/shapes';
import {CLAY_GUIDE,MODE_META,parseClayPieces,parsePoseFrames,POSE_GUIDE} from '../src/shared/stage';
import {floating} from '../src/shared/clay';
import {getIndexAbove} from '@tldraw/utils';
import {AI_ID,Game,type GameEvent,type GameState,type Player} from './game';
import {brief,sayFor,type Say} from './prompts';
import {networkName,turnServers,type TurnBindings} from './turn';
import {parseColor,shapePath,smooth,type ShapeInput} from './drawing';
import {applyEdit,closedAt,inOrder,lastMark,nextMark,pathSize,strokeShape} from './shapes';

const IDLE_MS=3*60*60_000;
const RTC_ANSWER_MS=12_000;
const HOST_WAIT_MS=5_000;
const HELLO_MS=15_000;
const MAX_SOCKETS=40;
const MAX_PATHS=480_000;
const MESSAGES_PER_SECOND=150;
const FEED_SIZE=60;
const CAM_FRAME_GAP_MS=110;

interface Room{
 game:GameState;
 hostKey:string;
 aiKey:string;
 origin:string;
 feed:FeedItem[];
 feedId:number;
 cmd:number;
 turns:number[];
 video:boolean;
 provider:LiveProviderKind;
 aiLinked:boolean;
 check?:LinkCheck;
 usedAt:number;
 canvasLine?:string;
}
interface Attachment{playerId?:string;host?:boolean;openedAt:number;network:string}
interface RoomBindings extends TurnBindings{POINTERS:DurableObjectNamespace<Pointer>}
interface Rate{since:number;count:number}
interface EphemeralCamera{turn:number;actorId:string;at:number}

export type DrawItem=
 |{type:'stroke';points:{x:number;y:number}[];color?:string;width?:number}
 |{type:'shape';shape:ShapeInput;color?:string;width?:number;fill?:string}
 |{type:'fill';x:number;y:number;color:string};

export type AiCall=
 |{tool:'state';callId?:string}
 |{tool:'get_my_prompt';turn?:number;callId?:string}
 |{tool:'undo';turn?:number;callId?:string}
 |{tool:'clear_canvas';turn?:number;callId?:string}
 |{tool:'submit_guess';word:string;turn?:number;callId?:string}
 |{tool:'lock_answer';text:string;turn?:number;callId?:string}
 |{tool:'perform_pose_sequence';frames:unknown;turn?:number;callId?:string}
 |{tool:'shape_clay';pieces:unknown;turn?:number;callId?:string}
 |{tool:'set_timer';seconds:number;callId?:string}
 |{tool:'link_check';code:string;callId?:string}
 |{tool:'draw';name:string;detail:string;items:DrawItem[];turn?:number;callId?:string};

export interface AiReply{ok:boolean;text:string;data?:Record<string,unknown>}

const randomKey=(length:number)=>{
 const letters='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
 return Array.from(crypto.getRandomValues(new Uint8Array(length)),byte=>letters[byte%letters.length]).join('');
};
const no=(text:string,data?:Record<string,unknown>):AiReply=>({ok:false,text,...(data?{data}:{})});

/** Authoritative Durable Object room: five-mode game state, WebSockets, ephemeral camera relay, and strict secret isolation. */
export class DoodleRoom extends DurableObject<RoomBindings>{
 private room?:Room;
 private game?:Game;
 private shapes=new Map<string,BoardShape>();
 private unsaved=new Set<string>();
 private rates=new WeakMap<WebSocket,Rate>();
 private calls=new Map<string,{ws:WebSocket;settle:(answer:string|Error)=>void}>();
 private hostWaiters:Array<()=>void>=[];
 private sentAt=new Map<number,number>();
 private toldAi=false;
 /** Ephemeral Cameo camera metadata in RAM only (zero persistence, zero history). */
 private camera?:EphemeralCamera;
 private callCache=new Map<string,AiReply>();

 constructor(ctx:DurableObjectState,env:RoomBindings){
  super(ctx,env);
  void ctx.blockConcurrencyWhile(async()=>{
   const room=await ctx.storage.get<Room>('room');
   if(room)await this.load(room);
  });
 }
 private async load(room:Room){
  if(!room.provider)room.provider=room.video?'mcp-realtime':'none';
  if(!room.game.settings.deck)room.game.settings.deck='mix';
  if(!room.game.lastPerformer)room.game.lastPerformer={};
  if(!room.game.performedCount)room.game.performedCount={};
  if(!room.game.performedModes)room.game.performedModes={};
  if(room.game.gameIndex===undefined)room.game.gameIndex=0;
  if(room.game.aiProvider===undefined)room.game.aiProvider=room.provider;
  if(room.game.aiVideoReady===undefined)room.game.aiVideoReady=room.video&&room.provider!=='mock-stand-in';
  if(room.game.aiToolsReady===undefined)room.game.aiToolsReady=room.aiLinked;
  if(room.game.aiReady===undefined)room.game.aiReady=room.provider==='mock-stand-in'||room.video;
  if(room.game.mixCursor===undefined)room.game.mixCursor=0;
  if(!room.game.usedDraw)room.game.usedDraw=[];
  if(!room.game.usedAct)room.game.usedAct=[];
  if(!room.game.usedSculpt)room.game.usedSculpt=[];
  if(!room.game.usedWordplay)room.game.usedWordplay=[];
  this.room=room;
  this.game=new Game(room.game,secureRandom);
  this.shapes=new Map((await this.stored(room.game.turnNo)).map(shape=>[shape.id,shape]));
 }
 private prefix(turn:number){return `shape/${String(turn).padStart(4,'0')}/`;}
 private async stored(turn:number){return inOrder((await this.ctx.storage.list<BoardShape>({prefix:this.prefix(turn)})).values());}

 async create(input:{code:string;origin:string;aiPlays:boolean}):Promise<{hostKey:string;seat:string}|null>{
  if(this.room)return null;
  // Never falsely mark AI as ready before a live video feed or Mock Stand-in actually connects!
  const game=Game.create(input.code,false,secureRandom,'none');
  game.state.settings.aiPlays=input.aiPlays;
  this.game=game;
  this.room={
   game:game.state,hostKey:randomKey(24),aiKey:randomKey(6),origin:input.origin,
   feed:[],feedId:0,cmd:0,turns:[],video:false,provider:'none',aiLinked:false,usedAt:Date.now(),
  };
  await this.save();
  return {hostKey:this.room.hostKey,seat:this.seat()};
 }
 private seat(){return `${this.room!.game.code}-${this.room!.aiKey}`;}
 async info(){return this.room?{code:this.room.game.code,players:this.game!.active.filter(p=>p.kind==='human').length,phase:this.room.game.phase}:null;}
 async verifyHost(hostKey:string):Promise<boolean>{return Boolean(this.room&&hostKey===this.room.hostKey);}
 async aiKeyForHost(hostKey:string):Promise<string|null>{return this.room&&hostKey===this.room.hostKey?this.room.aiKey:null;}

 private async save(){
  if(!this.room)return;
  this.room.usedAt=Date.now();
  await this.ctx.storage.put('room',this.room);
  await this.schedule();
 }
 private schedule(){
  const now=Date.now(),wake=this.ctx.getWebSockets().length?this.game!.nextWake(now):undefined;
  return this.ctx.storage.setAlarm(Math.max(now+20,wake??this.room!.usedAt+IDLE_MS));
 }
 async alarm(){
  if(!this.room||!this.game)return;
  const now=Date.now();
  if(now-this.room.usedAt>=IDLE_MS){
   for(const ws of this.ctx.getWebSockets())ws.close(4404,'This room has closed.');
   this.room=undefined;this.game=undefined;this.shapes.clear();this.camera=undefined;
   await this.ctx.storage.deleteAll();
   return;
  }
  if(!this.ctx.getWebSockets().length||this.game.nextWake(now)===undefined)return this.schedule();
  await this.happened(this.game.tick(now));
 }

 // ---------------------------------------------------------------------------
 // WebSockets
 // ---------------------------------------------------------------------------
 async fetch(request:Request):Promise<Response>{
  if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('Use a WebSocket',{status:426});
  if(!this.room)return new Response('No such room',{status:404});
  const network=await networkName(request.headers);
  if(this.ctx.getWebSockets().length>=MAX_SOCKETS)return new Response('This room is full',{status:429});
  const {0:client,1:server}=new WebSocketPair();
  this.ctx.acceptWebSocket(server);
  server.serializeAttachment({openedAt:Date.now(),network} satisfies Attachment);
  return new Response(null,{status:101,webSocket:client});
 }
 private meta(ws:WebSocket){return ws.deserializeAttachment() as Attachment;}
 private send(ws:WebSocket,message:ServerMessage){try{ws.send(JSON.stringify(message));}catch{/* closing */}}
 private sockets(){return this.ctx.getWebSockets().filter(ws=>this.meta(ws).playerId&&ws.readyState===WebSocket.OPEN);}
 private broadcast(message:ServerMessage|((playerId:string)=>ServerMessage),except?:WebSocket){
  for(const ws of this.sockets())if(ws!==except)this.send(ws,typeof message==='function'?message(this.meta(ws).playerId!):message);
 }
 private hosts(){return this.sockets().filter(ws=>this.meta(ws).host);}
 private say(say:Say|null){if(say)for(const ws of this.hosts().slice(-1))this.send(ws,{t:'say',...say});}
 private post(item:Omit<FeedItem,'id'>){
  const {room}=this,full:FeedItem={id:++room!.feedId,...item};
  room!.feed=[...room!.feed,full].slice(-FEED_SIZE);
  this.broadcast({t:'feed',item:full});
 }
 private views(){const now=Date.now();this.broadcast(id=>({t:'view',view:this.game!.view(id,now)}));}

 private clearCamera(turnNo=this.game?.state.turnNo??0){
  if(!this.camera)return;
  const oldTurn=this.camera.turn;
  this.camera=undefined;
  if(this.game?.state.turn)this.game.state.turn.cameraActive=false;
  this.broadcast({t:'cam-clear',turn:oldTurn||turnNo});
 }

 private async happened(events:GameEvent[]){
  const {game}=this,room=this.room!;
  for(const event of events){
   if(event.type==='turn'){
    this.shapes.clear();this.unsaved.clear();
    this.clearCamera();
    const turn=game!.state.turn!;
    const label=MODE_META[turn.mode].label;
    // One line per turn, as a heading for its guesses.
    this.post({kind:'system',text:`${turn.no} · ${label} · ${game!.drawer?.name??'everybody'}`});
   }else if(event.type==='reveal'){
    this.clearCamera(event.turn.no);
    const {turn,reveal}=event,drawer=game!.player(turn.drawerId);
    if(turn.mode==='draw'&&this.shapes.size){
     await this.keep(turn.no);
     room.turns.push(turn.no);
     const drawing:Omit<Drawing,'shapes'>={turn:turn.no,mode:'draw',by:drawer?.kind??'human',name:drawer?.name??'A player',word:reveal.word};
     await this.ctx.storage.put(`drawing/${turn.no}`,drawing);
     this.broadcast({t:'drawing',drawing:{...drawing,shapes:inOrder(this.shapes.values())}});
    }else if(turn.mode==='sculpt'&&turn.clay.length){
     room.turns.push(turn.no);
     const drawing:Omit<Drawing,'shapes'>={turn:turn.no,mode:'sculpt',by:drawer?.kind??'human',name:drawer?.name??'A player',word:reveal.word,clay:turn.clay};
     await this.ctx.storage.put(`drawing/${turn.no}`,drawing);
     this.broadcast({t:'drawing',drawing:{...drawing,shapes:[]}});
    }else if(turn.mode==='act'&&turn.drawerId===AI_ID&&turn.gesture){
     room.turns.push(turn.no);
     const drawing:Omit<Drawing,'shapes'>={turn:turn.no,mode:'act',by:'ai',name:drawer?.name??'The AI',word:reveal.word,frames:turn.gesture.frames};
     await this.ctx.storage.put(`drawing/${turn.no}`,drawing);
     this.broadcast({t:'drawing',drawing:{...drawing,shapes:[]}});
    }
   }else if(event.type==='finished'){
    this.clearCamera();
   }
   if(!(event.type==='reveal'&&this.toldAi))this.say(sayFor(event,game!));
  }
  this.views();
  await this.save();
 }

 async webSocketMessage(ws:WebSocket,raw:string|ArrayBuffer){
  if(!this.room||!this.game||typeof raw!=='string'||raw.length>75_000)return;
  const now=Date.now(),rate=this.rates.get(ws)??{since:now,count:0};
  if(now-rate.since>1000){rate.since=now;rate.count=0;}
  this.rates.set(ws,rate);
  if(++rate.count>MESSAGES_PER_SECOND)return;
  const message=parseClientMessage(raw);
  if(!message)return;
  const {playerId}=this.meta(ws);
  if(message.t==='hello')return playerId?undefined:this.hello(ws,message);
  const player=this.game.player(playerId);
  if(!player)return;
  await this.receive(ws,player,message,now);
 }

 private async hello(ws:WebSocket,{name,token,hostKey}:Extract<ClientMessage,{t:'hello'}>){
  const game=this.game!,room=this.room!,meta=this.meta(ws);
  if(Date.now()-meta.openedAt>HELLO_MS)return ws.close(4400,'Too slow.');
  const host=hostKey===room.hostKey;
  let player:Player|null|undefined=token?game.state.players.find(p=>p.kind==='human'&&p.token===token):undefined;
  if(host)player??=game.state.players.find(p=>p.host);
  if(player){
   game.setConnected(player.id,true,Date.now());
   if(host)player.host=true;
  }else{
   player=game.join(name,host,'p-'+randomKey(8),randomKey(24));
   if(!player){this.send(ws,{t:'error',message:'This room is full.',fatal:true});return ws.close(4429,'Full');}
   this.post({kind:'system',text:`${player.name} joined.`});
  }
  for(const other of this.sockets())if(this.meta(other).playerId===player.id)other.close(4409,'Opened in another window.');
  ws.serializeAttachment({...meta,playerId:player.id,host:player.host} satisfies Attachment);
  this.send(ws,{
   t:'welcome',you:player.id,token:player.token,host:player.host,joinUrl:`${room.origin}/room/${game.state.code}`,
   ...(player.host?{seat:this.seat()}:{}),
   view:game.view(player.id,Date.now()),turn:game.state.turnNo,shapes:inOrder(this.shapes.values()),
   feed:room.feed,gallery:await this.gallery(),video:room.video,provider:room.provider,
   ...(room.check?{check:room.check}:{}),
  });
  if(player.host)for(const wake of this.hostWaiters.splice(0))wake();
  this.views();
  await this.save();
  // Only the host key makes this the room that a canvas on the same network attaches to.
  if(host)await this.env.POINTERS.get(this.env.POINTERS.idFromName(meta.network)).set(game.state.code);
 }

 private async gallery():Promise<Drawing[]>{
  const drawings:Drawing[]=[];
  for(const no of this.room!.turns.slice(-20)){
   const drawing=await this.ctx.storage.get<Omit<Drawing,'shapes'>>(`drawing/${no}`);
   if(drawing)drawings.push({...drawing,shapes:drawing.mode==='draw'?await this.stored(no):[]});
  }
  return drawings;
 }

 private async keep(turn=this.game!.state.turnNo){
  const ids=[...this.unsaved],prefix=this.prefix(turn);
  this.unsaved.clear();
  const gone=ids.filter(id=>!this.shapes.has(id)).map(id=>prefix+id),kept=ids.filter(id=>this.shapes.has(id));
  for(let i=0;i<gone.length;i+=128)await this.ctx.storage.delete(gone.slice(i,i+128));
  for(let i=0;i<kept.length;i+=128)await this.ctx.storage.put(Object.fromEntries(kept.slice(i,i+128).flatMap(id=>{const shape=this.shapes.get(id);return shape?[[prefix+id,shape]]:[];})));
 }
 private put(shape:BoardShape){this.shapes.set(shape.id,shape);this.unsaved.add(shape.id);this.game!.noteInk(Date.now());}
 private drop(id:string){this.shapes.delete(id);this.unsaved.add(id);}
 private full(){
  if(this.shapes.size>=MAX_INK_SHAPES)return true;
  let size=0;for(const shape of this.shapes.values())size+=pathSize(shape);
  return size>=MAX_PATHS;
 }

 private async receive(ws:WebSocket,player:Player,m:Exclude<ClientMessage,{t:'hello'}>,now:number){
  const game=this.game!,room=this.room!,turn=game.state.turnNo;
  switch(m.t){
   case 'edit':{
    if(!game.mayDraw(player.id))return;
    const grows=Object.values(m.diff).some(change=>change!==null),diff=grows&&this.full()?null:applyEdit(this.shapes,m.diff);
    if(!diff)return this.send(ws,{t:'board',turn,shapes:inOrder(this.shapes.values())});
    for(const id of Object.keys(diff))this.unsaved.add(id);
    if(Object.keys(diff).length)this.broadcast({t:'edit',turn,diff},ws);
    if(m.end){
     const first=game.state.turn?.nudgeAt===undefined;
     if(grows)game.noteInk(now);
     await this.keep();
     if(first)await this.save();
    }
    return;
   }
   case 'cursor':if(game.mayDraw(player.id))this.broadcast({t:'cursor',x:m.x,y:m.y},ws);return;
   case 'clay':{
    const res=game.setClay(player.id,m.turn,m.pieces,now);
    if(!res.ok){
     // Keep performer's workbench aligned with authoritative server clay state on rejection.
     if(game.state.turn?.no===m.turn)this.send(ws,{t:'clay',turn:m.turn,pieces:game.state.turn.clay});
     return;
    }
    this.broadcast({t:'clay',turn:m.turn,pieces:m.pieces},ws);
    await this.save();
    return;
   }
   case 'cam-frame':{
    if(!game.mayPerform(player.id,'act',m.turn,now))return;
    if(this.camera&&this.camera.turn===m.turn&&this.camera.actorId===player.id&&now-this.camera.at<CAM_FRAME_GAP_MS)return;
    this.camera={turn:m.turn,actorId:player.id,at:now};
    const startedNow=game.startHumanCameo(player.id,m.turn,now);
    const activated=game.setCameraActive(player.id,m.turn,true,now);
    this.broadcast({t:'cam-frame',turn:m.turn,actorId:player.id,jpeg:m.jpeg},ws);
    if(activated||startedNow){
     this.views();
     if(startedNow)await this.save();
    }
    return;
   }
   case 'cam-ready':{
    if(game.startHumanCameo(player.id,m.turn,now))await this.happened([{type:'performer-ready'}]);
    return;
   }
   case 'cam-fallback':{
    if(game.switchCameoToDraw(player.id,m.turn,now)){
     this.clearCamera(m.turn);
     this.shapes.clear();this.unsaved.clear();
     this.post({kind:'system',text:`${player.name} switched to Draw (no camera).`});
     await this.happened([{type:'performer-ready'}]);
    }
    return;
   }
   case 'cam-stop':{
    if(this.camera?.actorId===player.id||game.state.turn?.drawerId===player.id){
     this.clearCamera(m.turn);
     this.views();
    }
    return;
   }
   case 'guess':{
    const {result}=await this.guess(player,m.text,'web',m.turn);
    this.send(ws,{t:'guess-result',result});
    return;
   }
   case 'lock':{
    const res=game.lockAnswer(player.id,m.turn,m.text,now);
    this.send(ws,{t:'lock-result',ok:res.ok,...(!res.ok?{reason:res.reason}:{})});
    if(res.ok){
     this.post({kind:'system',text:`${player.name} locked an answer.`});
     await this.happened(res.events);
    }
    return;
   }
   case 'name':game.rename(player.id,m.name);return this.happened([]);
   case 'swap':
    if(this.shapes.size||!game.swap(player.id,now))return;
    return this.happened([]);
   case 'ack':{
    const sent=this.sentAt.get(m.n);
    if(sent===undefined)return;
    this.sentAt.delete(m.n);
    this.broadcast({t:'acked',n:m.n,ms:Math.max(0,now-sent),screens:this.sockets().length});
    return;
   }
  }
  if(!player.host)return;
  switch(m.t){
   case 'start':{
    const events=game.start(now,m.mode);
    if(typeof events==='string')return this.send(ws,{t:'error',message:events});
    this.callCache.clear();
    room.feed=[];
    await this.forgetDrawings();
    return this.happened(events);
   }
   case 'next-mode':
    game.setQueuedNextMode(m.mode);
    return this.happened([]);
   case 'skip':return this.happened(game.skip(now,m.mode));
   case 'end':return this.happened(game.end(now));
   case 'timer':{
    const {events}=game.setSeconds(m.seconds,now);
    this.post({kind:'system',text:`Timer set to ${game.state.settings.seconds}s.`});
    return this.happened(events);
   }
   case 'settings':{
    const prevSec=game.state.settings.seconds;
    Object.assign(game.state.settings,m.settings);
    let events:GameEvent[]=[];
    if(m.settings.seconds!==undefined&&m.settings.seconds!==prevSec){
     events=game.setSeconds(m.settings.seconds,now).events;
    }
    return this.happened(events);
   }
   case 'kick':{
    if(m.id===player.id||game.player(m.id)?.kind!=='human')return;
    for(const other of this.sockets())if(this.meta(other).playerId===m.id)other.close(4403,'The host removed you.');
    return this.happened(game.remove(m.id,now));
   }
   case 'link-check':{
    room.check={code:String(100+Math.floor(secureRandom()*900)),passed:false};
    this.broadcast({t:'check',check:room.check});
    this.say({text:'GAME: Link test. Read the big number in your live video, and call link_check with it.',ttlMs:20_000});
    return this.save();
   }
   case 'video':{
    const nextProvider:LiveProviderKind=m.connected?(m.provider??'mcp-realtime'):'none';
    if(room.video===m.connected&&room.provider===nextProvider)return;
    room.video=m.connected&&nextProvider!=='mock-stand-in';
    if(m.connected){
     room.provider=nextProvider;
     if(nextProvider==='mock-stand-in'||nextProvider==='gpt-live-1.2')room.aiLinked=true;
     game.setAiConnection({
      video:room.video,
      tools:room.aiLinked,
      provider:nextProvider,
     });
     if(room.video){
      this.say(brief(game,this.seat()));
      const {phase,turn:current}=game.state;
      if(phase==='drawing'&&current)this.say(sayFor({type:'turn'},game));
     }
    }else{
     // Stage video dropped or direct/mock bridge disconnected -> NEVER keep Live AI falsely green!
     const toolsOnly=room.aiLinked&&room.provider==='mcp-realtime';
     room.provider=toolsOnly?'mcp-realtime':'none';
     if(!toolsOnly)room.aiLinked=false;
     game.setAiConnection({
      video:false,
      tools:toolsOnly,
      provider:room.provider,
     });
    }
    this.broadcast({t:'video',connected:room.video,provider:room.provider});
    return this.happened([]);
   }
   case 'rtc-answer':{
    const call=this.calls.get(m.id);
    if(call?.ws===ws)call.settle(m.sdp??new Error(m.error??'The stage did not answer.'));
   }
  }
 }

 private async forgetDrawings(){
  for(const prefix of ['shape/','drawing/']){
   const keys=[...(await this.ctx.storage.list({prefix})).keys()];
   for(let i=0;i<keys.length;i+=128)await this.ctx.storage.delete(keys.slice(i,i+128));
  }
  this.room!.turns=[];
 }

 async webSocketClose(ws:WebSocket){await this.left(ws);}
 async webSocketError(ws:WebSocket){await this.left(ws);}
 private async left(ws:WebSocket){
  const {playerId}=this.meta(ws)??{};
  for(const call of this.calls.values())if(call.ws===ws)call.settle(new Error('The stage went away.'));
  if(!this.room||!this.game||!playerId)return;
  if(this.sockets().some(other=>other!==ws&&this.meta(other).playerId===playerId))return;
  if(this.camera?.actorId===playerId)this.clearCamera();
  const player=this.game.player(playerId);
  if(player?.host&&this.room.video){
   this.room.video=false;this.room.provider='none';
   this.room.aiLinked=false;
   this.game.setAiConnection({video:false,tools:false,provider:'none'});
   this.broadcast({t:'video',connected:false,provider:'none'});
  }
  if(this.game.setConnected(playerId,false,Date.now()))await this.happened([]);
 }

 // ---------------------------------------------------------------------------
 // Guessing (equal rules for every seat)
 // ---------------------------------------------------------------------------
 private async guess(player:Player,text:string,via:Via,turnNo?:number){
  const game=this.game!,clean=text.replace(/[\p{C}<>]/gu,'').replace(/\s+/g,' ').trim().slice(0,40);
  if(!clean)return {result:'wrong' as const};
  const {result,points,events}=game.guess(player.id,clean,Date.now(),turnNo);
  const who={playerId:player.id,name:player.name,by:player.kind,via};
  if(result==='correct')this.post({kind:'correct',...who,text:'got it!',points});
  else if(result==='wrong')this.post({kind:'guess',...who,text:clean});
  if(result==='correct'||events.length){
   this.toldAi=via!=='web';
   try{await this.happened(events);}finally{this.toldAi=false;}
  }
  return {result,points};
 }

 // ---------------------------------------------------------------------------
 // Scoped AI Tools (identical rules & bounds for MCP, GPT Live 1.2, and Mock Stand-in)
 // ---------------------------------------------------------------------------
 private command(name:string,detail:string,more:BoardCommand={},secret?:string){
  const n=++this.room!.cmd;
  this.sentAt.set(n,Date.now());
  for(const old of this.sentAt.keys())if(old<n-50)this.sentAt.delete(old);
  this.broadcast(id=>({t:'cmd',n,name,detail:secret&&!this.game!.knowsWord(id)?secret:detail,turn:this.game!.state.turnNo,...more}));
 }

 private rememberCall(callId:string|undefined,reply:AiReply){
  if(!callId)return reply;
  this.callCache.set(callId,reply);
  if(this.callCache.size>128)this.callCache.delete(this.callCache.keys().next().value!);
  return reply;
 }

 async ai(key:string,call:AiCall,sourceProvider?:LiveProviderKind):Promise<AiReply>{
  const {room,game}=this;
  if(!room||!game||key!==room.aiKey)return no('No room has this seat code. Use the seat from open_doodle_room.');
  if(call.callId&&this.callCache.has(call.callId))return this.callCache.get(call.callId)!;

  const now=Date.now();
  const provider:LiveProviderKind=sourceProvider??(room.provider!=='none'?room.provider:'mcp-realtime');
  const videoConnected=provider==='mock-stand-in'?false:room.video;
  if(!room.aiLinked||game.state.aiToolsReady!==true||game.state.aiVideoReady!==videoConnected||game.state.aiProvider!==provider){
   room.aiLinked=true;
   if(room.provider==='none'||sourceProvider)room.provider=provider;
   game.setAiConnection({video:videoConnected,tools:true,provider:room.provider});
   this.views();
   await this.save();
  }

  const reply=await this.runAiCall(call,now);
  return this.rememberCall(call.callId,reply);
 }

 private async runAiCall(call:AiCall,now:number):Promise<AiReply>{
  const room=this.room!,game=this.game!;
  const {state}=game;
  const checkTurn=(expected?:number)=>expected!==undefined&&expected!==state.turnNo
   ?no(`Stale turn ${expected}; the active turn is ${state.turnNo}.`,{stale:true,turn:state.turnNo}):null;

  switch(call.tool){
   case 'state':return {ok:true,...this.describe()};
   case 'set_timer':{
    const {seconds,events}=game.setSeconds(call.seconds,now);
    this.command('set_timer',`${seconds}s`);
    await this.happened(events);
    return {ok:true,text:`Timer set to ${seconds} seconds.`,data:{seconds}};
   }
   case 'link_check':{
    const said=call.code.replace(/\D/g,''),passed=Boolean(room.check&&said===room.check.code);
    this.command('link_check',said||'?');
    if(!room.check)return no('No link test is running. The host starts one in the lobby.');
    if(!passed)return no('That is not the number in the video. Look again.');
    room.check.passed=true;
    this.broadcast({t:'check',check:room.check});
    await this.save();
    return {ok:true,text:'Correct. You can see the live stage, and your tool calls reach the game.'};
   }
   case 'submit_guess':{
    const stale=checkTurn(call.turn);if(stale)return stale;
    if(game.isSealedMode)return no('This is a sealed-answer round (Detective or Wordplay). Use lock_answer instead.');
    if(game.aiPerforms)return no('It is your turn to perform, so you cannot guess.');
    if(!game.humanPerforms)return no(state.reveal?`That round is over. The answer was "${state.reveal.word}".`:'Nobody is performing right now.');
    if(!state.turn?.startedAt)return no('The performer is still setting up their camera. Wait for them to begin.');
    const ai=game.player(AI_ID)!,quoted=JSON.stringify(call.word.slice(0,40));
    const {result,points}=await this.guess(ai,call.word,'mcp',call.turn);
    // A refused guess can hold the answer too, and others may still be guessing.
    this.command('submit_guess',quoted,{},result==='correct'?'"•••••" ✓':result==='wrong'?undefined:'"•••••"');
    if(result==='correct')return {ok:true,text:`Correct! You get ${points} points.`,data:{correct:true,points,turn:state.turnNo}};
    if(result==='slow')return no('Too fast. One guess at a time.');
    if(result==='long')return no('Give one guess at a time, as one word or short phrase.');
    if(result==='closed')return no('Guessing is closed for this turn (already solved or time up).',{closed:true});
    return {ok:true,text:'Not it. Look at the live stage again and try another guess.',data:{correct:false}};
   }
   case 'lock_answer':{
    const stale=checkTurn(call.turn);if(stale)return stale;
    const turnNo=call.turn??state.turnNo;
    const res=game.lockAnswer(AI_ID,turnNo,call.text,now);
    if(!res.ok){
     if(res.events.length)await this.happened(res.events);
     return no(res.reason,{locked:false});
    }
    this.command('lock_answer','sealed privately');
    this.post({kind:'system',text:`${game.player(AI_ID)!.name} locked an answer.`});
    this.toldAi=true;
    try{await this.happened(res.events);}finally{this.toldAi=false;}
    return {ok:true,text:'Your private answer is locked. Scoring happens together at reveal.',data:{locked:true,turn:turnNo}};
   }
   case 'get_my_prompt':{
    const stale=checkTurn(call.turn);if(stale)return stale;
    if(!game.aiPerforms)return no(game.humanPerforms?`${game.drawer?.name} is performing. View the live stage and call submit_guess.`:'It is not your turn to perform.');
    const started=game.startAiTurn(now,call.turn);
    if(!started)return no('Could not claim prompt for this turn.');
    const {word,mode,fresh}=started;
    if(fresh){
     this.command('get_my_prompt',`${MODE_META[mode].label} secret taken`);
     await this.happened([{type:'ai-started'}]);
    }
    const guide=mode==='act'
     ?`Call perform_pose_sequence with 4–8 poses. ${POSE_GUIDE}`
     :mode==='sculpt'
      ?`Call shape_clay with 4–18 clay balls, blocks, and rolls. ${CLAY_GUIDE}`
      :'Draw with draw_many / draw_shape / draw_stroke / fill_region on the 0..1000 canvas.';
    return {
     ok:true,
     text:`Your secret ${MODE_META[mode].label} prompt is "${word}". Never say, spell, or write it. ${guide} You have ${state.settings.seconds} seconds.`,
     data:{secretWord:word,word,mode,turn:state.turnNo,seconds:state.settings.seconds},
    };
   }
   case 'perform_pose_sequence':{
    const stale=checkTurn(call.turn);if(stale)return stale;
    const parsed=parsePoseFrames(call.frames);
    if('error' in parsed)return no(parsed.error);
    const turnNo=call.turn??state.turnNo;
    const res=game.setGesture(AI_ID,turnNo,parsed.frames,now);
    if(!res.ok)return no(res.reason);
    this.broadcast({t:'gesture',turn:turnNo,at:res.at,frames:parsed.frames});
    this.command('perform_pose_sequence',`${parsed.frames.length} poses`);
    await this.save();
    return {ok:true,text:`Avatar is performing your ${parsed.frames.length}-pose loop on the shared stage.`,data:{performed:true,frames:parsed.frames.length,turn:turnNo}};
   }
   case 'shape_clay':{
    const stale=checkTurn(call.turn);if(stale)return stale;
    const parsed=parseClayPieces(call.pieces);
    if('error' in parsed)return no(parsed.error);
    const turnNo=call.turn??state.turnNo;
    const res=game.setClay(AI_ID,turnNo,parsed.pieces,now);
    if(!res.ok)return no(res.reason);
    this.broadcast({t:'clay',turn:turnNo,pieces:parsed.pieces});
    this.command('shape_clay',`${parsed.pieces.length} pieces`);
    await this.save();
    // A person sees that a piece hangs in the air. A tool call has to say it.
    const loose=floating(parsed.pieces).map(i=>i+1);
    return {
     ok:true,
     text:`Clay turntable updated with ${parsed.pieces.length} pieces.${loose.length?` Not touching anything, so in the air: piece ${loose.join(', ')}. Move them onto the platter (y=94) or against another piece, and call shape_clay again.`:' Everything is attached.'}`,
     data:{shaped:true,pieces:parsed.pieces.length,turn:turnNo,...(loose.length?{floating_pieces:loose}:{})},
    };
   }
  }

  const stale=checkTurn(call.turn);if(stale)return stale;
  if(!game.aiPerforms||game.mode!=='draw')return no(game.humanPerforms?`${game.drawer?.name} is performing. View your live video and guess.`:'Drawing tools only work on your Draw turn.');
  if(!state.turn!.startedAt)return no('Call get_my_prompt first to claim your secret word.');
  if(now>=state.turn!.endsAt)return no('Time is up for this turn.');

  switch(call.tool){
   case 'undo':{
    const last=lastMark(this.shapes.values());
    if(!last)return no('The canvas is empty.');
    if('remove' in last)this.drop(last.remove);else this.put(last.replace);
    this.command('undo','',last);
    await this.keep();
    return {ok:true,text:`Removed the last mark. ${this.shapes.size} left.`};
   }
   case 'clear_canvas':
    for(const id of [...this.shapes.keys()])this.drop(id);
    this.command('clear_canvas','',{clear:true});
    await this.keep();
    return {ok:true,text:'The canvas is empty.'};
   case 'draw':{
    const board=new Map(this.shapes),steps:BoardCommand[]=[],problems:string[]=[];
    let mark=nextMark(board.values()),index=inOrder(board.values()).at(-1)?.index;
    for(const item of call.items){
     if(board.size>=MAX_INK_SHAPES||this.full())return no(`The ink limit (${MAX_INK_SHAPES} marks) is reached. Use undo or clear_canvas.`);
     const id='shape:a-'+randomKey(8),color=parseColor(item.color),width=('width' in item?item.width:undefined)??10;
     if(item.type==='fill'){
      const target=closedAt(board.values(),item.x,item.y);
      if(!target){problems.push(`Nothing closed is around ${Math.round(item.x)},${Math.round(item.y)}. Fill works inside one closed shape or closed stroke.`);continue;}
      const shape=painted(target,color,mark++);
      board.set(shape.id,shape);steps.push({paint:{shape,at:[item.x,item.y]}});
      continue;
     }
     const path=item.type==='stroke'?{pts:smooth(item.points.map(({x,y})=>[x,y])),closed:false}:shapePath(item.shape);
     if('error' in path){problems.push(path.error);continue;}
     const fill=item.type==='shape'&&item.fill&&path.closed&&!/^(none|transparent)$/i.test(item.fill)?parseColor(item.fill):undefined;
     const shape=strokeShape(id,index=getIndexAbove(index),mark++,path.pts,{closed:path.closed,color,width,fill});
     board.set(id,shape);steps.push({draw:shape});
    }
    if(problems.length)return no(`Nothing was drawn. ${problems.join(' ')}`);
    for(const [i,step] of steps.entries()){
     this.put(step.draw??step.paint!.shape);
     this.command(call.name,steps.length>1?`${call.detail} ${i+1}/${steps.length}`:call.detail,step);
    }
    await this.keep();
    await this.save();
    const left=Math.max(0,Math.round((state.turn!.endsAt-now)/1000));
    return {ok:true,text:`Drawn. ${this.shapes.size} marks on the canvas, ${left} seconds left.`,data:{shapes:this.shapes.size,secondsLeft:left,turn:state.turnNo}};
   }
  }
 }

 /** Zero-leak state summary for MCP `get_game_state` and `doodle://game/state` resource. Equal public evidence! */
 async state(){return this.game?this.describe():null;}
 private describe(){
  const {state}=this.game!,now=Date.now(),{turn,reveal}=state;
  const mode=turn?.mode??reveal?.mode??'draw';
  const modeLabel=MODE_META[mode].label;
  const watchingDetective=Boolean(state.phase==='drawing'&&turn?.mode==='detective'&&turn.watchUntil&&now<turn.watchUntil);
  const clueOpen=Boolean(state.phase==='drawing'&&turn?.clue&&!watchingDetective);
  const doing=state.phase==='lobby'?'Waiting in the lobby for the host to start.'
   :state.phase==='finished'?'The game is over.'
   :reveal?`Turn ${state.turnNo} (${modeLabel}) over. The answer was "${reveal.word}".`
   :watchingDetective?`Turn ${state.turnNo} (Detective): watch the visual scene on the stage. The question opens soon.`
   :clueOpen?`Turn ${state.turnNo} (${modeLabel}): "${turn!.clue}". Lock one private answer with lock_answer.`
   :this.game!.aiPerforms?turn!.startedAt?`Turn ${state.turnNo} (${modeLabel}): you are performing silently.`:`Turn ${state.turnNo} (${modeLabel}): your turn to perform. Call get_my_prompt.`
   :turn?.startedAt===undefined?`Turn ${state.turnNo} (${modeLabel}): ${this.game!.drawer?.name} is setting up their camera.`
   :`Turn ${state.turnNo} (${modeLabel}): ${this.game!.drawer?.name} is performing. View your live video and call submit_guess.`;

  // Strictly NO secret word, NO stroke vectors, NO Detective scene metadata, NO sealed answers.
  // Public wrong guesses are shared equally with humans and AI.
  const data={
   phase:state.phase,
   mode,
   turn:state.turnNo,
   round:state.round,
   rounds:state.settings.rounds,
   timer_seconds:state.settings.seconds,
   you_perform:this.game!.aiPerforms,
   you_draw:this.game!.aiPerforms&&mode==='draw',
   ...(clueOpen?{public_clue:turn!.clue}:{}),
   ...(watchingDetective?{watching_scene:true}:{}),
   ...(turn&&!MODE_META[mode].sealed&&turn.publicGuesses.length?{recent_guesses:turn.publicGuesses}:{}),
   ...(turn&&MODE_META[mode].sealed?{locked_seats:turn.sealed.length,you_locked:turn.sealed.some(e=>e.playerId===AI_ID)}:{}),
   ...(turn?.startedAt&&state.phase==='drawing'?{seconds_left:Math.max(0,Math.round((turn.endsAt-now)/1000))}:{}),
   scores:Object.fromEntries(this.game!.active.map(p=>[p.name,p.score])),
   video_connected:this.room!.video,
   provider:this.room!.provider,
  };
  return {text:`${doing}${this.room!.video?'':' Your live video is not connected.'}`,data};
 }

 // ---------------------------------------------------------------------------
 // Host-owned WebRTC stage relay (`io.modelcontextprotocol/realtime`)
 // ---------------------------------------------------------------------------
 private async waitForHost(){
  const existing=this.hosts().at(-1);
  if(existing)return existing;
  await new Promise<void>(resolve=>{
   const timer=setTimeout(()=>{
    const idx=this.hostWaiters.indexOf(done);
    if(idx>=0)this.hostWaiters.splice(idx,1);
    resolve();
   },HOST_WAIT_MS);
   const done=()=>{clearTimeout(timer);resolve();};
   this.hostWaiters.push(done);
  });
  return this.hosts().at(-1);
 }

 async callCanvas(hostKey:string|null,offer:string):Promise<{answer:string;id:string}|{error:string}>{
  if(!this.room||hostKey!==null&&hostKey!==this.room.hostKey)return {error:'This room does not exist, or it has ended.'};
  const ws=await this.waitForHost();
  if(!ws)return {error:'Open the game first. Its stage canvas is the video source.'};
  const id=crypto.randomUUID(),iceServers=await turnServers(this.env);
  try{
   const answer=await new Promise<string>((resolve,reject)=>{
    const timer=setTimeout(()=>settle(new Error('The stage did not answer. Keep the game visible and attach again.')),RTC_ANSWER_MS);
    const settle=(ans:string|Error)=>{
     clearTimeout(timer);this.calls.delete(id);
     if(typeof ans==='string')resolve(ans);else reject(ans);
    };
    this.calls.set(id,{ws,settle});
    this.send(ws,{t:'rtc-offer',id,sdp:offer,...(iceServers?{iceServers}:{})});
   });
   this.room.canvasLine=id;
   await this.save();
   return {id,answer};
  }catch(error){return {error:(error as Error).message};}
 }

 async closeCanvas(id:string){
  if(this.room?.canvasLine!==id)return false;
  this.room.canvasLine=undefined;
  for(const ws of this.hosts())this.send(ws,{t:'rtc-close',id});
  await this.save();
  return true;
 }
}

function secureRandom(){return crypto.getRandomValues(new Uint32Array(1))[0]/2**32;}

export class Pointer extends DurableObject{
 async set(value:string){await this.ctx.storage.put('value',value);await this.ctx.storage.setAlarm(Date.now()+IDLE_MS);}
 async get(){return await this.ctx.storage.get<string>('value')??null;}
 async alarm(){await this.ctx.storage.deleteAll();}
}
