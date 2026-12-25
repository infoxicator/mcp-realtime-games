import {MAX_TIMER_SECONDS,MIN_TIMER_SECONDS,type Author,type Award,type EndReason,type GuessResult,type LiveProviderKind,type Phase,type RoundView,type SealedReveal,type Settings,type SolveView,type View} from '../src/shared/protocol';
import {DETECTIVE_WATCH_MS,MAX_ACT_MS,MODE_META,MODES,type ClayPiece,type DeckMode,type DetectiveScene,type PoseFrame,type RoundMode} from '../src/shared/stage';
import {STAND_IN_CARDS} from '../src/shared/stand-in';
import {ACTIONS,generateDetectiveCard,SCULPT,WORDPLAY} from './cards';
import {judge,judgeExact,WORDS} from './words';

export const AI_ID='gpt-live';
export const AI_NAME='GPT Live 1.2';
export const MOCK_AI_NAME='Mock Stand-in';
export const MAX_PLAYERS=12;
/** Equal 45s grace window for AI prompt claim AND human Cameo camera preparation. */
export const PREP_GRACE_MS=45_000;
export const AI_GRACE_MS=PREP_GRACE_MS;
export const REVEAL_MS=8000;
const DRAWER_GONE_MS=12_000;
const GUESS_GAP_MS=400;
const CLAY_GAP_MS=60;
const GESTURE_GAP_MS=1500;
const SEALED_POINTS=300;
const FIRST_NUDGE_MS=9000,NUDGE_MS=12_000,DRAW_NUDGE_MS=15_000;

export interface Player{id:string;name:string;kind:Author;score:number;connected:boolean;host:boolean;token:string;goneAt?:number}
export interface SealedEntry{playerId:string;text:string}
export interface Turn{
 no:number;
 mode:RoundMode;
 /** Active performer for Draw/Cameo/Sculpt; undefined for Detective/Wordplay. */
 drawerId?:string;
 answers:string[];
 /** Public clue for Wordplay or Detective (only shown after watchUntil). */
 clue?:string;
 watchUntil?:number;
 scene?:DetectiveScene;
 gesture?:{at:number;frames:PoseFrame[]};
 clay:ClayPiece[];
 sealed:SealedEntry[];
 /** Recent public wrong guesses (shared equally with humans and AI). */
 publicGuesses:string[];
 cameraActive?:boolean;
 startedAt?:number;
 endsAt:number;
 graceUntil?:number;
 solved:SolveView[];
 swapped?:boolean;
 nudgeAt?:number;
 inkAt?:number;
 nudgedInkAt?:number;
 stagedAt?:number;
}
export interface GameState{
 code:string;
 phase:Phase;
 settings:Settings;
 /** Authoritative AI connection mode so UI/scoreboard never conflates Mock Stand-in with real GPT Live 1.2. */
 aiProvider:LiveProviderKind;
 aiReady:boolean;
 aiVideoReady:boolean;
 aiToolsReady:boolean;
 /** Host-queued next round mode — honored on BOTH auto-advance and manual skip. */
 queuedNextMode?:RoundMode;
 players:Player[];
 round:number;
 turnNo:number;
 gameIndex:number;
 lastPerformer:Partial<Record<'draw'|'act'|'sculpt',string>>;
 lastOverallPerformer?:string;
 performedCount:Record<string,number>;
 performedModes:Record<string,('draw'|'act'|'sculpt')[]>;
 mixCursor:number;
 usedDraw:string[];
 usedAct:string[];
 usedSculpt:string[];
 usedWordplay:string[];
 turn?:Turn;
 reveal?:NonNullable<View['reveal']>;
 /** For the prizes at the end. */
 stats?:Record<string,Stats>;
}
export interface Stats{fastest?:number;crowd:number;solved:number}
export type GameEvent=
 |{type:'turn'}
 |{type:'ai-started'}
 |{type:'performer-ready'}
 |{type:'detective-open'}
 |{type:'reveal';turn:Turn;reveal:NonNullable<View['reveal']>}
 |{type:'finished'}
 |{type:'nudge'}
 |{type:'hint'};

export type Random=()=>number;

export function aiDisplayName(provider:LiveProviderKind){
 return provider==='mock-stand-in'?MOCK_AI_NAME:AI_NAME;
}

/** Authoritative five-mode game rules with balanced multi-seat rotation and equal access to evidence. */
export class Game{
 private lastGuess=new Map<string,number>();
 constructor(public state:GameState,private random:Random=Math.random){}

 static create(code:string,aiReady:boolean,random?:Random,provider:LiveProviderKind=aiReady?'mcp-realtime':'none'){
  return new Game({
   code,phase:'lobby',
   settings:{rounds:3,seconds:80,hideAiWord:true,aiPlays:aiReady,deck:'mix'},
   aiProvider:provider,
   aiReady,
   aiVideoReady:aiReady&&provider!=='mock-stand-in',
   aiToolsReady:aiReady,
   players:[{id:AI_ID,name:aiDisplayName(provider),kind:'ai',score:0,connected:aiReady,host:false,token:''}],
   round:0,turnNo:0,gameIndex:0,lastPerformer:{},performedCount:{},performedModes:{},mixCursor:0,
   usedDraw:[],usedAct:[],usedSculpt:[],usedWordplay:[],
  },random);
 }

