import {App} from '@modelcontextprotocol/ext-apps';
import {STAGE_SOURCE_ID} from './mcp-constants';
import type {mountGame} from './game-view';

/**
 * Embedded MCP App entrypoint (works in both `examples/realtime-host` via SEP-1865 AppBridge
 * and ChatGPT + `chatgpt-channels-polyfill`).
 */
export async function openInHost(mount:typeof mountGame){
 const app=new App({name:'Doodle Duplex',version:'0.2.0'},{});
 let opened='';
 app.ontoolresult=result=>{
  const meta=result._meta as {
   doodle?:{origin?:unknown;code?:unknown;hostKey?:unknown};
   'io.modelcontextprotocol/realtime'?:{sourceId?:unknown;params?:unknown};
  }|undefined;
  const room=meta?.doodle;
  if(typeof room?.origin!=='string'||typeof room.code!=='string'||typeof room.hostKey!=='string')return;
  if(!/^https?:$/.test(new URL(room.origin).protocol))return;
  if(opened)return;
  opened=room.code;
  const {origin,code,hostKey}=room as {origin:string;code:string;hostKey:string};
  const hasRealtimeMeta=Boolean(meta?.['io.modelcontextprotocol/realtime']?.sourceId);
  mount({origin,code,hostKey,name:'Host'},{
   embeddedHost:true,
   realtimeMetaForwarded:hasRealtimeMeta,
   askForVoice(){
    window.top?.postMessage(
     {__mcpRealtime:true,type:'realtime/request-open',relay:false,serverUrl:origin+'/mcp',channelId:STAGE_SOURCE_ID,params:{room:code,key:hostKey}},
     'https://chatgpt.com',
    );
   },
   fullscreen:app.getHostContext()?.availableDisplayModes?.includes('fullscreen')
    ?async()=>{const mode=app.getHostContext()?.displayMode==='fullscreen'?'inline':'fullscreen';await app.requestDisplayMode({mode});}:undefined,
  });
 };
 await app.connect();
 window.addEventListener('message',({source,origin,data})=>{
  if(source===window.top&&origin==='https://chatgpt.com'&&data?.__mcpRealtime===true&&data.type==='realtime/focus')window.focus();
 });
}
