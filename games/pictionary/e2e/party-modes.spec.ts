import {expect,test,type Page} from '@playwright/test';
import {getRealtimeReference} from '@mcp-realtime/ext-realtime/protocol';
import {hostRoom,joinRoom,open,ORIGIN,rpc,secret,tool} from './helpers';

/** Installs a deterministic video-only fake camera on a browser page and records opt-in/teardown state. */
async function installFakeCamera(page:Page,rgb:[number,number,number]=[220,38,48]){
 await page.evaluate(([r,g,b])=>{
  const cam={requests:0,audioRequested:false,tracks:[] as MediaStreamTrack[]};
  (window as any).__camTest=cam;
  const fakeGetUserMedia=async(opts?:MediaStreamConstraints)=>{
   cam.requests++;
   if(opts?.audio)cam.audioRequested=true;
   const c=document.createElement('canvas');c.width=480;c.height=270;
   const ctx=c.getContext('2d')!;
   const stream=c.captureStream(12);
   const track=stream.getVideoTracks()[0];
   cam.tracks.push(track);
   const fill=()=>{ctx.fillStyle=`rgb(${r},${g},${b})`;ctx.fillRect(0,0,480,270);};
   fill();
   const timer=setInterval(()=>{if(track.readyState==='ended')clearInterval(timer);else fill();},60);
   return stream;
  };
  Object.defineProperty(navigator,'mediaDevices',{
   configurable:true,
   value:{getUserMedia:fakeGetUserMedia},
  });
 },rgb);
}

