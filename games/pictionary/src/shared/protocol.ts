import type {BoardDiff,BoardShape} from './shapes';
import {MODES,parseClayPieces,type ClayPiece,type DeckMode,type DetectiveScene,type PoseFrame,type RoundMode} from './stage';

/**
 * What goes over the WebSocket between a room and the browsers in it.
 *
 * Coordinates: 0–1000 on both axes is the square in the middle of the 16:9 board, so that one unit is as long
 * across as it is down and a circle is a circle. The board goes on to the left and right of that square.
 */
export const BOARD={width:1280,height:720,scale:.72,offsetX:280,minX:-388,maxX:1388} as const;
export const toPx=(x:number,y:number):[number,number]=>[x*BOARD.scale+BOARD.offsetX,y*BOARD.scale];
export const toUnits=(px:number,py:number):[number,number]=>[Math.round((px-BOARD.offsetX)/BOARD.scale),Math.round(py/BOARD.scale)];

/** Same palette and ink limits for both humans and the AI in Draw. */
export const PALETTE=['#1b1b2f','#7a7f92','#ffffff','#e5383b','#ff8c1a','#ffd23f','#2fb344','#1a936f','#3aa0ff','#2743d2','#8e44ec','#ff6fb5','#8b5a2b','#f4c7a1'] as const;
export const WIDTHS=[6,14,28,52] as const;
export const MAX_INK_SHAPES=320;
export const MIN_TIMER_SECONDS=15;
export const MAX_TIMER_SECONDS=180;

export type Author='human'|'ai';
export type Phase='lobby'|'drawing'|'reveal'|'finished';
export type LiveProviderKind='none'|'mcp-realtime'|'gpt-live-1.2'|'mock-stand-in';

export interface Settings{
 rounds:number;
 seconds:number;
 hideAiWord:boolean;
 aiPlays:boolean;
 deck:DeckMode;
}
export interface PlayerView{id:string;name:string;kind:Author;score:number;connected:boolean;host:boolean;solved:boolean;locked:boolean}
export interface SolveView{playerId:string;points:number}
export interface SealedReveal{playerId:string;name:string;text:string;correct:boolean}

/** Active round metadata visible to browsers. Never includes private secrets or other seats' sealed text. */
export interface RoundView{
 mode:RoundMode;
 /** Public prompt for Wordplay, or for Detective once watchUntil has passed. */
 clue?:string;
 /** Detective scene plays until this timestamp; BEFORE/AFTER review & locking open after. */
 watchUntil?:number;
 /** Rendered locally to the stage canvas by browsers; never exposed to MCP tools/resources or AI text context. */
 scene?:DetectiveScene;
 /** AI Cameo avatar choreography. */
 gesture?:{at:number;frames:PoseFrame[]};
 /** Shared Sculpt clay pieces. */
 clay:ClayPiece[];
 /** Seat IDs who have locked an answer in Detective/Wordplay (never the answer text). */
 locked:string[];
 /** True while the current human Cameo performer has opted in to camera sharing. */
 cameraActive?:boolean;
 /** True while a human Cameo performer is preparing camera/framing before the scored clock starts. */
 waitingForCamera?:boolean;
}

/** One viewer's picture of the game. The secret prompt is in it only if that viewer may know it. */
export interface View{
 code:string;phase:Phase;now:number;settings:Settings;players:PlayerView[];
 round:number;turn:number;
 /** Queued mode override chosen by host for the upcoming round (honored on auto-advance & skip). */
 nextMode?:RoundMode;
 /** Authoritative AI seat connection mode so UI never confuses Mock Stand-in with real GPT Live 1.2. */
 aiProvider:LiveProviderKind;
 aiReady:boolean;
 /** Separate truthful connection flags: live stage video vs. scoped game tools. */
 aiVideoReady:boolean;
 aiToolsReady:boolean;
 drawerId?:string;
 /** Performer has not started the scored clock yet (AI claiming prompt or human Cameo camera prep). */
 waitingForAi?:boolean;
 waitingForPerformer?:boolean;
 /** Deadline for the 45s prep window so UI displays the actual remaining prep countdown. */
 graceUntil?:number;
 startedAt?:number;endsAt?:number;
 word?:string;
 canGuess:boolean;
 canLock:boolean;
 stage?:RoundView;
 reveal?:{word:string;mode:RoundMode;reason:EndReason;gains:SolveView[];sealed?:SealedReveal[];nextAt:number};
 /** During a reveal: the mode of the next turn. Missing before the last scoreboard. */
 upNext?:RoundMode;
 awards?:Award[];
}
export interface Award{title:string;playerId:string;detail:string}
export type EndReason='solved'|'time'|'skipped'|'left'|'no-ai';

