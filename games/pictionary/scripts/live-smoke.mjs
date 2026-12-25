#!/usr/bin/env node
/**
 * Opt-in real GPT Live 1.2 smoke test (NO mocks for OpenAI Live).
 *
 * Exercises a real local Wrangler Worker + real Chromium + real OpenAI `gpt-live-1.2`
 * WebRTC session (with `gpt-6.3-astra` tool delegation):
 *   1. Real `gpt-live-1.2` WebRTC handshake & `session.started`
 *   2. Real AI Cameo turn: model claims private prompt (`get_my_prompt`) and publishes
 *      a bounded multi-pose sequence (`perform_pose_sequence`)
 *   3. Real Detective turn: 8s visual scene -> BEFORE/AFTER review -> model inspects
 *      stage video and locks an answer (`lock_answer`), checking real vision accuracy
 *   4. Real Draw turn (human draws a simple sun/circle on canvas -> checks whether
 *      real GPT Live 1.2 submits a guess from stage video)
 *
 * Usage (never echoes or logs the API key):
 *   LIVE_SMOKE=1 OPENAI_API_KEY=... node scripts/live-smoke.mjs
 *   # or using a mode-600 key file:
 *   LIVE_SMOKE=1 OPENAI_KEY_FILE=/path/to/openai-key node scripts/live-smoke.mjs
 */
import {spawn} from 'node:child_process';
import {readFileSync,statSync} from 'node:fs';
import {chromium} from '@playwright/test';

if(process.env.LIVE_SMOKE!=='1'){
 console.error('Refusing to run billable OpenAI Live smoke test without LIVE_SMOKE=1.');
 process.exit(2);
}

function loadApiKey(){
 if(process.env.DOODLE_OPENAI_API_KEY?.trim())return process.env.DOODLE_OPENAI_API_KEY.trim();
 if(process.env.OPENAI_API_KEY?.trim())return process.env.OPENAI_API_KEY.trim();
 const keyFile=process.env.OPENAI_KEY_FILE?.trim();
 if(keyFile){
  const st=statSync(keyFile);
  if(!st.isFile()||st.size>4096)throw new Error('Invalid key file.');
  return readFileSync(keyFile,'utf8').trim();
 }
 return '';
}

const apiKey=loadApiKey();
if(!apiKey){
 console.error('No OpenAI API key supplied. Set OPENAI_API_KEY, DOODLE_OPENAI_API_KEY, or OPENAI_KEY_FILE.');
 process.exit(2);
}

const PORT=18941;
const ORIGIN=`http://localhost:${PORT}`;

const wrangler=spawn(
 'npx',
 [
  'wrangler','dev',
  '--port',String(PORT),
  '--inspector-port','19341',
  '--persist-to','.wrangler/live-smoke',
  '--show-interactive-dev-session=false',
  '--var',`DOODLE_OPENAI_API_KEY:${apiKey}`,
 ],
 {
  stdio:['ignore','pipe','pipe'],
  env:{...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_HIDE_BANNER:'true'},
 },
);

async function waitHealth(ms=30_000){
 const deadline=Date.now()+ms;
 while(Date.now()<deadline){
  try{
   const res=await fetch(`${ORIGIN}/health`);
   if(res.ok)return;
  }catch{/* starting */}
  await new Promise(r=>setTimeout(r,250));
 }
 throw new Error('Timed out waiting for local wrangler dev server.');
}

async function waitCondition(fn,timeoutMs,label){
 const deadline=Date.now()+timeoutMs;
 while(Date.now()<deadline){
  const val=await fn();
  if(val)return val;
  await new Promise(r=>setTimeout(r,300));
 }
 throw new Error(`Timed out waiting for: ${label}`);
}

const summary={
 provider:'openai-gpt-live-1.2',
 model:'gpt-live-1.2',
 webrtcConnected:false,
 cameo:{promptClaimed:false,poseCount:0,performed:false},
 detective:{question:'',locked:false,modelAnswer:'',correctAnswer:'',accurate:false},
 humanDraw:{word:'',guesses:[],matched:false},
 notes:[],
};

