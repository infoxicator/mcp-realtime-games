import {BOARD,type LiveProviderKind,type View} from '../shared/protocol';
import {MODE_META,PREVIEW_SEQUENCES,type ClayPiece} from '../shared/stage';

export interface LiveStatusInfo{
 realAvailable:boolean;
 model:string;
 delegationModel:string;
 mockAvailable:boolean;
}

export async function fetchLiveStatus(origin:string):Promise<LiveStatusInfo>{
 try{
  const res=await fetch(`${origin}/api/live/status`);
  if(res.ok)return (await res.json()) as LiveStatusInfo;
 }catch{/* offline */}
 return {realAvailable:false,model:'gpt-live-1.2',delegationModel:'gpt-6.3-astra',mockAvailable:true};
}

interface BridgeOptions{
 origin:string;
 code:string;
 hostKey:string;
 paintStage:(ctx:CanvasRenderingContext2D)=>void;
 onState:(state:{connected:boolean;provider:LiveProviderKind;status:string;micMuted:boolean})=>void;
 onError:(message:string)=>void;
}

type Payload=Record<string,unknown>;
const asRecord=(v:unknown):Payload|undefined=>v&&typeof v==='object'&&!Array.isArray(v)?v as Payload:undefined;

function gatherIce(pc:RTCPeerConnection,signal:AbortSignal){
 if(pc.iceGatheringState==='complete'||signal.aborted)return Promise.resolve();
 return new Promise<void>(resolve=>{
  const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);pc.removeEventListener('icegatheringstatechange',onChange);resolve();};
  const onChange=()=>{if(pc.iceGatheringState==='complete')done();};
  const timer=setTimeout(done,1800);
  signal.addEventListener('abort',done,{once:true});
  pc.addEventListener('icegatheringstatechange',onChange);
 });
}

/**
 * Direct host-owned WebRTC connection to OpenAI GPT Live 1.2 (server-side credentials only).
 * - Video track: captures ONLY the 1280×720 shared stage canvas (no UI, controls, or prompts).
 * - Audio track: open for voice banter between rounds; mic & speaker auto-mute during scored rounds.
 * - Delegated tools: routed through `/api/rooms/:code/live/tool` -> authoritative `DoodleRoom.ai`.
 */
export class GptLiveBridge{
 private controller=new AbortController();
 private pc?:RTCPeerConnection;
 private channel?:RTCDataChannel;
 private audioEl=document.createElement('audio');
 private mic?:MediaStream;
 private stageCanvas=document.createElement('canvas');
 private stageTimer?:ReturnType<typeof setInterval>;
 private stageTrack?:MediaStreamTrack;
 private connected=false;
 private closed=false;
 private userMuted=false;
 private inScoredRound=false;
 private pendingResponses=new Map<string,{id:string;calls:Map<string,{id:string;name:string;args:unknown}>}>();
 private completedCalls=new Set<string>();
 private lastContextSig='';
 private lastPromptAt=0;
 private busy=false;
 readonly provider:LiveProviderKind='gpt-live-1.2';

 constructor(private options:BridgeOptions){
  this.stageCanvas.width=BOARD.width;
  this.stageCanvas.height=BOARD.height;
  this.audioEl.autoplay=true;
 }

 get active(){return this.connected&&!this.closed;}

