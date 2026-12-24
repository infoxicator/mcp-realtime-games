import {expect,test,type Page} from '@playwright/test';
import {hostRoom,open,rpc,say,scribble,secret,tool} from './helpers';

/** Does what the extension does on chatgpt.com: makes the offer, sends it over MCP, and plays the video. */
async function watch(page:Page,params?:Record<string,string>){
 await page.exposeFunction('openCanvas',async(offer:string)=>(await rpc('realtime/open',{sourceId:'doodle-canvas',profile:'webrtc',offer,...(params?{params}:{})})));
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
  const reply=await (window as any).openCanvas(peer.localDescription!.sdp);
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

test('the live canvas reaches ChatGPT as 1280×720 video at about 15 fps, with nothing about the word',async({browser})=>{
 const host=await open(browser),chatgpt=await open(browser),{seat}=await hostRoom(host.page);
 const {result:{sources}}=await rpc('realtime/list');
 expect(sources).toMatchObject([{id:'doodle-canvas',profiles:['webrtc'],media:[{kind:'video',direction:'server-to-host'}],data:['app'],stateResource:'doodle://game/state'}]);
 // Without a room, it is the one that somebody hosts on this network, for a game in another tab.
 expect(await watch(chatgpt.page)).toBe('ok');
 await expect(host.page.locator('#step-video')).toHaveClass(/done/);
 await expect.poll(async()=>(await seen(chatgpt.page)).width).toBe(1280);
 expect(JSON.parse((await messages(chatgpt.page))[0]).payload).toMatchObject({type:'voice:say',brief:true});

 // The link test: the number is in the video, and no message names it.
 const title=(await seen(chatgpt.page)).dark;
 await host.page.click('#link-check');
 await expect.poll(async()=>(await seen(chatgpt.page)).dark).toBeGreaterThan(title*2);
 const code=JSON.parse(host.frames.findLast(f=>f.startsWith('{"t":"check"'))!).check.code;
 await expect.poll(async()=>(await messages(chatgpt.page)).at(-1)).toContain('Link test');
 expect((await messages(chatgpt.page)).join()).not.toContain(code);
 expect((await tool('link_check',{seat,code:'1'})).isError).toBe(true);
 expect(say(await tool('link_check',{seat,code}))).toContain('Correct');
 await expect(host.page.locator('#step-tools')).toHaveClass(/done/);

 await host.page.click('#start');
 const word=await secret(host.page);
 await expect.poll(async()=>(await seen(chatgpt.page)).dark).toBe(0);
 await scribble(host.page);
 // The same drawing as on the screen, also after an undo.
 await expect.poll(async()=>(await seen(chatgpt.page)).dark).toBeGreaterThan(3000);
 // The video is a moment behind.
 await chatgpt.page.waitForTimeout(500);
 const one=(await seen(chatgpt.page)).dark;
 await scribble(host.page,[[.2,.8],[.8,.8]]);
 await expect.poll(async()=>(await seen(chatgpt.page)).dark).toBeGreaterThan(one+3000);
 await host.page.click('#undo');
 await expect.poll(async()=>Math.abs((await seen(chatgpt.page)).dark-one)).toBeLessThan(400);
 await host.page.mouse.move(5,5);

 // The rate holds while nothing moves, because a still canvas would send no frames.
 const start=(await seen(chatgpt.page)).frames;await chatgpt.page.waitForTimeout(4000);
 const fps=((await seen(chatgpt.page)).frames-start)/4;
 expect(fps).toBeGreaterThan(12);expect(fps).toBeLessThan(18);
 await expect(host.page.locator('#hud-video')).toHaveText(/→ Video \(WebRTC\): 1[3-7] fps canvas/);
 await chatgpt.page.waitForTimeout(6000);
 const said=await messages(chatgpt.page);
 expect(said.join('\n')).toContain('Look at your video again');
 expect(said.join('\n').toLowerCase()).not.toContain(word.toLowerCase());
 expect(said.every(m=>JSON.parse(m).kind==='app'&&JSON.parse(m).payload.type==='voice:say')).toBe(true);

 // The host ends it with the extension's own method, and is told that it has ended.
 const connectionId=await chatgpt.page.evaluate(()=>(window as any).connectionId as string);
 expect((await rpc('realtime/close',{connectionId:connectionId.slice(0,8)+crypto.randomUUID()})).error).toBeTruthy();
 expect((await rpc('realtime/close',{connectionId})).result).toBeTruthy();
 await expect.poll(async()=>(await messages(chatgpt.page)).at(-1)).toContain('"kind":"ended"');
 await expect(host.page.locator('#hud-video')).toHaveText('→ Video (WebRTC): off');
 expect(host.errors).toEqual([]);
});

test('refuses a wrong key',async({browser})=>{
 const host=await open(browser),{code}=await hostRoom(host.page),other=await open(browser);
 expect(await watch(other.page,{room:code,key:'WRONGWRONGWRONG'})).toContain('does not exist');
});