 /** Updates separate stage-video vs. tools connection state and consistent AI display name. */
 setAiConnection(opts:{video:boolean;tools:boolean;provider:LiveProviderKind}){
  const {video,tools,provider}=opts;
  this.state.aiVideoReady=video;
  this.state.aiToolsReady=tools;
  const ready=provider==='mock-stand-in'?tools:video;
  this.state.aiReady=ready;
  this.state.aiProvider=(video||tools)?provider:'none';
  const ai=this.player(AI_ID);
  if(ai){
   ai.connected=ready||(this.state.settings.deck==='wordplay'&&tools);
   ai.name=aiDisplayName(this.state.aiProvider);
  }
  if((ready||tools)&&this.state.phase==='lobby')this.state.settings.aiPlays=true;
 }

 /** Convenience helper matching earlier signature for tests & callers. */
 setAiSeat(ready:boolean,provider:LiveProviderKind){
  this.setAiConnection({
   video:ready&&provider!=='mock-stand-in',
   tools:ready,
   provider:ready?provider:'none',
  });
 }

 player(id:string|undefined){return this.state.players.find(p=>p.id===id);}
 get drawer(){return this.player(this.state.turn?.drawerId);}
 get mode():RoundMode{return this.state.turn?.mode??'draw';}
 get isSealedMode(){return Boolean(this.state.turn&&MODE_META[this.state.turn.mode].sealed);}
 get aiPerforms(){return this.state.phase==='drawing'&&this.state.turn?.drawerId===AI_ID;}
 get humanPerforms(){return this.state.phase==='drawing'&&Boolean(this.state.turn?.drawerId)&&this.state.turn?.drawerId!==AI_ID;}
 get aiDraws(){return this.aiPerforms;}
 get humanDraws(){return this.humanPerforms;}
 private aiSeatActive(deck:DeckMode=this.state.settings.deck){
  if(!this.state.settings.aiPlays)return false;
  if(this.state.aiReady)return true;
  // Text-only Wordplay can play with tools connected even without a video feed; visual modes require live video or Mock Stand-in.
  return deck==='wordplay'&&this.state.aiToolsReady;
 }
 private plays(p:Player){
  if(p.kind==='ai')return this.aiSeatActive();
  return p.connected;
 }
 get active(){return this.state.players.filter(p=>this.plays(p));}

 join(name:string,host:boolean,id:string,token:string):Player|null{
  if(this.state.players.length>MAX_PLAYERS)return null;
  const player:Player={id,name:this.freeName(name),kind:'human',score:0,connected:true,host,token};
  this.state.players.push(player);
  return player;
 }
 private freeName(name:string,id?:string){
  const clean=name.replace(/[\p{C}<>]/gu,'').replace(/\s+/g,' ').trim().slice(0,18)||'Guest';
  const reserved=new Set([AI_NAME.toLowerCase(),MOCK_AI_NAME.toLowerCase()]);
  const taken=(n:string)=>reserved.has(n.toLowerCase())||this.state.players.some(p=>p.id!==id&&p.name.toLowerCase()===n.toLowerCase());
  let unique=clean;
  for(let i=2;taken(unique);i++)unique=`${clean} ${i}`;
  return unique;
 }
 rename(id:string,name:string){const player=this.player(id);if(player?.kind==='human')player.name=this.freeName(name,id);}

 setConnected(id:string,connected:boolean,now:number){
  const player=this.player(id);
  if(!player||player.connected===connected)return false;
  player.connected=connected;
  if(connected)delete player.goneAt;else player.goneAt=now;
  if(!connected&&this.state.phase==='lobby'&&!player.host)this.remove(id,now);
  return true;
 }
 remove(id:string,now:number):GameEvent[]{
  const turn=this.state.turn;
  const performing=this.state.phase==='drawing'&&turn?.drawerId===id;
  this.state.players=this.state.players.filter(p=>p.id!==id||p.kind==='ai');
  if(performing)return this.endTurn('left',now);
  if(this.state.phase==='drawing'&&turn){
   if(MODE_META[turn.mode].sealed){
    if(this.active.length>0&&this.active.every(p=>turn.sealed.some(e=>e.playerId===p.id)))return this.endTurn('solved',now);
   }else if(!this.active.some(p=>this.canGuess(p,now))){
    return this.endTurn('solved',now);
   }
  }
  return [];
 }

 setQueuedNextMode(mode:RoundMode|null){
  this.state.queuedNextMode=mode??undefined;
 }

 /** Live-editable timer (15..180 s). Applies immediately even mid-turn without double-scoring. */
 setSeconds(seconds:number,now:number):{seconds:number;events:GameEvent[]}{
  const clamped=Math.max(MIN_TIMER_SECONDS,Math.min(MAX_TIMER_SECONDS,Math.round(seconds)));
  this.state.settings.seconds=clamped;
  const turn=this.state.turn;
  if(this.state.phase==='drawing'&&turn&&turn.startedAt!==undefined){
   const base=turn.watchUntil??turn.startedAt;
   const wasExpired=now>=turn.endsAt;
   turn.endsAt=base+clamped*1000;
   if(wasExpired||now>=turn.endsAt){
    return {seconds:clamped,events:this.endTurn('time',now)};
   }
  }
  return {seconds:clamped,events:[]};
 }

