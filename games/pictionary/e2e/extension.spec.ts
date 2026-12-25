/**
 * The whole way, with the real extension: the App in ChatGPT asks for a connection, the user clicks Attach, and
 * the canvas arrives in the empty video line of Voice. chatgpt.com is a stand-in, so this cannot show that the
 * real site still works the same way.
 *
 *   POLYFILL_DIR=/path/to/extensions/chatgpt-channels-polyfill npm run test:e2e
 */
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium,expect,test,type Page} from '@playwright/test';
import {build} from 'vite';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {rpc,say,tool} from './helpers';

const extension=process.env.POLYFILL_DIR??'';
test.skip(!extension||!existsSync(path.join(extension,'manifest.json')),'Set POLYFILL_DIR to the chatgpt-channels-polyfill folder.');

const PAGE=`<!doctype html><meta charset="utf-8"><title>Stand-in</title>
<style>body{font:15px system-ui;margin:16px;width:1010px}#prompt-textarea{border:1px solid #999;min-height:40px}#voice{width:480px;height:270px;background:#000}</style>
<div id="chat"></div><form onsubmit="return false"><textarea id="prompt-textarea"></textarea><button data-testid="send-button" type="button">Send</button></form>
<video id="voice" autoplay muted playsinline></video><script>
window.sent=[];document.querySelector('[data-testid=send-button]').onclick=()=>{const box=document.querySelector('#prompt-textarea');sent.push(box.value);box.value='';};</script>`;

test.setTimeout(75_000);
test.describe.configure({mode:'parallel'});
/** Opens the game as an App on the stand-in for chatgpt.com. */
async function inChatGPT(widget:()=>Promise<string>,play:(page:Page,opened:Awaited<ReturnType<typeof tool>>,errors:string[])=>Promise<void>){
 const html=await widget();
 const bundle=await build({configFile:false,logLevel:'silent',build:{write:false,minify:false,lib:{entry:path.resolve('e2e/stand-in/host.ts'),formats:['es'],fileName:'host'}}});
 const code=(Array.isArray(bundle)?bundle[0]:bundle as any).output[0].code as string;
 const profile=mkdtempSync(path.join(tmpdir(),'doodle-e2e-'));
 const browser=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:true,viewport:{width:1400,height:1250},
  args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--autoplay-policy=no-user-gesture-required',
   // The App of a deployed game talks to a public address. Chrome keeps public pages away from localhost.
   '--disable-features=LocalNetworkAccessChecks,WebRtcHideLocalIpsWithMdns']});
 try{
  await browser.route('https://chatgpt.com/**',route=>route.request().url().endsWith('/host.js')
   ?route.fulfill({contentType:'text/javascript',body:code}):route.fulfill({contentType:'text/html; charset=utf-8',body:PAGE}));
  const page=await browser.newPage(),errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  if(process.env.DEBUG_PAGE)page.on('console',m=>console.log(m.type(),m.text().slice(0,300)));
  await page.goto('https://chatgpt.com/');
  await page.addScriptTag({url:'https://chatgpt.com/host.js',type:'module'});

  // ChatGPT calls the tool and shows its App.
  const opened=await tool('open_doodle_room');
  await page.evaluate(([html,result])=>(window as any).openApp(html,result),[html,opened] as const);
  await play(page,opened,errors);
 }finally{await browser.close();rmSync(profile,{recursive:true,force:true});}
}
/** The page that a deployed server gives to ChatGPT. */
const served=async()=>{
 const {resources}=(await rpc('resources/list')).result as {resources:{uri:string}[]},{uri}=resources.find(r=>r.uri.startsWith('ui://'))!;
 return (await rpc('resources/read',{uri})).result.contents[0].text as string;
};
/** A development build. On HTTPS, tldraw needs a licence key for the other one. */
async function development(){
 const dir=mkdtempSync(path.join(tmpdir(),'doodle-build-'));
 try{
  await promisify(execFile)('npx',['vite','build','--outDir',dir],{env:{...process.env,NODE_ENV:'development'}});
  return readFileSync(path.join(dir,'index.html'),'utf8').replace('<html','<html data-mcp-app');
 }finally{rmSync(dir,{recursive:true,force:true});}
}

