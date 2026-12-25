import type {IceServer} from '@mcp-realtime/ext-realtime/protocol';

const TURN_TTL_S=4*60*60;
export interface TurnBindings{
 /** A Cloudflare TURN key, for browsers that cannot reach each other directly. Set both as secrets. */
 CF_TURN_KEY_ID?:string;
 CF_TURN_API_TOKEN?:string;
}

export async function turnServers(env:TurnBindings):Promise<IceServer[]|undefined>{
 if(!env.CF_TURN_KEY_ID||!env.CF_TURN_API_TOKEN)return undefined;
 try{
  const response=await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CF_TURN_KEY_ID)}/credentials/generate-ice-servers`,{
   method:'POST',headers:{Authorization:`Bearer ${env.CF_TURN_API_TOKEN}`,'Content-Type':'application/json'},
   body:JSON.stringify({ttl:TURN_TTL_S}),signal:AbortSignal.timeout(4000),
  });
  if(!response.ok)throw new Error(`HTTP ${response.status}`);
  const {iceServers}=await response.json() as {iceServers:IceServer|IceServer[]};
  // Browsers block port 53, and wait for it before they give up.
  return [iceServers].flat().map(server=>({...server,urls:[server.urls].flat().filter(url=>!/:53(\?|$)/.test(url))})).filter(({urls})=>urls.length);
 }catch(error){
  // A direct connection may still work.
  console.error('TURN credentials failed:',error instanceof Error?error.message:error);
  return undefined;
 }
}

/** One name for one network. The host's extension and the game run in the same browser, so both come from it. */
export async function networkName(headers:Headers){
 const address=headers.get('CF-Connecting-IP')??'local';
 let network=address;
 if(address.includes(':')&&!address.includes('.')){
  const [head,tail='']=address.split('::');
  const left=head.split(':').filter(Boolean),right=tail.split(':').filter(Boolean);
  const groups=address.includes('::')?[...left,...Array<string>(Math.max(0,8-left.length-right.length)).fill('0'),...right]:left;
  network=groups.slice(0,4).map(group=>parseInt(group,16).toString(16)).join(':');
 }
 return hashed('network:'+network);
}
export async function hashed(text:string){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