 start(now:number,deck?:DeckMode):GameEvent[]|string{
  if(this.state.phase!=='lobby'&&this.state.phase!=='finished')return 'The game is already running.';
  const targetDeck=deck??this.state.settings.deck;
  if(deck)this.state.settings.deck=deck;
  const ai=this.player(AI_ID);
  if(ai)ai.connected=this.state.aiReady||(targetDeck==='wordplay'&&this.state.aiToolsReady);
  if(this.active.length<2){
   if(this.state.settings.aiPlays&&this.state.aiToolsReady&&!this.state.aiVideoReady&&targetDeck!=='wordplay'){
    return 'Stage video (WebRTC) is not connected — connect live stage video, join Mock Stand-in, or invite a friend.';
   }
   return this.state.settings.aiPlays&&!this.state.aiReady
    ?'Connect GPT Live 1.2 (with stage video), Join Mock Stand-in, or invite a friend so at least 2 active players are ready.'
    :'You need at least two connected players to start.';
  }
  for(const p of this.state.players)p.score=0;
  Object.assign(this.state,{
   round:1,turnNo:0,lastPerformer:{},lastOverallPerformer:undefined,performedCount:{},performedModes:{},
   mixCursor:0,queuedNextMode:undefined,reveal:undefined,stats:{},
  });
  return this.nextTurn(now);
 }

 end(now:number):GameEvent[]{
  if(this.state.phase==='lobby'||this.state.phase==='finished')return [];
  return [...(this.state.phase==='drawing'?this.endTurn('skipped',now):[]),...this.finish()];
 }
 private finish():GameEvent[]{
  this.state.phase='finished';this.state.turn=undefined;this.state.reveal=undefined;
  this.state.gameIndex=(this.state.gameIndex??0)+1;
  return [{type:'finished'}];
 }

 private pickFrom(pool:readonly (readonly string[])[],used:string[]):string[]{
  let free=pool.filter(entry=>!used.includes(entry[0]));
  if(!free.length){used.length=0;free=[...pool];}
  const picked=free[Math.floor(this.random()*free.length)];
  used.push(picked[0]);
  return [...picked];
 }
 private pickWordplay():{clue:string;answers:string[]}{
  let free=WORDPLAY.filter(entry=>!this.state.usedWordplay.includes(entry[0]));
  if(!free.length){this.state.usedWordplay.length=0;free=[...WORDPLAY];}
  const [clue,...answers]=free[Math.floor(this.random()*free.length)];
  this.state.usedWordplay.push(clue);
  return {clue,answers};
 }

 private chooseMode(explicit?:RoundMode):RoundMode{
  if(explicit){
   // Clear any queued next-mode so a manual mode pick cannot fire a second time on auto-advance!
   this.state.queuedNextMode=undefined;
   return explicit;
  }
  if(this.state.queuedNextMode){
   const queued=this.state.queuedNextMode;
   this.state.queuedNextMode=undefined;
   return queued;
  }
  if(this.state.settings.deck!=='mix')return this.state.settings.deck;
  const mode=MODES[this.state.mixCursor%MODES.length];
  this.state.mixCursor++;
  return mode;
 }

 /** What the reveal can announce. */
 private nextMode():RoundMode|undefined{
  const s=this.state;
  if(s.phase!=='reveal')return undefined;
  if(s.queuedNextMode)return s.queuedNextMode;
  if(s.turnNo>=s.settings.rounds*Math.max(2,this.active.length))return undefined;
  return s.settings.deck==='mix'?MODES[s.mixCursor%MODES.length]:s.settings.deck;
 }

 /** Upcoming creative mode in mix order, used as a tie-breaker so nobody repeats their Round-1 mode in Round 2. */
 private upcomingCreativeMode():'draw'|'act'|'sculpt'|undefined{
  if(this.state.settings.deck!=='mix')return undefined;
  for(let offset=0;offset<MODES.length;offset++){
   const m=MODES[(this.state.mixCursor+offset)%MODES.length];
   if(m==='draw'||m==='act'||m==='sculpt')return m;
  }
  return undefined;
 }

