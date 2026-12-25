import {expect,test,type Page} from '@playwright/test';
import {hostRoom,joinRoom,open} from './helpers';

const PHONE={viewport:{width:360,height:740},isMobile:true,hasTouch:true};
const overflow=(page:Page)=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
/** The part of the stage above the platter, where a sculpture stands: how far it is from the empty wall, on average. */
const standing=(page:Page)=>page.locator('#stage-canvas').evaluate((c:HTMLCanvasElement)=>{
 const {data}=c.getContext('2d')!.getImageData(560,330,160,140);
 let sum=0;for(let i=0;i<data.length;i+=4)sum+=Math.abs(data[i]-data[0])+Math.abs(data[i+1]-data[1])+Math.abs(data[i+2]-data[2]);
 return sum/(data.length/4);
});

test('a phone never scrolls sideways, and the prompt has the full width, in every mode',async({browser})=>{
 const host=await open(browser),guest=await open(browser,PHONE);
 const {code}=await hostRoom(host.page,'Alexandra the 1st');
 await joinRoom(guest.page,code,'Maximilian Longname');
 await host.page.click('#join-mock-live');
 await expect(guest.page.locator('#lobby-players')).toContainText('Mock Stand-in');
 expect(await overflow(guest.page)).toBeLessThanOrEqual(0);
 await host.page.click('#start');
 await expect(host.page.locator('body')).toHaveAttribute('data-phase','drawing');
 for(const mode of ['draw','act','sculpt','detective','wordplay']){
  await host.page.click('#skip');await expect(host.page.locator('body')).toHaveAttribute('data-phase','reveal');
  await host.page.selectOption('#next-mode',mode);
  await host.page.click('#skip');
  for(const {page} of [host,guest])await expect(page.locator('body')).toHaveAttribute('data-phase','drawing');
  await expect(guest.page.locator('body')).toHaveAttribute('data-mode',mode);
  await expect(guest.page.locator('#intro')).toBeVisible();
  await expect(guest.page.locator('#intro')).toBeHidden();
  expect(await overflow(guest.page),mode).toBeLessThanOrEqual(0);
  expect((await guest.page.locator('#prompt').boundingBox())!.width,mode).toBeGreaterThan(320);
 }
 expect([...host.errors,...guest.errors]).toEqual([]);
});

test('the Stand-in sculpts on the 3D platter, and a dragged piece can come down again',async({browser})=>{
 const host=await open(browser);
 const warnings:string[]=[];host.page.on('console',m=>{if(/No 3D clay/.test(m.text()))warnings.push(m.text());});
 await hostRoom(host.page,'Host');
 await host.page.click('#join-mock-live');
 await host.page.click('[data-deck=sculpt]');
 await host.page.click('#start');
 const page=host.page,body=page.locator('body');
 await expect(body).toHaveAttribute('data-drawer','human');
 await page.click('#clay-add-ball');
 await expect(page.locator('#clay-drop')).toBeHidden();
 const box=(await page.locator('#stage-canvas').boundingBox())!;
 await page.waitForTimeout(700);
 const x=box.x+box.width/2,y=box.y+box.height*.7;
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+20,y-170,{steps:6});await page.mouse.up();
 await expect(page.locator('#clay-drop')).toBeVisible();
 await page.click('#clay-drop');
 await expect(page.locator('#clay-drop')).toBeHidden();
 await page.click('#skip');await expect(body).toHaveAttribute('data-phase','reveal');await page.click('#skip');
 await expect(body).toHaveAttribute('data-drawer','ai');
 await expect.poll(()=>standing(page),{intervals:[30]}).toBeLessThan(25);
 await page.click('#hud-toggle');
 await expect(page.locator('#hud-log')).toContainText('shape_clay');
 await expect.poll(()=>standing(page)).toBeGreaterThan(40);
 expect(warnings).toEqual([]);expect(host.errors).toEqual([]);
});
