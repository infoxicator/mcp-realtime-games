import type {Author,EndReason,GuessResult,Phase,Settings,SolveView,View} from '../src/shared/protocol';
import {judge,WORDS} from './words';

export const AI_ID='chatgpt';
export const AI_NAME='ChatGPT';
export const MAX_PLAYERS=12;
/** How long ChatGPT has to take its word. The clock of its turn starts after that. */
export const AI_GRACE_MS=45_000;
export const REVEAL_MS=8000;
/** A player who reloads the page keeps the pen. */
const DRAWER_GONE_MS=12_000;
const GUESS_GAP_MS=400;
/** Voice only answers, so somebody has to ask it to look again. */
const FIRST_NUDGE_MS=9000,NUDGE_MS=12_000,DRAW_NUDGE_MS=15_000;

export interface Player{id:string;name:string;kind:Author;score:number;connected:boolean;host:boolean;token:string;goneAt?:number}
export interface Turn{
 no:number;drawerId:string;answers:string[];startedAt?:number;endsAt:number;graceUntil?:number;
 hints:number[];solved:SolveView[];swapped?:boolean;nudgeAt?:number;inkAt?:number;nudgedInkAt?:number;
}
export interface GameState{
 code:string;phase:Phase;settings:Settings;players:Player[];round:number;turnNo:number;drawn:string[];used:string[];
 turn?:Turn;reveal?:NonNullable<View['reveal']>;
}
/** Something that others may want to know: the feed, and the messages to ChatGPT. */
export type GameEvent=
 |{type:'turn'}|{type:'ai-started'}|{type:'reveal';turn:Turn;reveal:NonNullable<View['reveal']>}|{type:'finished'}|{type:'nudge'}|{type:'hint'};

export type Random=()=>number;

/** The rules. It knows no sockets and no clock: every call gets the time. */
export class Game{
 private lastGuess=new Map<string,number>();
 constructor(public state:GameState,private random:Random=Math.random){}

 static create(code:string,aiPlays:boolean,random?:Random){
  return new Game({code,phase:'lobby',settings:{rounds:2,seconds:80,hideAiWord:true,aiPlays},
   players:[{id:AI_ID,name:AI_NAME,kind:'ai',score:0,connected:true,host:false,token:''}],round:0,turnNo:0,drawn:[],used:[]},random);
 }

 player(id:string|undefined){return this.state.players.find(p=>p.id===id);}
 get drawer(){return this.player(this.state.turn?.drawerId);}
 get aiDraws(){return this.state.phase==='drawing'&&this.state.turn?.drawerId===AI_ID;}
 get humanDraws(){return this.state.phase==='drawing'&&this.state.turn?.drawerId!==AI_ID;}
 private plays(p:Player){return p.connected&&(p.kind==='human'||this.state.settings.aiPlays);}
 get active(){return this.state.players.filter(p=>this.plays(p));}

 join(name:string,host:boolean,id:string,token:string):Player|null{
  if(this.state.players.length>MAX_PLAYERS)return null;
  const player:Player={id,name:this.freeName(name),kind:'human',score:0,connected:true,host,token};
  this.state.players.push(player);
  return player;
 }
 /** Nobody can take another player's name, or ChatGPT's. */
 private freeName(name:string,id?:string){
  const clean=name.replace(/[\p{C}<>]/gu,'').replace(/\s+/g,' ').trim().slice(0,18)||'Guest';
  const taken=(n:string)=>this.state.players.some(p=>p.id!==id&&p.name.toLowerCase()===n.toLowerCase());
  let unique=clean;
  for(let i=2;taken(unique);i++)unique=`${clean} ${i}`;
  return unique;
 }
 rename(id:string,name:string){const player=this.player(id);if(player?.kind==='human')player.name=this.freeName(name,id);}
 /** Returns whether anything changed. */
 setConnected(id:string,connected:boolean,now:number){
  const player=this.player(id);
  if(!player||player.connected===connected)return false;
  player.connected=connected;
  if(connected)delete player.goneAt;else player.goneAt=now;
  if(!connected&&this.state.phase==='lobby'&&!player.host)this.remove(id,now);
  return true;
 }
 remove(id:string,now:number):GameEvent[]{
  const drawing=this.state.phase==='drawing'&&this.state.turn?.drawerId===id;
  const events=drawing?this.endTurn('left',now):[];
  this.state.players=this.state.players.filter(p=>p.id!==id||p.kind==='ai');
  return events;
 }

 start(now:number):GameEvent[]|string{
  if(this.state.phase!=='lobby'&&this.state.phase!=='finished')return 'The game is already running.';
  if(this.active.length<2)return 'You need two players. Invite a friend, or let ChatGPT play.';
  for(const p of this.state.players)p.score=0;
  Object.assign(this.state,{round:1,turnNo:0,drawn:[],reveal:undefined});
  return this.nextTurn(now);
 }
 end(now:number):GameEvent[]{
  if(this.state.phase==='lobby'||this.state.phase==='finished')return [];
  // The drawing of this turn belongs in the gallery too.
  return [...(this.state.phase==='drawing'?this.endTurn('skipped',now):[]),...this.finish()];
 }
 private finish():GameEvent[]{
  this.state.phase='finished';this.state.turn=undefined;this.state.reveal=undefined;
  return [{type:'finished'}];
 }