 /**
  * Balanced performer scheduler with creative-mode diversity:
  * - Guarantees every connected seat (humans AND AI) performs equally and gets DIFFERENT creative modes across rounds.
  * - Never assigns the same seat two creative turns back-to-back when 2+ players exist.
  * - Rotates starting seat across rematches (`gameIndex`).
  */
 private choosePerformer(mode:'draw'|'act'|'sculpt'):Player|undefined{
  const basePool=[...this.active].sort((a,b)=>Number(a.kind==='ai')-Number(b.kind==='ai'));
  if(!basePool.length)return undefined;
  const rot=(this.state.gameIndex??0)%basePool.length;
  const pool=[...basePool.slice(rot),...basePool.slice(0,rot)];
  const counts=this.state.performedCount;
  const modesMap=this.state.performedModes??(this.state.performedModes={});
  const lastOverall=this.state.lastOverallPerformer;
  const lastInMode=this.state.lastPerformer[mode];
  const nextCreative=this.upcomingCreativeMode();
  const modeTimes=(id:string,m:'draw'|'act'|'sculpt')=>(modesMap[id]??[]).filter(x=>x===m).length;

  const ranked=[...pool].sort((a,b)=>{
   const countDiff=(counts[a.id]??0)-(counts[b.id]??0);
   if(countDiff!==0)return countDiff;
   const modeDiff=modeTimes(a.id,mode)-modeTimes(b.id,mode);
   if(modeDiff!==0)return modeDiff;
   const repeatOverallA=pool.length>1&&a.id===lastOverall?1:0;
   const repeatOverallB=pool.length>1&&b.id===lastOverall?1:0;
   if(repeatOverallA!==repeatOverallB)return repeatOverallA-repeatOverallB;
   // Lookahead: if two seats tie, let the seat that ALREADY did the upcoming creative mode go now so they don't get forced to repeat it next!
   if(nextCreative&&nextCreative!==mode){
    const doneNextA=modeTimes(a.id,nextCreative)>0?0:1;
    const doneNextB=modeTimes(b.id,nextCreative)>0?0:1;
    if(doneNextA!==doneNextB)return doneNextA-doneNextB;
   }
   const repeatModeA=pool.length>1&&a.id===lastInMode?1:0;
   const repeatModeB=pool.length>1&&b.id===lastInMode?1:0;
   if(repeatModeA!==repeatModeB)return repeatModeA-repeatModeB;
   return pool.indexOf(a)-pool.indexOf(b);
  });
  return ranked[0];
 }

 private pickCreativePrompt(mode:'draw'|'act'|'sculpt',ai:boolean):string[]{
  const s=this.state,[pool,used]=({draw:[WORDS,s.usedDraw],act:[ACTIONS,s.usedAct],sculpt:[SCULPT,s.usedSculpt]} as const)[mode];
  // The Mock Stand-in is scripted, so it gets a card that it has a script for.
  const scripted:readonly string[]=STAND_IN_CARDS[mode];
  return this.pickFrom(ai&&s.aiProvider==='mock-stand-in'?pool.filter(card=>scripted.includes(card[0])):pool,used);
 }


 nextTurn(now:number,explicitMode?:RoundMode):GameEvent[]{
  const s=this.state;
  if(this.active.length<2)return this.finish();
  const maxTurns=s.settings.rounds*Math.max(2,this.active.length);
  if(!explicitMode&&!s.queuedNextMode&&s.turnNo>=maxTurns&&s.phase==='reveal')return this.finish();
  const mode=this.chooseMode(explicitMode);
  s.turnNo++;
  s.round=Math.min(s.settings.rounds,Math.floor((s.turnNo-1)/Math.max(2,this.active.length))+1);
  s.phase='drawing';
  s.reveal=undefined;
  this.lastGuess.clear();

  if(mode==='draw'||mode==='act'||mode==='sculpt'){
   const performer=this.choosePerformer(mode);
   if(!performer)return this.finish();
   s.lastPerformer[mode]=performer.id;
   s.lastOverallPerformer=performer.id;
   s.performedCount[performer.id]=(s.performedCount[performer.id]??0)+1;
   s.performedModes[performer.id]=[...(s.performedModes[performer.id]??[]),mode];
   const ai=performer.kind==='ai';
   const answers=this.pickCreativePrompt(mode,ai);
   // Equal prep fairness: both AI (claiming prompt) and human Cameo (camera consent/framing)
   // get the same 45s grace window before the scored clock begins!
   const needsPrep=ai||mode==='act';
   s.turn={
    no:s.turnNo,mode,drawerId:performer.id,answers,clay:[],sealed:[],publicGuesses:[],solved:[],
    ...(needsPrep?{graceUntil:now+PREP_GRACE_MS,endsAt:0}:{startedAt:now,endsAt:now+s.settings.seconds*1000}),
   };
   return [{type:'turn'}];
  }

  // Group rounds reset consecutive-creative-performer tracking since everyone plays together in between
  s.lastOverallPerformer=undefined;

  if(mode==='detective'){
   const card=generateDetectiveCard(this.random);
   const watchUntil=now+DETECTIVE_WATCH_MS;
   s.turn={
    no:s.turnNo,mode,answers:card.answers,clue:card.clue,scene:card.scene,watchUntil,
    clay:[],sealed:[],publicGuesses:[],solved:[],
    startedAt:now,endsAt:watchUntil+s.settings.seconds*1000,
    nudgeAt:watchUntil,
   };
   return [{type:'turn'}];
  }

  const card=this.pickWordplay();
  s.turn={
   no:s.turnNo,mode,answers:card.answers,clue:card.clue,
   clay:[],sealed:[],publicGuesses:[],solved:[],
   startedAt:now,endsAt:now+s.settings.seconds*1000,
   nudgeAt:now+1500,
  };
  return [{type:'turn'}];
 }

 /** AI claims its private performance prompt (Draw / Cameo / Sculpt). Idempotent on retries. */
 startAiTurn(now:number,turnNo?:number):{word:string;mode:RoundMode;fresh:boolean}|null{
  const turn=this.state.turn;
  if(!this.aiPerforms||!turn)return null;
  if(turnNo!==undefined&&turnNo!==turn.no)return null;
  const fresh=!turn.startedAt;
  if(fresh){
   turn.startedAt=now;
   turn.endsAt=now+this.state.settings.seconds*1000;
   delete turn.graceUntil;
   turn.nudgeAt=now+DRAW_NUDGE_MS;
  }
  return {word:turn.answers[0],mode:turn.mode,fresh};
 }
 startAiDrawing(now:number){return this.startAiTurn(now)?.word??null;}

