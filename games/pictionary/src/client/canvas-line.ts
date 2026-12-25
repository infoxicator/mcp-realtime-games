import {BOARD,type ClientMessage,type ServerMessage} from '../shared/protocol';

export const STREAM={width:BOARD.width,height:BOARD.height,fps:15,bitrate:2_500_000};
const DATA_CHANNEL_LABEL='mcp-realtime';
const GATHER_MS=1500;

/**
 * Host-owned WebRTC stage media line (`io.modelcontextprotocol/realtime`).
 * Captures ONLY the rendered 1280×720 stage canvas — zero UI, controls, private prompts, or guesses.
 */
export function createCanvasLine(send:(message:ClientMessage)=>void,paint:(ctx:CanvasRenderingContext2D)=>void){
 let line:{id:string;peer:RTCPeerConnection;channel?:RTCDataChannel}|undefined;
 let stream:{track:MediaStreamTrack;timer:ReturnType<typeof setInterval>}|undefined;
 let connected=false;
 const waiting:string[]=[];
 const canvas=document.createElement('canvas');
 canvas.width=STREAM.width;canvas.height=STREAM.height;
 const context=canvas.getContext('2d',{alpha:false})!;

 function openStream(){
  paint(context);
  const track=canvas.captureStream(STREAM.fps).getVideoTracks()[0];
  track.contentHint='detail';
  stream={track,timer:setInterval(()=>paint(context),1000/STREAM.fps)};
  return track;
 }
 function hangUp(){
  if(!line)return;
  const {peer,channel}=line;
  line=undefined;
  if(channel?.readyState==='open')try{channel.send(JSON.stringify({kind:'ended',reason:'source_ended'}));}catch{/* closing */}
  if(stream){clearInterval(stream.timer);stream.track.stop();stream=undefined;}
  setTimeout(()=>peer.close(),200);
  if(connected){connected=false;send({t:'video',connected:false,provider:'none'});}
 }

 async function answer({id,sdp,iceServers}:Extract<ServerMessage,{t:'rtc-offer'}>){
  hangUp();
  const peer=new RTCPeerConnection({iceServers:iceServers??[{urls:'stun:stun.cloudflare.com:3478'}]});
  const opened:NonNullable<typeof line>=line={id,peer};
  const ended=()=>{if(line===opened)hangUp();};
  try{
   peer.ondatachannel=({channel})=>{
    if(channel.label!==DATA_CHANNEL_LABEL||opened.channel){channel.close();return;}
    opened.channel=channel;
    channel.onclose=ended;
    const ready=()=>{
     if(line!==opened)return;
     connected=true;send({t:'video',connected:true,provider:'mcp-realtime'});
     for(const message of waiting.splice(0))channel.send(message);
    };
    if(channel.readyState==='open')ready();else channel.onopen=ready;
   };
   peer.onconnectionstatechange=()=>{if(peer.connectionState==='failed'||peer.connectionState==='closed')ended();};
   await peer.setRemoteDescription({type:'offer',sdp});
   const video=peer.getTransceivers().find(({receiver})=>receiver.track.kind==='video');
   if(!video)throw new Error('The host asked for no video.');
   // Prefer H.264 / VP8 so both GPT Live 1.2 hosts and browsers negotiate cleanly.
   const allCodecs=RTCRtpReceiver.getCapabilities('video')?.codecs??[];
   const preferred=allCodecs.filter(({mimeType})=>/^video\/(h264|vp8|rtx)$/i.test(mimeType));
   if(preferred.length)video.setCodecPreferences?.(preferred);
   video.direction='sendonly';
   await video.sender.replaceTrack(openStream());
   await peer.setLocalDescription();
   const parameters=video.sender.getParameters();
   for(const encoding of parameters.encodings)encoding.maxBitrate=STREAM.bitrate;
   parameters.degradationPreference='maintain-resolution';
   await video.sender.setParameters(parameters).catch(()=>{});
   if(peer.iceGatheringState!=='complete')await new Promise<void>(resolve=>{
    const timer=setTimeout(resolve,GATHER_MS);
    peer.addEventListener('icegatheringstatechange',()=>{if(peer.iceGatheringState==='complete'){clearTimeout(timer);resolve();}});
   });
   if(line!==opened)throw new Error('Another host connected.');
   send({t:'rtc-answer',id,sdp:peer.localDescription!.sdp});
  }catch(error){
   ended();
   send({t:'rtc-answer',id,error:String(error instanceof Error?error.message:error).slice(0,200)});
  }
 }

 return {
  answer,hangUp,
  close(id:string){if(line?.id===id)hangUp();},
  get connected(){return connected;},
  get canvas(){return canvas;},
  say({text,brief,ttlMs}:{text:string;brief?:boolean;ttlMs:number}){
   const message=JSON.stringify({kind:'app',payload:{type:'voice:say',text,...(brief?{brief}:{}),ttlMs}});
   if(line?.channel?.readyState==='open')line.channel.send(message);
   else if(line&&brief)waiting.push(message);
  },
  async stats(){
   if(!line||!connected)return null;
   let fps=0,frames=0,width=0;
   for(const report of (await line.peer.getStats()).values())if(report.type==='outbound-rtp'&&report.kind==='video'){
    fps=Math.round(report.framesPerSecond??0);frames=report.framesSent??0;width=report.frameWidth??0;
   }
   return {fps,frames,width};
  },
 };
}
