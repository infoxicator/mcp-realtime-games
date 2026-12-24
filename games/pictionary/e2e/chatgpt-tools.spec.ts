import {expect,test} from '@playwright/test';
import {BICYCLE,breathe,ORIGIN,hostRoom,ink,joinRoom,open,rpc,say,scribble,secret,tool,until} from './helpers';

test('ChatGPT guesses what a person draws, and gets no clue from any tool',async({browser})=>{
 const host=await open(browser),{seat}=await hostRoom(host.page);
 // Its first call puts it in the game.
 const lobby=await tool('get_game_state',{seat});
 expect(lobby.structuredContent.phase).toBe('lobby');
 await expect(host.page.locator('#players, #lobby')).not.toHaveCount(0);
 await expect(host.page.locator('#start')).toBeEnabled();
 await host.page.click('#start');
 const word=await secret(host.page);
 await scribble(host.page);await scribble(host.page,[[.2,.2],[.4,.8]]);

 const answers=[await tool('get_game_state',{seat}),await tool('submit_guess',{word:'zeppelin',seat}),await tool('start_drawing',{seat}),await tool('draw_stroke',{seat,points:[{x:0,y:0},{x:9,y:9}]}),await tool('check_spoken_guess',{seat,guess:word==='sun'?'moon':'sun'})];
 const heard=JSON.stringify(answers).toLowerCase();
 expect(heard).not.toContain(word.toLowerCase());
 expect(heard).not.toMatch(/"pts"|"points":\[|letters|mask/);
 expect(answers.map(a=>Boolean(a.isError))).toEqual([false,false,true,true,true]);
 await expect(host.page.locator('#feed .ai')).toContainText('zeppelin');
 await expect(host.page.locator('#hud-log')).toContainText('submit_guess("zeppelin")');
 await expect(host.page.locator('#hud-log .ack.done').first()).toHaveText(/↑ WS ACK #\d+: \d+ ms/);

 await breathe();
 const right=await tool('submit_guess',{word:`a ${word}`,seat});
 expect(right.structuredContent).toMatchObject({correct:true});expect(right.structuredContent.points).toBeGreaterThan(400);
 await expect(host.page.locator('#feed .correct.ai')).toContainText('got it!');
 await expect(host.page.locator('#banner .word')).toHaveText(word);
 await expect(host.page.locator('#players .ai b')).toHaveText(String(right.structuredContent.points));
 expect(host.errors).toEqual([]);
});

test('ChatGPT draws live on every screen, and its word stays secret',async({browser})=>{
 const [host,guest]=[await open(browser),await open(browser)],{code,seat}=await hostRoom(host.page);
 await joinRoom(guest.page,code,'Ada');
 await tool('get_game_state',{seat});
 await host.page.click('#start');await until(host.page,'ai');
 await expect(guest.page.locator('#prompt-label')).toHaveText('ChatGPT picks up the pen');
 expect(say(await tool('draw_shape',{seat,kind:'circle',x:500,y:500,r:50}))).toContain('start_drawing');
 const {word}=(await tool('start_drawing',{seat})).structuredContent;
 await expect(host.page.locator('#timer')).toBeVisible();

 // Half of a shape is a mistake, and nothing of it is drawn.
 const wrong=await tool('draw_many',{seat,items:[BICYCLE[0],{type:'shape',kind:'line',x1:0,y1:0}]});
 expect(wrong.isError).toBe(true);expect(say(wrong)).toContain('x2');
 expect((await ink(host.page)).marks).toBe(0);

 const drawn=await tool('draw_many',{seat,items:BICYCLE});
 expect(drawn.structuredContent.shapes).toBe(6);
 // The pen moves, and the ink follows it.
 await expect(guest.page.locator('#pen.ai b')).toHaveText('ChatGPT');
 const steps:number[]=[],places=new Set<string>();
 for(let i=0;i<14;i++){steps.push((await ink(guest.page)).marks);places.add(await guest.page.locator('#pen').getAttribute('style')??'');await guest.page.waitForTimeout(90);}
 expect(new Set(steps).size,`ink over time: ${steps}`).toBeGreaterThan(8);
 expect(places.size).toBeGreaterThan(8);
 expect(steps.every((v,i)=>!i||v>=steps[i-1])).toBe(true);
 await host.page.screenshot({path:'test-results/ai-draws.png'});
 await expect(host.page.locator('#hud-log')).toContainText(/← WS Cmd #\d+: draw_many/);
 // The anchor of the pen has no size, so look at the attribute.
 for(const {page} of [host,guest])await expect(page.locator('#pen')).toHaveAttribute('hidden','',{timeout:15_000});
 const done=await ink(host.page);expect(await ink(guest.page)).toEqual(done);

 expect(done.shapes).toBe(6);
 const nowhere=await tool('fill_region',{seat,x:950,y:60,color:'yellow'});
 expect(nowhere.isError).toBe(true);expect(say(nowhere)).toContain('closed');
 await tool('fill_region',{seat,x:180,y:640,color:'yellow'});
 await expect.poll(async()=>(await ink(guest.page)).look).toContain('#ffd23f');
 await tool('undo',{seat});
 await expect.poll(()=>ink(guest.page)).toEqual(done);
 await tool('clear_canvas',{seat});
 await expect.poll(async()=>(await ink(guest.page)).marks).toBe(0);

 for(const {frames} of [host,guest])expect(frames.join('\n').toLowerCase()).not.toContain(word.toLowerCase());
 await expect(host.page.locator('#got-it')).toBeVisible();await expect(guest.page.locator('#got-it')).toBeHidden();

 // The guest types it. The host says it out loud, and ChatGPT passes it on.
 await guest.page.fill('#guess-text',word);await guest.page.press('#guess-text','Enter');
 await expect(guest.page.locator('#guess')).toBeHidden();
 expect(host.frames.join('\n').toLowerCase()).not.toContain(word.toLowerCase());
 const spoken=await tool('check_spoken_guess',{seat,guess:`is it a ${word}`});
 expect(spoken.structuredContent.correct).toBe(true);
 for(const {page} of [host,guest])await expect(page.locator('#banner .word')).toHaveText(word);
 expect([...host.errors,...guest.errors]).toEqual([]);
});

test('the host can press “Got it!”, or look at the word and not guess',async({browser})=>{
 const {page}=await open(browser),{seat}=await hostRoom(page);
 await tool('get_game_state',{seat});
 await page.click('#start');await until(page,'ai');
 await tool('start_drawing',{seat});
 await tool('draw_shape',{seat,kind:'circle',x:500,y:500,r:300});
 await page.click('#got-it');
 await expect(page.locator('#banner')).toBeVisible();await expect(page.locator('#feed .correct.human')).toContainText('said it out loud');
 await page.click('#skip');await expect(page.locator('body')).toHaveAttribute('data-drawer','human');
 await scribble(page);
 await page.click('#end');await expect(page.locator('#results')).toBeVisible();
 await expect(page.locator('#gallery img')).toHaveCount(2);await expect(page.locator('#gallery figure.ai figcaption')).toContainText('by ChatGPT');await expect(page.locator('#gallery figure.human figcaption')).toContainText('by You');
});

test('MCP: tools, widget, seat codes and conversations',async()=>{
 const {result:{tools}}=await rpc('tools/list');
 expect(tools.map((t:{name:string})=>t.name).sort()).toEqual(['check_spoken_guess','clear_canvas','draw_many','draw_shape','draw_stroke','fill_region','get_game_state','link_check','open_doodle_room','start_drawing','submit_guess','undo']);
 const meta={'openai/session':'v1/test-'+Math.random()};
 const opened=await tool('open_doodle_room',{},meta),{seat,room}=opened.structuredContent,key=opened._meta.doodle.hostKey;
 // The model reads the text and the structured content. The host's key is only in what the widget gets.
 expect(JSON.stringify([opened.content,opened.structuredContent])).not.toContain(key);
 expect(opened._meta['io.modelcontextprotocol/realtime']).toEqual({sourceId:'doodle-canvas',params:{room,key}});
 const uri=tools.find((t:{name:string})=>t.name==='open_doodle_room')._meta.ui.resourceUri;
 const {result:{contents:[widget]}}=await rpc('resources/read',{uri});
 expect(widget.text).toContain('<html data-mcp-app');
 expect(widget._meta.ui.csp).toEqual({connectDomains:[ORIGIN,ORIGIN.replace('http','ws')],resourceDomains:[]});
 // ChatGPT forgets the seat code: its conversation is enough. A wrong code, or another conversation, is not.
 expect((await tool('get_game_state',{},meta)).isError).toBeFalsy();
 expect((await tool('get_game_state',{},{'openai/session':'another'})).isError).toBe(true);
 expect((await tool('get_game_state')).isError).toBe(true);
 expect((await tool('start_drawing',{seat:seat.slice(0,5)+'AAAAAA'})).isError).toBe(true);
 // The state that the realtime source points to is a real resource, and says nothing about a drawing.
 const [{stateResource}]=(await rpc('realtime/list')).result.sources;
 expect((await rpc('resources/list')).result.resources.map((r:{uri:string})=>r.uri)).toContain(stateResource);
 expect(JSON.parse((await rpc('resources/read',{uri:stateResource})).result.contents[0].text)).toHaveProperty('summary');
 expect((await rpc('realtime/close',{connectionId:`rt_${room}_${crypto.randomUUID()}`})).error?.message).toContain('Unknown connection');
 expect((await rpc('server/discover')).error??(await rpc('ping')).result).toBeTruthy();
});