 private pickWord(){
  let free=WORDS.filter(([word])=>!this.state.used.includes(word));
  if(!free.length){this.state.used=[];free=WORDS;}
  const answers=free[Math.floor(this.random()*free.length)];
  this.state.used.push(answers[0]);
  return answers;
 }
 private hintOrder(word:string){
  const letters=[...word].flatMap((c,i)=>/[a-z0-9]/i.test(c)?[i]:[]);
  for(let i=letters.length-1;i>0;i--){const j=Math.floor(this.random()*(i+1));[letters[i],letters[j]]=[letters[j],letters[i]];}
  return letters.slice(0,Math.max(1,Math.floor(letters.length*.4)));
 }
 private nextTurn(now:number):GameEvent[]{
  const s=this.state;
  // People draw before ChatGPT, so that a short demo starts with what it sees.
  const waiting=()=>this.active.filter(p=>!s.drawn.includes(p.id)).sort((a,b)=>Number(a.kind==='ai')-Number(b.kind==='ai'));
  let next=waiting()[0];
  if(!next&&s.round<s.settings.rounds){s.round++;s.drawn=[];next=waiting()[0];}
  if(!next||this.active.length<2)return this.finish();
  s.drawn.push(next.id);
  const answers=this.pickWord(),ai=next.kind==='ai';
  s.phase='drawing';s.reveal=undefined;s.turnNo++;
  s.turn={no:s.turnNo,drawerId:next.id,answers,solved:[],hints:this.hintOrder(answers[0]),
   ...(ai?{graceUntil:now+AI_GRACE_MS,endsAt:0}:{startedAt:now,endsAt:now+s.settings.seconds*1000})};
  this.lastGuess.clear();
  return [{type:'turn'}];
 }

 /** ChatGPT takes its word, which starts the clock. */
 startAiDrawing(now:number):string|null{
  const turn=this.state.turn;
  if(!this.aiDraws||!turn)return null;
  if(!turn.startedAt){turn.startedAt=now;turn.endsAt=now+this.state.settings.seconds*1000;delete turn.graceUntil;turn.nudgeAt=now+DRAW_NUDGE_MS;}
  return turn.answers[0];
 }
 /** One other word, while nothing is drawn yet and nobody has guessed. */
 swap(playerId:string,now:number){
  const turn=this.state.turn;
  if(!turn||!this.humanDraws||turn.drawerId!==playerId||turn.swapped||turn.solved.length)return false;
  turn.answers=this.pickWord();turn.hints=this.hintOrder(turn.answers[0]);turn.swapped=true;
  turn.startedAt=now;turn.endsAt=now+this.state.settings.seconds*1000;
  return true;
 }

 mayDraw(playerId:string){return this.state.phase==='drawing'&&this.state.turn?.drawerId===playerId&&this.state.turn.startedAt!==undefined;}
 noteInk(now:number){
  const turn=this.state.turn;
  if(!turn)return;
  turn.inkAt=now;
  if(turn.drawerId===AI_ID)turn.nudgeAt=now+DRAW_NUDGE_MS;
  else turn.nudgeAt??=now+FIRST_NUDGE_MS;
 }

 private canGuess(p:Player){
  const turn=this.state.turn;
  if(!turn||this.state.phase!=='drawing'||!turn.startedAt||p.id===turn.drawerId||!this.plays(p))return false;
  // A host who chose to see ChatGPT's word is a spectator in that turn.
  if(p.host&&turn.drawerId===AI_ID&&!this.state.settings.hideAiWord)return false;
  return !turn.solved.some(s=>s.playerId===p.id);
 }
 private solve(p:Player,now:number):GameEvent[]{
  const turn=this.state.turn!;
  const left=Math.max(0,turn.endsAt-now)/(turn.endsAt-turn.startedAt!);
  const points=100+Math.round(400*left)+(turn.solved.length?0:50);
  turn.solved.push({playerId:p.id,points});p.score+=points;
  return this.active.some(other=>this.canGuess(other))?[]:this.endTurn('solved',now);
 }
 guess(playerId:string,text:string,now:number):{result:GuessResult;points?:number;events:GameEvent[]}{
  const p=this.player(playerId);
  if(!p||!this.canGuess(p))return {result:'closed',events:[]};
  if(now-(this.lastGuess.get(playerId)??-Infinity)<GUESS_GAP_MS)return {result:'slow',events:[]};
  this.lastGuess.set(playerId,now);
  const result=judge(text,this.state.turn!.answers);
  if(result!=='correct')return {result,events:[]};
  const events=this.solve(p,now);
  return {result,points:this.state.reveal?.gains.find(g=>g.playerId===playerId)?.points??this.state.turn?.solved.at(-1)?.points,events};
 }
 /** The host said it out loud, and nobody typed it. */
 gotIt(playerId:string,now:number):{points:number;events:GameEvent[]}|null{
  const p=this.player(playerId);
  if(!p?.host||!this.aiDraws||!this.canGuess(p))return null;
  const events=this.solve(p,now),points=(this.state.reveal?.gains??this.state.turn!.solved).find(g=>g.playerId===playerId)!.points;
  return {points,events};
 }

