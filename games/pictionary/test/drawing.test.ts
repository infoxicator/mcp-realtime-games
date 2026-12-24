import {describe,expect,it} from 'vitest';
import {b64Vecs} from '@tldraw/tlschema';
import {penTime,parseColor,shapePath,smooth} from '../worker/drawing';
import {applyEdit,checkShape,closedAt,lastMark,strokeShape} from '../worker/shapes';
import {applyChange,changeOf,lookOf,painted,type BoardShape} from '../src/shared/shapes';
import {BOARD,parseClientMessage,toPx,toUnits} from '../src/shared/protocol';

describe('coordinates',()=>{
 it('puts the 1000 square in the middle of the board, without stretching it',()=>{
  expect(toPx(500,500)).toEqual([BOARD.width/2,BOARD.height/2]);
  const [left,top]=toPx(0,0),[right,bottom]=toPx(1000,1000);
  expect(right-left).toBe(bottom-top);expect(bottom).toBe(BOARD.height);
  expect(toUnits(...toPx(123,456))).toEqual([123,456]);
 });
});
describe('strokes',()=>{
 it('makes gentle turns smooth, and passes through every point',()=>{
  const wave:[number,number][]=[[0,500],[100,450],[200,500],[300,550],[400,500]],curve=smooth(wave);
  expect(curve.length).toBeGreaterThan(20);
  for(const [x,y] of wave)expect(curve.some(([u,v])=>Math.hypot(u-x,v-y)<1)).toBe(true);
  for(const [,y] of curve){expect(y).toBeGreaterThan(430);expect(y).toBeLessThan(570);}
 });
 it('keeps sharp corners',()=>{
  const roof:[number,number][]=[[0,500],[250,200],[500,500]];
  expect(smooth(roof)).toEqual(roof);
  const frame:[number,number][]=[[690,360],[500,640],[260,640]];
  expect(smooth(frame)).toEqual(frame);
 });
 it('closes a loop without a kink',()=>{
  const ring=Array.from({length:13},(_,i):[number,number]=>[500+200*Math.cos(i*Math.PI/6),500+200*Math.sin(i*Math.PI/6)]);
  ring[12]=ring[0];
  for(const [x,y] of smooth(ring))expect(Math.abs(Math.hypot(x-500,y-500)-200)).toBeLessThan(6);
 });
 it('takes a visible, short time',()=>{
  for(const pts of [[0,0,1,1],[-388,0,1388,1000,-388,0]]){expect(penTime(pts)).toBeGreaterThanOrEqual(180);expect(penTime(pts)).toBeLessThanOrEqual(1300);}
 });
});
const look={color:'#e5383b',width:10},box:[number,number][]=[[100,100],[300,100],[300,300],[100,300],[100,100]];
/** What a person's browser sends. */
const human=(change:object={},props:object={}):BoardShape=>{
 const shape=strokeShape('shape:h1','a1',1,[[100,100],[110,105]],look);
 return {...shape,...change,props:{...shape.props,...props},meta:{by:'human',ink:'#1b1b2f',size:7}} as BoardShape;
};
describe('tldraw shapes',()=>{
 it('puts ChatGPT’s stroke on the board, and closes one that ends where it starts',()=>{
  const wide=strokeShape('shape:a','a1',1,[[-9999,-50],[9999,2000]],{...look,width:999});
  expect([wide.x,wide.y]).toEqual(toPx(BOARD.minX,0));expect(lookOf(wide).size).toBe(80*.72);
  const {path,dim}=wide.props.segments[0],end=b64Vecs.decodePoints(path,dim).at(-1)!;
  expect(end.x+wide.x).toBeCloseTo(1280,0);expect(end.y+wide.y).toBeCloseTo(720,0);
  expect(wide.props.isClosed).toBe(false);
  expect(strokeShape('shape:b','a1',1,box,look).props).toMatchObject({isClosed:true,fill:'none'});
 });
 it('fills the closed shape on top, and takes one mark back at a time',()=>{
  const low=strokeShape('shape:low','a1',1,box,look),top=strokeShape('shape:top','a2',2,box.map(([x,y])=>[x+100,y+100]),look);
  expect(closedAt([top,low],250,250)?.id).toBe('shape:top');expect(closedAt([top,low],150,150)?.id).toBe('shape:low');expect(closedAt([top,low],900,900)).toBeUndefined();
  const coats=painted(painted(low,'#ffd23f',3),'#2fb344',4);
  const once=lastMark([coats,top]);if(!once||!('replace' in once))throw new Error('It has to stay.');
  expect(lookOf(once.replace).paint).toEqual([[3,'#ffd23f']]);
  const twice=lastMark([once.replace,top]);if(!twice||!('replace' in twice))throw new Error('It has to stay.');
  expect(twice.replace).toEqual(low);
  expect(lastMark([twice.replace,top])).toEqual({remove:'shape:top'});
  // A shape that was drawn with its fill goes at once.
  expect(lastMark([strokeShape('shape:x','a1',1,box,{...look,fill:'#ffd23f'})])).toEqual({remove:'shape:x'});
 });
 it('takes strokes and plain shapes from a browser, and nothing that can hold text',()=>{
  expect(checkShape(human(),'shape:h1')).toMatchObject({type:'draw',meta:{by:'human'}});
  const {color,fill,dash,size}=human().props,text=(content:object[])=>({type:'doc',content:[{type:'paragraph',...(content.length?{content}:{})}]});
  const geo=(props:object={})=>({...human(),type:'geo',props:{geo:'rectangle',color,fill,dash,size,url:'',w:10,h:10,growY:0,scale:1,flipX:false,flipY:false,labelColor:'black',font:'draw',align:'middle',verticalAlign:'middle',richText:text([]),...props}});
  expect(checkShape(geo(),'shape:h1')).toMatchObject({type:'geo'});
  for(const bad of [geo({richText:text([{type:'text',text:'cat'}])}),geo({geo:'star'}),geo({url:'https://example.com'}),{...human(),type:'text'},{...human(),meta:{}},{...human(),x:1e9},human({},{scale:9}),human({},{segments:'x'}),human({},{segments:[{type:'free',path:'A'.repeat(30_000)}]}),null])
   expect(checkShape(bad,'shape:h1'),JSON.stringify(bad)?.slice(0,200)).toBeNull();
  expect(checkShape(human(),'shape:other')).toBeNull();
  // It cannot pass as ChatGPT's, or bring other data.
  expect(checkShape({...human(),meta:{by:'ai',ink:'#000000',size:5,word:'cat'}},'shape:h1')?.meta).toEqual({by:'human',ink:'#000000',size:5});
 });
 it('sends only the new points of a stroke, for every length of the text',()=>{
  const points=Array.from({length:60},(_,i)=>({x:i*3,y:i%7,z:.5})),at=(n:number)=>human({},{segments:[{type:'free',path:b64Vecs.encodePoints(points.slice(0,n),2),dim:2}]});
  const server=new Map<string,BoardShape>();let sent=0,copy:BoardShape|undefined;
  for(let n=1;n<=60;n++){
   const change=changeOf(n>1?at(n-1):undefined,at(n))!;
   const out=applyEdit(server,{'shape:h1':change})!['shape:h1']!;
   copy='put' in out?out.put:applyChange(copy!,out);
   if(n>1){expect(change).toHaveProperty('more');sent+=JSON.stringify(change).length;}
   expect(copy).toEqual(server.get('shape:h1'));expect(copy).toEqual(at(n));
  }
  expect(sent/59).toBeLessThan(50);
  expect(changeOf(at(5),at(5))).toBeUndefined();
 });
 it('applies all of a change or nothing',()=>{
  const server=new Map<string,BoardShape>([['shape:h1',human()]]),before=new Map(server);
  expect(applyEdit(server,{'shape:h1':null,'shape:h2':{put:human()}})).toBeNull();
  expect(applyEdit(server,{'shape:h1':{set:{},more:[9999,'AAAA']}})).toBeNull();
  expect(server).toEqual(before);
  expect(applyEdit(server,{'shape:gone':{set:{x:1}},'shape:h1':null})).toEqual({'shape:h1':null});
  expect(server.size).toBe(0);
 });
});
describe('shapes',()=>{
 it('draws round circles and all kinds',()=>{
  const circle=shapePath({kind:'circle',x:300,y:600,r:100});
  if('error' in circle)throw new Error(circle.error);
  for(const [x,y] of circle.pts)expect(Math.hypot(x-300,y-600)).toBeCloseTo(100);
  const smile=shapePath({kind:'arc',x:500,y:500,r:100,start:0,end:180});
  expect('pts' in smile&&Math.max(...smile.pts.map(p=>p[1]))).toBeCloseTo(600,0);
  expect(shapePath({kind:'rect',x:0,y:0,w:10,h:20})).toMatchObject({closed:true});
  expect(shapePath({kind:'triangle',x1:0,y1:0,x2:5,y2:5,x3:0,y3:5})).toMatchObject({closed:true});
 });
 it('says what is missing',()=>{expect(shapePath({kind:'line',x1:0,y1:0})).toEqual({error:'A line also needs x2, y2.'});});
 it('reads colours the way a model writes them',()=>{
  expect(['#F00','#ff0000','red','dark blue','nonsense'].map(c=>parseColor(c))).toEqual(['#ff0000','#ff0000','#e5383b','#2743d2','#1b1b2f']);
 });
});
describe('messages from browsers',()=>{
 it('refuses what is not a message, and puts points on the board',()=>{
  for(const raw of ['','null','[]','{"t":"edit"}','{"t":"edit","diff":{}}','{"t":"edit","diff":{"page:page":null}}','{"t":"edit","diff":{"shape:../x":null}}','{"t":"edit","diff":{"shape:a":[]}}','{"t":"edit","diff":{"shape:a":{"set":{},"more":["0","A"]}}}','{"t":"nope"}'])expect(parseClientMessage(raw),raw).toBeNull();
  expect(parseClientMessage('{"t":"edit","diff":{"shape:a":null},"end":true}')).toEqual({t:'edit',diff:{'shape:a':null},end:true});
  expect(parseClientMessage('{"t":"cursor","x":-9999,"y":5.4}')).toEqual({t:'cursor',x:BOARD.minX,y:5});
  expect(parseClientMessage('{"t":"settings","settings":{"rounds":99,"seconds":80,"hideAiWord":false}}')).toEqual({t:'settings',settings:{seconds:80,hideAiWord:false}});
 });
});
