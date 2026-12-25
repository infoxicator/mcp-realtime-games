import {describe,expect,it} from 'vitest';
import {BASE_POSE,CLAY_LIMIT,DETECTIVE_WATCH_MS,groundYFor,MODES,parseClayPieces,parsePoseFrames,PREVIEW_SEQUENCES,samplePose} from '../src/shared/stage';
import {AI_ID,Game,PREP_GRACE_MS,REVEAL_MS} from '../worker/game';
import {ACTIONS,generateDetectiveCard,SCULPT,WORDPLAY} from '../worker/cards';
import {DELEGATION_MODEL,LIVE_MODEL,negotiateGptLiveOffer,NOT_CONFIGURED} from '../worker/live-provider';
import {judge} from '../worker/words';

const T0=2_000_000;

function partyGame(){
 const game=Game.create('PRTY',true,()=>0);
 game.join('Host',true,'host','th');
 game.join('Guest',false,'guest','tg');
 return game;
}

describe('five-mode deck & balanced multi-seat performer rotation',()=>{
 it('guarantees Host, Guest, and AI all perform in Round 1 of the default 3-round mix game with no consecutive repeats',()=>{
  const game=partyGame();
  expect(game.state.settings.rounds).toBe(3);
  game.start(T0,'mix');

  const log:{mode:string;drawerId?:string}[]=[];
  let now=T0;
  while(game.state.phase!=='finished'){
   const t=game.state.turn!;
   log.push({mode:t.mode,drawerId:t.drawerId});
   game.skip(now+=1000);
   game.tick(now+=REVEAL_MS);
  }
  // 3 rounds × 3 seats = 9 turns total
  expect(log.length).toBe(9);
  // First 3 creative turns (Draw, Cameo, Sculpt) go to all 3 distinct seats: Host, Guest, AI!
  expect(log.slice(0,3)).toEqual([
   {mode:'draw',drawerId:'host'},
   {mode:'act',drawerId:'guest'},
   {mode:'sculpt',drawerId:AI_ID},
  ]);
  expect(log[3].mode).toBe('detective');
  expect(log[4].mode).toBe('wordplay');

  // Across the entire default 3-round game, EVERY seat gets 2 DIFFERENT creative modes and NEVER performs back-to-back!
  const creative=log.filter(e=>e.drawerId);
  for(const seatId of ['host','guest',AI_ID]){
   const modesForSeat=creative.filter(e=>e.drawerId===seatId).map(e=>e.mode);
   expect(modesForSeat.length).toBe(2);
   expect(new Set(modesForSeat).size).toBe(2); // never gets stuck repeating Sculpt twice!
  }
  for(let i=1;i<creative.length;i++)expect(creative[i].drawerId).not.toBe(creative[i-1].drawerId);
  // Rematch rotates initial performer order so a different seat opens!
  game.start(now+1000,'mix');
  expect(game.state.turn!.drawerId).not.toBe('host');
  expect(MODES).toEqual(['draw','act','sculpt','detective','wordplay']);
 });

 it('honors queued next-mode on automatic advance and clears it on manual override',()=>{
  const game=partyGame();
  game.start(T0,'mix');
  expect(game.state.turn!.mode).toBe('draw');
  game.skip(T0+1000); // enter reveal
  expect(game.state.phase).toBe('reveal');
  game.setQueuedNextMode('wordplay');
  // Let reveal expire automatically without clicking Skip
  game.tick(T0+1000+REVEAL_MS);
  expect(game.state.phase).toBe('drawing');
  expect(game.state.turn!.mode).toBe('wordplay');
  expect(game.state.queuedNextMode).toBeUndefined();

  // Queue wordplay, then manually override with skip('wordplay') -> next auto-advance MUST NOT repeat wordplay!
  game.skip(T0+20_000); // reveal
  game.setQueuedNextMode('wordplay');
  game.skip(T0+21_000,'wordplay'); // explicit manual advance clears queue
  expect(game.state.queuedNextMode).toBeUndefined();
  game.skip(T0+22_000); // reveal
  game.tick(T0+22_000+REVEAL_MS); // auto-advance continues deck order
  expect(game.state.turn!.mode).toBe('act');
 });

 it('requires live stage video for visual AI readiness, accepts natural Cameo aliases, and supports camera-free Draw fallback',()=>{
  const game=Game.create('VID1',false,()=>0,'none');
  game.join('Host',true,'host','th');
  // Tools-only MCP connection is NOT ready for visual modes
  game.setAiConnection({video:false,tools:true,provider:'mcp-realtime'});
  expect(game.state.aiReady).toBe(false);
  expect(game.state.aiToolsReady).toBe(true);
  expect(game.state.aiVideoReady).toBe(false);
  expect(game.start(T0,'draw')).toMatch(/Stage video|two connected players/);
  // Text-only Wordplay works with tools-only
  expect(Array.isArray(game.start(T0,'wordplay'))).toBe(true);
  game.end(T0+1000);
  // Connecting live stage video activates visual play; dropping video revokes readiness
  game.setAiConnection({video:true,tools:true,provider:'mcp-realtime'});
  expect(game.state.aiReady).toBe(true);
  expect(Array.isArray(game.start(T0+2000,'act'))).toBe(true);
  // Natural Cameo jar phrasings all count!
  for(const phrase of ['opening a stuck jar','opening a jar','opening the jar','open jar','unscrewing a jar']){
   expect(judge(phrase,ACTIONS[0]),phrase).toBe('correct');
  }
  // Penalty-free camera-free fallback converts human Cameo cleanly into Draw with full clock
  if(game.state.turn!.drawerId===AI_ID){game.skip(T0+2500);game.skip(T0+2500,'act');}
  expect(game.state.turn!.mode).toBe('act');
  expect(game.state.turn!.drawerId).toBe('host');
  expect(game.switchCameoToDraw('host',game.state.turn!.no,T0+5000)).toBe(true);
  expect(game.state.turn!.mode).toBe('draw');
  expect(game.state.turn!.startedAt).toBe(T0+5000);
  expect(game.state.turn!.endsAt).toBe(T0+5000+80_000);
  expect(groundYFor({shape:'ball',size:15,stretch:100,angle:0})).toBeGreaterThanOrEqual(80);
 });

 it('includes original non-trivia cards and illustrated non-color-only Detective mysteries',()=>{
  expect(ACTIONS.length).toBeGreaterThanOrEqual(20);
  expect(SCULPT.length).toBeGreaterThanOrEqual(15);
  expect(WORDPLAY.some(([clue])=>clue.startsWith('Unscramble:'))).toBe(true);
  expect(WORDPLAY.some(([clue])=>clue.startsWith('Fill in the blank:'))).toBe(true);
  const stories=new Set<string>();
  const answers=new Set<string>();
  for(let i=0;i<18;i++){
   let k=0;
   const card=generateDetectiveCard(()=>((i*7+k++*3)%18)/18);
   stories.add(card.scene.kind);
   answers.add(card.answers[0]);
  }
  expect(stories).toEqual(new Set(['cafe','desk','harbor']));
  expect([...answers].some(a=>['croissant','cupcake','pretzel','left','right','globe','lamp','mug','book','sailboat','tugboat','kayak'].includes(a))).toBe(true);
 });
});