 skip(now:number){
  if(this.state.phase==='drawing')return this.endTurn('skipped',now);
  return this.state.phase==='reveal'?this.nextTurn(now):[];
 }
 private endTurn(reason:EndReason,now:number):GameEvent[]{
  const turn=this.state.turn!,gains=[...turn.solved],drawer=this.player(turn.drawerId);
  if(drawer&&gains.length){
   const guessers=Math.max(gains.length,this.active.filter(p=>p.id!==drawer.id).length);
   const points=Math.round(gains.reduce((sum,g)=>sum+g.points,0)/guessers*.6);
   drawer.score+=points;gains.push({playerId:drawer.id,points});
  }
  this.state.phase='reveal';
  this.state.reveal={word:turn.answers[0],reason,gains,nextAt:now+REVEAL_MS};
  return [{type:'reveal',turn,reveal:this.state.reveal}];
 }

 private hintTimes(){
  const turn=this.state.turn;
  if(!turn?.startedAt)return [];
  const span=turn.endsAt-turn.startedAt;
  return turn.hints.map((_,i)=>turn.startedAt!+span*(.4+.45*i/turn.hints.length));
 }
 mask(now:number){
  const turn=this.state.turn;
  if(!turn)return undefined;
  const shown=new Set(turn.hints.slice(0,this.hintTimes().filter(at=>at<=now).length));
  return [...turn.answers[0]].map((c,i)=>!/[a-z0-9]/i.test(c)||shown.has(i)?c:'_');
 }

 /** The next moment at which something happens by itself. */
 nextWake(now:number):number|undefined{
  const {phase,turn,reveal}=this.state;
  if(phase==='reveal')return reveal!.nextAt;
  if(phase!=='drawing'||!turn)return undefined;
  const gone=this.drawer?.kind==='human'&&this.drawer.goneAt!==undefined?this.drawer.goneAt+DRAWER_GONE_MS:undefined;
  const times=[turn.graceUntil,turn.startedAt?turn.endsAt:undefined,gone,turn.nudgeAt,this.hintTimes().find(at=>at>now)];
  return Math.min(...times.filter(t=>t!==undefined));
 }
 tick(now:number):GameEvent[]{
  const {phase,turn,reveal}=this.state;
  if(phase==='reveal')return now>=reveal!.nextAt?this.nextTurn(now):[];
  if(phase!=='drawing'||!turn)return [];
  if(turn.graceUntil!==undefined&&now>=turn.graceUntil)return this.endTurn('no-ai',now);
  if(turn.startedAt&&now>=turn.endsAt)return this.endTurn('time',now);
  const {drawer}=this;
  if(!drawer||drawer.kind==='human'&&drawer.goneAt!==undefined&&now>=drawer.goneAt+DRAWER_GONE_MS)return this.endTurn('left',now);
  const events:GameEvent[]=[{type:'hint'}];
  if(turn.nudgeAt!==undefined&&now>=turn.nudgeAt){
   const guessing=turn.drawerId!==AI_ID;
   turn.nudgeAt=now+(guessing?NUDGE_MS:DRAW_NUDGE_MS);
   const ai=this.player(AI_ID)!;
   // Nothing new to see means nothing new to say.
   if(!guessing||this.canGuess(ai)&&turn.inkAt!==turn.nudgedInkAt){turn.nudgedInkAt=turn.inkAt;events.push({type:'nudge'});}
  }
  return events;
 }

 /** Who may read the word now. Everything that leaves the server asks this first. */
 knowsWord(playerId:string|null){
  const {phase,turn,settings}=this.state;
  if(phase==='reveal')return true;
  if(phase!=='drawing'||!turn||!playerId)return false;
  if(turn.solved.some(s=>s.playerId===playerId))return true;
  if(turn.drawerId===AI_ID)return Boolean(this.player(playerId)?.host&&!settings.hideAiWord);
  return turn.drawerId===playerId;
 }
 view(playerId:string|null,now:number):View{
  const s=this.state,{turn}=s,me=this.player(playerId??undefined);
  const solved=new Set(turn?.solved.map(g=>g.playerId));
  return {
   code:s.code,phase:s.phase,now,settings:{...s.settings},round:s.round,turn:s.turnNo,canGuess:Boolean(me&&this.canGuess(me)),
   players:s.players.filter(p=>p.kind==='human'||s.settings.aiPlays).map(({id,name,kind,score,connected,host})=>({id,name,kind,score,connected,host,solved:solved.has(id)})),
   ...(turn?{drawerId:turn.drawerId}:{}),
   ...(s.phase==='drawing'&&turn?{mask:this.mask(now),...(turn.startedAt?{startedAt:turn.startedAt,endsAt:turn.endsAt}:{waitingForAi:true}),
    ...(this.knowsWord(playerId)?{word:turn.answers[0]}:{})}:{}),
   ...(s.reveal?{reveal:s.reveal}:{}),
  };
 }
}