export interface FeedItem{id:number;kind:'guess'|'correct'|'system';playerId?:string;name?:string;by?:Author;text:string;points?:number;via?:Via}
export type Via='web'|'mcp'|'voice'|'button'|'live';
export interface Drawing{turn:number;mode:RoundMode;by:Author;name:string;word:string;shapes:BoardShape[];clay?:ClayPiece[];
 /** The AI's own avatar performance. A person's camera is never kept. */
 frames?:PoseFrame[]}

export interface LinkCheck{code:string;passed:boolean}
export type ServerMessage=
 |{t:'welcome';you:string;token:string;host:boolean;seat?:string;joinUrl:string;view:View;turn:number;shapes:BoardShape[];feed:FeedItem[];gallery:Drawing[];video:boolean;provider:LiveProviderKind;check?:LinkCheck}
 |{t:'view';view:View}
 |{t:'edit';turn:number;diff:BoardDiff}
 |{t:'board';turn:number;shapes:BoardShape[]}
 |{t:'cursor';x:number;y:number}
 |{t:'feed';item:FeedItem}
 |({t:'cmd';n:number;name:string;detail:string;turn:number}&BoardCommand)
 |{t:'acked';n:number;ms:number;screens:number}
 |{t:'guess-result';result:GuessResult}
 |{t:'lock-result';ok:boolean;reason?:string}
 |{t:'drawing';drawing:Drawing}
 |{t:'video';connected:boolean;provider:LiveProviderKind}
 |{t:'check';check:LinkCheck}
 |{t:'rtc-offer';id:string;sdp:string;iceServers?:{urls:string|string[];username?:string;credential?:string}[]}
 |{t:'rtc-close';id:string}
 |{t:'say';text:string;brief?:boolean;ttlMs:number}
 |{t:'cam-frame';turn:number;actorId:string;jpeg:string}
 |{t:'cam-clear';turn:number}
 |{t:'clay';turn:number;pieces:ClayPiece[]}
 |{t:'gesture';turn:number;at:number;frames:PoseFrame[]}
 |{t:'error';message:string;fatal?:boolean};

export interface BoardCommand{draw?:BoardShape;paint?:{shape:BoardShape;at:[number,number]};replace?:BoardShape;remove?:string;clear?:true}
export type GuessResult='correct'|'close'|'wrong'|'long'|'slow'|'closed';

export type ClientMessage=
 |{t:'hello';name:string;token?:string;hostKey?:string}
 |{t:'name';name:string}
 |{t:'edit';diff:BoardDiff;end?:boolean}
 |{t:'cursor';x:number;y:number}
 |{t:'guess';text:string;turn?:number}
 |{t:'lock';turn:number;text:string}
 |{t:'clay';turn:number;pieces:ClayPiece[]}
 |{t:'cam-frame';turn:number;jpeg:string}
 |{t:'cam-stop';turn:number}
 |{t:'cam-ready';turn:number}
 |{t:'cam-fallback';turn:number}
 |{t:'swap'}
 |{t:'start';mode?:DeckMode}|{t:'skip';mode?:RoundMode}|{t:'next-mode';mode:RoundMode|null}|{t:'end'}|{t:'link-check'}
 |{t:'timer';seconds:number}
 |{t:'settings';settings:Partial<Settings>}
 |{t:'kick';id:string}
 |{t:'ack';n:number}
 |{t:'video';connected:boolean;provider?:LiveProviderKind}
 |{t:'rtc-answer';id:string;sdp?:string;error?:string};

const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const object=(v:unknown)=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const isMode=(v:unknown):v is RoundMode=>typeof v==='string'&&(MODES as readonly string[]).includes(v);
const isDeck=(v:unknown):v is DeckMode=>v==='mix'||isMode(v);
const isProvider=(v:unknown):v is LiveProviderKind=>v==='none'||v==='mcp-realtime'||v==='gpt-live-1.2'||v==='mock-stand-in';

function changes(op:unknown){
 if(!object(op))return false;
 const {put,set,props,more}=op as Record<string,unknown>;
 return put!==undefined?object(put):object(set)&&(props===undefined||object(props))&&(more===undefined||Array.isArray(more)&&more.length===2&&Number.isInteger(more[0])&&typeof more[1]==='string');
}
export const clampX=(x:number)=>Math.max(BOARD.minX,Math.min(BOARD.maxX,Math.round(x)));
export const clampY=(y:number)=>Math.max(0,Math.min(1000,Math.round(y)));

