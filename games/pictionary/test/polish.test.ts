import {describe,expect,it} from 'vitest';
import {ACTS,DRAWINGS,detectiveAnswer,sculpture,SCULPTURES,wordplayAnswer} from '../src/client/stand-in';
import {distanceTo,drop,fitZoom,floating,gap,groundYFor,onPlane,onPlatter,pick,PLATTER_Y,project,reachDown,solid} from '../src/shared/clay';
import {BASE_POSE,body,CLAY_GUIDE,CLAY_SHAPES,FORE_ARM,parseClayPieces,parsePoseFrames,UPPER_ARM,type ClayPiece,type Pose} from '../src/shared/stage';
import {STAND_IN_CARDS} from '../src/shared/stand-in';
import {ACTIONS,generateDetectiveCard,scramble,SCULPT,WORDPLAY} from '../worker/cards';
import {Game,REVEAL_MS} from '../worker/game';
import {judgeExact,WORDS} from '../worker/words';

/** The same numbers every run. */
function dice(seed:number){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};}
const clay=(p:Partial<ClayPiece>={}):ClayPiece=>({shape:'ball',color:0,x:50,y:79,z:0,size:15,stretch:100,angle:0,...p});

describe('clay geometry',()=>{
 it('rests every shape on the platter, whatever its stretch and angle',()=>{
  for(const shape of CLAY_SHAPES)for(const stretch of [50,100,200])for(const angle of [0,35,90]){
   const piece=clay({shape,stretch,angle,size:12});piece.y=groundYFor(piece);
   expect(Math.abs(piece.y+reachDown(piece)-PLATTER_Y)).toBeLessThan(.1);
   expect(onPlatter(piece)).toBe(true);
  }
 });
 it('says the same as the guide that the model gets',()=>{
  expect(CLAY_GUIDE).toContain('A ball of size 15 on the platter has y=79; a ball of size 10 on top of it has y=55');
  expect(groundYFor(clay())).toBe(79);
  expect(floating([clay(),clay({size:10,y:55})])).toEqual([]);
 });
 it('finds pieces that nothing holds up, also when they hold each other',()=>{
  expect(floating([clay(),clay({y:20,size:5}),clay({y:12,size:5})])).toEqual([1,2]);
  expect(floating([clay({y:20,size:5})])).toEqual([0]);
 });
 it('lowers a piece onto what is under it',()=>{
  const pieces=[clay(),clay({size:10,y:6})];
  pieces[1].y=drop(pieces,1);
  expect(pieces[1].y).toBeGreaterThan(53);expect(pieces[1].y).toBeLessThan(57);
  expect(gap(pieces[0],pieces[1])).toBeLessThanOrEqual(.2);
  expect(drop([clay(),clay({x:90,y:6,size:8})],1)).toBe(groundYFor(clay({size:8})));
 });
 it('picks the piece that is drawn under the pointer, and drags along it',()=>{
  const pieces=[clay({x:30,size:8,y:86}),clay({x:70,z:20,size:8,y:86})];
  for(const zoom of [1,fitZoom(pieces)])pieces.forEach((p,i)=>{
   const at=project([p.x,p.y,p.z],0,zoom);
   expect(pick(pieces,at.x,at.y,zoom)).toBe(i);
   const back=onPlane(at.x,at.y,p.z,zoom);
   expect(back.x).toBeCloseTo(p.x,3);expect(back.y).toBeCloseTo(p.y,3);
  });
  expect(pick(pieces,20,20)).toBe(-1);
  expect(distanceTo(solid(pieces[0]),[30,86,0])).toBeLessThan(0);
 });
});

describe('avatar hands',()=>{
 const hand=(p:Pose,side:-1|1)=>{
  const s=body(p),[x,y]=side<0?s.leftShoulder:s.rightShoulder,arm=side<0?p.leftArm:p.rightArm,elbow=side<0?p.leftElbow:p.rightElbow;
  const a=side*arm*Math.PI/180,b=side*(arm+elbow)*Math.PI/180;
  return {x:(x+Math.sin(a)*UPPER_ARM+Math.sin(b)*FORE_ARM-s.figureX)/5.4,y:(640-y-Math.cos(a)*UPPER_ARM-Math.cos(b)*FORE_ARM)/5.4};
 };
 it('puts both hands where a frame says, also when the body leans, twists and crouches',()=>{
  for(const extra of [{},{crouch:20,lean:-6,twist:10},{lift:10,x:30}]){
   const parsed=parsePoseFrames([{ms:300,pose:{leftHandAt:{x:-3,y:58},rightHandAt:{x:4,y:68},...extra}},{ms:300,pose:{crouch:10}}]);
   if('error' in parsed)throw new Error(parsed.error);
   // The second frame moves only the body: the hands stay.
   for(const {pose} of parsed.frames){
    expect(hand(pose,-1).x).toBeCloseTo(-3,-.3);expect(hand(pose,-1).y).toBeCloseTo(58,-.3);
    expect(hand(pose,1).x).toBeCloseTo(4,-.3);expect(hand(pose,1).y).toBeCloseTo(68,-.3);
   }
  }
 });
 it('refuses places off the stage, and gives an arm back to its angles',()=>{
  expect(parsePoseFrames([{ms:300,pose:{leftHandAt:{x:-90,y:50}}},{ms:300}])).toHaveProperty('error');
  expect(parsePoseFrames([{ms:300,pose:{leftHandAt:{x:'a',y:50}}},{ms:300}])).toHaveProperty('error');
  const parsed=parsePoseFrames([{ms:300,pose:{leftHandAt:{x:-3,y:58}}},{ms:300,pose:{leftArm:90,leftElbow:0}}]);
  expect('frames' in parsed&&parsed.frames[1].pose).toMatchObject({leftArm:90,leftElbow:0});
  expect(BASE_POSE.lift).toBe(0);
 });
});

