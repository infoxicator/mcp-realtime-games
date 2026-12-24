import {BOARD,type ClientMessage,type ServerMessage} from '../shared/protocol';

export const STREAM={width:BOARD.width,height:BOARD.height,fps:15,bitrate:2_500_000};
// From the MCP `realtime` extension. Its library would add a schema validator to this page.
const DATA_CHANNEL_LABEL='mcp-realtime';
const GATHER_MS=1500;

/**
 * This page's end of the line to ChatGPT Voice. The server only passes on the offer and the answer. The canvas
 * goes straight from here to the host as video, and nothing else about the drawing does.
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
  // Without this, a host that joins before the first drawn frame gets no video at all.
  paint(context);
  const track=canvas.captureStream(STREAM.fps).getVideoTracks()[0];
  // Thin lines matter more here than smooth motion.
  track.contentHint='detail';
  // A canvas that does not change sends no frames, and encoders stall then. So paint it again each time.
  stream={track,timer:setInterval(()=>paint(context),1000/STREAM.fps)};
  return track;
 }
 function hangUp(){
  if(!line)return;
  const {peer,channel}=line;
  line=undefined;
  if(channel?.readyState==='open')try{channel.send(JSON.stringify({kind:'ended',reason:'source_ended'}));}catch{/* The host sees the connection close. */}
  if(stream){clearInterval(stream.timer);stream.track.stop();stream=undefined;}
  // Closing at once would drop the message.
  setTimeout(()=>peer.close(),200);
  if(connected){connected=false;send({t:'video',connected:false});}
 }

 async function answer({id,sdp,iceServers}:Extract<ServerMessage,{t:'rtc-offer'}>){
  // One ChatGPT at a time. A new one takes over.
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
     connected=true;send({t:'video',connected:true});
     for(const message of waiting.splice(0))channel.send(message);
    };
    if(channel.readyState==='open')ready();else channel.onopen=ready;
   };
   peer.onconnectionstatechange=()=>{if(peer.connectionState==='failed'||peer.connectionState==='closed')ended();};
   await peer.setRemoteDescription({type:'offer',sdp});
   const video=peer.getTransceivers().find(({receiver})=>receiver.track.kind==='video');
   if(!video)throw new Error('The host asked for no video.');
   const codecs=RTCRtpReceiver.getCapabilities('video')?.codecs.filter(({mimeType})=>/^video\/(vp8|rtx)$/i.test(mimeType));
   if(codecs?.length)video.setCodecPreferences(codecs);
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
  /** The host asked for the end with `realtime/close`. */
  close(id:string){if(line?.id===id)hangUp();},
  get connected(){return connected;},
  /** A host that lets this game speak first gives the text to ChatGPT as a message. Another host ignores it. */
  say({text,brief,ttlMs}:{text:string;brief?:boolean;ttlMs:number}){
   const message=JSON.stringify({kind:'app',payload:{type:'voice:say',text,...(brief?{brief}:{}),ttlMs}});
   if(line?.channel?.readyState==='open')line.channel.send(message);
   else if(line&&brief)waiting.push(message);
  },
  /** What the connection really sends, or null. */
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