 async start(){
  if(this.closed)return;
  const signal=this.controller.signal;
  if(!navigator.mediaDevices?.getUserMedia||typeof this.stageCanvas.captureStream!=='function'){
   throw new Error('This browser cannot capture microphone and stage video for GPT Live 1.2.');
  }
  this.options.onState({connected:false,provider:'none',status:'Requesting microphone for banter between rounds…',micMuted:this.userMuted});
  const mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
  if(signal.aborted){mic.getTracks().forEach(t=>t.stop());return;}
  this.mic=mic;

  const pc=this.pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
  const channel=this.channel=pc.createDataChannel('oai-events');
  const audioSender=pc.addTransceiver('audio',{direction:'sendrecv'}).sender;
  const videoTransceiver=pc.addTransceiver('video',{direction:'sendonly'});

  pc.ontrack=({track,streams})=>{
   if(track.kind==='audio'&&!this.closed){
    this.audioEl.srcObject=streams[0]??new MediaStream([track]);
    void this.audioEl.play().catch(()=>{});
   }
  };
  pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')this.stop('GPT Live 1.2 media connection failed.');};

  let resolveStarted!:()=>void;
  const started=new Promise<void>(r=>{resolveStarted=r;});
  channel.onclose=()=>this.stop('GPT Live 1.2 call disconnected.');
  channel.onerror=()=>this.stop('GPT Live 1.2 data channel failed.');
  channel.onmessage=({data})=>{
   if(this.closed||typeof data!=='string'||data.length>128_000)return;
   let msg:Payload|undefined;
   try{msg=asRecord(JSON.parse(data));}catch{return;}
   if(!msg)return;
   if(msg.type==='session.started')resolveStarted();
   if(msg.type==='session.closed')this.stop('GPT Live 1.2 ended the call.');
   if(msg.type==='error'&&!this.connected)this.stop('GPT Live 1.2 returned a session error.');
   void this.handleEvent(msg);
  };

  await audioSender.replaceTrack(mic.getAudioTracks()[0]);
  const codecs=RTCRtpReceiver.getCapabilities('video')?.codecs??[];
  const h264=codecs.filter(c=>c.mimeType.toLowerCase()==='video/h264');
  if(!h264.length)throw new Error('This browser did not offer H.264 video, which GPT Live 1.2 requires.');
  videoTransceiver.setCodecPreferences?.([...h264,...codecs.filter(c=>!h264.includes(c))]);

  const ctx=this.stageCanvas.getContext('2d',{alpha:false})!;
  this.options.paintStage(ctx);
  const track=this.stageTrack=this.stageCanvas.captureStream(12).getVideoTracks()[0];
  track.contentHint='detail';
  this.stageTimer=setInterval(()=>this.options.paintStage(ctx),1000/12);
  await videoTransceiver.sender.replaceTrack(track);

  await pc.setLocalDescription(await pc.createOffer());
  await gatherIce(pc,signal);
  signal.throwIfAborted();
  const sdp=pc.localDescription?.sdp;
  if(!sdp)throw new Error('Failed to build WebRTC SDP offer.');

  this.options.onState({connected:false,provider:'none',status:'Connecting to GPT Live 1.2…',micMuted:this.userMuted});
  const res=await fetch(`${this.options.origin}/api/rooms/${this.options.code}/live/offer`,{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({hostKey:this.options.hostKey,sdp}),
   signal,
  });
  const data=(await res.json().catch(()=>({}))) as {sdp?:string;error?:string;model?:string};
  if(!res.ok||typeof data.sdp!=='string')throw new Error(data.error||'Could not negotiate GPT Live 1.2 session.');
  await pc.setRemoteDescription({type:'answer',sdp:data.sdp});
  await Promise.race([started,new Promise<void>((_,rej)=>setTimeout(()=>rej(new Error('Timed out waiting for GPT Live 1.2 session.started.')),25_000))]);
  if(this.closed)return;
  this.connected=true;
  this.applyMute();
  this.options.onState({connected:true,provider:'gpt-live-1.2',status:`Connected · ${data.model||'gpt-live-1.2'} (live OpenAI)`,micMuted:this.userMuted});
 }

 private sendEvent(event:Payload){
  if(this.channel?.readyState==='open')this.channel.send(JSON.stringify({...event,event_id:crypto.randomUUID()}));
 }

 setMicMuted(muted:boolean){
  this.userMuted=muted;
  this.applyMute();
  this.options.onState({connected:this.connected,provider:this.connected?'gpt-live-1.2':'none',status:this.connected?'Connected · gpt-live-1.2 (live OpenAI)':'Disconnected',micMuted:this.userMuted});
 }

 /** Voice banter stays open between rounds; mic & AI speaker mute automatically during scored play. */
 private applyMute(){
  this.audioEl.muted=this.inScoredRound;
  for(const track of this.mic?.getAudioTracks()??[])track.enabled=!this.userMuted&&!this.inScoredRound;
 }