describe('Mock Stand-in scripts',()=>{
 it('has a legal performance for every card that it can get, and gets no other card',()=>{
  const cards={draw:WORDS,act:ACTIONS,sculpt:SCULPT};
  for(const mode of ['draw','act','sculpt'] as const)for(const card of STAND_IN_CARDS[mode])expect(cards[mode].some(c=>c[0]===card),card).toBe(true);
  for(const [card,frames] of Object.entries(ACTS))expect(parsePoseFrames(frames),card).toHaveProperty('frames');
  for(const card of STAND_IN_CARDS.sculpt){
   const pieces=sculpture(card);
   expect(parseClayPieces(pieces),card).toEqual({pieces});
   expect(floating(pieces),card).toEqual([]);
  }
  expect(Object.keys(SCULPTURES).length+Object.keys(DRAWINGS).length).toBe(STAND_IN_CARDS.sculpt.length+STAND_IN_CARDS.draw.length);
 });
});

describe('sealed cards',()=>{
 it('makes every Detective question answerable from the scene alone',()=>{
  const random=dice(7),kinds=new Set<string>(),questions=new Set<string>();
  for(let i=0;i<600;i++){
   const {scene,clue,answers}=generateDetectiveCard(random);
   kinds.add(scene.kind);questions.add(clue);
   // An independent reading of the scene gives the answer of the card.
   expect(judgeExact(detectiveAnswer(scene,clue),answers),`${clue} ${JSON.stringify(scene)}`).toBe('correct');
  }
  expect([...kinds].sort()).toEqual(['cafe','cups','desk','harbor','parade','shelf']);
  expect(questions.size).toBeGreaterThanOrEqual(13);
 });
 it('has solvable Wordplay cards',()=>{
  expect(WORDPLAY.length).toBeGreaterThan(50);
  expect(new Set(WORDPLAY.map(c=>c[0])).size).toBe(WORDPLAY.length);
  const sorted=(s:string)=>[...s.toLowerCase().replace(/[^a-z]/g,'')].sort().join('');
  for(const [clue,...answers] of WORDPLAY){
   const mixed=clue.match(/^Unscramble: (.+)$/)?.[1],hidden=clue.match(/hidden across two words in "(.+)"/)?.[1],back=clue.match(/^Spell "(\w+)" backwards/)?.[1];
   if(mixed){expect(sorted(mixed)).toBe(sorted(answers[0]));expect(mixed.replace(/ /g,'').toLowerCase()).not.toBe(answers[0]);expect(mixed).toBe(scramble(answers[0]));}
   if(hidden){expect(hidden.replace(/ /g,'')).toContain(answers[0]);expect(hidden).not.toContain(answers[0]);}
   if(back)expect(wordplayAnswer(clue)).toBe(answers[0]);
   if(clue.startsWith('Fill'))expect(clue).toContain('_____');
   for(const answer of answers)expect(judgeExact(answer,answers),answer).toBe('correct');
  }
 });
});

describe('end of a game',()=>{
 it('says what comes next, and gives awards only for something that happened',()=>{
  const game=Game.create('ABCD',true,()=>0);
  game.join('Alex',true,'host','a');game.join('Sam',false,'sam','b');
  game.state.settings.rounds=1;
  game.start(1000,'wordplay');
  const answer=game.state.turn!.answers[0];
  game.lockAnswer('host',1,answer,2000);game.lockAnswer('sam',1,'no idea',2100);
  for(const p of game.view('host',2200).players)if(p.kind==='ai')game.lockAnswer(p.id,1,'no idea',2200);
  const reveal=game.view('host',2300);
  expect(reveal.phase).toBe('reveal');expect(reveal.upNext).toBe('wordplay');expect(reveal.awards).toBeUndefined();
  let now=3000;
  while(game.state.phase!=='finished'){if(game.state.phase==='drawing')game.skip(now+=1000);game.tick(now+=REVEAL_MS);}
  expect(game.view('host',now).awards).toEqual([{title:'Sharpest mind',playerId:'host',detail:'1 sealed answer right'}]);
 });
});