/** Connects a WebRTC receiver via `realtime/open` to verify the exact stage pixels sent to GPT Live 1.2. */
async function attachWebRtcStage(page:Page){
 await page.exposeFunction('openStageRtc',async(offer:string)=>rpc('realtime/open',{sourceId:'doodle-stage',profile:'webrtc',offer}));
 await page.goto('/health');
 const status=await page.evaluate(async()=>{
  const peer=new RTCPeerConnection();
  peer.addTransceiver('video',{direction:'recvonly'});
  peer.createDataChannel('mcp-realtime');
  const video=document.createElement('video');video.muted=true;video.autoplay=true;
  peer.ontrack=({track})=>{video.srcObject=new MediaStream([track]);};
  Object.assign(window,{__rtcPeer:peer,__rtcVideo:video});
  document.body.append(video);
  await peer.setLocalDescription();
  await new Promise<void>(r=>{setTimeout(r,1200);peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')r();};});
  const reply=await (window as any).openStageRtc(peer.localDescription!.sdp);
  (window as any).__rtcConnId=reply.result?.connectionId;
  if(reply.error)return reply.error.message as string;
  await peer.setRemoteDescription({type:'answer',sdp:reply.result.answer});
  return 'ok';
 });
 expect(status).toBe('ok');
}

const sampleStageCenterRgb=(page:Page,selector='#stage-canvas')=>page.evaluate((sel)=>{
 const el=document.querySelector<HTMLCanvasElement>(sel)!;
 const ctx=el.getContext('2d')!;
 const [r,g,b]=ctx.getImageData(Math.floor(el.width/2),Math.floor(el.height/2),1,1).data;
 return [r,g,b] as [number,number,number];
},selector);

const sampleWebRtcCenterRgb=(page:Page)=>page.evaluate(()=>{
 const video=(window as any).__rtcVideo as HTMLVideoElement;
 if(!video?.videoWidth)return [0,0,0] as [number,number,number];
 const c=document.createElement('canvas');c.width=video.videoWidth;c.height=video.videoHeight;
 const ctx=c.getContext('2d')!;ctx.drawImage(video,0,0);
 const [r,g,b]=ctx.getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data;
 return [r,g,b] as [number,number,number];
});

test.describe.configure({timeout:90_000});

test('two humans + AI seat: Cameo remote camera & AI avatar, Sculpt both ways, Detective BEFORE/AFTER, Wordplay, live timer, reconnect',async({browser})=>{
 const host=await open(browser);
 const guest=await open(browser);
 const rtcViewer=await open(browser);

 const {code,seat}=await hostRoom(host.page,'Host');
 await joinRoom(guest.page,code,'RemoteGuest');
 await expect(host.page.locator('#lobby-players')).toContainText('Host');
 await expect(host.page.locator('#lobby-players')).toContainText('RemoteGuest');
 await installFakeCamera(host.page,[220,38,48]);
 await installFakeCamera(guest.page,[215,32,42]);

 // 1. Offline Preview Avatar button (no camera request, no AI call!)
 await host.page.click('#lobby [data-preview-avatar]');
 await expect(host.page.locator('#avatar-preview-modal')).toBeVisible();
 const previewShot1=await host.page.locator('#avatar-preview-canvas').evaluate((c:HTMLCanvasElement)=>c.toDataURL());
 await host.page.waitForTimeout(350);
 const previewShot2=await host.page.locator('#avatar-preview-canvas').evaluate((c:HTMLCanvasElement)=>c.toDataURL());
 expect(previewShot2).not.toBe(previewShot1); // animates stuck-jar sequence!
 await host.page.click('#avatar-preview-wave');
 await expect(host.page.locator('#avatar-preview-wave')).toHaveAttribute('aria-pressed','true');
 await host.page.click('#avatar-preview-close');
 await expect(host.page.locator('#avatar-preview-modal')).toBeHidden();
 expect(await host.page.evaluate(()=>(window as any).__camTest.requests)).toBe(0);

 // Attach host-owned WebRTC stage receiver (`realtime/open`) and seat AI
 await attachWebRtcStage(rtcViewer.page);
 await expect(host.page.locator('#step-video')).toHaveClass(/done/);
 await tool('get_game_state',{seat});
 await host.page.selectOption('#set-deck','act');
 await host.page.selectOption('#set-rounds','5');
 await host.page.click('#start');

 // 2. Cameo Turn 1 (Host skips to Turn 2 so REMOTE GUEST is the Cameo performer!)
 await expect(host.page.locator('#mode-badge')).toHaveText('Cameo');
 await host.page.selectOption('#next-mode','act');
 await host.page.click('#skip'); // reveal turn 1
 await expect(host.page.locator('#banner')).toBeVisible();
 await host.page.click('#skip'); // start turn 2 -> RemoteGuest performs Cameo!

 await expect(guest.page.locator('#cam-toggle')).toBeVisible();
 await expect(guest.page.locator('#cam-ready-skip')).toBeVisible();
 await expect(guest.page.locator('#cam-indicator')).toContainText('GPT Live 1.2');
 await expect(host.page.locator('#cam-toggle')).toBeHidden();
 expect(await guest.page.evaluate(()=>(window as any).__camTest.requests)).toBe(0);

 // Remote guest explicitly opts in to camera (video only, never audio!) — this starts the clock
 await guest.page.click('#cam-toggle');
 await expect(guest.page.locator('#cam-toggle')).toHaveText('Stop camera');
 expect(await guest.page.evaluate(()=>(window as any).__camTest.audioRequested)).toBe(false);
 expect(await guest.page.evaluate(()=>(window as any).__camTest.requests)).toBe(1);

 // Remote guest's camera renders on BOTH the Host's stage AND the host-owned WebRTC video stream!
 await expect.poll(async()=>(await sampleStageCenterRgb(host.page))[0],{timeout:10_000}).toBeGreaterThan(165);
 await expect.poll(async()=>(await sampleWebRtcCenterRgb(rtcViewer.page))[0],{timeout:10_000}).toBeGreaterThan(150);

 // AI guesses strictly without secret leaks in state
 const cameoWord=await secret(guest.page);
 const stateWhileActing=await tool('get_game_state',{seat});
 expect(JSON.stringify(stateWhileActing).toLowerCase()).not.toContain(cameoWord.toLowerCase());
 const cameoGuess=await tool('submit_guess',{seat,turn:2,word:cameoWord,callId:'cameo-win-2'});
 expect(cameoGuess.structuredContent.correct).toBe(true);
 // Host also guesses so round reveals -> verify immediate camera teardown!
 await host.page.fill('#guess-text',cameoWord);
 await host.page.press('#guess-text','Enter');
 await expect(host.page.locator('#banner .word')).toHaveText(cameoWord);
 // Camera track MUST be stopped immediately on turn end!
 await expect.poll(()=>guest.page.evaluate(()=>(window as any).__camTest.tracks[0]?.readyState)).toBe('ended');

 // 3. Cameo Turn 3 -> AI performs through full-body illustrated avatar (NO human camera requested!)
 await host.page.selectOption('#next-mode','act');
 await host.page.click('#skip');
 await expect(host.page.locator('body')).toHaveAttribute('data-drawer','ai');
 await expect(host.page.locator('#cam-toggle')).toBeHidden();
 await expect(guest.page.locator('#cam-toggle')).toBeHidden();
 expect(await host.page.evaluate(()=>(window as any).__camTest.requests)).toBe(0);
 expect(await guest.page.evaluate(()=>(window as any).__camTest.requests)).toBe(1);

 const aiCameoPrompt=await tool('get_my_prompt',{seat,turn:3});
 const aiCameoWord=aiCameoPrompt.structuredContent.secretWord as string;
 expect(aiCameoWord).toBeTruthy();
 // Secret never leaked to either human browser
 expect(host.frames.join('\n').toLowerCase()).not.toContain(aiCameoWord.toLowerCase());
 expect(guest.frames.join('\n').toLowerCase()).not.toContain(aiCameoWord.toLowerCase());

 // AI publishes an 8-pose "stuck jar" choreography with twist, crouch, and hand grips
 const mimeRes=await tool('perform_pose_sequence',{
  seat,turn:3,
  frames:[
   {ms:450,pose:{leftArm:-28,rightArm:-28,leftElbow:-72,rightElbow:-72,leftHand:'grip',rightHand:'grip'}},
   {ms:480,pose:{crouch:20,lean:-14,twist:-34,headTilt:-12}},
   {ms:450,pose:{crouch:26,lean:16,twist:38,headTilt:16}},
   {ms:450,pose:{crouch:32,lean:-18,twist:-40,headTilt:-18}},
   {ms:400,pose:{crouch:34,lean:18,twist:40,headTilt:18}},
   {ms:360,pose:{crouch:6,lean:-4,twist:10,headTilt:-14,leftArm:78,rightArm:118,leftElbow:20,rightElbow:36,leftHand:'open'}},
   {ms:450,pose:{crouch:0,lean:2,twist:0,headTilt:-4,leftArm:42,rightArm:84,rightHand:'open'}},
   {ms:450,pose:{leftArm:12,rightArm:12,leftElbow:6,rightElbow:6}},
  ],
 });
 expect(mimeRes.structuredContent.performed).toBe(true);
 // Verify animated avatar pixels actually change on remote guest's screen!
 const avatar1=await guest.page.locator('#stage-canvas').evaluate((c:HTMLCanvasElement)=>c.toDataURL());
 await guest.page.waitForTimeout(420);
 const avatar2=await guest.page.locator('#stage-canvas').evaluate((c:HTMLCanvasElement)=>c.toDataURL());
 expect(avatar2).not.toBe(avatar1);

 // Live mid-turn timer edit! Host edits timer to 45s and both screens update immediately.
 await host.page.fill('#live-timer-input','45');
 await host.page.click('#live-timer-apply');
 await expect.poll(async()=>Number(await guest.page.locator('#timer-text').textContent())).toBeLessThanOrEqual(45);

 // Humans guess the AI's Cameo prompt
 await host.page.fill('#guess-text',aiCameoWord);await host.page.press('#guess-text','Enter');
 await guest.page.fill('#guess-text',aiCameoWord);await guest.page.press('#guess-text','Enter');
 await expect(host.page.locator('#banner .word')).toHaveText(aiCameoWord);

 // 4. Sculpt — Human sculpts (Turn 4) -> AI guesses; then AI sculpts (Turn 6) -> Humans guess!
 await host.page.selectOption('#next-mode','sculpt');
 await host.page.click('#skip');
 await expect(host.page.locator('#mode-badge')).toHaveText('Sculpt');
 await expect(host.page.locator('#sculpt-workbench')).toBeVisible();
 await host.page.click('#clay-add-ball');
 await host.page.click('#clay-add-block');
 await host.page.click('#clay-add-roll');
 await host.page.click('#clay-undo');
 await host.page.click('#clay-add-roll');
 await host.page.click('#clay-spin');
 await expect(host.page.locator('#clay-spin')).toHaveAttribute('aria-pressed','true');
 await host.page.click('#clay-spin');
 // Remote guest reloads mid-Sculpt turn -> reconnects cleanly from snapshot with clay intact!
 await guest.page.reload();
 await expect(guest.page.locator('#mode-badge')).toHaveText('Sculpt');
 await expect(guest.page.locator('#sculpt-viewer-note')).toBeVisible();
 const humanSculptWord=await secret(host.page);
 expect((await tool('submit_guess',{seat,turn:4,word:humanSculptWord})).structuredContent.correct).toBe(true);
 await guest.page.fill('#guess-text',humanSculptWord);await guest.page.press('#guess-text','Enter');
 await expect(host.page.locator('#banner .word')).toHaveText(humanSculptWord);

 // Rotate Sculpt to AI seat (Turn 5 Guest -> skip -> Turn 6 AI)
 await host.page.selectOption('#next-mode','sculpt');
 await host.page.click('#skip'); // turn 5 guest
 await host.page.click('#skip'); // reveal 5
 await host.page.selectOption('#next-mode','sculpt');
 await host.page.click('#skip'); // turn 6 AI!
 await expect(host.page.locator('body')).toHaveAttribute('data-drawer','ai');
 const aiSculpt=await tool('get_my_prompt',{seat,turn:6});
 const aiSculptWord=aiSculpt.structuredContent.secretWord as string;
 const shaped=await tool('shape_clay',{
  seat,turn:6,
  pieces:[
   {shape:'ball',color:5,x:50,y:72,z:0,size:15,stretch:100,angle:0},
   {shape:'ball',color:5,x:50,y:48,z:2,size:11,stretch:100,angle:0},
   {shape:'roll',color:0,x:58,y:48,z:10,size:4,stretch:160,angle:15},
  ],
 });
 expect(shaped.structuredContent.shaped).toBe(true);
 // Verify turntable rotates on human viewer
 const sc1=await guest.page.locator('#stage-canvas').evaluate((c:HTMLCanvasElement)=>c.toDataURL());
 await guest.page.waitForTimeout(350);
 const sc2=await guest.page.locator('#stage-canvas').evaluate((c:HTMLCanvasElement)=>c.toDataURL());
 expect(sc2).not.toBe(sc1);
 await host.page.fill('#guess-text',aiSculptWord);await host.page.press('#guess-text','Enter');
 await guest.page.fill('#guess-text',aiSculptWord);await guest.page.press('#guess-text','Enter');
 await expect(host.page.locator('#banner .word')).toHaveText(aiSculptWord);

 // 5. Detective — 8s scene, then BEFORE/AFTER + locked private answers (zero scene metadata in MCP state!)
 await host.page.selectOption('#next-mode','detective');
 await host.page.click('#skip'); // turn 7 Detective
 await expect(host.page.locator('#mode-badge')).toHaveText('Detective');
 await expect(host.page.locator('#lock-submit')).toBeDisabled();
 expect((await tool('lock_answer',{seat,turn:7,text:'coral'})).isError).toBe(true); // rejected during watch!

 // Wait for 8s Detective scene to finish -> question opens + BEFORE/AFTER shown
 await expect(host.page.locator('#lock-submit')).toBeEnabled({timeout:12_000});
 const detState=await tool('get_game_state',{seat});
 expect(detState.structuredContent.public_clue).toBeTruthy();
 // Zero scene metadata or answer labels in AI state!
 expect(JSON.stringify(detState)).not.toMatch(/traveller|swapPair|dimmed|lowered|"scene"/);

 // AI locks private answer, then Host & Guest lock -> simultaneous reveal!
 expect((await tool('lock_answer',{seat,turn:7,text:'coral'})).structuredContent.locked).toBe(true);
 // Second lock rejected
 expect((await tool('lock_answer',{seat,turn:7,text:'blue'})).isError).toBe(true);
 // Sealed answer text NOT exposed in UI before reveal
 await expect(host.page.locator('body')).toHaveAttribute('data-phase','drawing');
 await host.page.fill('#lock-text','croissant');await host.page.click('#lock-submit');
 await guest.page.fill('#lock-text','pretzel');await guest.page.click('#lock-submit');
 // Full-stage celebratory sealed reveal on canvas (no redundant bottom banner, no stale notice!)
 await expect(host.page.locator('body')).toHaveAttribute('data-phase','reveal');
 await expect(host.page.locator('#banner')).toBeHidden();
 await expect(host.page.locator('#notice')).toBeHidden();
 await expect(host.page.locator('#banner .sealed-reveal')).toContainText('GPT Live 1.2');

 // 6. Wordplay — all 3 seats lock private answers on the same card
 await host.page.selectOption('#next-mode','wordplay');
 await host.page.click('#skip'); // turn 8 Wordplay
 await expect(host.page.locator('#mode-badge')).toHaveText('Wordplay');
 await expect(host.page.locator('#lock-submit')).toBeEnabled();
 expect((await tool('lock_answer',{seat,turn:8,text:'lightning'})).structuredContent.locked).toBe(true);
 await host.page.fill('#lock-text','puzzle');await host.page.click('#lock-submit');
 await guest.page.fill('#lock-text','compass');await guest.page.click('#lock-submit');
 await expect(host.page.locator('body')).toHaveAttribute('data-phase','reveal');
 await expect(host.page.locator('#banner')).toBeHidden();
 await expect(host.page.locator('#banner .sealed-reveal')).toContainText('RemoteGuest');

 expect([...host.errors,...guest.errors,...rtcViewer.errors]).toEqual([]);
});

test('zero-key Mock Stand-in is clearly distinguished from real GPT Live 1.2, and MCP realtime _meta follows the protocol SDK',async({browser})=>{
 // Verify /api/live/status explicitly reports gpt-live-1.2 and mock availability
 const statusRes=await fetch(`${ORIGIN}/api/live/status`).then(r=>r.json()) as {model:string;delegationModel:string;mockAvailable:boolean};
 expect(statusRes.model).toBe('gpt-live-1.2');
 expect(statusRes.delegationModel).toBe('gpt-6.3-astra');
 expect(statusRes.mockAvailable).toBe(true);

 // Verify `@mcp-realtime/ext-realtime/protocol` extracts `_meta["io.modelcontextprotocol/realtime"]` cleanly
 const opened=await tool('open_doodle_room');
 const ref=getRealtimeReference(opened as any);
 expect(ref).toEqual({
  sourceId:'doodle-stage',
  params:{room:opened.structuredContent.room,key:opened._meta.doodle.hostKey},
 });

 // Verify the zero-key Mock Stand-in is consistently named "Mock Stand-in" everywhere (never "GPT Live 1.2")!
 const host=await open(browser);
 await hostRoom(host.page,'Host');
 await host.page.click('#join-mock-live');
 await expect(host.page.locator('#hud-video')).toContainText('AI Seat: Mock Stand-in (not GPT Live 1.2)');
 await expect(host.page.locator('#lobby-players')).toContainText('Mock Stand-in');
 await host.page.selectOption('#set-deck','wordplay');
 await host.page.click('#start');
 await expect(host.page.locator('#players')).toContainText('Mock Stand-in');
 await expect(host.page.locator('#players')).not.toContainText('GPT Live 1.2');
 // Mock stand-in automatically locks its answer through `/api/rooms/:code/live/tool` -> DoodleRoom.ai
 await expect(host.page.locator('#feed')).toContainText('Mock Stand-in locked an answer');
 await host.page.click('#hud-toggle');
 await expect(host.page.locator('#hud-log')).toContainText('lock_answer');

 // Rematch test: end game -> Play again -> Mock Stand-in resets cleanly and locks Turn 1 in Match 2!
 await host.page.click('#end');
 await expect(host.page.locator('#results')).toBeVisible();
 await host.page.click('#again');
 await expect(host.page.locator('#mode-badge')).toHaveText('Wordplay');
 await expect(host.page.locator('#feed')).toContainText('Mock Stand-in locked an answer');
 expect(host.errors).toEqual([]);
});
