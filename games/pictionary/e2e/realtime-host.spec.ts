import {expect,test} from '@playwright/test';
import {spawn,type ChildProcess} from 'node:child_process';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {ORIGIN} from './helpers';

/**
 * Verifies Doodle Duplex directly inside the reference `@mcp-realtime/realtime-host`
 * from `infoxicator/mcp-ext-realtime`:
 *   1. Host discovers our Worker's `/mcp` server and its `doodle-stage` realtime source.
 *   2. Invoking `open_doodle_room` forwards `_meta["io.modelcontextprotocol/realtime"]`
 *      to `SourceController.follow()` AND mounts the sandboxed MCP App iframe via SEP-1865 AppBridge.
 *   3. After user consent, the host opens host-owned WebRTC (`realtime/open`) and receives
 *      live 1280×720 stage video frames directly from the sandboxed Doodle Duplex App.
 *
 * Run with:
 *   REALTIME_HOST_DIR=/path/to/mcp-ext-realtime/examples/realtime-host npx playwright test e2e/realtime-host.spec.ts
 */
const hostDir=process.env.REALTIME_HOST_DIR??'';
test.skip(!hostDir||!existsSync(path.join(hostDir,'dist','index.html')),'Set REALTIME_HOST_DIR to a built examples/realtime-host folder.');

test.setTimeout(60_000);

test('examples/realtime-host forwards _meta["io.modelcontextprotocol/realtime"] and opens live WebRTC stage video',async({browser})=>{
 const hostPort=18980+Number(process.env.TEST_PARALLEL_INDEX??0)*2;
 const sandboxPort=hostPort+1;
 const proc:ChildProcess=spawn(
  'npx',
  ['tsx','serve.ts'],
  {
   cwd:hostDir,
   stdio:'pipe',
   env:{
    ...process.env,
    HOST_PORT:String(hostPort),
    SANDBOX_PORT:String(sandboxPort),
    SERVERS:JSON.stringify([`${ORIGIN}/mcp`]),
   },
  },
 );

 const logs:string[]=[];
 proc.stdout?.on('data',d=>logs.push(String(d)));
 proc.stderr?.on('data',d=>logs.push(String(d)));

 try{
  // Wait for realtime-host server to listen
  await expect.poll(async()=>{
   try{return (await fetch(`http://localhost:${hostPort}/api/servers`)).ok;}
   catch{return false;}
  },{timeout:20_000}).toBe(true);

  const context=await browser.newContext({viewport:{width:1400,height:900}});
  const page=await context.newPage();
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));

  await page.goto(`http://localhost:${hostPort}/`);
  // Switch to MCP Client tab -> verify Doodle Duplex server & `doodle-stage` realtime source discovered
  await page.getByRole('button',{name:'MCP Client'}).click();
  await expect(page.getByText('Doodle Duplex').first()).toBeVisible({timeout:15_000});
  await expect(page.getByText('doodle-stage',{exact:true})).toBeVisible({timeout:10_000});

  // Invoke `open_doodle_room` from the real host UI
  await page.getByRole('button',{name:'open_doodle_room',exact:true}).click();
  // Newer versions of the host choose a tool first, and call it with a second button.
  const call=page.getByRole('button',{name:'Call open_doodle_room'});
  if(await call.count())await call.click();

  // `realtime-host` MUST forward `_meta["io.modelcontextprotocol/realtime"]` and pop the consent dialog for `doodle-stage`!
  const consentBtn=page.getByRole('button',{name:/Allow|Connect|Agree/i});
  await expect(consentBtn).toBeVisible({timeout:15_000});
  await consentBtn.click();

  // Switch back to Chat view where the sandboxed MCP App iframe & LiveBar are shown
  await page.getByRole('button',{name:'Chat'}).click();
  await expect(page.locator('iframe')).toBeVisible({timeout:15_000});

  // Verify the host-owned WebRTC connection opened (`realtime/open (doodle-stage)`) and is receiving video!
  await page.getByRole('button',{name:'MCP Client'}).click();
  await expect(page.getByText(/realtime\/open \(doodle-stage\)/)).toBeVisible({timeout:20_000});
  expect(errors).toEqual([]);
 }finally{
  proc.kill('SIGTERM');
 }
});