test('without a tldraw licence key, a public page says why the canvas is gone',()=>inChatGPT(served,async page=>{
 await expect(page.frameLocator('#app').locator('#notice')).toContainText('licence key',{timeout:15_000});
}));
test('a game in ChatGPT: attach, see the canvas in Voice, guess in the call, and draw',()=>inChatGPT(development,async(page,opened,errors)=>{
  const {seat}=opened.structuredContent;
  const app=page.frameLocator('#app'),hud=page.locator('#mcp-channels-hud-root');
  await expect(app.locator('#lobby')).toBeVisible();
  await expect(app.locator('#step-video span')).toContainText('Waiting for the host to connect the stage video');

  // The user attaches it, starts Voice, and lets the game speak first.
  await page.evaluate(()=>(window as any).startVoice());
  // The extension may open its panel by itself, and then the pill goes away.
  const attach=hud.locator('#btn-signal-attach');
  await expect(async()=>{
   if(!await attach.isVisible())await hud.locator('#pill').click({timeout:500});
   await attach.click({timeout:1000});
  }).toPass({timeout:15_000});
  await expect(app.locator('#step-video')).toHaveClass(/done/,{timeout:15_000});
  // What this game sends. ChatGPT's own encoder then chooses the size for its call.
  const received=()=>hud.locator('#mcp-channels-hud-video').evaluate((v:HTMLVideoElement)=>[v.videoWidth,v.videoHeight]);
  await expect.poll(received,{timeout:15_000}).toEqual([1280,720]);
  const size=()=>page.evaluate(()=>{const v=document.querySelector<HTMLVideoElement>('#voice')!;return v.videoWidth>=640&&Math.abs(v.videoWidth/v.videoHeight-16/9)<.02&&v.getVideoPlaybackQuality().totalVideoFrames>5;});
  await expect.poll(size,{timeout:15_000}).toBe(true);
  await hud.locator('#check-speaks').check();
  const sent=()=>page.evaluate(()=>(window as any).sent as string[]);
  await expect.poll(async()=>(await sent())[0]??'',{timeout:25_000}).toContain(seat);

  // The person draws in the App. The ink is in what Voice receives.
  const dark=()=>page.evaluate(()=>{
   const v=document.querySelector<HTMLVideoElement>('#voice')!,c=document.createElement('canvas');c.width=640;c.height=360;
   const x=c.getContext('2d')!;x.drawImage(v,0,0,640,360);const {data}=x.getImageData(0,0,640,360);
   let n=0;for(let i=0;i<data.length;i+=4)if(data[i]+data[i+1]+data[i+2]<380)n++;return n;
  });
  await app.locator('[data-deck=draw]').click();
  await app.locator('#start').click();
  const word=(await app.locator('#mask.known').getAttribute('aria-label'))!;
  await expect.poll(dark).toBe(0);
  const box=(await app.locator('#board').boundingBox())!;
  await page.mouse.move(box.x+200,box.y+100);await page.mouse.down();await page.mouse.move(box.x+450,box.y+250,{steps:12});await page.mouse.up();
  await expect.poll(dark).toBeGreaterThan(300);
  await expect(app.locator('#hud-video')).toHaveText(/1[2-7] fps canvas/);
  await page.screenshot({path:'test-results/in-chatgpt.png'});

  // Mid-call, ChatGPT calls a tool, and the App shows it.
  expect((await sent()).join().toLowerCase()).not.toContain(word.toLowerCase());
  expect(say(await tool('submit_guess',{word,seat}))).toContain('Correct');
  await expect(app.locator('#banner .word')).toHaveText(word);
  await app.locator('#skip').click();
  await expect.poll(async()=>(await sent()).at(-1),{timeout:20_000}).toContain('your turn to perform');
  const {word:secret}=(await tool('get_my_prompt',{seat})).structuredContent;
  await tool('draw_shape',{seat,kind:'circle',x:500,y:500,r:300,strokeWidth:30});
  await expect(app.locator('#pen.ai svg')).toBeVisible();
  // It can check its own drawing in the video.
  await expect.poll(dark).toBeGreaterThan(1500);
  expect((await sent()).join().toLowerCase()).not.toContain(secret.toLowerCase());
  expect(errors).toEqual([]);
}));
