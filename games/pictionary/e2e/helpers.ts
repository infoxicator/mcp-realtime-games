import {expect,type Browser,type Page} from '@playwright/test';

export const PORT=18861+Number(process.env.TEST_PARALLEL_INDEX??0);
export const ORIGIN=`http://localhost:${PORT}`;
let id=1;
/** One MCP request, the way ChatGPT and the extension send it. */
export async function rpc(method:string,params:unknown={}){
 const response=await fetch(ORIGIN+'/mcp',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:id++,method,params})});
 const text=await response.text();
 return JSON.parse(text.match(/^data: (.*)$/m)?.[1]??text) as {result?:any;error?:{message:string}};
}
export async function tool(name:string,args:Record<string,unknown>={},meta?:Record<string,unknown>){
 const {result,error}=await rpc('tools/call',{name,arguments:args,...(meta?{_meta:meta}:{})});
 if(error)throw new Error(error.message);
 return result as {content:{text:string}[];structuredContent?:any;isError?:boolean;_meta?:any};
}
export const say=(result:{content:{text:string}[]})=>result.content.map(c=>c.text).join('\n');

/** Everything that the server sends to a page. */
export function listen(page:Page){
 const frames:string[]=[];
 page.on('websocket',ws=>ws.on('framereceived',({payload})=>frames.push(String(payload))));
 return frames;
}
export async function open(browser:Browser,options:Parameters<Browser['newContext']>[0]={}){
 const context=await browser.newContext(options),page=await context.newPage(),frames=listen(page),errors:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));
 return {page,frames,errors};
}
export async function hostRoom(page:Page,name='Ruben'){
 await page.goto('/');
 await page.fill('#home-name',name);
 await page.click('#home-create');
 await expect(page.locator('#lobby')).toBeVisible();
 return {code:(await page.locator('#lobby-code').textContent())!,seat:await page.inputValue('#seat')};
}
export async function joinRoom(page:Page,code:string,name:string){
 await page.goto('/room/'+code);
 await page.fill('#home-name',name);
 await page.click('#home-join');
 await expect(page.locator('#lobby')).toBeVisible();
}
/** Opens a live WebRTC receiver via `realtime/open` so the room has genuine stage video connected. */
export async function attachStageVideo(page:Page){
 await page.exposeFunction('openStageRtcHelper',async(offer:string)=>rpc('realtime/open',{sourceId:'doodle-stage',profile:'webrtc',offer}));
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
  const reply=await (window as any).openStageRtcHelper(peer.localDescription!.sdp);
  if(reply.error)return reply.error.message as string;
  await peer.setRemoteDescription({type:'answer',sdp:reply.result.answer});
  return 'ok';
 });
 expect(status).toBe('ok');
}
export const secret=(page:Page)=>page.locator('#mask.known').getAttribute('aria-label') as Promise<string>;
/** What tldraw shows: how much there is, and the exact outlines, to compare two screens. */
export const ink=(page:Page)=>page.evaluate(()=>{
 const shapes=[...document.querySelectorAll('#board .tl-shape')].map(shape=>shape.getAttribute('data-shape-id')+[...shape.querySelectorAll('path')].map(p=>`${p.getAttribute('fill')} ${p.getAttribute('d')}`).join()).sort();
 return {shapes:shapes.length,marks:shapes.join('').length,look:shapes.join('\n')};
});
export async function scribble(page:Page,points:[number,number][]=[[.3,.3],[.5,.6],[.7,.3]]){
 await expect(page.locator('#board.mine .tl-canvas')).toBeVisible();
 const box=(await page.locator('#board').boundingBox())!,at=([x,y]:[number,number])=>[box.x+box.width*x,box.y+box.height*y] as const;
 await page.mouse.move(...at(points[0]));await page.mouse.down();
 for(const point of points.slice(1))await page.mouse.move(...at(point),{steps:14});
 await page.mouse.up();
}
/** Skips turns until ChatGPT or a person draws. */
export async function until(host:Page,who:'ai'|'human'){
 const body=host.locator('body');
 await expect(body).toHaveAttribute('data-phase','drawing');
 while(await body.getAttribute('data-drawer')!==who){
  await host.click('#skip');await expect(body).toHaveAttribute('data-phase','reveal');
  await host.click('#skip');await expect(body).toHaveAttribute('data-phase','drawing');
 }
}
/** A player may guess again after a moment. */
export const breathe=()=>new Promise(resolve=>setTimeout(resolve,450));
export const BICYCLE=[
 {type:'shape',kind:'circle',x:260,y:640,r:170,color:'black',strokeWidth:14},
 {type:'shape',kind:'circle',x:760,y:640,r:170,color:'black',strokeWidth:14},
 {type:'stroke',points:[{x:260,y:640},{x:410,y:360},{x:690,y:360},{x:500,y:640},{x:260,y:640}],color:'red',width:14},
 {type:'stroke',points:[{x:410,y:360},{x:500,y:640}],color:'red',width:14},
 {type:'stroke',points:[{x:760,y:640},{x:680,y:290},{x:760,y:250},{x:820,y:290}],color:'red',width:14},
 {type:'shape',kind:'ellipse',x:400,y:330,rx:70,ry:20,color:'black',fill:'brown'},
];
