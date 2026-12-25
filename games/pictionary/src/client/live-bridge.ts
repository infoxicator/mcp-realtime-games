import {BOARD,type LiveProviderKind,type View} from '../shared/protocol';
import {MODE_META} from '../shared/stage';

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