 syncView(view:View,hasVisualEvidence:boolean){
  const playing=view.phase==='drawing';
  if(this.inScoredRound!==playing){this.inScoredRound=playing;this.applyMute();}
  if(!this.active)return;
  const stage=view.stage;
  const mode=stage?.mode??'draw';
  const aiSeat='gpt-live';
  const aiPerforms=playing&&view.drawerId===aiSeat;
  const aiSolved=view.players.find(p=>p.id===aiSeat)?.solved??false;
  const aiLocked=stage?.locked.includes(aiSeat)??false;
  const watchingDetective=Boolean(playing&&mode==='detective'&&stage?.watchUntil&&Date.now()<stage.watchUntil);
  const clueOpen=Boolean(playing&&stage?.clue&&!watchingDetective);

  const sig=`${view.phase}:${view.turn}:${mode}:${aiPerforms}:${aiSolved}:${aiLocked}:${clueOpen}:${hasVisualEvidence}`;
  if(sig!==this.lastContextSig){
   this.lastContextSig=sig;
   const detail=!playing
    ?'Between scored rounds. Voice banter is open. Do not call gameplay tools.'
    :aiSolved||aiLocked
     ?'Your move for this turn is complete. Wait quietly.'
     :watchingDetective
      ?'Detective scene is playing on the stage. Watch closely; do not lock yet.'
      :clueOpen
       ?`${MODE_META[mode].label} question is open: "${stage!.clue}". ${mode==='detective'?'Inspect the side-by-side BEFORE and AFTER frames on the stage. ':''}Call lock_answer({ turn: ${view.turn}, text }) once privately.`
       :aiPerforms
        ?`You are the performer in ${MODE_META[mode].label} (turn ${view.turn}). Call get_my_prompt({ turn: ${view.turn} }), then perform silently.`
        :hasVisualEvidence
         ?`A human is performing in ${MODE_META[mode].label} (turn ${view.turn}). Watch the live stage and call submit_guess({ turn: ${view.turn}, word }).`
         :`Waiting for the ${MODE_META[mode].label} performer to begin. Do not guess yet.`;
   this.sendEvent({
    type:'session.thinking.append',
    delegation_id:null,
    content:`Game phase: ${view.phase}. Turn ${view.turn}. Mode: ${mode}. ${detail}`,
   });
  }

  const now=Date.now();
  const shouldPrompt=playing&&!this.busy&&!aiSolved&&!aiLocked&&!watchingDetective&&now-this.lastPromptAt>=6500
   &&(aiPerforms||clueOpen||hasVisualEvidence);
  if(shouldPrompt){
   this.lastPromptAt=now;
   const prompt=clueOpen
    ?`Turn ${view.turn} (${MODE_META[mode].label}): "${stage!.clue}". Call lock_answer({ turn: ${view.turn}, text }) once privately.`
    :aiPerforms
     ?`Turn ${view.turn} (${MODE_META[mode].label}): call get_my_prompt({ turn: ${view.turn} }) if needed, then ${mode==='act'?'perform_pose_sequence':mode==='sculpt'?'shape_clay':'draw_many'} silently.`
     :`Turn ${view.turn} (${MODE_META[mode].label}): inspect the live stage video and call submit_guess({ turn: ${view.turn}, word }) if you recognize it.`;
   this.sendEvent({type:'response.item.create',item:{type:'message',role:'user',content:[{type:'input_text',text:prompt}]}});
   this.sendEvent({type:'response.create'});
  }
 }