describe('Cameo bounded pose choreography & camera rules',()=>{
 it('validates bounded pose frames including twist, headTilt, and hand grips, and interpolates smoothly',()=>{
  const parsed=parsePoseFrames([
   {ms:450,pose:{leftArm:26,rightArm:34,leftElbow:-128,rightElbow:-142,leftWrist:-18,rightWrist:22,leftHand:'grip',rightHand:'grip',twist:-12,expression:'effort'}},
   {ms:550,pose:{twist:16,crouch:24,headTilt:12,rightWrist:58,expression:'strain'}},
  ]);
  expect('frames' in parsed).toBe(true);
  if('frames' in parsed){
   expect(parsed.frames[1].pose.leftHand).toBe('grip'); // inherited from previous frame
   expect(parsed.frames[1].pose.leftArm).toBe(26);
   expect(parsed.frames[1].pose.expression).toBe('strain');
   const mid=samplePose(parsed.frames,225);
   expect(mid.twist).toBeCloseTo((-12+16)/2,0);
   expect(mid.crouch).toBeCloseTo(12,0);
   expect(mid.rightWrist).toBeCloseTo((22+58)/2,0);
  }
  expect('error' in parsePoseFrames([{ms:500,pose:{}}])).toBe(true); // < 2 frames
  expect('error' in parsePoseFrames([{ms:500,pose:{twist:99}},{ms:500,pose:{}}])).toBe(true); // out of bounds
  expect('error' in parsePoseFrames([{ms:500,pose:{rightWrist:120}},{ms:500,pose:{}}])).toBe(true); // wrist out of bounds
  expect('error' in parsePoseFrames([{ms:500,pose:{expression:'furious'}},{ms:500,pose:{}}])).toBe(true); // invalid expression
  expect('error' in parsePoseFrames([{ms:500,pose:{leftHand:'laser'}},{ms:500,pose:{}}])).toBe(true); // invalid hand
  expect('error' in parsePoseFrames(Array.from({length:8},()=>({ms:1500,pose:{}})))).toBe(true); // > 8500ms total
  expect(PREVIEW_SEQUENCES['stuck-jar'].frames.length).toBeGreaterThanOrEqual(7);
  expect(PREVIEW_SEQUENCES['stuck-jar'].frames.some(f=>f.pose.expression==='strain')).toBe(true);
  expect(PREVIEW_SEQUENCES['stuck-jar'].frames.some(f=>f.pose.expression==='surprised')).toBe(true);
 });

 it('gives human Cameo performers the same 45s prep grace as AI, rejects stale turns, and scopes camera opt-in',()=>{
  const game=partyGame();
  game.start(T0,'act');
  // Turn 1: Host acts on camera — clock paused during 45s camera prep!
  expect(game.state.turn!.drawerId).toBe('host');
  expect(game.state.turn!.startedAt).toBeUndefined();
  expect(game.state.turn!.graceUntil).toBe(T0+PREP_GRACE_MS);
  expect(game.view('host',T0+5000).waitingForPerformer).toBe(true);
  expect(game.setGesture(AI_ID,1,PREVIEW_SEQUENCES.wave.frames,T0+1000).ok).toBe(false);
  expect(game.setCameraActive('guest',1,true,T0+1000)).toBe(false);
  // Opting into camera starts the full 80s clock cleanly!
  expect(game.setCameraActive('host',1,true,T0+5000)).toBe(true);
  expect(game.state.turn!.startedAt).toBe(T0+5000);
  expect(game.state.turn!.endsAt).toBe(T0+5000+80_000);
  // Stale turn guess is rejected
  expect(game.guess(AI_ID,game.state.turn!.answers[0],T0+6000,99).result).toBe('closed');
  expect(game.guess(AI_ID,game.state.turn!.answers[0],T0+6000,1).result).toBe('correct');

  // Turn 2: Guest (remote human!) can also start without camera via startHumanCameo
  game.skip(T0+7000);game.skip(T0+7000,'act');
  expect(game.state.turn!.drawerId).toBe('guest');
  expect(game.state.turn!.startedAt).toBeUndefined();
  expect(game.startHumanCameo('host',2,T0+7100)).toBe(false);
  expect(game.startHumanCameo('guest',2,T0+7100)).toBe(true);
  expect(game.state.turn!.startedAt).toBe(T0+7100);
  expect(game.setCameraActive('guest',2,true,T0+7200)).toBe(true);
  expect(game.setCameraActive('host',2,true,T0+7200)).toBe(false);

  // Turn 3: AI performs via avatar
  game.skip(T0+4000);game.skip(T0+4000,'act');
  expect(game.state.turn!.drawerId).toBe(AI_ID);
  expect(game.setCameraActive('host',3,true,T0+4100)).toBe(false);
  expect(game.setGesture(AI_ID,3,PREVIEW_SEQUENCES['stuck-jar'].frames,T0+4100).ok).toBe(false); // must claim prompt first
  const claimed=game.startAiTurn(T0+4200,3);
  expect(claimed?.word).toBeTruthy();
  expect(game.setGesture(AI_ID,2,PREVIEW_SEQUENCES['stuck-jar'].frames,T0+4300).ok).toBe(false); // stale turn
  expect(game.setGesture(AI_ID,3,PREVIEW_SEQUENCES['stuck-jar'].frames,T0+4300).ok).toBe(true);
  expect(game.setGesture(AI_ID,3,PREVIEW_SEQUENCES['stuck-jar'].frames,T0+4301).ok).toBe(false); // rate limit
  expect(game.state.turn!.gesture?.frames.length).toBe(PREVIEW_SEQUENCES['stuck-jar'].frames.length);
  // Secret stays hidden from humans
  expect(JSON.stringify(game.view('host',T0+4500)).toLowerCase()).not.toContain(claimed!.word.toLowerCase());
  expect(JSON.stringify(game.view('guest',T0+4500)).toLowerCase()).not.toContain(claimed!.word.toLowerCase());
 });
});

