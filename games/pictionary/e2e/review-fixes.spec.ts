import {expect,test} from '@playwright/test';
import {attachStageVideo,breathe,hostRoom,ink,joinRoom,open,ORIGIN,rpc,scribble,secret,tool} from './helpers';

test('only the host key makes a room the one that a canvas on this network attaches to',async({browser})=>{
 const host=await open(browser),stranger=await open(browser);
 await hostRoom(host.page,'Rightful host');
 const attached=async()=>{
  const [{stateResource}]=(await rpc('realtime/list')).result.sources;
  return (await rpc('resources/read',{uri:stateResource})).result.contents[0].text as string;
 };
 await expect.poll(attached).toContain('Rightful host');
 const other=(await (await fetch(ORIGIN+'/api/rooms',{method:'POST'})).json() as {code:string}).code;
 expect((await fetch(`${ORIGIN}/api/rooms/${other}/ws?host`)).status).toBe(426);
 expect(await attached()).toContain('Rightful host');
 await stranger.page.goto('/health');
 // A guest, and somebody with a wrong key.
 for(const hostKey of [undefined,'WRONG'])expect(await stranger.page.evaluate(({url,hostKey})=>new Promise(resolve=>{
  const ws=new WebSocket(url);
  ws.onopen=()=>ws.send(JSON.stringify({t:'hello',name:'Stranger',hostKey}));
  ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.t==='view')resolve('joined');};
 }),{url:`${ORIGIN.replace('http','ws')}/api/rooms/${other}/ws?host`,hostKey})).toBe('joined');
 await breathe();
 const now=await attached();
 expect(now).toContain('Rightful host');expect(now).not.toContain('Stranger');
});

test('a refused AI guess never shows the answer to people who still guess',async({browser})=>{
 const host=await open(browser),guest=await open(browser),rtc=await open(browser);
 const {code,seat}=await hostRoom(host.page,'Host');
 await joinRoom(guest.page,code,'Guest');
 await attachStageVideo(rtc.page);
 await host.page.click('[data-deck=draw]');
 await host.page.click('#start');
 const word=await secret(host.page);
 await scribble(host.page);
 const guess=(text:string)=>tool('submit_guess',{word:text,turn:1,seat});
 expect((await guess('zeppelin')).structuredContent.correct).toBe(false);
 expect((await guess(word)).isError,'too fast').toBe(true);
 await breathe();
 expect((await guess(`red blue green pink ${word}`)).isError,'too long').toBe(true);
 await breathe();
 expect((await guess(word)).structuredContent.correct).toBe(true);
 await breathe();
 expect((await guess(word)).isError,'closed').toBe(true);
 const log=()=>guest.frames.map(f=>JSON.parse(f)).filter(m=>m.t==='cmd'&&m.name==='submit_guess').map(m=>m.detail);
 await expect.poll(log).toEqual(['"zeppelin"','"•••••"','"•••••"','"•••••" ✓','"•••••"']);
 await expect(guest.page.locator('#guess')).toBeVisible();
});

test('a new game starts on an empty board, also when the last one ended on turn 1',async({browser})=>{
 const host=await open(browser),guest=await open(browser);
 const {code}=await hostRoom(host.page,'Host');
 await joinRoom(guest.page,code,'Guest');
 await host.page.click('[data-deck=draw]');
 await host.page.click('#start');
 await scribble(host.page);
 for(const {page} of [host,guest])await expect.poll(async()=>(await ink(page)).shapes).toBe(1);
 await host.page.click('#end');
 for(const {page} of [host,guest])await expect(page.locator('body')).toHaveAttribute('data-phase','finished');
 await host.page.click('#again');
 for(const {page} of [host,guest]){
  await expect(page.locator('body')).toHaveAttribute('data-phase','drawing');
  await expect.poll(async()=>(await ink(page)).shapes).toBe(0);
 }
 // Marks of the new game stay after a reload.
 const artist=await host.page.locator('#board.mine').count()?host.page:guest.page;
 await scribble(artist);
 for(const {page} of [host,guest])await expect.poll(async()=>(await ink(page)).shapes).toBe(1);
 await artist.reload();
 await expect.poll(async()=>(await ink(artist)).shapes).toBe(1);
 expect([...host.errors,...guest.errors]).toEqual([]);
});
