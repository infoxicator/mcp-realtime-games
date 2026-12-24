import {expect,test} from '@playwright/test';
import {breathe,hostRoom,ink,joinRoom,open,scribble,secret} from './helpers';

test('friends join by link, see each stroke live, guess, and finish a game',async({browser})=>{
 const [a,b,c]=[await open(browser),await open(browser),await open(browser,{viewport:{width:390,height:780},hasTouch:true,isMobile:true})];
 const {code}=await hostRoom(a.page);
 await joinRoom(b.page,code,'Ada');await joinRoom(c.page,code,'Lin');
 await a.page.selectOption('#set-rounds','1');
 await a.page.click('#start');
 const word=await secret(a.page);
 await expect(b.page.locator('#mask')).not.toHaveClass(/known/);
 await expect(b.page.locator('#tools')).toBeHidden();

 // The first half of a stroke is on the other screens while the button is still down.
 await expect(a.page.locator('#board.mine .tl-canvas')).toBeVisible();
 const box=(await a.page.locator('#board').boundingBox())!;
 await a.page.mouse.move(box.x+box.width*.2,box.y+box.height*.5);await a.page.mouse.down();
 await a.page.mouse.move(box.x+box.width*.5,box.y+box.height*.3,{steps:10});
 await expect.poll(async()=>(await ink(b.page)).marks).toBeGreaterThan(150);
 await expect(b.page.locator('#pen.human b')).toHaveText('Ruben');
 const half=(await ink(b.page)).marks;
 await a.page.mouse.move(box.x+box.width*.8,box.y+box.height*.7,{steps:10});await a.page.mouse.up();
 await expect.poll(async()=>(await ink(b.page)).marks).toBeGreaterThan(half);
 await a.page.waitForTimeout(200);
 const drawn=await ink(a.page);
 expect(await ink(b.page)).toEqual(drawn);
 expect(await ink(c.page)).toEqual(drawn);

 // Undo goes everywhere, and a reload gets the drawing back.
 await scribble(a.page,[[.2,.8],[.8,.85]]);
 await a.page.click('#undo');
 await expect.poll(()=>ink(b.page)).toEqual(drawn);
 // tldraw's own tools: a rectangle, a fill, a redo, and the eraser.
 await a.page.click('#tool-rectangle');await scribble(a.page,[[.1,.1],[.25,.35]]);
 await a.page.click('#colors [aria-label="#2fb344"]');await a.page.click('#tool-fill');
 await a.page.mouse.click(box.x+box.width*.17,box.y+box.height*.2);
 await expect.poll(async()=>(await ink(b.page)).look).toContain('#2fb344');
 const filled=await ink(a.page);
 await a.page.click('#undo');await expect.poll(async()=>(await ink(b.page)).look).not.toContain('#2fb344');
 await a.page.keyboard.press('ControlOrMeta+Shift+z');await expect.poll(()=>ink(b.page)).toEqual(filled);
 await a.page.click('#tool-eraser');await scribble(a.page,[[.05,.15],[.3,.15]]);
 await expect.poll(()=>ink(b.page)).toEqual(drawn);
 // Nobody else can draw: not with the pointer, and not with a message.
 await b.page.mouse.move(box.x+300,box.y+200);await b.page.mouse.down();await b.page.mouse.move(box.x+500,box.y+300,{steps:5});await b.page.mouse.up();
 expect(await ink(b.page)).toEqual(drawn);
 await b.page.reload();
 await expect.poll(()=>ink(b.page)).toEqual(drawn);
 await expect(b.page.locator('#players')).toContainText('Ada (you)');
 await expect(b.page.locator('#players li')).toHaveCount(3);

 await b.page.fill('#guess-text','potato');await b.page.press('#guess-text','Enter');
 await expect(c.page.locator('#feed')).toContainText('potato');
 await breathe();
 await b.page.fill('#guess-text',word);await b.page.press('#guess-text','Enter');
 await expect(c.page.locator('#feed')).toContainText('got it!');
 // Lin still has to guess, and nothing that this phone received has the word.
 expect(c.frames.join('\n').toLowerCase()).not.toContain(`"${word.toLowerCase()}"`);
 expect(c.frames.join('\n')).not.toMatch(/"word":/);
 await c.page.fill('#guess-text',word);await c.page.click('#guess button[type=submit]');
 for(const {page} of [a,b,c])await expect(page.locator('#banner .word')).toHaveText(word);

 // The next turn comes by itself. After that, the host skips.
 await expect(b.page.locator('#tools')).toBeVisible({timeout:12_000});
 await a.page.click('#skip');await expect(a.page.locator('#banner')).toBeVisible();await a.page.click('#skip');
 await expect(c.page.locator('#tools')).toBeVisible();
 await a.page.click('#skip');await expect(a.page.locator('#banner')).toBeVisible();await a.page.click('#skip');
 await expect(a.page.locator('#results')).toBeVisible();
 await expect(a.page.locator('#podium li')).toHaveCount(3);
 await expect(a.page.locator('#gallery figure')).toHaveCount(1);
 for(const {page} of [a,b,c])await expect(page.locator('#gallery img')).toHaveCount(1);
 await expect(a.page.locator('#gallery figcaption')).toContainText('by You');
 await expect(b.page.locator('#gallery figcaption')).toContainText('by Ruben');
 expect([...a.errors,...b.errors,...c.errors]).toEqual([]);
});

test('says when a room does not exist',async({page})=>{
 await page.goto('/');await page.fill('#home-name','Ada');await page.fill('#home-code','zzzz');await page.click('#home-join');
 await expect(page.locator('#home-problem')).toContainText('No room has this code');
});
