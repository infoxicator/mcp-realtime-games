import {DurableObject} from 'cloudflare:workers';
import {parseClientMessage,type ClientMessage,type Drawing,type BoardCommand,type FeedItem,type LinkCheck,type ServerMessage,type Via} from '../src/shared/protocol';
import {painted,type BoardShape} from '../src/shared/shapes';
import {getIndexAbove} from '@tldraw/utils';
import {AI_ID,Game,type GameEvent,type GameState,type Player} from './game';
import {brief,sayFor,type Say} from './prompts';
import {turnServers,type TurnBindings} from './turn';
import {parseColor,shapePath,smooth,type ShapeInput} from './drawing';
import {applyEdit,closedAt,inOrder,lastMark,nextMark,pathSize,strokeShape} from './shapes';

const IDLE_MS=3*60*60_000;
const RTC_ANSWER_MS=12_000;
const HELLO_MS=15_000;
const MAX_SOCKETS=40;
const MAX_SHAPES=1500,MAX_PATHS=480_000,MAX_AI_SHAPES=400;
const MESSAGES_PER_SECOND=150;
const FEED_SIZE=60;

interface Room{game:GameState;hostKey:string;aiKey:string;origin:string;feed:FeedItem[];feedId:number;cmd:number;turns:number[];video:boolean;aiLinked:boolean;check?:LinkCheck;usedAt:number;canvasLine?:string}
interface Attachment{playerId?:string;host?:boolean;openedAt:number}
interface Rate{since:number;count:number}

export type DrawItem=
 |{type:'stroke';points:{x:number;y:number}[];color?:string;width?:number}
 |{type:'shape';shape:ShapeInput;color?:string;width?:number;fill?:string}
 |{type:'fill';x:number;y:number;color:string};
export type AiCall=
 |{tool:'state'}|{tool:'start_drawing'}|{tool:'undo'}|{tool:'clear_canvas'}
 |{tool:'submit_guess';word:string}|{tool:'check_spoken_guess';guess:string;player?:string}
 |{tool:'link_check';code:string}
 |{tool:'draw';name:string;detail:string;items:DrawItem[]};
export interface AiReply{ok:boolean;text:string;data?:Record<string,unknown>}

const randomKey=(length:number)=>{
 const letters='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
 return Array.from(crypto.getRandomValues(new Uint8Array(length)),byte=>letters[byte%letters.length]).join('');
};
const no=(text:string):AiReply=>({ok:false,text});

/** One room: the game, its sockets, and the only place where a word leaves the server. */
export class DoodleRoom extends DurableObject<TurnBindings>{
 private room?:Room;
 private game?:Game;
 /** The tldraw shapes of this turn, by id. */
 private shapes=new Map<string,BoardShape>();
 private unsaved=new Set<string>();
 private rates=new WeakMap<WebSocket,Rate>();
 private calls=new Map<string,{ws:WebSocket;settle:(answer:string|Error)=>void}>();
 /** When each command left, until the first browser says that it has it. */
 private sentAt=new Map<number,number>();
 /** The result of a tool call already tells ChatGPT how the round ended. */
 private toldAi=false;

 constructor(ctx:DurableObjectState,env:TurnBindings){
  super(ctx,env);
  void ctx.blockConcurrencyWhile(async()=>{
   const room=await ctx.storage.get<Room>('room');
   if(room)await this.load(room);
  });
 }
 private async load(room:Room){
  this.room=room;
  this.game=new Game(room.game,secureRandom);
  this.shapes=new Map((await this.stored(room.game.turnNo)).map(shape=>[shape.id,shape]));
 }
 private prefix(turn:number){return `shape/${String(turn).padStart(4,'0')}/`;}
 private async stored(turn:number){return inOrder((await this.ctx.storage.list<BoardShape>({prefix:this.prefix(turn)})).values());}