describe('Sculpt bounded clay workbench',()=>{
 it('enforces identical clay limits, stretch, and turn rules for humans and AI',()=>{
  const ok=parseClayPieces([
   {shape:'ball',color:0,x:50,y:60,z:0,size:15,stretch:130,angle:15},
   {shape:'brick',color:1,x:30,y:40,z:-10,size:10,stretch:80,angle:-45}, // brick aliases to block
   {shape:'roll',color:2,x:70,y:40,z:10,size:8,stretch:180,angle:90},
  ]);
  expect('pieces' in ok).toBe(true);
  if('pieces' in ok)expect(ok.pieces[1].shape).toBe('block');
  expect('error' in parseClayPieces(Array.from({length:CLAY_LIMIT+1},()=>({shape:'ball',color:0,x:50,y:50,size:10})))).toBe(true);
  expect('error' in parseClayPieces([{shape:'ball',color:9,x:50,y:50,size:10}])).toBe(true);
  expect('error' in parseClayPieces([{shape:'ball',color:0,x:50,y:50,size:10,stretch:300}])).toBe(true);

  const game=partyGame();
  game.start(T0,'sculpt');
  const pieces='pieces' in ok?ok.pieces:[];
  expect(game.setClay(AI_ID,1,pieces,T0+500).ok).toBe(false);
  expect(game.setClay('host',1,pieces,T0+500).ok).toBe(true);
  expect(game.setClay('host',1,pieces,T0+520).ok).toBe(false); // 120ms rate limit
  expect(game.setClay('host',1,pieces,T0+700).ok).toBe(true);
 });
});