 private async handleEvent(msg:Payload){
  if(msg.type!=='response.event'||this.closed)return;
  const event=asRecord(msg.event);
  if(!event)return;
  const delegation=typeof msg.delegation_id==='string'?msg.delegation_id:'';
  const id=asRecord(event.response)?.id??event.response_id;
  if(event.type==='response.created'&&typeof id==='string'){
   this.pendingResponses.set(delegation,{id,calls:new Map()});
   return;
  }
  const resp=this.pendingResponses.get(delegation);
  if(!resp||(id&&resp.id!==id))return;
  if(event.type==='response.output_item.done'){
   const item=asRecord(event.item);
   if(item?.type==='function_call'&&typeof item.call_id==='string'&&typeof item.name==='string'){
    resp.calls.set(item.call_id,{id:item.call_id,name:item.name,args:item.arguments});
   }
   return;
  }
  if(event.type==='response.failed'||event.type==='response.incomplete'||event.type==='error'){
   this.pendingResponses.delete(delegation);
   return;
  }
  if(event.type!=='response.completed')return;
  this.pendingResponses.delete(delegation);
  const work=[...resp.calls.values()].filter(c=>!this.completedCalls.has(c.id));
  if(!work.length)return;
  this.busy=true;
  try{
   for(const call of work){
    if(this.closed)return;
    this.completedCalls.add(call.id);
    if(this.completedCalls.size>256)this.completedCalls.delete(this.completedCalls.values().next().value!);
    const res=await fetch(`${this.options.origin}/api/rooms/${this.options.code}/live/tool`,{
     method:'POST',
     headers:{'Content-Type':'application/json'},
     body:JSON.stringify({hostKey:this.options.hostKey,name:call.name,arguments:call.args,callId:call.id,provider:'gpt-live-1.2'}),
    }).then(r=>r.json()).catch(()=>({ok:false,text:'Network error executing tool.'}));
    if(this.closed)return;
    this.sendEvent({type:'response.item.create',item:{type:'function_call_output',call_id:call.id,output:JSON.stringify(res)}});
   }
   this.sendEvent({type:'response.create'});
  }finally{
   this.busy=false;
  }
 }

 stop(reason?:string){
  if(this.closed)return;
  this.closed=true;
  this.connected=false;
  this.controller.abort();
  if(this.stageTimer)clearInterval(this.stageTimer);
  this.stageTrack?.stop();
  for(const track of this.mic?.getTracks()??[])track.stop();
  this.audioEl.srcObject=null;
  try{this.sendEvent({type:'session.close'});}catch{/* closed */}
  this.channel?.close();
  this.pc?.close();
  this.options.onState({connected:false,provider:'none',status:reason||'Disconnected',micMuted:this.userMuted});
  if(reason)this.options.onError(reason);
 }
}

/**
 * Deterministic zero-key Stand-in for development and testing.
 * Clearly labeled as a MOCK (never disguised as real GPT Live 1.2) while routing every action
 * through the exact same server-side tool validator (`/api/rooms/:code/live/tool`).
 */
export class MockStandInBridge{
 private connected=false;
 private actedTurns=new Set<string>();
 private matchEpoch=1;
 private lastTurn=0;
 readonly provider:LiveProviderKind='mock-stand-in';

 constructor(private options:Pick<BridgeOptions,'origin'|'code'|'hostKey'|'onState'>){}

 get active(){return this.connected;}

 async start(){
  this.connected=true;
  this.actedTurns.clear();
  this.matchEpoch++;
  this.lastTurn=0;
  await this.callTool('get_game_state',{});
  this.options.onState({connected:true,provider:'mock-stand-in',status:'Stand-in (mock — not GPT Live 1.2)',micMuted:true});
 }

 stop(){
  this.connected=false;
  this.actedTurns.clear();
  this.options.onState({connected:false,provider:'none',status:'Stand-in disconnected',micMuted:true});
 }

 private async callTool(name:string,args:Record<string,unknown>,callId?:string){
  const res=await fetch(`${this.options.origin}/api/rooms/${this.options.code}/live/tool`,{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({hostKey:this.options.hostKey,name,arguments:args,callId,provider:'mock-stand-in'}),
  });
  return (await res.json()) as {ok:boolean;text:string;data?:Record<string,unknown>};
 }

