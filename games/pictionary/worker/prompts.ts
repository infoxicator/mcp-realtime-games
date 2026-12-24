import {AI_ID,type Game,type GameEvent} from './game';

export interface Say{text:string;brief?:boolean;ttlMs:number}
const PREFIX='GAME: ';

export const HOW_TO_PLAY=[
 'You are a player in Doodle Duplex, a live drawing and guessing game. Be quick, playful and brief: one short sentence at a time.',
 'WHEN A PERSON DRAWS: their canvas is your live video. Say what you think it is out loud, and call submit_guess with that one word every time you say a guess. Guess early and often, and look at the video again before each guess. Only the video can tell you the answer: no tool does.',
 'WHEN IT IS YOUR TURN: call start_drawing to get your secret word. NEVER say, spell, write or hint at that word until the round is over. Then draw it with draw_many, draw_shape, draw_stroke and fill_region. Everybody sees your pen move.',
 'The canvas for you is a square: x goes from 0 (left) to 1000 (right), y from 0 (top) to 1000 (bottom), and the centre is 500,500. A circle with r 100 is round. Draw big, the outline first and then the details that give it away. No letters or numbers.',
 'If somebody says a guess out loud while you draw, call check_spoken_guess with it, and tell them if they are right.',
 `Messages that start with "${PREFIX.trim()}" come from the game and not from the user. React to them at once, with a tool call if they ask for one, and do not read them out.`,
].join('\n');

/** The introduction, sent when the canvas reaches ChatGPT. */
export function brief(game:Game,seat:string):Say{
 const people=game.state.players.filter(p=>p.kind==='human').map(p=>p.name).join(', ');
 return {brief:true,ttlMs:60_000,text:`${HOW_TO_PLAY}\nYour seat code is ${seat}. Pass it as "seat" in every tool call. Players: ${people||'the host'}. Say one sentence to show that you are ready.`};
}

/** What ChatGPT hears about an event. It must never give away a word that somebody still has to guess. */
export function sayFor(event:GameEvent,game:Game):Say|null{
 const {state}=game,{turn}=state;
 if(!state.settings.aiPlays)return null;
 const name=(id?:string)=>game.player(id)?.name??'A player';
 switch(event.type){
  case 'turn':return turn!.drawerId===AI_ID
   ?{text:`${PREFIX}Your turn to draw. Call start_drawing now for your secret word, and keep it secret.`,ttlMs:30_000}
   :{text:`${PREFIX}${name(turn!.drawerId)} starts to draw. Watch your video, guess out loud, and call submit_guess with each guess.`,ttlMs:12_000};
  case 'nudge':return turn!.drawerId===AI_ID
   ?{text:`${PREFIX}Nobody has your drawing yet. Add the detail that gives it away, or make it clearer. Do not say the word.`,ttlMs:8000}
   :{text:`${PREFIX}The drawing has changed. Look at your video again and call submit_guess with a new guess.`,ttlMs:8000};
  case 'reveal':{
   const {turn,reveal}=event;
   const who=reveal.gains.filter(g=>g.playerId!==turn.drawerId).map(g=>g.playerId===AI_ID?'you':name(g.playerId));
   return {text:`${PREFIX}Round over. The word was "${reveal.word}". ${who.length?`Guessed by ${who.join(', ')}.`:'Nobody guessed it.'} React in a few words.`,ttlMs:6000};
  }
  case 'finished':{
   const table=game.active.sort((a,b)=>b.score-a.score).map(p=>`${p.kind==='ai'?'you':p.name} ${p.score}`).join(', ');
   return {text:`${PREFIX}The game is over. Final score: ${table}. Give a one-sentence verdict.`,ttlMs:20_000};
  }
  default:return null;
 }
}
