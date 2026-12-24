import {App} from '@modelcontextprotocol/ext-apps';
import type {mountGame} from './game-view';

/** The page inside ChatGPT: the tool result says which room to open. */
export async function openInHost(mount:typeof mountGame){
 const app=new App({name:'Doodle Duplex',version:'0.1.0'},{});
 let opened='';
 app.ontoolresult=result=>{
  const room=(result._meta as {doodle?:{origin?:unknown;code?:unknown;hostKey?:unknown}}|undefined)?.doodle;
  if(typeof room?.origin!=='string'||typeof room.code!=='string'||typeof room.hostKey!=='string')return;
  if(!/^https?:$/.test(new URL(room.origin).protocol))return;
  if(opened)return;
  opened=room.code;
  const {origin,code,hostKey}=room as {origin:string;code:string;hostKey:string};
  mount({origin,code,hostKey,name:'Host'},{
   /**
    * ChatGPT has no `realtime` support. A Chrome extension adds it, and offers to connect Voice to this canvas.
    * The key opens the host's seat, so only ChatGPT's own page may read the message.
    */
   askForVoice(){
    window.top?.postMessage({__mcpRealtime:true,type:'realtime/request-open',relay:false,serverUrl:origin+'/mcp',channelId:'doodle-canvas',params:{room:code,key:hostKey}},'https://chatgpt.com');
   },
   fullscreen:app.getHostContext()?.availableDisplayModes?.includes('fullscreen')
    ?async()=>{const mode=app.getHostContext()?.displayMode==='fullscreen'?'inline':'fullscreen';await app.requestDisplayMode({mode});}:undefined,
  });
 };
 await app.connect();
 // The extension's message to Voice can move the keyboard to ChatGPT's message box.
 window.addEventListener('message',({source,origin,data})=>{
  if(source===window.top&&origin==='https://chatgpt.com'&&data?.__mcpRealtime===true&&data.type==='realtime/focus')window.focus();
 });
}