describe('Detective & Wordplay sealed answers + simultaneous equal scoring',()=>{
 it('enforces Detective watch window, hides sealed answers, and scores all seats equally with no speed bonus',()=>{
  const game=partyGame();
  game.start(T0,'detective');
  const turn=game.state.turn!;
  expect(turn.watchUntil).toBe(T0+DETECTIVE_WATCH_MS);
  // Clue is hidden during watch window, locking is rejected, guessing is closed
  expect(game.view('host',T0+1000).stage?.clue).toBeUndefined();
  expect(game.lockAnswer('host',1,turn.answers[0],T0+4000).ok).toBe(false);
  expect(game.guess(AI_ID,turn.answers[0],T0+9000,1).result).toBe('closed');

  // After watchUntil, question opens
  const openAt=T0+DETECTIVE_WATCH_MS+200;
  expect(game.view('host',openAt).stage?.clue).toBeTruthy();

  // AI locks early, Guest locks wrong, Host locks 30 seconds later -> NO speed bonus!
  expect(game.lockAnswer(AI_ID,1,turn.answers[0],openAt+500).ok).toBe(true);
  // Retry / second lock is rejected
  expect(game.lockAnswer(AI_ID,1,'blue',openAt+600).ok).toBe(false);
  // Before reveal: NO scores awarded yet, NO sealed answer text exposed to anyone!
  expect(game.player(AI_ID)!.score).toBe(0);
  const hostViewMid=game.view('host',openAt+1000);
  expect(hostViewMid.stage?.locked).toEqual([AI_ID]);
  expect(JSON.stringify(hostViewMid)).not.toContain(`"text":"${turn.answers[0]}"`);

  expect(game.lockAnswer('guest',1,'definitely-wrong',openAt+5000).ok).toBe(true);
  const finalLock=game.lockAnswer('host',1,turn.answers[0],openAt+30_000);
  expect(finalLock.ok).toBe(true);
  expect(game.state.phase).toBe('reveal');
  // Equal 300 pts for both AI (fast) and Host (30s later), 0 for Guest
  expect(game.player(AI_ID)!.score).toBe(300);
  expect(game.player('host')!.score).toBe(300);
  expect(game.player('guest')!.score).toBe(0);
  expect(game.state.reveal?.sealed?.length).toBe(3);
 });

 it('scores Wordplay identically with exact matching and no early correctness feedback',()=>{
  const game=partyGame();
  game.start(T0,'wordplay');
  const answer=game.state.turn!.answers[0];
  expect(game.lockAnswer('host',1,answer.slice(0,-1),T0+1000).ok).toBe(true); // near-miss = wrong
  expect(game.lockAnswer('guest',1,answer,T0+2000).ok).toBe(true);
  expect(game.lockAnswer(AI_ID,1,answer,T0+25_000).ok).toBe(true);
  expect(game.state.phase).toBe('reveal');
  expect(game.player('host')!.score).toBe(0);
  expect(game.player('guest')!.score).toBe(300);
  expect(game.player(AI_ID)!.score).toBe(300);
 });
});