 /** Starts the scored clock for a human Cameo performer once camera is ready. */
 startHumanCameo(actorId:string,turnNo:number,now:number):boolean{
  const turn=this.state.turn;
  if(this.state.phase!=='drawing'||!turn||turn.no!==turnNo||turn.mode!=='act'||turn.drawerId!==actorId||actorId===AI_ID)return false;
  if(turn.startedAt!==undefined)return false;
  turn.startedAt=now;
  turn.endsAt=now+this.state.settings.seconds*1000;
  delete turn.graceUntil;
  return true;
 }

 /** Penalty-free camera-free fallback: converts a human Cameo turn cleanly into a Draw turn with full time. */
 switchCameoToDraw(actorId:string,turnNo:number,now:number):boolean{
  const turn=this.state.turn;
  if(this.state.phase!=='drawing'||!turn||turn.no!==turnNo||turn.mode!=='act'||turn.drawerId!==actorId||actorId===AI_ID)return false;
  if(turn.solved.length||turn.cameraActive)return false;
  turn.mode='draw';
  turn.answers=this.pickFrom(WORDS,this.state.usedDraw);
  turn.cameraActive=false;
  turn.startedAt=now;
  turn.endsAt=now+this.state.settings.seconds*1000;
  delete turn.graceUntil;
  return true;
 }

 /** One other word while nothing is drawn/staged yet and nobody has guessed. */
 swap(playerId:string,now:number){
  const turn=this.state.turn;
  if(!turn||!this.humanPerforms||turn.drawerId!==playerId||turn.swapped||turn.solved.length||turn.clay.length)return false;
  turn.answers=turn.mode==='act'?this.pickFrom(ACTIONS,this.state.usedAct)
   :turn.mode==='sculpt'?this.pickFrom(SCULPT,this.state.usedSculpt)
   :this.pickFrom(WORDS,this.state.usedDraw);
  turn.swapped=true;
  if(turn.startedAt!==undefined){
   turn.startedAt=now;
   turn.endsAt=now+this.state.settings.seconds*1000;
  }
  return true;
 }

 mayDraw(playerId:string,turnNo?:number){
  const turn=this.state.turn;
  return this.state.phase==='drawing'&&turn?.mode==='draw'&&turn.drawerId===playerId&&turn.startedAt!==undefined&&(turnNo===undefined||turn.no===turnNo);
 }
 mayPerform(playerId:string,mode:RoundMode,turnNo:number,now:number){
  const turn=this.state.turn;
  if(this.state.phase!=='drawing'||!turn||turn.no!==turnNo||turn.mode!==mode||turn.drawerId!==playerId)return false;
  // Human Cameo may send their first camera frame while still in prep grace (which starts the clock!).
  if(mode==='act'&&playerId!==AI_ID&&turn.startedAt===undefined&&turn.graceUntil!==undefined&&now<turn.graceUntil)return true;
  return turn.startedAt!==undefined&&now<turn.endsAt;
 }
 noteInk(now:number){
  const turn=this.state.turn;
  if(!turn)return;
  turn.inkAt=now;
  if(turn.drawerId===AI_ID)turn.nudgeAt=now+DRAW_NUDGE_MS;
  else turn.nudgeAt??=now+FIRST_NUDGE_MS;
 }

 /** Shared Sculpt rule for humans and AI: same bounds, turn check, and forgiving rate limit. */
 setClay(actorId:string,turnNo:number,pieces:ClayPiece[],now:number):{ok:true}|{ok:false;reason:string}{
  const turn=this.state.turn;
  if(this.state.phase!=='drawing'||!turn||turn.no!==turnNo)return {ok:false,reason:'Stale or inactive turn.'};
  if(turn.mode!=='sculpt')return {ok:false,reason:'Clay shaping is only available during Sculpt rounds.'};
  if(turn.drawerId!==actorId)return {ok:false,reason:'It is not your turn to sculpt.'};
  if(!turn.startedAt)return {ok:false,reason:'Call get_my_prompt first to claim your Sculpt prompt.'};
  if(now>=turn.endsAt)return {ok:false,reason:'Time is up for this turn.'};
  if(turn.stagedAt!==undefined&&now-turn.stagedAt<CLAY_GAP_MS)return {ok:false,reason:'Updating clay too fast — wait a moment.'};
  turn.clay=pieces;
  turn.stagedAt=now;
  this.noteInk(now);
  return {ok:true};
 }