 async create(input:{code:string;origin:string;aiPlays:boolean}):Promise<{hostKey:string;seat:string}|null>{
  if(this.room)return null;
  const game=Game.create(input.code,input.aiPlays,secureRandom);
  this.game=game;
  this.room={game:game.state,hostKey:randomKey(24),aiKey:randomKey(6),origin:input.origin,feed:[],feedId:0,cmd:0,turns:[],video:false,aiLinked:false,usedAt:Date.now()};
  await this.save();
  return {hostKey:this.room.hostKey,seat:this.seat()};
 }
 private seat(){return `${this.room!.game.code}-${this.room!.aiKey}`;}
 async info(){return this.room?{code:this.room.game.code,players:this.game!.active.filter(p=>p.kind==='human').length,phase:this.room.game.phase}:null;}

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
   this.room=undefined;this.game=undefined;this.shapes.clear();
   await this.ctx.storage.deleteAll();
   return;
  }
  // Nobody is here, for example during a reload. The game goes on when somebody comes back.
  if(!this.ctx.getWebSockets().length||this.game.nextWake(now)===undefined)return this.schedule();
  await this.happened(this.game.tick(now));
 }

 // ---------------------------------------------------------------------------
 // Sockets
 // ---------------------------------------------------------------------------
 async fetch(request:Request):Promise<Response>{
  if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('Use a WebSocket',{status:426});
  if(!this.room)return new Response('No such room',{status:404});
  if(this.ctx.getWebSockets().length>=MAX_SOCKETS)return new Response('This room is full',{status:429});
  const {0:client,1:server}=new WebSocketPair();
  this.ctx.acceptWebSocket(server);
  server.serializeAttachment({openedAt:Date.now()} satisfies Attachment);
  return new Response(null,{status:101,webSocket:client});
 }
 private meta(ws:WebSocket){return ws.deserializeAttachment() as Attachment;}
 private send(ws:WebSocket,message:ServerMessage){try{ws.send(JSON.stringify(message));}catch{/* It is closing. */}}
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

 /** Tells everybody what the rules did, and saves it. */
 private async happened(events:GameEvent[]){
  const {game}=this,room=this.room!;
  for(const event of events){
   if(event.type==='turn'){
    this.shapes.clear();this.unsaved.clear();
    this.post({kind:'system',text:`${game!.drawer!.name} draws now.`});
   }else if(event.type==='reveal'){
    const {turn,reveal}=event,drawer=game!.player(turn.drawerId);
    if(this.shapes.size){
     await this.keep(turn.no);
     room.turns.push(turn.no);
     const drawing:Omit<Drawing,'shapes'>={turn:turn.no,by:drawer?.kind??'human',name:drawer?.name??'A player',word:reveal.word};
     await this.ctx.storage.put(`drawing/${turn.no}`,drawing);
     this.broadcast({t:'drawing',drawing:{...drawing,shapes:inOrder(this.shapes.values())}});
    }
   }
   if(!(event.type==='reveal'&&this.toldAi))this.say(sayFor(event,game!));
  }
  this.views();
  await this.save();
 }

 async webSocketMessage(ws:WebSocket,raw:string|ArrayBuffer){
  if(!this.room||!this.game||typeof raw!=='string'||raw.length>70_000)return;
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
  // The widget in ChatGPT may have no storage. The host key is enough to get the host's seat back.
  if(host)player??=game.state.players.find(p=>p.host);
  if(player){
   game.setConnected(player.id,true,Date.now());
   if(host)player.host=true;
  }else{
   player=game.join(name,host,'p-'+randomKey(8),randomKey(24));
   if(!player){this.send(ws,{t:'error',message:'This room is full.',fatal:true});return ws.close(4429,'Full');}
   this.post({kind:'system',text:`${player.name} joined.`});
  }
  // One window for each player. A reload replaces the old one.
  for(const other of this.sockets())if(this.meta(other).playerId===player.id)other.close(4409,'Opened in another window.');
  ws.serializeAttachment({...meta,playerId:player.id,host:player.host} satisfies Attachment);
  this.send(ws,{t:'welcome',you:player.id,token:player.token,host:player.host,joinUrl:`${room.origin}/room/${game.state.code}`,
   ...(player.host?{seat:this.seat()}:{}),view:game.view(player.id,Date.now()),turn:game.state.turnNo,shapes:inOrder(this.shapes.values()),feed:room.feed,
   gallery:await this.gallery(),video:room.video,...(room.check?{check:room.check}:{})});
  this.views();
  await this.save();
 }
 private async gallery():Promise<Drawing[]>{
  const drawings:Drawing[]=[];
  for(const no of this.room!.turns.slice(-20)){
   const drawing=await this.ctx.storage.get<Omit<Drawing,'shapes'>>(`drawing/${no}`);
   if(drawing)drawings.push({...drawing,shapes:await this.stored(no)});
  }
  return drawings;
 }

 /** Saves what has changed on the board. */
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
  if(this.shapes.size>=MAX_SHAPES)return true;
  let size=0;for(const shape of this.shapes.values())size+=pathSize(shape);
  return size>=MAX_PATHS;
 }

 private async receive(ws:WebSocket,player:Player,m:Exclude<ClientMessage,{t:'hello'}>,now:number){
  const game=this.game!,room=this.room!,turn=game.state.turnNo;
  switch(m.t){
   case 'edit':{
    // Whose turn it is counts when the change arrives, not when it was made.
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
   case 'guess':{
    const {result}=await this.guess(player,m.text,'web');
    this.send(ws,{t:'guess-result',result});
    return;
   }
   case 'got-it':{
    const got=game.gotIt(player.id,now);
    if(!got)return;
    this.post({kind:'correct',playerId:player.id,name:player.name,by:'human',text:'said it out loud',points:got.points,via:'button'});
    return this.happened(got.events);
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
    const events=game.start(now);
    if(typeof events==='string')return this.send(ws,{t:'error',message:events});
    room.feed=[];
    await this.forgetDrawings();
    return this.happened(events);
   }
   case 'skip':return this.happened(game.skip(now));
   case 'end':return this.happened(game.end(now));
   case 'settings':Object.assign(game.state.settings,m.settings);return this.happened([]);
   case 'kick':{
    if(m.id===player.id||game.player(m.id)?.kind!=='human')return;
    for(const other of this.sockets())if(this.meta(other).playerId===m.id)other.close(4403,'The host removed you.');
    return this.happened(game.remove(m.id,now));
   }
   case 'link-check':{
    room.check={code:String(100+Math.floor(secureRandom()*900)),passed:false};
    this.broadcast({t:'check',check:room.check});
    // The number is only in the video. Naming it here would prove nothing.
    this.say({text:'GAME: Link test. Read the big number in your live video, and call link_check with it.',ttlMs:20_000});
    return this.save();
   }
   case 'video':{
    if(room.video===m.connected)return;
    room.video=m.connected;
    if(m.connected){
     if(game.state.phase==='lobby')game.state.settings.aiPlays=true;
     room.aiLinked=true;
     this.say(brief(game,this.seat()));
     const {phase,turn:current}=game.state;
     if(phase==='drawing'&&current)this.say(sayFor({type:'turn'},game));
    }
    this.broadcast({t:'video',connected:m.connected});
    return this.happened([]);
   }
   case 'rtc-answer':{
    const call=this.calls.get(m.id);
    if(call?.ws===ws)call.settle(m.sdp??new Error(m.error??'The canvas did not answer.'));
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
  for(const call of this.calls.values())if(call.ws===ws)call.settle(new Error('The canvas went away.'));
  if(!this.room||!this.game||!playerId)return;
  if(this.sockets().some(other=>other!==ws&&this.meta(other).playerId===playerId))return;
  const player=this.game.player(playerId);
  if(player?.host&&this.room.video){this.room.video=false;this.broadcast({t:'video',connected:false});}
  if(this.game.setConnected(playerId,false,Date.now()))await this.happened([]);
 }

 // ---------------------------------------------------------------------------
 // Guesses, from a browser or from ChatGPT
 // ---------------------------------------------------------------------------
 private async guess(player:Player,text:string,via:Via){
  const game=this.game!,clean=text.replace(/[\p{C}<>]/gu,'').replace(/\s+/g,' ').trim().slice(0,40);
  if(!clean)return {result:'wrong' as const};
  const {result,points,events}=game.guess(player.id,clean,Date.now());
  const who={playerId:player.id,name:player.name,by:player.kind,via};
  if(result==='correct')this.post({kind:'correct',...who,text:'got it!',points});
  else if(result==='wrong'||result==='close')this.post({kind:'guess',...who,text:clean});
  if(result==='correct'){
   this.toldAi=via!=='web';
   try{await this.happened(events);}finally{this.toldAi=false;}
  }
  return {result,points};
 }

 // ---------------------------------------------------------------------------
 // ChatGPT's hands: every MCP tool ends here, and goes on to the browsers as a numbered command
 // ---------------------------------------------------------------------------
 private command(name:string,detail:string,more:BoardCommand={},secret?:string){
  const n=++this.room!.cmd;
  // Without a screen that answers, the command would wait here for ever.
  this.sentAt.set(n,Date.now());
  for(const old of this.sentAt.keys())if(old<n-50)this.sentAt.delete(old);
  this.broadcast(id=>({t:'cmd',n,name,detail:secret&&!this.game!.knowsWord(id)?secret:detail,turn:this.game!.state.turnNo,...more}));
 }

 async ai(key:string,call:AiCall):Promise<AiReply>{
  const {room,game}=this;
  if(!room||!game||key!==room.aiKey)return no('No room has this seat code. Use the seat from open_doodle_room, or ask the host to read it out.');
  const now=Date.now(),{state}=game;
  if(!room.aiLinked){
   room.aiLinked=true;
   if(state.phase==='lobby')state.settings.aiPlays=true;
   this.views();
   await this.save();
  }
  switch(call.tool){
   case 'state':return {ok:true,...this.describe()};
   case 'link_check':{
    const said=call.code.replace(/\D/g,''),passed=Boolean(room.check&&said===room.check.code);
    this.command('link_check',said||'?');
    if(!room.check)return no('No link test is running. The host starts one in the lobby.');
    if(!passed)return no('That is not the number in the video. Look again.');
    room.check.passed=true;
    this.broadcast({t:'check',check:room.check});
    await this.save();
    return {ok:true,text:'Correct. You can see the live canvas, and your tool calls reach the game.'};
   }
   case 'submit_guess':{
    if(game.aiDraws)return no('It is your turn to draw, so you cannot guess.');
    if(!game.humanDraws)return no(state.reveal?`That round is over. The word was "${state.reveal.word}".`:'Nobody is drawing now.');
    const ai=game.player(AI_ID)!,quoted=JSON.stringify(call.word.slice(0,40));
    const {result,points}=await this.guess(ai,call.word,'mcp');
    this.command('submit_guess',quoted,{},result==='correct'?'"•••••" ✓':undefined);
    // "Close" would be a clue from outside the video, so ChatGPT does not get it.
    if(result==='correct')return {ok:true,text:`Correct! You get ${points} points. Celebrate in a few words.`,data:{correct:true,points}};
    if(result==='slow')return no('Too fast. One guess at a time.');
    if(result==='long')return no('Give one guess at a time, as one word or a short name.');
    if(result==='closed')return no('You already have this one. Wait for the next round.');
    return {ok:true,text:'Not it. Look at the video again and make a different guess.',data:{correct:false}};
   }
   case 'check_spoken_guess':{
    if(!game.aiDraws)return no('Only use this while you draw.');
    const wanted=call.player?.trim().toLowerCase();
    const player=(wanted&&game.active.find(p=>p.kind==='human'&&p.name.toLowerCase()===wanted))||game.active.find(p=>p.host)||game.active.find(p=>p.kind==='human');
    if(!player)return no('Nobody is here to guess.');
    const {result,points}=await this.guess(player,call.guess,'voice');
    this.command('check_spoken_guess',JSON.stringify(call.guess.slice(0,40)),{},result==='correct'?'"•••••" ✓':undefined);
    if(result==='correct')return {ok:true,text:`Correct! ${player.name} gets ${points} points.`,data:{correct:true,points}};
    if(result==='closed')return no(`${player.name} cannot guess now.`);
    if(result==='slow'||result==='long')return no('Pass one short guess at a time.');
    return {ok:true,text:`${result==='close'?'Very close, but not':'Not'} the word. Encourage them without giving it away.`,data:{correct:false,close:result==='close'}};
   }
   case 'start_drawing':{
    if(!game.aiDraws)return no(game.humanDraws?`${game.drawer?.name} is drawing. Watch your video and guess.`:'It is not your turn to draw.');
    const fresh=!state.turn!.startedAt,word=game.startAiDrawing(now)!;
    this.command('start_drawing','secret word taken');
    if(fresh)await this.happened([{type:'ai-started'}]);
    return {ok:true,text:`Your secret word is "${word}". Do not say or write it, or any part of it. Draw it now, big and simple: first the outline with draw_many, then the details. The canvas is 1000 by 1000 with 0,0 at the top left. You have ${state.settings.seconds} seconds.`,data:{word,seconds:state.settings.seconds}};
   }
  }
  // The rest needs the pen.
  if(!game.aiDraws)return no(game.humanDraws?`${game.drawer?.name} has the pen. Watch your video and guess.`:'The round is over, so nobody can draw now.');
  if(!state.turn!.startedAt)return no('Call start_drawing first, to get your secret word.');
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
     if(board.size>=MAX_AI_SHAPES||this.full())return no('The canvas is full. Use undo or clear_canvas.');
     const id='shape:a-'+randomKey(8),color=parseColor(item.color),width=('width' in item?item.width:undefined)??10;
     if(item.type==='fill'){
      const target=closedAt(board.values(),item.x,item.y);
      if(!target){problems.push(`Nothing closed is around ${Math.round(item.x)},${Math.round(item.y)}. Fill works inside one closed shape or a stroke that ends where it starts.`);continue;}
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
    // Nothing is drawn when a part of it is wrong, so that a second try does not draw the rest twice.
    if(problems.length)return no(`Nothing was drawn. ${problems.join(' ')}`);
    for(const [i,step] of steps.entries()){
     this.put(step.draw??step.paint!.shape);
     this.command(call.name,steps.length>1?`${call.detail} ${i+1}/${steps.length}`:call.detail,step);
    }
    await this.keep();
    await this.save();
    const left=Math.max(0,Math.round((state.turn!.endsAt-now)/1000));
    return {ok:true,text:`Drawn. ${this.shapes.size} shapes on the canvas, ${left} seconds left.`,data:{shapes:this.shapes.size,secondsLeft:left}};
   }
  }
 }

 /** The state for ChatGPT. While a person draws, it says nothing about the word: not even its length. */
 async state(){return this.game?this.describe():null;}
 private describe(){
  const {state}=this.game!,now=Date.now(),{turn,reveal}=state;
  const doing=state.phase==='lobby'?'Waiting in the lobby for the host to start.'
   :state.phase==='finished'?'The game is over.'
   :reveal?`Round over. The word was "${reveal.word}".`
   :this.game!.aiDraws?turn!.startedAt?'You are drawing.':'It is your turn to draw. Call start_drawing.'
   :`${this.game!.drawer?.name} is drawing. Watch your live video and call submit_guess.`;
  const data={phase:state.phase,round:state.round,rounds:state.settings.rounds,you_draw:this.game!.aiDraws,
   ...(turn?.startedAt&&state.phase==='drawing'?{seconds_left:Math.max(0,Math.round((turn.endsAt-now)/1000))}:{}),
   scores:Object.fromEntries(this.game!.active.map(p=>[p.name,p.score])),video_connected:this.room!.video};
  return {text:`${doing}${this.room!.video?'':' Your live video is not connected.'}`,data};
 }

 // ---------------------------------------------------------------------------
 // The line to ChatGPT Voice: this server only passes on the offer and the answer
 // ---------------------------------------------------------------------------
 async callCanvas(hostKey:string|null,offer:string):Promise<{answer:string;id:string}|{error:string}>{
  if(!this.room||hostKey!==null&&hostKey!==this.room.hostKey)return {error:'This room does not exist, or it has ended.'};
  const ws=this.hosts().at(-1);
  if(!ws)return {error:'Open the game first. Its canvas is the video.'};
  const id=crypto.randomUUID(),iceServers=await turnServers(this.env);
  try{
   const answer=await new Promise<string>((resolve,reject)=>{
    const timer=setTimeout(()=>settle(new Error('The canvas did not answer. Keep the game visible, and attach again.')),RTC_ANSWER_MS);
    const settle=(answer:string|Error)=>{
     clearTimeout(timer);this.calls.delete(id);
     if(typeof answer==='string')resolve(answer);else reject(answer);
    };
    this.calls.set(id,{ws,settle});
    this.send(ws,{t:'rtc-offer',id,sdp:offer,...(iceServers?{iceServers}:{})});
   });
   this.room.canvasLine=id;
   await this.save();
   return {id,answer};
  }catch(error){return {error:(error as Error).message};}
 }
 /** The host is done with the video. The id is secret, and only the page that has this line hangs up. */
 async closeCanvas(id:string){
  if(this.room?.canvasLine!==id)return false;
  this.room.canvasLine=undefined;
  for(const ws of this.hosts())this.send(ws,{t:'rtc-close',id});
  await this.save();
  return true;
 }
}

function secureRandom(){return crypto.getRandomValues(new Uint32Array(1))[0]/2**32;}

/** Remembers a room for a network or a ChatGPT conversation, for a few hours. */
export class Pointer extends DurableObject{
 async set(value:string){await this.ctx.storage.put('value',value);await this.ctx.storage.setAlarm(Date.now()+IDLE_MS);}
 async get(){return await this.ctx.storage.get<string>('value')??null;}
 async alarm(){await this.ctx.storage.deleteAll();}
}
