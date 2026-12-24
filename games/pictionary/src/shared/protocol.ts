import type {BoardDiff,BoardShape} from './shapes';

/**
 * What goes over the WebSocket between a room and the browsers in it.
 *
 * Coordinates: 0–1000 on both axes is the square in the middle of the 16:9 board, so that one unit is as long
 * across as it is down and a circle is a circle. The board goes on to the left and right of that square.
 */
export const BOARD={width:1280,height:720,scale:.72,offsetX:280,minX:-388,maxX:1388} as const;
export const toPx=(x:number,y:number):[number,number]=>[x*BOARD.scale+BOARD.offsetX,y*BOARD.scale];
export const toUnits=(px:number,py:number):[number,number]=>[Math.round((px-BOARD.offsetX)/BOARD.scale),Math.round(py/BOARD.scale)];

export const PALETTE=['#1b1b2f','#7a7f92','#ffffff','#e5383b','#ff8c1a','#ffd23f','#2fb344','#1a936f','#3aa0ff','#2743d2','#8e44ec','#ff6fb5','#8b5a2b','#f4c7a1'] as const;
export const WIDTHS=[6,14,28,52] as const;

export type Author='human'|'ai';
export type Phase='lobby'|'drawing'|'reveal'|'finished';
export interface Settings{rounds:number;seconds:number;hideAiWord:boolean;aiPlays:boolean}
export interface PlayerView{id:string;name:string;kind:Author;score:number;connected:boolean;host:boolean;solved:boolean}
export interface SolveView{playerId:string;points:number}

/** One viewer's picture of the game. The word is in it only if that viewer may know it. */
export interface View{
 code:string;phase:Phase;now:number;settings:Settings;players:PlayerView[];
 round:number;turn:number;
 drawerId?:string;
 /** ChatGPT has not taken its word yet, so the clock is not running. */
 waitingForAi?:boolean;
 startedAt?:number;endsAt?:number;
 /** Known letters, "_" for the others. */
 mask?:string[];
 word?:string;
 canGuess:boolean;
 reveal?:{word:string;reason:EndReason;gains:SolveView[];nextAt:number};
}
export type EndReason='solved'|'time'|'skipped'|'left'|'no-ai';

export interface FeedItem{id:number;kind:'guess'|'correct'|'system';playerId?:string;name?:string;by?:Author;text:string;points?:number;via?:Via}
/** How a guess got here. */
export type Via='web'|'mcp'|'voice'|'button';
export interface Drawing{turn:number;by:Author;name:string;word:string;shapes:BoardShape[]}

export interface LinkCheck{code:string;passed:boolean}
export type ServerMessage=
 |{t:'welcome';you:string;token:string;host:boolean;seat?:string;joinUrl:string;view:View;turn:number;shapes:BoardShape[];feed:FeedItem[];gallery:Drawing[];video:boolean;check?:LinkCheck}
 |{t:'view';view:View}
 /** The person who draws changed the board. */
 |{t:'edit';turn:number;diff:BoardDiff}
 /** The whole board, for somebody whose copy is wrong. */
 |{t:'board';turn:number;shapes:BoardShape[]}
 |{t:'cursor';x:number;y:number}
 |{t:'feed';item:FeedItem}
 /** ChatGPT called a tool. It carries what that does to the board, and each browser answers with `ack`. */
 |({t:'cmd';n:number;name:string;detail:string;turn:number}&BoardCommand)
 |{t:'acked';n:number;ms:number;screens:number}
 |{t:'guess-result';result:GuessResult}
 |{t:'drawing';drawing:Drawing}
 |{t:'video';connected:boolean}
 |{t:'check';check:LinkCheck}
 |{t:'rtc-offer';id:string;sdp:string;iceServers?:{urls:string|string[];username?:string;credential?:string}[]}
 |{t:'rtc-close';id:string}
 |{t:'say';text:string;brief?:boolean;ttlMs:number}
 |{t:'error';message:string;fatal?:boolean};
/** What ChatGPT does to the board. Its pen draws `draw`, goes to `at` to paint, and does the others at once. */
export interface BoardCommand{draw?:BoardShape;paint?:{shape:BoardShape;at:[number,number]};replace?:BoardShape;remove?:string;clear?:true}
export type GuessResult='correct'|'close'|'wrong'|'long'|'slow'|'closed';

export type ClientMessage=
 |{t:'hello';name:string;token?:string;hostKey?:string}
 |{t:'name';name:string}
 /** `end`: the pen is up, so this is worth saving. */
 |{t:'edit';diff:BoardDiff;end?:boolean}
 |{t:'cursor';x:number;y:number}
 |{t:'guess';text:string}
 |{t:'got-it'}|{t:'swap'}
 |{t:'start'}|{t:'skip'}|{t:'end'}|{t:'link-check'}
 |{t:'settings';settings:Partial<Settings>}
 |{t:'kick';id:string}
 |{t:'ack';n:number}
 |{t:'video';connected:boolean}
 |{t:'rtc-answer';id:string;sdp?:string;error?:string};

const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const object=(v:unknown)=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
function changes(op:unknown){
 if(!object(op))return false;
 const {put,set,props,more}=op as Record<string,unknown>;
 return put!==undefined?object(put):object(set)&&(props===undefined||object(props))&&(more===undefined||Array.isArray(more)&&more.length===2&&Number.isInteger(more[0])&&typeof more[1]==='string');
}
export const clampX=(x:number)=>Math.max(BOARD.minX,Math.min(BOARD.maxX,Math.round(x)));
export const clampY=(y:number)=>Math.max(0,Math.min(1000,Math.round(y)));

/** Checks a browser's message, and puts its numbers inside the board. */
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
   // Here only the form. What a shape may be is checked when it is applied.
   for(const [id,op] of entries)if(!/^shape:[\w-]{1,40}$/.test(id)||op!==null&&!changes(op))return null;
   return {t:'edit',diff:diff as BoardDiff,...(m.end===true?{end:true}:{})};
  }
  case 'cursor':return finite(m.x)&&finite(m.y)?{t:'cursor',x:clampX(m.x),y:clampY(m.y)}:null;
  case 'guess':return text(m.text,120)?{t:'guess',text:m.text as string}:null;
  case 'kick':return text(m.id,40)?{t:'kick',id:m.id as string}:null;
  case 'ack':return Number.isInteger(m.n)?{t:'ack',n:m.n as number}:null;
  case 'video':return typeof m.connected==='boolean'?{t:'video',connected:m.connected}:null;
  case 'rtc-answer':return text(m.id,40)&&(text(m.sdp,60_000)||text(m.error,300))?m as ClientMessage:null;
  case 'settings':{
   const s=m.settings as Record<string,unknown>|undefined;
   if(!s||typeof s!=='object')return null;
   const settings:Partial<Settings>={};
   if(Number.isInteger(s.rounds)&&(s.rounds as number)>=1&&(s.rounds as number)<=5)settings.rounds=s.rounds as number;
   if([45,60,80,120].includes(s.seconds as number))settings.seconds=s.seconds as number;
   if(typeof s.hideAiWord==='boolean')settings.hideAiWord=s.hideAiWord;
   if(typeof s.aiPlays==='boolean')settings.aiPlays=s.aiPlays;
   return {t:'settings',settings};
  }
  case 'got-it':case 'swap':case 'start':case 'skip':case 'end':case 'link-check':return {t:m.t};
  default:return null;
 }
}
