import {describe,expect,it} from 'vitest';
import {AI_GRACE_MS,AI_ID,Game,REVEAL_MS} from '../worker/game';
import {brief,HOW_TO_PLAY,sayFor} from '../worker/prompts';
import {judge,WORDS} from '../worker/words';

const T0=1_000_000;
/** A room with a host and guests. The word is always the first unused one. */
function room(guests=0,ai=true){
 const game=Game.create('ABCD',ai,()=>0);
 game.join('Ruben',true,'host','th');
 for(let i=1;i<=guests;i++)game.join('Guest '+i,false,'g'+i,'t'+i);
 return game;
}
const started=(guests=0,ai=true)=>{const game=room(guests,ai);const events=game.start(T0);if(typeof events==='string')throw new Error(events);return game;};
const word=(game:Game)=>game.state.turn!.answers[0];

describe('guesses',()=>{
 it('takes the word however people say it',()=>{
  const bike=['bicycle','bike'];
  for(const guess of ['bicycle','A Bicycle!','is it a bike?','bicycles','red bicycle'])expect(judge(guess,bike),guess).toBe('correct');
  expect(judge('bycicle',bike)).toBe('close');
  expect(judge('car',bike)).toBe('wrong');
  expect(judge('icecream',['ice cream'])).toBe('correct');
  expect(judge('ice',['ice cream','cone'])).toBe('wrong');
  expect(judge('cream',['ice cream'])).toBe('close');
  expect(judge('pineapple',['apple'])).toBe('wrong');
 });
 it('refuses a list of guesses',()=>{
  expect(judge('cat dog house tree car bicycle',['bicycle'])).toBe('long');
  expect(judge('cat dog house tree car bus',['bicycle'])).toBe('long');
 });
 it('has only words that match themselves, without repeats',()=>{
  for(const answers of WORDS)for(const answer of answers)expect(judge(answer,answers),answer).toBe('correct');
  expect(new Set(WORDS.map(([w])=>w)).size).toBe(WORDS.length);
 });
});

describe('turns',()=>{
 it('needs two players',()=>{expect(room(0,false).start(T0)).toMatch(/two players/);});
 it('goes from the person to ChatGPT, for every round, and then ends',()=>{
  const game=started();
  const order:string[]=[];let now=T0;
  while(game.state.phase!=='finished'){
   order.push(game.state.turn!.drawerId);
   game.startAiDrawing(now);
   game.tick(now+=80_000);expect(game.state.phase).toBe('reveal');
   game.tick(now+=REVEAL_MS);
  }
  expect(order).toEqual(['host',AI_ID,'host',AI_ID]);
 });
 it('starts ChatGPT’s clock when it takes the word, and skips it if it never does',()=>{
  const game=started();game.skip(T0);game.skip(T0);
  expect(game.aiDraws).toBe(true);
  expect(game.view('host',T0)).toMatchObject({waitingForAi:true,canGuess:false});
  expect(game.nextWake(T0)).toBe(T0+AI_GRACE_MS);
  const late=Game.create('ABCD',true);late.state=structuredClone(game.state);
  late.tick(T0+AI_GRACE_MS);expect(late.state.reveal?.reason).toBe('no-ai');
  expect(game.startAiDrawing(T0+30_000)).toBe(word(game));
  expect(game.state.turn!.endsAt).toBe(T0+30_000+80_000);
  // Asking twice does not give more time.
  game.startAiDrawing(T0+60_000);expect(game.state.turn!.endsAt).toBe(T0+110_000);
 });
 it('gives more points for a fast guess, some to the drawer, and ends when all have it',()=>{
  const game=started(1);
  const fast=game.guess(AI_ID,word(game),T0+8000);
  expect(fast).toMatchObject({result:'correct',points:510});
  expect(game.state.phase).toBe('drawing');
  const slow=game.guess('g1',word(game),T0+40_000);
  expect(slow.points).toBe(300);
  expect(game.state).toMatchObject({phase:'reveal',reveal:{reason:'solved'}});
  expect(game.player('host')!.score).toBe(Math.round((510+300)/2*.6));
  expect(game.player(AI_ID)!.score).toBe(510);
 });
 it('does not let the drawer guess, or anybody guess twice',()=>{
  const game=started(1);
  expect(game.guess('host',word(game),T0).result).toBe('closed');
  game.guess('g1',word(game),T0);
  expect(game.guess('g1',word(game),T0+5000).result).toBe('closed');
 });
 it('waits a moment for a drawer who reloads the page, and then goes on',()=>{
  const game=started(1);
  game.setConnected('host',false,T0+1000);
  game.tick(T0+5000);expect(game.state.phase).toBe('drawing');
  game.tick(T0+13_100);expect(game.state.reveal?.reason).toBe('left');
 });
 it('changes the word once, and only for the drawer',()=>{
  const game=started(1),first=word(game);
  expect(game.swap('g1',T0)).toBe(false);
  expect(game.swap('host',T0)).toBe(true);expect(word(game)).not.toBe(first);
  expect(game.swap('host',T0)).toBe(false);
 });
 it('gives the points for “Got it!” to the host only',()=>{
  const game=started(1);game.skip(T0);game.skip(T0);game.skip(T0);game.skip(T0);
  expect(game.aiDraws).toBe(true);game.startAiDrawing(T0);
  expect(game.gotIt('g1',T0)).toBeNull();
  expect(game.gotIt('host',T0)?.points).toBe(550);
  expect(game.gotIt('host',T0)).toBeNull();
 });
 it('keeps the drawing of a turn that the host ends early',()=>{
  const game=started(),drawn=word(game);
  expect(game.end(T0)).toMatchObject([{type:'reveal',reveal:{word:drawn}},{type:'finished'}]);
 });
 it('nobody can be called ChatGPT',()=>{expect(room().join('chatgpt',false,'x','y')!.name).toBe('chatgpt 2');});
});

