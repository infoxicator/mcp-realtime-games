/** The part of ChatGPT that shows an MCP App, with the real bridge from the MCP Apps SDK. */
import {AppBridge,PostMessageTransport} from '@modelcontextprotocol/ext-apps/app-bridge';

Object.assign(window,{
 async openApp(html:string,result:any){
  const frame=document.createElement('iframe');
  frame.id='app';frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms');
  frame.style.cssText='width:1000px;height:760px;border:0;display:block';
  document.querySelector('#chat')!.append(frame);
  const bridge=new AppBridge(null,{name:'stand-in',version:'1'},{openLinks:{}},{hostContext:{theme:'light',displayMode:'inline',availableDisplayModes:['inline','fullscreen']}});
  bridge.oninitialized=()=>{void bridge.sendToolInput({arguments:{}});void bridge.sendToolResult(result);};
  await bridge.connect(new PostMessageTransport(frame.contentWindow!,frame.contentWindow!));
  frame.srcdoc=html;
 },
 /** ChatGPT Voice negotiates a video line and puts nothing on it. */
 async startVoice(){
  const here=new RTCPeerConnection(),there=new RTCPeerConnection(),video=document.querySelector<HTMLVideoElement>('#voice')!;
  here.onicecandidate=({candidate})=>void there.addIceCandidate(candidate??undefined);
  there.onicecandidate=({candidate})=>void here.addIceCandidate(candidate??undefined);
  there.ontrack=({track})=>{if(track.kind==='video')video.srcObject=new MediaStream([track]);};
  here.addTrack(new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0]);
  here.addTransceiver('video',{direction:'sendonly'});
  await here.setLocalDescription();await there.setRemoteDescription(here.localDescription!);
  await there.setLocalDescription();await here.setRemoteDescription(there.localDescription!);
 },
});