 syncView(view:View,hasVisualEvidence:boolean){
  if(!this.connected)return;
  // Reset per-match history and callId epoch cleanly on rematch / lobby / results!
  if(view.phase==='lobby'||view.phase==='finished'){
   if(this.actedTurns.size||this.lastTurn>0){
    this.actedTurns.clear();
    this.matchEpoch++;
    this.lastTurn=0;
   }
   return;
  }
  if(view.phase!=='drawing'||!view.stage)return;
  if(view.turn<this.lastTurn){
   this.actedTurns.clear();
   this.matchEpoch++;
  }
  this.lastTurn=view.turn;

  const stage=view.stage,turn=view.turn,mode=stage.mode;
  const aiSeat='gpt-live';
  const aiPerforms=view.drawerId===aiSeat;
  const aiLocked=stage.locked.includes(aiSeat);
  const aiSolved=view.players.find(p=>p.id===aiSeat)?.solved??false;
  if(aiSolved||aiLocked)return;

  const cid=(kind:string)=>`mock-${this.matchEpoch}-${kind}-${turn}`;
  if(aiPerforms&&!this.actedTurns.has(`perform:${turn}`)){
   this.actedTurns.add(`perform:${turn}`);
   void this.performTurn(turn,mode);
   return;
  }
  if((mode==='wordplay'||(mode==='detective'&&(!stage.watchUntil||Date.now()>=stage.watchUntil)))&&!this.actedTurns.has(`lock:${turn}`)){
   this.actedTurns.add(`lock:${turn}`);
   void this.callTool('lock_answer',{turn,text:mode==='detective'?'croissant':'puzzle'},cid('lock'));
   return;
  }
  if(!aiPerforms&&!view.waitingForPerformer&&hasVisualEvidence&&!MODE_META[mode].sealed&&!this.actedTurns.has(`guess:${turn}`)){
   this.actedTurns.add(`guess:${turn}`);
   void this.callTool('submit_guess',{turn,word:mode==='act'?'waving':mode==='sculpt'?'snowman':'house'},cid('guess'));
  }
 }