export function parseClientMessage(raw:string):ClientMessage|null{
 let m:Record<string,unknown>;
 try{m=JSON.parse(raw);}catch{return null;}
 if(!m||typeof m!=='object')return null;
 const text=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max;
 switch(m.t){
  case 'hello':return text(m.name,200)&&(m.token===undefined||text(m.token,64))&&(m.hostKey===undefined||text(m.hostKey,64))?m as ClientMessage:null;
  case 'name':return text(m.name,200)?{t:'name',name:m.name as string}:null;
  case 'edit':{
   const diff=m.diff as Record<string,unknown>|undefined;
   if(!diff||typeof diff!=='object'||Array.isArray(diff))return null;
   const entries=Object.entries(diff);
   if(!entries.length||entries.length>2000)return null;
   for(const [id,op] of entries)if(!/^shape:[\w-]{1,40}$/.test(id)||op!==null&&!changes(op))return null;
   return {t:'edit',diff:diff as BoardDiff,...(m.end===true?{end:true}:{})};
  }
  case 'cursor':return finite(m.x)&&finite(m.y)?{t:'cursor',x:clampX(m.x),y:clampY(m.y)}:null;
  case 'guess':return text(m.text,120)&&(m.turn===undefined||Number.isInteger(m.turn))?{t:'guess',text:m.text as string,...(Number.isInteger(m.turn)?{turn:m.turn as number}:{})}:null;
  case 'lock':return Number.isInteger(m.turn)&&text(m.text,120)?{t:'lock',turn:m.turn as number,text:m.text as string}:null;
  case 'clay':{
   if(!Number.isInteger(m.turn))return null;
   const parsed=parseClayPieces(m.pieces);
   return 'pieces' in parsed?{t:'clay',turn:m.turn as number,pieces:parsed.pieces}:null;
  }
  case 'cam-frame':
   return Number.isInteger(m.turn)&&typeof m.jpeg==='string'&&m.jpeg.length>=24&&m.jpeg.length<=58_000&&/^\/9j\/[+/\w]+={0,2}$/.test(m.jpeg)
    ?{t:'cam-frame',turn:m.turn as number,jpeg:m.jpeg}:null;
  case 'cam-stop':return Number.isInteger(m.turn)?{t:'cam-stop',turn:m.turn as number}:null;
  case 'cam-ready':return Number.isInteger(m.turn)?{t:'cam-ready',turn:m.turn as number}:null;
  case 'cam-fallback':return Number.isInteger(m.turn)?{t:'cam-fallback',turn:m.turn as number}:null;
  case 'next-mode':return m.mode===null||isMode(m.mode)?{t:'next-mode',mode:m.mode as RoundMode|null}:null;
  case 'timer':
   return Number.isInteger(m.seconds)&&(m.seconds as number)>=MIN_TIMER_SECONDS&&(m.seconds as number)<=MAX_TIMER_SECONDS
    ?{t:'timer',seconds:m.seconds as number}:null;
  case 'kick':return text(m.id,40)?{t:'kick',id:m.id as string}:null;
  case 'ack':return Number.isInteger(m.n)?{t:'ack',n:m.n as number}:null;
  case 'video':return typeof m.connected==='boolean'&&(m.provider===undefined||isProvider(m.provider))?{t:'video',connected:m.connected,...(m.provider?{provider:m.provider}:{})}:null;
  case 'rtc-answer':return text(m.id,40)&&(text(m.sdp,60_000)||text(m.error,300))?m as ClientMessage:null;
  case 'start':return m.mode===undefined||isDeck(m.mode)?{t:'start',...(m.mode?{mode:m.mode}:{})}:null;
  case 'skip':return m.mode===undefined||isMode(m.mode)?{t:'skip',...(m.mode?{mode:m.mode}:{})}:null;
  case 'settings':{
   const s=m.settings as Record<string,unknown>|undefined;
   if(!s||typeof s!=='object')return null;
   const settings:Partial<Settings>={};
   if(Number.isInteger(s.rounds)&&(s.rounds as number)>=1&&(s.rounds as number)<=10)settings.rounds=s.rounds as number;
   if(Number.isInteger(s.seconds)&&(s.seconds as number)>=MIN_TIMER_SECONDS&&(s.seconds as number)<=MAX_TIMER_SECONDS)settings.seconds=s.seconds as number;
   if(typeof s.hideAiWord==='boolean')settings.hideAiWord=s.hideAiWord;
   if(typeof s.aiPlays==='boolean')settings.aiPlays=s.aiPlays;
   if(isDeck(s.deck))settings.deck=s.deck;
   return {t:'settings',settings};
  }
  case 'swap':case 'end':case 'link-check':return {t:m.t};
  default:return null;
 }
}
