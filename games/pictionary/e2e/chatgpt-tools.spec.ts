import {expect,test} from '@playwright/test';
import {attachStageVideo,BICYCLE,breathe,ORIGIN,hostRoom,ink,joinRoom,open,rpc,say,scribble,secret,tool,until} from './helpers';

test('AI guesses what a person draws, gets zero leaks, and handles retried calls safely',async({browser})=>{
 const host=await open(browser),rtc=await open(browser),{seat}=await hostRoom(host.page,'Alex');
 const lobby=await tool('get_game_state',{seat});
 expect(lobby.structuredContent.phase).toBe('lobby');
 await host.page.selectOption('#set-deck','draw');
 // Truthful P0 readiness: tools alone do NOT enable a visual game or light up live stage video!
 await expect(host.page.locator('#step-video')).not.toHaveClass(/done/);
 await expect(host.page.locator('#start')).toBeDisabled();
 // Attach live WebRTC stage video -> now AI seat is genuinely ready!
 await attachStageVideo(rtc.page);
 await expect(host.page.locator('#step-video')).toHaveClass(/done/);
 await expect(host.page.locator('#start')).toBeEnabled();
 await host.page.click('#start');
 const word=await secret(host.page);
 await scribble(host.page);await scribble(host.page,[[.2,.2],[.4,.8]]);

 const answers=[
  await tool('get_game_state',{seat}),
  await tool('submit_guess',{word:'zeppelin',turn:1,seat}),
  await tool('get_my_prompt',{turn:1,seat}),
  await tool('draw_stroke',{turn:1,seat,points:[{x:0,y:0},{x:9,y:9}]}),
  await tool('perform_pose_sequence',{turn:1,seat,frames:[{ms:400,pose:{}},{ms:400,pose:{lean:10}}]}),
  await tool('shape_clay',{turn:1,seat,pieces:[{shape:'ball',color:0,x:50,y:50,size:10}]}),
  await tool('lock_answer',{turn:1,seat,text:'zeppelin'}),
 ];
 const heard=JSON.stringify(answers).toLowerCase();
 expect(heard).not.toContain(word.toLowerCase());
 expect(heard).not.toMatch(/"pts"|"points":\[|letters|mask/);
 expect(answers.map(a=>Boolean(a.isError))).toEqual([false,false,true,true,true,true,true]);
 await expect(host.page.locator('#feed .ai')).toContainText('zeppelin');
 await host.page.click('#hud-toggle');
 await expect(host.page.locator('#hud-log')).toContainText('submit_guess("zeppelin")');
 await expect(host.page.locator('#hud-log .ack.done').first()).toHaveText(/↑ WS ACK #\d+: \d+ ms/);

 // Stale turn guess is rejected
 const stale=await tool('submit_guess',{word,turn:99,seat});
 expect(stale.isError).toBe(true);

 await breathe();
 const right=await tool('submit_guess',{word:`a ${word}`,turn:1,seat,callId:'guess-win-1'});
 expect(right.structuredContent).toMatchObject({correct:true});
 const pts=right.structuredContent.points;
 expect(pts).toBeGreaterThan(400);

 // Retrying the same callId returns the cached result without double-scoring!
 const retry=await tool('submit_guess',{word:`a ${word}`,turn:1,seat,callId:'guess-win-1'});
 expect(retry.structuredContent.points).toBe(pts);
 await expect(host.page.locator('#players .ai b')).toHaveText(String(pts));
 await expect(host.page.locator('#banner .word')).toHaveText(word);
 expect(host.errors).toEqual([]);
});

test('AI draws live on every screen with cyan pen, and its word stays secret',async({browser})=>{
 const [host,guest,rtc]=[await open(browser),await open(browser),await open(browser)],{code,seat}=await hostRoom(host.page,'Alex');
 await joinRoom(guest.page,code,'Ada');
 await attachStageVideo(rtc.page);
 await expect(host.page.locator('#step-video')).toHaveClass(/done/);
 await tool('get_game_state',{seat});
 await host.page.selectOption('#set-deck','draw');
 await host.page.click('#start');await until(host.page,'ai');
 await expect(guest.page.locator('#prompt-label')).toContainText('GPT Live 1.2 is preparing');
 expect(say(await tool('draw_shape',{seat,kind:'circle',x:500,y:500,r:50}))).toContain('get_my_prompt');
 const {word,turn}=(await tool('get_my_prompt',{seat})).structuredContent;
 await expect(host.page.locator('#timer')).toBeVisible();

 // Half of a shape is rejected atomically.
 const wrong=await tool('draw_many',{seat,turn,items:[BICYCLE[0],{type:'shape',kind:'line',x1:0,y1:0}]});
 expect(wrong.isError).toBe(true);expect(say(wrong)).toContain('x2');
 expect((await ink(host.page)).marks).toBe(0);

 const drawn=await tool('draw_many',{seat,turn,items:BICYCLE});
 expect(drawn.structuredContent.shapes).toBe(6);
 await expect(guest.page.locator('#pen.ai b')).toHaveText('GPT Live 1.2');
 const steps:number[]=[],places=new Set<string>();
 for(let i=0;i<14;i++){steps.push((await ink(guest.page)).marks);places.add(await guest.page.locator('#pen').getAttribute('style')??'');await guest.page.waitForTimeout(90);}
 expect(new Set(steps).size,`ink over time: ${steps}`).toBeGreaterThan(8);
 expect(places.size).toBeGreaterThan(8);
 expect(steps.every((v,i)=>!i||v>=steps[i-1])).toBe(true);
 await host.page.click('#hud-toggle');
 await expect(host.page.locator('#hud-log')).toContainText(/← WS Cmd #\d+: draw_many/);
 for(const {page} of [host,guest])await expect(page.locator('#pen')).toHaveAttribute('hidden','',{timeout:15_000});
 const done=await ink(host.page);expect(await ink(guest.page)).toEqual(done);

 expect(done.shapes).toBe(6);
 const nowhere=await tool('fill_region',{seat,turn,x:950,y:60,color:'yellow'});
 expect(nowhere.isError).toBe(true);expect(say(nowhere)).toContain('closed');
 await tool('fill_region',{seat,turn,x:180,y:640,color:'yellow'});
 await expect.poll(async()=>(await ink(guest.page)).look).toContain('#ffd23f');
 await tool('undo',{seat,turn});
 await expect.poll(()=>ink(guest.page)).toEqual(done);
 await tool('clear_canvas',{seat,turn});
 await expect.poll(async()=>(await ink(guest.page)).marks).toBe(0);

 for(const {frames} of [host,guest])expect(frames.join('\n').toLowerCase()).not.toContain(word.toLowerCase());
 // Equal scoring: no host-only free-points shortcut!
 await expect(host.page.locator('#got-it')).toHaveCount(0);

 await guest.page.fill('#guess-text',word);await guest.page.press('#guess-text','Enter');
 await expect(guest.page.locator('#guess')).toBeHidden();
 expect(host.frames.join('\n').toLowerCase()).not.toContain(word.toLowerCase());
 await host.page.fill('#guess-text',word);await host.page.press('#guess-text','Enter');
 for(const {page} of [host,guest])await expect(page.locator('#banner .word')).toHaveText(word);
 expect([...host.errors,...guest.errors]).toEqual([]);
});

test('MCP: five-mode tools, realtime source reference _meta, permissions, and state resource',async()=>{
 const {result:{tools}}=await rpc('tools/list');
 expect(tools.map((t:{name:string})=>t.name).sort()).toEqual([
  'clear_canvas','draw_many','draw_shape','draw_stroke','fill_region',
  'get_game_state','get_my_prompt','link_check','lock_answer',
  'open_doodle_room','perform_pose_sequence','set_timer','shape_clay','submit_guess','undo',
 ]);
 const meta={'openai/session':'v1/test-'+Math.random()};
 const opened=await tool('open_doodle_room',{},meta),{seat,room}=opened.structuredContent,key=opened._meta.doodle.hostKey;
 expect(JSON.stringify([opened.content,opened.structuredContent])).not.toContain(key);
 expect(opened._meta['io.modelcontextprotocol/realtime']).toEqual({sourceId:'doodle-stage',params:{room,key}});
 const uri=tools.find((t:{name:string})=>t.name==='open_doodle_room')._meta.ui.resourceUri;
 const {result:{contents:[widget]}}=await rpc('resources/read',{uri});
 expect(widget.text).toContain('<html data-mcp-app');
 expect(widget._meta.ui.csp).toEqual({connectDomains:[ORIGIN,ORIGIN.replace('http','ws')],resourceDomains:[]});
 expect(widget._meta.ui.permissions).toEqual({camera:{},microphone:{},clipboardWrite:{}});
 expect((await tool('get_game_state',{},meta)).isError).toBeFalsy();
 expect((await tool('get_game_state',{},{'openai/session':'another'})).isError).toBe(true);
 expect((await tool('get_game_state')).isError).toBe(true);
 expect((await tool('get_my_prompt',{seat:seat.slice(0,5)+'AAAAAA'})).isError).toBe(true);

 const [{id,stateResource}]=(await rpc('realtime/list')).result.sources;
 expect(id).toBe('doodle-stage');
 expect((await rpc('resources/list')).result.resources.map((r:{uri:string})=>r.uri)).toContain(stateResource);
 expect(JSON.parse((await rpc('resources/read',{uri:stateResource})).result.contents[0].text)).toHaveProperty('summary');
 expect((await rpc('realtime/close',{connectionId:`rt_${room}_${crypto.randomUUID()}`})).error?.message).toContain('Unknown connection');
});