 private async performTurn(turn:number,mode:'draw'|'act'|'sculpt'|'detective'|'wordplay'){
  const cid=(kind:string)=>`mock-${this.matchEpoch}-${kind}-${turn}`;
  const prompt=await this.callTool('get_my_prompt',{turn},cid('prompt'));
  if(!prompt.ok||!this.connected)return;
  const word=String(prompt.data?.secretWord??'').toLowerCase();
  if(mode==='act'){
   const frames=word.includes('jar')
    ?PREVIEW_SEQUENCES['stuck-jar'].frames
    :word.includes('ladder')||word.includes('climb')
     ?[
       {ms:450,pose:{x:50,crouch:14,leftArm:128,leftElbow:-20,rightArm:40,rightElbow:-80,leftHand:'grip',rightHand:'grip',leftLeg:18,rightLeg:8,expression:'focused'}},
       {ms:450,pose:{x:50,crouch:8,leftArm:42,leftElbow:-82,rightArm:132,rightElbow:-22,leftHand:'grip',rightHand:'grip',leftLeg:8,rightLeg:20,expression:'effort'}},
       {ms:450,pose:{x:50,crouch:16,leftArm:134,leftElbow:-18,rightArm:38,rightElbow:-84,leftHand:'grip',rightHand:'grip',leftLeg:20,rightLeg:8,expression:'effort'}},
       {ms:450,pose:{x:50,crouch:6,leftArm:44,leftElbow:-80,rightArm:136,rightElbow:-18,leftHand:'grip',rightHand:'grip',leftLeg:8,rightLeg:22,expression:'happy'}},
      ]
     :word.includes('row')
      ?[
        {ms:460,pose:{x:48,crouch:28,lean:24,leftArm:48,rightArm:48,leftElbow:-12,rightElbow:-12,leftHand:'grip',rightHand:'grip',leftLeg:26,rightLeg:26,expression:'focused'}},
        {ms:520,pose:{x:52,crouch:22,lean:-22,leftArm:18,rightArm:18,leftElbow:-110,rightElbow:-110,leftHand:'grip',rightHand:'grip',leftLeg:26,rightLeg:26,expression:'effort'}},
        {ms:460,pose:{x:48,crouch:28,lean:24,leftArm:48,rightArm:48,leftElbow:-12,rightElbow:-12,leftHand:'grip',rightHand:'grip',leftLeg:26,rightLeg:26,expression:'focused'}},
        {ms:520,pose:{x:52,crouch:22,lean:-22,leftArm:18,rightArm:18,leftElbow:-110,rightElbow:-110,leftHand:'grip',rightHand:'grip',leftLeg:26,rightLeg:26,expression:'happy'}},
       ]
      :word.includes('juggl')
       ?[
         {ms:360,pose:{x:50,crouch:10,lean:-6,look:-14,leftArm:68,leftElbow:-72,rightArm:28,rightElbow:-108,leftHand:'open',rightHand:'open',expression:'focused'}},
         {ms:360,pose:{x:50,crouch:10,lean:6,look:14,leftArm:28,leftElbow:-108,rightArm:68,rightElbow:-72,leftHand:'open',rightHand:'open',expression:'happy'}},
         {ms:360,pose:{x:50,crouch:10,lean:-6,look:-14,leftArm:72,leftElbow:-68,rightArm:26,rightElbow:-112,leftHand:'open',rightHand:'open',expression:'focused'}},
         {ms:360,pose:{x:50,crouch:10,lean:6,look:14,leftArm:26,leftElbow:-112,rightArm:72,rightElbow:-68,leftHand:'open',rightHand:'open',expression:'happy'}},
        ]
       :PREVIEW_SEQUENCES.wave.frames;
   await this.callTool('perform_pose_sequence',{turn,frames},cid('act'));
  }else if(mode==='sculpt'){
   const pieces:ClayPiece[]=word.includes('duck')
    ?[
      {shape:'ball',color:3,x:50,y:81,z:0,size:15,stretch:135,angle:0},
      {shape:'ball',color:3,x:38,y:62,z:2,size:9,stretch:100,angle:0},
      {shape:'roll',color:0,x:28,y:63,z:4,size:5,stretch:135,angle:4},
      {shape:'roll',color:3,x:62,y:73,z:0,size:6,stretch:130,angle:-30},
     ]
    :word.includes('mushroom')
     ?[
       {shape:'roll',color:5,x:50,y:84,z:0,size:12,stretch:75,angle:90},
       {shape:'ball',color:0,x:50,y:56,z:0,size:18,stretch:155,angle:0},
       {shape:'ball',color:5,x:42,y:52,z:12,size:4,stretch:100,angle:0},
       {shape:'ball',color:5,x:58,y:53,z:12,size:4,stretch:100,angle:0},
      ]
     :word.includes('cone')
      ?[
        {shape:'block',color:0,x:50,y:89,z:0,size:14,stretch:165,angle:0},
        {shape:'block',color:0,x:50,y:74,z:0,size:12,stretch:115,angle:0},
        {shape:'block',color:5,x:50,y:59,z:0,size:10,stretch:110,angle:0},
        {shape:'block',color:0,x:50,y:46,z:0,size:8,stretch:95,angle:0},
        {shape:'ball',color:0,x:50,y:36,z:0,size:6,stretch:85,angle:0},
       ]
      :word.includes('rocket')
       ?[
         {shape:'block',color:5,x:50,y:70,z:0,size:15,stretch:65,angle:0},
         {shape:'ball',color:0,x:50,y:48,z:0,size:11,stretch:85,angle:0},
         {shape:'block',color:0,x:40,y:83,z:0,size:8,stretch:90,angle:24},
         {shape:'block',color:0,x:60,y:83,z:0,size:8,stretch:90,angle:-24},
         {shape:'ball',color:1,x:50,y:65,z:12,size:5,stretch:100,angle:0},
        ]
       :[
         {shape:'ball',color:5,x:50,y:82,z:0,size:15,stretch:105,angle:0},
         {shape:'ball',color:5,x:50,y:61,z:0,size:11,stretch:102,angle:0},
         {shape:'ball',color:5,x:50,y:45,z:0,size:8,stretch:100,angle:0},
         {shape:'roll',color:0,x:54,y:45,z:9,size:4,stretch:145,angle:6},
         {shape:'roll',color:3,x:50,y:52,z:7,size:5,stretch:155,angle:3},
         {shape:'block',color:1,x:50,y:36,z:0,size:7,stretch:130,angle:0},
        ];
   await this.callTool('shape_clay',{turn,pieces},cid('sculpt'));
  }else if(mode==='draw'){
   const items=word.includes('sun')||word.includes('flower')
    ?[
      {type:'shape',kind:'circle',x:500,y:500,r:170,color:'#ff8c1a',strokeWidth:14,fill:'#ffd23f'},
      {type:'shape',kind:'line',x1:500,y1:210,x2:500,y2:290,color:'#ff8c1a',strokeWidth:14},
      {type:'shape',kind:'line',x1:500,y1:710,x2:500,y2:790,color:'#ff8c1a',strokeWidth:14},
      {type:'shape',kind:'line',x1:210,y1:500,x2:290,y2:500,color:'#ff8c1a',strokeWidth:14},
      {type:'shape',kind:'line',x1:710,y1:500,x2:790,y2:500,color:'#ff8c1a',strokeWidth:14},
     ]
    :word.includes('bicycle')
     ?[
       {type:'shape',kind:'circle',x:280,y:640,r:150,color:'#1b1b2f',strokeWidth:14},
       {type:'shape',kind:'circle',x:740,y:640,r:150,color:'#1b1b2f',strokeWidth:14},
       {type:'stroke',points:[{x:280,y:640},{x:420,y:380},{x:680,y:380},{x:510,y:640},{x:280,y:640}],color:'#e5383b',width:14},
       {type:'stroke',points:[{x:740,y:640},{x:670,y:300},{x:750,y:260}],color:'#e5383b',width:14},
      ]
     :word.includes('tree')
      ?[
        {type:'shape',kind:'rect',x:450,y:540,w:100,h:280,color:'#8b5a2b',strokeWidth:12,fill:'#8b5a2b'},
        {type:'shape',kind:'circle',x:500,y:360,r:190,color:'#1a936f',strokeWidth:14,fill:'#2fb344'},
        {type:'shape',kind:'circle',x:380,y:440,r:120,color:'#1a936f',strokeWidth:14,fill:'#2fb344'},
        {type:'shape',kind:'circle',x:620,y:440,r:120,color:'#1a936f',strokeWidth:14,fill:'#2fb344'},
       ]
      :word.includes('rocket')
       ?[
         {type:'shape',kind:'rect',x:420,y:340,w:160,h:360,color:'#1b1b2f',strokeWidth:12,fill:'#ffffff'},
         {type:'shape',kind:'triangle',x1:420,y1:340,x2:500,y2:160,x3:580,y3:340,color:'#e5383b',strokeWidth:12,fill:'#e5383b'},
         {type:'shape',kind:'triangle',x1:420,y1:580,x2:330,y2:720,x3:420,y3:700,color:'#e5383b',strokeWidth:12,fill:'#e5383b'},
         {type:'shape',kind:'triangle',x1:580,y1:580,x2:670,y2:720,x3:580,y3:700,color:'#e5383b',strokeWidth:12,fill:'#e5383b'},
         {type:'shape',kind:'circle',x:500,y:470,r:48,color:'#2743d2',strokeWidth:10,fill:'#3aa0ff'},
        ]
       :word.includes('sailboat')
        ?[
          {type:'shape',kind:'triangle',x1:500,y1:200,x2:500,y2:620,x3:740,y3:620,color:'#1b1b2f',strokeWidth:12,fill:'#ffffff'},
          {type:'shape',kind:'triangle',x1:480,y1:280,x2:480,y2:620,x3:300,y3:620,color:'#1b1b2f',strokeWidth:12,fill:'#ffd23f'},
          {type:'stroke',points:[{x:240,y:650},{x:780,y:650},{x:690,y:770},{x:330,y:770},{x:240,y:650}],color:'#e5383b',width:14},
         ]
        :[
          {type:'shape',kind:'rect',x:300,y:440,w:400,h:320,color:'#2743d2',strokeWidth:14,fill:'#ffd23f'},
          {type:'shape',kind:'triangle',x1:260,y1:440,x2:500,y2:220,x3:740,y3:440,color:'#e5383b',strokeWidth:14,fill:'#e5383b'},
          {type:'shape',kind:'rect',x:450,y:580,w:100,h:180,color:'#1b1b2f',strokeWidth:10,fill:'#8b5a2b'},
         ];
   await this.callTool('draw_many',{turn,items},cid('draw'));
  }
 }
}