 /** AI Cameo pose sequence: bounded keyframes, total <= 8500 ms, loops on shared stage. */
 setGesture(actorId:string,turnNo:number,frames:PoseFrame[],now:number):{ok:true;at:number}|{ok:false;reason:string}{
  const turn=this.state.turn;
  if(this.state.phase!=='drawing'||!turn||turn.no!==turnNo)return {ok:false,reason:'Stale or inactive turn.'};
  if(turn.mode!=='act')return {ok:false,reason:'Avatar choreography is only available during Cameo rounds.'};
  if(actorId!==AI_ID||turn.drawerId!==AI_ID)return {ok:false,reason:'Only the AI performer controls the Cameo avatar.'};
  if(!turn.startedAt)return {ok:false,reason:'Call get_my_prompt first to claim your Cameo prompt.'};
  if(now>=turn.endsAt)return {ok:false,reason:'Time is up for this turn.'};
  if(turn.stagedAt!==undefined&&now-turn.stagedAt<GESTURE_GAP_MS)return {ok:false,reason:'Wait a moment before publishing a new pose sequence.'};
  const totalMs=frames.reduce((sum,f)=>sum+f.ms,0);
  if(totalMs>MAX_ACT_MS)return {ok:false,reason:`Pose sequence exceeds ${MAX_ACT_MS} ms.`};
  const at=now+250;
  turn.gesture={at,frames};
  turn.stagedAt=now;
  this.noteInk(now);
  return {ok:true,at};
 }

 setCameraActive(actorId:string,turnNo:number,active:boolean,now:number){
  const turn=this.state.turn;
  if(this.state.phase!=='drawing'||!turn||turn.no!==turnNo||turn.mode!=='act'||turn.drawerId!==actorId||actorId===AI_ID)return false;
  if(active&&turn.startedAt===undefined)this.startHumanCameo(actorId,turnNo,now);
  if(active&&turn.startedAt!==undefined&&now>=turn.endsAt)return false;
  const changed=Boolean(turn.cameraActive)!==active;
  turn.cameraActive=active;
  if(active)this.noteInk(now);
  return changed;
 }

 canGuess(p:Player,now=Date.now()){
  const turn=this.state.turn;
  if(!turn||this.state.phase!=='drawing'||!turn.startedAt||MODE_META[turn.mode].sealed||p.id===turn.drawerId||!this.plays(p))return false;
  if(now>=turn.endsAt)return false;
  if(p.host&&turn.drawerId===AI_ID&&!this.state.settings.hideAiWord)return false;
  return !turn.solved.some(s=>s.playerId===p.id);
 }

 canLock(p:Player,now=Date.now()){
  const turn=this.state.turn;
  if(!turn||this.state.phase!=='drawing'||!MODE_META[turn.mode].sealed||!this.plays(p))return false;
  if(turn.watchUntil&&now<turn.watchUntil)return false;
  if(now>=turn.endsAt)return false;
  return !turn.sealed.some(e=>e.playerId===p.id);
 }

 private stat(id:string):Stats{return (this.state.stats??={})[id]??={crowd:0,solved:0};}
 /** One prize each for speed, for performing and for sealed answers. Nobody gets one for nothing. */
 private awards():Award[]{
  const best=(value:(s:Stats)=>number|undefined)=>Object.entries(this.state.stats??{})
   .filter(([id,s])=>this.player(id)&&value(s)).sort((a,b)=>value(b[1])!-value(a[1])!)[0];
  const quick=best(s=>s.fastest===undefined?undefined:1e9-s.fastest),crowd=best(s=>s.crowd),mind=best(s=>s.solved);
  return [
   ...(quick?[{title:'Quickest eye',playerId:quick[0],detail:`got one in ${Math.max(1,Math.round(quick[1].fastest!/1000))} s`}]:[]),
   ...(crowd?[{title:'Star performer',playerId:crowd[0],detail:`${crowd[1].crowd} points on stage`}]:[]),
   ...(mind?[{title:'Sharpest mind',playerId:mind[0],detail:`${mind[1].solved} sealed answer${mind[1].solved>1?'s':''} right`}]:[]),
  ];
 }

 private solve(p:Player,now:number):GameEvent[]{
  const turn=this.state.turn!;
  const left=Math.max(0,turn.endsAt-now)/Math.max(1,turn.endsAt-turn.startedAt!);
  const points=100+Math.round(400*left)+(turn.solved.length?0:50);
  turn.solved.push({playerId:p.id,points});
  p.score+=points;
  const stat=this.stat(p.id);stat.fastest=Math.min(stat.fastest??Infinity,now-turn.startedAt!);
  return this.active.some(other=>this.canGuess(other,now))?[]:this.endTurn('solved',now);
 }

 /** Equal guessing rules: no human-only "close" hint advantage, same validation for every seat. */
 guess(playerId:string,text:string,now:number,turnNo?:number):{result:GuessResult;points?:number;events:GameEvent[]}{
  const p=this.player(playerId),turn=this.state.turn;
  if(!p||!turn||this.state.phase!=='drawing')return {result:'closed',events:[]};
  if(turnNo!==undefined&&turnNo!==turn.no)return {result:'closed',events:[]};
  if(MODE_META[turn.mode].sealed)return {result:'closed',events:[]};
  if(turn.startedAt&&now>=turn.endsAt)return {result:'closed',events:this.endTurn('time',now)};
  if(!this.canGuess(p,now))return {result:'closed',events:[]};
  if(now-(this.lastGuess.get(playerId)??-Infinity)<GUESS_GAP_MS)return {result:'slow',events:[]};
  this.lastGuess.set(playerId,now);
  const rawResult=judge(text,turn.answers);
  // Equal rules: do not hand humans "close" proximity hints that the AI does not get.
  const result:GuessResult=rawResult==='close'?'wrong':rawResult;
  if(result!=='correct'){
   if(result==='wrong'){
    turn.publicGuesses=[...turn.publicGuesses,`${p.name}: ${text.slice(0,40)}`].slice(-12);
   }
   return {result,events:[]};
  }
  const events=this.solve(p,now);
  const points=this.state.reveal?.gains.find(g=>g.playerId===playerId)?.points??this.state.turn?.solved.at(-1)?.points;
  return {result,points,events};
 }