describe('the secret word',()=>{
 /** Would this text help somebody who has to guess? */
 const leaks=(value:unknown,game:Game)=>JSON.stringify(value).toLowerCase().includes(word(game).toLowerCase());
 it('goes only to the person who draws, and to those who have it',()=>{
  const game=started(2);
  expect(leaks(game.view('host',T0),game)).toBe(true);
  for(const id of ['g1','g2',AI_ID,null])expect(leaks(game.view(id,T0+79_000),game),String(id)).toBe(false);
  game.guess('g1',word(game),T0+1000);
  expect(leaks(game.view('g1',T0+1000),game)).toBe(true);
  expect(leaks(game.view('g2',T0+1000),game)).toBe(false);
 });
 it('is hidden from everybody when ChatGPT draws, also from the host',()=>{
  const game=started(1);game.skip(T0);game.skip(T0);game.skip(T0);game.skip(T0);
  game.startAiDrawing(T0);
  for(const id of ['host','g1',null])expect(leaks(game.view(id,T0),game),String(id)).toBe(false);
  // A host who wants to see it cannot guess then.
  game.state.settings.hideAiWord=false;
  expect(leaks(game.view('host',T0),game)).toBe(true);
  expect(game.view('host',T0).canGuess).toBe(false);
  expect(game.guess('host',word(game),T0).result).toBe('closed');
  expect(leaks(game.view('g1',T0),game)).toBe(false);
 });
 it('is in no message to ChatGPT before the round is over',()=>{
  const game=started(1);
  const all=()=>[brief(game,'ABCD-123456'),sayFor({type:'turn'},game),sayFor({type:'nudge'},game),sayFor({type:'hint'},game),sayFor({type:'ai-started'},game)];
  expect(leaks(all(),game)).toBe(false);
  const [reveal]=game.skip(T0);expect(sayFor(reveal,game)!.text).toContain(word(game));
  game.skip(T0);game.skip(T0);game.skip(T0);
  // These messages show up in the host's chat, so they are secret in this direction too.
  expect(game.aiDraws).toBe(true);game.startAiDrawing(T0);
  expect(leaks(all(),game)).toBe(false);
  expect(sayFor({type:'turn'},game)!.text).toContain('start_drawing');
 });
 it('shows some letters late in the round, and never all of them',()=>{
  const game=started(1),shown=(at:number)=>game.view('g1',T0+at).mask!.filter(c=>/[a-z]/.test(c)).length;
  expect(shown(0)).toBe(0);expect(shown(31_000)).toBe(0);expect(shown(33_000)).toBe(1);
  expect(shown(79_999)).toBe(Math.floor(word(game).length*.4));
 });
 it('tells ChatGPT how to play without naming a word from the list',()=>{expect(HOW_TO_PLAY).toContain('Only the video can tell you');});
});

describe('nudges',()=>{
 it('asks ChatGPT to look again only when there is something new',()=>{
  const game=started();
  const nudged=(at:number)=>game.tick(T0+at).some(e=>e.type==='nudge');
  expect(nudged(20_000)).toBe(false);
  game.noteInk(T0+21_000);
  expect(nudged(30_100)).toBe(true);
  expect(nudged(42_200)).toBe(false);
  game.noteInk(T0+43_000);
  expect(nudged(54_300)).toBe(true);
 });
});
