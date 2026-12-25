import {expect,test,type Page} from '@playwright/test';
import {hostRoom,open,rpc,say,scribble,secret,tool} from './helpers';

/** Host-owned WebRTC client following `io.modelcontextprotocol/realtime` (`realtime/open` & `realtime/close`). */
async function watch(page:Page,params?:Record<string,string>){
 await page.exposeFunction('openStage',async(offer:string)=>(await rpc('realtime/open',{sourceId:'doodle-stage',profile:'webrtc',offer,...(params?{params}:{})})));
 await page.goto('/health');
 return page.evaluate(async()=>{
  const peer=new RTCPeerConnection(),messages:string[]=[];
  peer.addTransceiver('video',{direction:'recvonly'});
  const channel=peer.createDataChannel('mcp-realtime');channel.onmessage=({data})=>messages.push(data);
  const video=document.createElement('video');video.muted=true;video.autoplay=true;
  peer.ontrack=({track})=>{video.srcObject=new MediaStream([track]);};
  Object.assign(window,{messages,video,peer});document.body.append(video);
  await peer.setLocalDescription();
  await new Promise<void>(resolve=>{setTimeout(resolve,1500);peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')resolve();};});
  const reply=await (window as any).openStage(peer.localDescription!.sdp);
  (window as any).connectionId=reply.result?.connectionId;
  if(reply.error)return reply.error.message as string;
  await peer.setRemoteDescription({type:'answer',sdp:reply.result.answer});
  return 'ok';
 });
}
const seen=(page:Page)=>page.evaluate(()=>{
 const video=(window as any).video as HTMLVideoElement,canvas=document.createElement('canvas');
 canvas.width=video.videoWidth;canvas.height=video.videoHeight;
 if(!canvas.width)return {width:0,height:0,dark:0,frames:0};
 const context=canvas.getContext('2d')!;context.drawImage(video,0,0);
 const {data}=context.getImageData(0,0,canvas.width,canvas.height);
 let dark=0;for(let i=0;i<data.length;i+=4)if(data[i]+data[i+1]+data[i+2]<380)dark++;
 return {width:canvas.width,height:canvas.height,dark,frames:video.getVideoPlaybackQuality().totalVideoFrames};
});
const messages=(page:Page)=>page.evaluate(()=>(window as any).messages as string[]);

test('the live stage reaches the host as 1280×720 WebRTC video at ~15 fps with zero prompt leaks',async({browser})=>{
 const host=await open(browser),viewer=await open(browser),{seat}=await hostRoom(host.page,'Alex');
 const {result:{sources}}=await rpc('realtime/list');
 expect(sources).toMatchObject([{id:'doodle-stage',profiles:['webrtc'],media:[{kind:'video',direction:'server-to-host'}],data:['app'],stateResource:'doodle://game/state'}]);
 expect(await watch(viewer.page)).toBe('ok');
 await expect(host.page.locator('#step-video')).toHaveClass(/done/);
 await expect.poll(async()=>(await seen(viewer.page)).width).toBe(1280);
 expect(JSON.parse((await messages(viewer.page))[0]).payload).toMatchObject({type:'voice:say',brief:true});

 // Link test: number appears ONLY in video, never in messages.
 const title=(await seen(viewer.page)).dark;
 await host.page.click('#link-details summary');
 await host.page.click('#link-check');
 await expect.poll(async()=>(await seen(viewer.page)).dark).toBeGreaterThan(title*2);
 const code=JSON.parse(host.frames.findLast(f=>f.startsWith('{"t":"check"'))!).check.code;
 await expect.poll(async()=>(await messages(viewer.page)).at(-1)).toContain('Link test');
 expect((await messages(viewer.page)).join()).not.toContain(code);
 expect((await tool('link_check',{seat,code:'1'})).isError).toBe(true);
 expect(say(await tool('link_check',{seat,code}))).toContain('Correct');
 await expect(host.page.locator('#step-tools')).toHaveClass(/done/);

 await host.page.click('[data-deck=draw]');
 await host.page.click('#start');
 const word=await secret(host.page);
 await expect.poll(async()=>(await seen(viewer.page)).dark).toBe(0);
 await scribble(host.page);
 await expect.poll(async()=>(await seen(viewer.page)).dark).toBeGreaterThan(3000);
 await viewer.page.waitForTimeout(400);
 const one=(await seen(viewer.page)).dark;
 await scribble(host.page,[[.2,.8],[.8,.8]]);
 await expect.poll(async()=>(await seen(viewer.page)).dark).toBeGreaterThan(one+3000);
 await host.page.click('#undo');
 await expect.poll(async()=>Math.abs((await seen(viewer.page)).dark-one)).toBeLessThan(400);
 await host.page.mouse.move(5,5);

 const start=(await seen(viewer.page)).frames;await viewer.page.waitForTimeout(3000);
 const fps=((await seen(viewer.page)).frames-start)/3;
 expect(fps).toBeGreaterThan(10);expect(fps).toBeLessThan(20);
 await expect(host.page.locator('#hud-video')).toHaveText(/→ Stage \(WebRTC\): 1[1-8] fps canvas/);
 const said=await messages(viewer.page);
 expect(said.join('\n').toLowerCase()).not.toContain(word.toLowerCase());

 // Close via `realtime/close`.
 const connectionId=await viewer.page.evaluate(()=>(window as any).connectionId as string);
 expect((await rpc('realtime/close',{connectionId:connectionId.slice(0,8)+crypto.randomUUID()})).error).toBeTruthy();
 expect((await rpc('realtime/close',{connectionId})).result).toBeTruthy();
 await expect.poll(async()=>(await messages(viewer.page)).at(-1)).toContain('"kind":"ended"');
 await expect(host.page.locator('#hud-video')).toHaveText('→ Stage (WebRTC): off');
 expect(host.errors).toEqual([]);
});

test('refuses a wrong room key on realtime/open',async({browser})=>{
 const host=await open(browser),{code}=await hostRoom(host.page,'Alex'),other=await open(browser);
 expect(await watch(other.page,{room:code,key:'WRONGWRONGWRONG'})).toContain('does not exist');
});