 /** Seals one private answer for Detective or Wordplay. No speed bonus or early correctness feedback. */
 lockAnswer(playerId:string,turnNo:number,text:string,now:number):{ok:true;events:GameEvent[]}|{ok:false;reason:string;events:GameEvent[]}{
  const p=this.player(playerId),turn=this.state.turn;
  if(!p||!this.plays(p))return {ok:false,reason:'You are not an active player in this room.',events:[]};
  if(this.state.phase!=='drawing'||!turn||turn.no!==turnNo)return {ok:false,reason:'Stale or inactive turn.',events:[]};
  if(!MODE_META[turn.mode].sealed)return {ok:false,reason:'Use submit_guess during visual performance rounds.',events:[]};
  if(turn.watchUntil&&now<turn.watchUntil)return {ok:false,reason:'Wait until the Detective scene finishes before locking your answer.',events:[]};
  if(now>=turn.endsAt)return {ok:false,reason:'Time is up for this round.',events:this.endTurn('time',now)};
  if(turn.sealed.some(e=>e.playerId===playerId))return {ok:false,reason:'You already locked your answer for this round.',events:[]};
  const clean=text.replace(/[\p{C}<>]/gu,'').replace(/\s+/g,' ').trim().slice(0,100);
  if(!clean)return {ok:false,reason:'Enter a non-empty answer.',events:[]};
  turn.sealed.push({playerId,text:clean});
  const allLocked=this.active.every(player=>turn.sealed.some(e=>e.playerId===player.id));
  return {ok:true,events:allLocked?this.endTurn('solved',now):[]};
 }

 skip(now:number,nextMode?:RoundMode){
  if(this.state.phase==='drawing')return this.endTurn('skipped',now);
  return this.state.phase==='reveal'||this.state.phase==='lobby'?this.nextTurn(now,nextMode):[];
 }

 private endTurn(reason:EndReason,now:number):GameEvent[]{
  const turn=this.state.turn!;
  turn.cameraActive=false;
  const gains:SolveView[]=[];
  let sealed:SealedReveal[]|undefined;

  if(MODE_META[turn.mode].sealed){
   sealed=[];
   const byPlayer=new Map(turn.sealed.map(e=>[e.playerId,e]));
   // Show every active seat on the reveal board — including seats that timed out without locking!
   for(const player of this.active){
    const entry=byPlayer.get(player.id);
    if(entry){
     const correct=judgeExact(entry.text,turn.answers)==='correct';
     sealed.push({playerId:player.id,name:player.name,text:entry.text,correct});
     if(correct){
      player.score+=SEALED_POINTS;this.stat(player.id).solved++;
      gains.push({playerId:player.id,points:SEALED_POINTS});
      turn.solved.push({playerId:player.id,points:SEALED_POINTS});
     }
    }else{
     sealed.push({playerId:player.id,name:player.name,text:'(no answer)',correct:false});
    }
   }
   turn.sealed=[];
  }else{
   gains.push(...turn.solved);
   const drawer=this.player(turn.drawerId);
   if(drawer&&gains.length){
    const guessers=Math.max(gains.length,this.active.filter(p=>p.id!==drawer.id).length);
    const points=Math.round(gains.reduce((sum,g)=>sum+g.points,0)/guessers*.6);
    drawer.score+=points;this.stat(drawer.id).crowd+=points;
    gains.push({playerId:drawer.id,points});
   }
  }

  this.state.phase='reveal';
  this.state.reveal={word:turn.answers[0],mode:turn.mode,reason,gains,...(sealed?{sealed}:{}),nextAt:now+REVEAL_MS};
  return [{type:'reveal',turn,reveal:this.state.reveal}];
 }

 nextWake(now:number):number|undefined{
  const {phase,turn,reveal}=this.state;
  if(phase==='reveal')return reveal!.nextAt;
  if(phase!=='drawing'||!turn)return undefined;
  const gone=this.drawer?.kind==='human'&&this.drawer.goneAt!==undefined?this.drawer.goneAt+DRAWER_GONE_MS:undefined;
  const watch=turn.watchUntil&&now<turn.watchUntil?turn.watchUntil:undefined;
  const times=[turn.graceUntil,watch,turn.startedAt?turn.endsAt:undefined,gone,turn.nudgeAt];
  return Math.min(...times.filter((t):t is number=>t!==undefined));
 }