let browser;
try{
 await waitHealth();
 const status=await fetch(`${ORIGIN}/api/live/status`).then(r=>r.json());
 if(!status.realAvailable)throw new Error('Worker did not report realAvailable=true for GPT Live 1.2.');
 console.log(`[smoke] Worker ready: model=${status.model}, delegation=${status.delegationModel}`);

 browser=await chromium.launch({
  channel:'chromium',
  headless:true,
  args:[
   '--use-fake-device-for-media-stream',
   '--use-fake-ui-for-media-stream',
   '--autoplay-policy=no-user-gesture-required',
   '--disable-features=WebRtcHideLocalIpsWithMdns',
  ],
 });
 const context=await browser.newContext({viewport:{width:1280,height:860}});
 const host=await context.newPage();
 const guestContext=await browser.newContext({viewport:{width:1280,height:860}});
 const guest=await guestContext.newPage();

 const toolEvents=[];
 host.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(`[browser ${m.type()}]`,m.text());});
 host.on('pageerror',e=>console.log('[browser pageerror]',e.message));
 host.on('response',async r=>{
  if(r.url().includes('/live/offer')){
   const body=await r.text().catch(()=>'');
   console.log(`[smoke] /live/offer HTTP ${r.status()}:`,r.ok()?'ok':body.slice(0,360));
  }
 });
 host.on('websocket',ws=>ws.on('framereceived',({payload})=>{
  const text=String(payload);
  if(text.startsWith('{"t":"cmd"'))toolEvents.push(JSON.parse(text));
 }));

 await host.goto(ORIGIN);
 await host.fill('#home-name','Host');
 await host.click('#home-create');
 await host.waitForSelector('#lobby:not([hidden])');
 const code=await host.locator('#lobby-code').textContent();

 await guest.goto(`${ORIGIN}/room/${code}`);
 await guest.fill('#home-name','Friend');
 await guest.click('#home-join');
 await guest.waitForSelector('#lobby:not([hidden])');

 // Wait for /api/live/status to enable #join-gpt-live, then connect real GPT Live 1.2!
 await waitCondition(async()=>!(await host.locator('#join-gpt-live').isDisabled()),10_000,'#join-gpt-live enabled');
 await host.click('#join-gpt-live');
 try{
  await waitCondition(
   ()=>host.locator('#hud-video').textContent().then(t=>t?.includes('GPT Live 1.2')),
   30_000,
   'GPT Live 1.2 WebRTC connection',
  );
 }catch(err){
  const note=await host.locator('#live-provider-note').textContent().catch(()=>'');
  const notice=await host.locator('#notice').textContent().catch(()=>'');
  console.log(`[smoke] diagnostic: live-provider-note="${note}" notice="${notice}"`);
  throw err;
 }
 summary.webrtcConnected=true;
 console.log('[smoke] Connected to REAL OpenAI gpt-live-1.2 over WebRTC.');

 // 1. Real AI Cameo turn (skip host & guest turns to land directly on AI Cameo)
 await host.selectOption('#set-deck','act');
 await host.selectOption('#set-rounds','5');
 await host.click('#start');
 await host.waitForSelector('#stage:visible');
 for(let step=0;step<4;step++){
  const drawer=await host.locator('body').getAttribute('data-drawer');
  if(drawer==='ai')break;
  await host.selectOption('#next-mode','act');
  await host.click('#skip'); // reveal
  await host.waitForSelector('#banner:not([hidden])');
  await host.click('#skip'); // next
  await host.waitForSelector('#banner[hidden]',{state:'attached'});
 }
 console.log('[smoke] Waiting for real GPT Live 1.2 to claim Cameo prompt & perform poses…');
 try{
  const mimeCmd=await waitCondition(
   ()=>toolEvents.find(e=>e.name==='perform_pose_sequence'),
   38_000,
   'real GPT Live 1.2 perform_pose_sequence',
  );
  summary.cameo.promptClaimed=toolEvents.some(e=>e.name==='get_my_prompt');
  summary.cameo.performed=true;
  const m=String(mimeCmd.detail).match(/(\d+)/);
  summary.cameo.poseCount=m?Number(m[1]):0;
  console.log(`[smoke] Cameo SUCCESS: GPT Live 1.2 published ${summary.cameo.poseCount} poses!`);
 }catch(err){
  summary.notes.push(`Cameo: ${err.message}`);
  console.log(`[smoke] Cameo note: ${err.message}`);
 }

 // 2. Real Detective turn (8s scene -> BEFORE/AFTER -> real GPT Live 1.2 lock_answer)
 await host.selectOption('#next-mode','detective');
 await host.click('#skip'); // reveal cameo
 await host.waitForSelector('#banner:not([hidden])');
 await host.click('#skip'); // start detective
 console.log('[smoke] Detective scene playing (8s), then waiting for real GPT Live 1.2 lock_answer…');
 await host.locator('#lock-submit').waitFor({state:'visible'});
 await waitCondition(async()=>!(await host.locator('#lock-submit').isDisabled()),14_000,'Detective question open');
 summary.detective.question=(await host.locator('#mask').textContent())||'';
 try{
  await waitCondition(
   ()=>toolEvents.some(e=>e.name==='lock_answer'),
   32_000,
   'real GPT Live 1.2 lock_answer in Detective',
  );
  summary.detective.locked=true;
  // Humans lock dummy answers to trigger simultaneous reveal
  await host.fill('#lock-text','white');await host.click('#lock-submit');
  await guest.fill('#lock-text','white');await guest.click('#lock-submit');
  await host.waitForSelector('#banner:not([hidden])');
  summary.detective.correctAnswer=(await host.locator('#banner .word').textContent())||'';
  const revealText=(await host.locator('#banner .sealed-reveal').textContent())||'';
  const aiMatch=revealText.match(/GPT Live 1\.2:\s*“([^”]+)”\s*(✓|✗)/);
  if(aiMatch){
   summary.detective.modelAnswer=aiMatch[1];
   summary.detective.accurate=aiMatch[2]==='✓';
  }
  console.log(`[smoke] Detective: Q="${summary.detective.question}" | model="${summary.detective.modelAnswer}" | answer="${summary.detective.correctAnswer}" | accurate=${summary.detective.accurate}`);
 }catch(err){
  summary.notes.push(`Detective: ${err.message}`);
  console.log(`[smoke] Detective note: ${err.message}`);
 }

 // 3. Real Draw turn (Host draws a bold circle/sun -> observe whether real GPT Live 1.2 submits a guess)
 await host.selectOption('#next-mode','draw');
 if(await host.locator('#banner').isHidden()){
  await host.click('#skip');
  await host.waitForSelector('#banner:not([hidden])');
 }
 await host.click('#skip');
 await host.waitForSelector('#board.mine .tl-canvas');
 summary.humanDraw.word=(await host.locator('#mask.known').getAttribute('aria-label'))||'';
 const box=await host.locator('#board').boundingBox();
 if(box){
  await host.mouse.move(box.x+box.width*0.35,box.y+box.height*0.3);
  await host.mouse.down();
  for(const [x,y] of [[0.65,0.3],[0.65,0.7],[0.35,0.7],[0.35,0.3]]){
   await host.mouse.move(box.x+box.width*x,box.y+box.height*y,{steps:10});
  }
  await host.mouse.up();
 }
 console.log(`[smoke] Human drew on Draw turn (word="${summary.humanDraw.word}"); waiting up to 24s for real GPT Live 1.2 guess…`);
 try{
  await waitCondition(()=>toolEvents.some(e=>e.name==='submit_guess'),24_000,'real GPT Live 1.2 submit_guess');
  summary.humanDraw.guesses=toolEvents.filter(e=>e.name==='submit_guess').map(e=>e.detail);
  summary.humanDraw.matched=summary.humanDraw.guesses.some(g=>g.includes('✓'));
  console.log(`[smoke] Draw guesses from real GPT Live 1.2: ${summary.humanDraw.guesses.join(', ')}`);
 }catch(err){
  summary.notes.push(`Human Draw guess: ${err.message}`);
  console.log(`[smoke] Human Draw note: ${err.message}`);
 }

 // Clean teardown
 await host.click('#end-live-call').catch(()=>{});
 console.log('\n=== REAL GPT LIVE 1.2 SMOKE SUMMARY ===');
 console.log(JSON.stringify(summary,null,2));
}finally{
 await browser?.close().catch(()=>{});
 wrangler.kill('SIGTERM');
}
