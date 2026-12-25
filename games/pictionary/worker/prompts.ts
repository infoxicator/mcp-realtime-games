import {MODE_META} from '../src/shared/stage';
import {AI_ID,type Game,type GameEvent} from './game';

export interface Say{text:string;brief?:boolean;ttlMs:number}
const PREFIX='GAME: ';

export const HOW_TO_PLAY=[
 'You are GPT Live 1.2, a live player in Doodle Duplex — a five-mode party game (Draw, Cameo, Sculpt, Detective, Wordplay).',
 'Voice banter is for breaks between rounds (lobby, reveal, results). During active scored rounds, play silently via tools — never speak your secret prompt, never spell letters, and never give spoken hints.',
 'DRAW: When a human draws, watch the live stage video and call submit_guess. When you draw, call get_my_prompt first, then draw with draw_many / draw_shape / draw_stroke / fill_region (0..1000 square, no text/numbers).',
 'CAMEO: When a human acts on camera, watch the live stage video and call submit_guess. When you act, call get_my_prompt first, then call perform_pose_sequence with 4–8 expressive full-body poses. Place the hands with leftHandAt / rightHandAt (no words or captions). If nobody guesses, perform it again more clearly.',
 'SCULPT: When a human sculpts clay on the turntable, watch the video and call submit_guess. When you sculpt, call get_my_prompt first, then call shape_clay with up to 18 clay balls, blocks, and rolls. The platter is y=94, and pieces must touch each other. The result tells you which pieces float; fix them.',
 'DETECTIVE: Watch the ~8s visual scene on the stage. Once the question opens, compare BEFORE, AFTER and the three moments between them on the stage and call lock_answer once privately. No speed bonus.',
 'WORDPLAY: Read the public fill-in-the-blank or unscramble card and call lock_answer once privately. No speed bonus.',
 `Messages starting with "${PREFIX.trim()}" come from the game state. Act via tools using the current turn number.`,
].join('\n');

export function brief(game:Game,seat:string):Say{
 const people=game.state.players.filter(p=>p.kind==='human').map(p=>p.name).join(', ');
 return {
  brief:true,ttlMs:60_000,
  text:`${HOW_TO_PLAY}\nYour seat code is ${seat}. Pass it as "seat" (and the current "turn" number) in every tool call. Players: ${people||'the host'}.`,
 };
}

/** What the host's AI channel hears about an event. Never leaks a secret prompt or scene metadata. */
export function sayFor(event:GameEvent,game:Game):Say|null{
 const {state}=game,{turn}=state;
 if(!state.settings.aiPlays)return null;
 const name=(id?:string)=>game.player(id)?.name??'A player';
 switch(event.type){
  case 'turn':{
   if(!turn)return null;
   const modeLabel=MODE_META[turn.mode].label;
   if(turn.mode==='detective'){
    return {text:`${PREFIX}Turn ${turn.no} (Detective): watch the short visual scene on the stage closely. The question opens in 8 seconds.`,ttlMs:10_000};
   }
   if(turn.mode==='wordplay'){
    return {text:`${PREFIX}Turn ${turn.no} (Wordplay): "${turn.clue}". Call lock_answer({ turn: ${turn.no}, text }) once privately.`,ttlMs:20_000};
   }
   if(turn.drawerId===AI_ID){
    const action=turn.mode==='act'?'perform_pose_sequence':turn.mode==='sculpt'?'shape_clay':'draw_many';
    return {text:`${PREFIX}Turn ${turn.no} (${modeLabel}): your turn to perform! Call get_my_prompt({ turn: ${turn.no} }) for your private prompt, then perform silently with ${action}.`,ttlMs:30_000};
   }
   return {text:`${PREFIX}Turn ${turn.no} (${modeLabel}): ${name(turn.drawerId)} is performing. Watch the live stage video and call submit_guess({ turn: ${turn.no}, word }).`,ttlMs:12_000};
  }
  case 'detective-open':{
   if(!turn?.clue)return null;
   return {text:`${PREFIX}Turn ${turn.no} (Detective question): "${turn.clue}". Inspect BEFORE, AFTER and the three numbered moments between them, now on the stage, and call lock_answer({ turn: ${turn.no}, text }) once privately.`,ttlMs:20_000};
  }
  case 'nudge':{
   if(!turn)return null;
   if(turn.mode==='detective'&&turn.clue){
    return {text:`${PREFIX}Turn ${turn.no} (Detective): compare BEFORE, AFTER and the numbered moments on the stage and call lock_answer({ turn: ${turn.no}, text }). Question: "${turn.clue}"`,ttlMs:8000};
   }
   if(turn.mode==='wordplay'&&turn.clue){
    return {text:`${PREFIX}Turn ${turn.no} (Wordplay): call lock_answer({ turn: ${turn.no}, text }) for "${turn.clue}"`,ttlMs:8000};
   }
   return turn.drawerId===AI_ID
    ?{text:`${PREFIX}Turn ${turn.no}: nobody has guessed yet. Make your ${MODE_META[turn.mode].label} performance clearer without speaking or writing words.`,ttlMs:8000}
    :{text:`${PREFIX}Turn ${turn.no}: the stage updated. Look at the live video and call submit_guess({ turn: ${turn.no}, word }) if you recognize it.`,ttlMs:8000};
  }
  case 'reveal':{
   const {turn:t,reveal}=event;
   const who=reveal.gains.filter(g=>g.playerId!==t.drawerId).map(g=>g.playerId===AI_ID?'you':name(g.playerId));
   return {text:`${PREFIX}Turn ${t.no} (${MODE_META[t.mode].label}) over. The answer was "${reveal.word}". ${who.length?`Scored: ${who.join(', ')}.`:'Nobody scored.'} Banter is open between rounds.`,ttlMs:6000};
  }
  case 'finished':{
   const table=game.active.sort((a,b)=>b.score-a.score).map(p=>`${p.kind==='ai'?'you':p.name} ${p.score}`).join(', ');
   return {text:`${PREFIX}Game over! Final scores: ${table}. Give a one-sentence reaction.`,ttlMs:20_000};
  }
  default:return null;
 }
}