 tick(now:number):GameEvent[]{
  const {phase,turn,reveal}=this.state;
  if(phase==='reveal')return now>=reveal!.nextAt?this.nextTurn(now):[];
  if(phase!=='drawing'||!turn)return [];
  if(turn.graceUntil!==undefined&&now>=turn.graceUntil)return this.endTurn(turn.drawerId===AI_ID?'no-ai':'time',now);
  if(turn.startedAt&&now>=turn.endsAt)return this.endTurn('time',now);
  const {drawer}=this;
  if(!MODE_META[turn.mode].sealed&&(!drawer||drawer.kind==='human'&&drawer.goneAt!==undefined&&now>=drawer.goneAt+DRAWER_GONE_MS))
   return this.endTurn('left',now);
  const events:GameEvent[]=[];
  if(turn.mode==='detective'&&turn.watchUntil&&now>=turn.watchUntil&&turn.nudgeAt===turn.watchUntil){
   turn.nudgeAt=now+NUDGE_MS;
   events.push({type:'detective-open'},{type:'nudge'});
   return events;
  }
  if(turn.nudgeAt!==undefined&&now>=turn.nudgeAt){
   const ai=this.player(AI_ID);
   if(MODE_META[turn.mode].sealed){
    turn.nudgeAt=now+NUDGE_MS;
    if(ai&&this.canLock(ai,now))events.push({type:'nudge'});
   }else{
    const guessing=turn.drawerId!==AI_ID;
    turn.nudgeAt=now+(guessing?NUDGE_MS:DRAW_NUDGE_MS);
    if(!guessing||(ai&&this.canGuess(ai,now)&&turn.inkAt!==turn.nudgedInkAt)){
     turn.nudgedInkAt=turn.inkAt;
     events.push({type:'nudge'});
    }
   }
  }
  return events;
 }

 /** Strict secret isolation: who may read the secret word/answer right now. */
 knowsWord(playerId:string|null){
  const {phase,turn,settings}=this.state;
  if(phase==='reveal')return true;
  if(phase!=='drawing'||!turn||!playerId)return false;
  if(MODE_META[turn.mode].sealed)return false;
  if(turn.solved.some(s=>s.playerId===playerId))return true;
  if(turn.drawerId===AI_ID)return Boolean(this.player(playerId)?.host&&!settings.hideAiWord);
  return turn.drawerId===playerId;
 }

 view(playerId:string|null,now:number):View{
  const s=this.state,{turn}=s,me=this.player(playerId??undefined);
  const solved=new Set(turn?.solved.map(g=>g.playerId));
  const locked=new Set(turn?.sealed.map(e=>e.playerId));
  let stage:RoundView|undefined;
  if(turn&&(s.phase==='drawing'||s.phase==='reveal')){
   const clueVisible=turn.mode==='wordplay'||(turn.mode==='detective'&&(!turn.watchUntil||now>=turn.watchUntil||s.phase==='reveal'));
   const waitingForCamera=s.phase==='drawing'&&turn.mode==='act'&&turn.drawerId!==AI_ID&&turn.startedAt===undefined;
   stage={
    mode:turn.mode,
    ...(clueVisible&&turn.clue?{clue:turn.clue}:{}),
    ...(turn.watchUntil?{watchUntil:turn.watchUntil}:{}),
    ...(turn.scene?{scene:turn.scene}:{}),
    ...(turn.gesture?{gesture:turn.gesture}:{}),
    clay:turn.clay,
    locked:turn.sealed.map(e=>e.playerId),
    ...(turn.cameraActive?{cameraActive:true}:{}),
    ...(waitingForCamera?{waitingForCamera:true}:{}),
   };
  }
  const upNext=this.nextMode();
  const waitingForAi=Boolean(s.phase==='drawing'&&turn&&turn.drawerId===AI_ID&&turn.startedAt===undefined);
  const waitingForPerformer=Boolean(s.phase==='drawing'&&turn&&!MODE_META[turn.mode].sealed&&turn.startedAt===undefined);
  return {
   code:s.code,phase:s.phase,now,settings:{...s.settings},round:s.round,turn:s.turnNo,
   ...(s.queuedNextMode?{nextMode:s.queuedNextMode}:{}),
   aiProvider:s.aiProvider,
   aiReady:s.aiReady,
   aiVideoReady:s.aiVideoReady,
   aiToolsReady:s.aiToolsReady,
   canGuess:Boolean(me&&this.canGuess(me,now)),
   canLock:Boolean(me&&this.canLock(me,now)),
   players:s.players
    .filter(p=>p.kind==='human'||this.aiSeatActive())
    .map(({id,name,kind,score,connected,host})=>({id,name,kind,score,connected,host,solved:solved.has(id),locked:locked.has(id)})),
   ...(turn?.drawerId?{drawerId:turn.drawerId}:{}),
   ...(stage?{stage}:{}),
   ...(s.phase==='drawing'&&turn?{
    ...(turn.startedAt!==undefined?{startedAt:turn.startedAt,endsAt:turn.endsAt}:{}),
    ...(turn.graceUntil!==undefined?{graceUntil:turn.graceUntil}:{}),
    ...(waitingForAi?{waitingForAi:true}:{}),
    ...(waitingForPerformer?{waitingForPerformer:true}:{}),
    ...(this.knowsWord(playerId)?{word:turn.answers[0]}:{}),
   }:{}),
   ...(s.reveal?{reveal:s.reveal}:{}),
   ...(upNext?{upNext}:{}),
   ...(s.phase==='finished'?{awards:this.awards()}:{}),
  };
 }
}