describe('live-editable timer & explicit GPT Live 1.2 guard',()=>{
 it('updates deadline live mid-turn and reveals cleanly without double-scoring if shortened past elapsed time',()=>{
  const game=partyGame();
  game.start(T0,'draw');
  expect(game.state.turn!.endsAt).toBe(T0+80_000);
  const extended=game.setSeconds(120,T0+10_000);
  expect(extended.seconds).toBe(120);
  expect(game.state.turn!.endsAt).toBe(T0+120_000);
  expect(game.state.phase).toBe('drawing');

  // Shortening to 15s at T0+20s ends turn immediately
  const shortened=game.setSeconds(15,T0+20_000);
  expect(shortened.events.some(e=>e.type==='reveal')).toBe(true);
  expect(game.state.phase).toBe('reveal');
 });

 it('targets gpt-live-1.2 explicitly without silent model fallback',async()=>{
  expect(LIVE_MODEL).toBe('gpt-live-1.2');
  expect(DELEGATION_MODEL).toBe('gpt-6.3-astra');
  await expect(negotiateGptLiveOffer({},'v=0\r\nm=audio 9\r\nm=video 9\r\na=rtpmap:96 H264/90000\r\n')).rejects.toThrow(NOT_CONFIGURED);
  await expect(negotiateGptLiveOffer({OPENAI_API_KEY:'test-key'},'v=0\r\nm=video 9\r\na=rtpmap:96 VP8/90000\r\n')).rejects.toThrow(/H\.264/);
  expect(BASE_POSE.leftHand).toBe('open');
 });
});
