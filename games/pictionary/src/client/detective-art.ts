import {BOARD} from '../shared/protocol';
import type {CafeItem,DeskItem,DetectiveScene,HarborBoat,ParadeAnimal,ShelfToy} from '../shared/stage';
import {bone,oval,poly} from './draw-kit';

type C=CanvasRenderingContext2D;
const W=BOARD.width,H=BOARD.height,TAU=Math.PI*2;
/** 0 before `from`, 1 after `to`, smooth between. */
const during=(t:number,from:number,to:number)=>{const p=Math.max(0,Math.min(1,(t-from)/(to-from)));return p*p*(3-2*p);};
const at=(c:C,x:number,y:number,scale:number,draw:()=>void)=>{c.save();c.translate(x,y);c.scale(scale,scale);draw();c.restore();};
const box=(c:C,x:number,y:number,w:number,h:number,r:number,fill:string)=>{c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill();};
function sky(c:C,h:number,...colors:string[]){
 const g=c.createLinearGradient(0,0,0,h);colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
 c.fillStyle=g;c.fillRect(0,0,W,h);
}
function eyes(c:C,x:number,y:number,gap:number,r=4){for(const s of [-1,1]){oval(c,x+s*gap,y,r,r*1.25,'#1d1a2b');oval(c,x+s*gap-r*.3,y-r*.4,r*.35,r*.35,'#fff');}}

// ------------------------------------------------------------------------------------------------ Bakery
function pastry(c:C,item:CafeItem){
 if(item==='croissant'){
  c.fillStyle='#e39a37';c.strokeStyle='#7a4412';c.lineWidth=4;c.lineJoin='round';
  c.beginPath();c.moveTo(-66,22);c.quadraticCurveTo(-58,-34,0,-38);c.quadraticCurveTo(58,-34,66,22);c.quadraticCurveTo(44,14,34,2);c.quadraticCurveTo(0,-14,-34,2);c.quadraticCurveTo(-44,14,-66,22);c.fill();c.stroke();
  for(const x of [-38,-14,14,38])bone(c,[[x,-30+Math.abs(x)*.3],[x*.66,-3+Math.abs(x)*.12]],4,'#a65f1d');
  bone(c,[[-24,-27],[-4,-31]],4,'#f8cf83');
 }else if(item==='cupcake'){
  poly(c,[[-36,-2],[36,-2],[27,42],[-27,42]],'#d85a7a');
  for(const x of [-18,0,18])bone(c,[[x,2],[x*.76,40]],3,'#a83a59');
  oval(c,0,-8,43,21,'#fff0dc');oval(c,0,-25,31,18,'#ffc3d3');oval(c,0,-41,17,13,'#fff0dc');oval(c,3,-57,10,10,'#e5383b');
  for(const [x,y,f] of [[-20,-10,'#3aa0ff'],[15,-6,'#ffd23f'],[-8,-26,'#2fb344'],[18,-24,'#8e44ec']] as const)oval(c,x,y,4,2.5,f,.6);
 }else{
  for(const [w,f] of [[24,'#7a3f12'],[16,'#b8662a']] as const){
   c.strokeStyle=f;c.lineWidth=w;c.lineCap='round';c.lineJoin='round';
   c.beginPath();c.moveTo(24,30);c.bezierCurveTo(-10,-2,-18,-44,-42,-40);c.bezierCurveTo(-76,-34,-54,30,0,30);c.bezierCurveTo(54,30,76,-34,42,-40);c.bezierCurveTo(18,-44,10,-2,-24,30);c.stroke();
  }
  for(const [x,y] of [[-50,-14],[-38,-36],[38,-36],[50,-14],[-28,18],[28,18],[0,30]])box(c,x-3,y-3,6,6,1,'#fffaf0');
 }
}
function cat(c:C,facing:number,step:number){
 c.scale(facing,1);
 c.strokeStyle='#4b5063';c.lineWidth=20;c.lineCap='round';
 c.beginPath();c.moveTo(-70,24);c.quadraticCurveTo(-132,0,-116,-70+Math.sin(step*2)*8);c.stroke();
 oval(c,-14,34,84,56,'#5d6379');
 for(const x of [-54,-28,-2])bone(c,[[x,-14],[x-6,18]],9,'#474c60');
 at(c,64,-28+Math.sin(step)*3,1,()=>{
  poly(c,[[-38,-22],[-34,-68],[-6,-40]],'#5d6379');poly(c,[[38,-22],[34,-68],[6,-40]],'#5d6379');
  poly(c,[[-32,-32],[-30,-55],[-15,-40]],'#f4a7b9');poly(c,[[32,-32],[30,-55],[15,-40]],'#f4a7b9');
  oval(c,0,0,46,40,'#6a7189');for(const x of [-12,0,12])bone(c,[[x,-37],[x*.7,-23]],6,'#474c60');
  oval(c,-16,-4,9,10,'#ffe37a');oval(c,16,-4,9,10,'#ffe37a');oval(c,-13,-4,3.5,9,'#1d1a2b');oval(c,19,-4,3.5,9,'#1d1a2b');
  oval(c,4,15,20,13,'#e9ebf2');oval(c,4,8,6,4,'#f4a7b9');
  for(const s of [-1,1])for(const y of [10,17])bone(c,[[4+s*17,y],[4+s*46,y+(y-13)*1.4]],2,'#e9ebf2');
 });
}
function cafe(c:C,s:Extract<DetectiveScene,{kind:'cafe'}>,t:number){
 sky(c,H,'#fbe9cd','#f3cfa4');
 for(let x=0;x<W;x+=64)box(c,x,0,3,H,0,'#ecc79a55');
 // Back wall: a window, a shelf with jars and a lamp.
 box(c,486,140,308,214,16,'#8a5a34');box(c,500,154,280,186,8,'#a8dcf2');oval(c,700,200,30,30,'#fff3b0');
 poly(c,[[500,340],[500,290],[590,250],[680,300],[780,262],[780,340]],'#7fbf8d');box(c,634,154,12,186,0,'#8a5a34');
 for(const x0 of [70,880]){
  box(c,x0,316,330,16,4,'#8a5a34');
  for(const [i,f] of ['#e5735b','#7ab6d9','#f0bd57','#8fbf7f'].entries()){box(c,x0+18+i*78,244,54,72,10,f);box(c,x0+14+i*78,232,62,18,6,'#7a4b2a');box(c,x0+26+i*78,256,9,44,4,'#ffffff66');}
 }
 for(const x of [320,640,960]){bone(c,[[x,60],[x,112]],4,'#5a3a22');poly(c,[[x-34,136],[x+34,136],[x+16,108],[x-16,108]],'#c94f4f');oval(c,x,137,16,9,'#fff2b8');}
 for(let i=0;i<14;i++){const w=W/14,f=i%2?'#fff8ef':'#d94f5c';c.fillStyle=f;c.fillRect(i*w,0,w+1,66);c.beginPath();c.arc((i+.5)*w,66,w/2,0,Math.PI);c.fill();}
 const xs=[270,640,1010],top=506,target=xs[s.takenIndex],dir=s.pawSide==='left'?1:-1,edge=dir>0?-190:W+190;
 const come=during(t,1300,3100),go=during(t,3700,6100),grab=during(t,3100,3600),stand=target-dir*112,catX=edge+(stand-edge)*(come-go);
 // The thief walks behind the counter, and leaves with its head turned round.
 if(come>0&&go<1)at(c,catX,452,1.25,()=>cat(c,go>0?-dir:dir,t/110));
 box(c,0,top,W,H-top,0,'#a56a3f');box(c,0,top-8,W,30,0,'#d09a68');
 for(let x=20;x<W;x+=210)box(c,x,top+48,180,140,12,'#8f5932');
 for(const [i,x] of xs.entries()){
  oval(c,x,top+14,108,17,'#00000022');oval(c,x,top+6,104,17,'#c3d1da');oval(c,x,top+2,90,12,'#f6fafc');
  if(i!==s.takenIndex)at(c,x,top-46,1.2,()=>pastry(c,s.items[i]));
 }
 if(go<1){
  const mouth=catX+(go>0?-dir:dir)*90,x=go>0?mouth:target+(mouth-target)*grab*.35,y=go>0?430:top-46-grab*44;
  at(c,x,y,go>0?.95:1.2,()=>pastry(c,s.items[s.takenIndex]));
 }
 if(grab>.5)for(const [x,y] of [[-36,0],[-12,5],[10,-2],[30,4],[48,0]])oval(c,target+x,top+y,5,3,'#c98a3b');
}

// ------------------------------------------------------------------------------------------------ Study desk
function deskObject(c:C,item:DeskItem){
 if(item==='globe'){
  oval(c,0,60,36,10,'#8a6120');bone(c,[[0,38],[0,58]],9,'#b58636');c.strokeStyle='#d5a44b';c.lineWidth=7;c.beginPath();c.arc(0,-6,51,-.45*Math.PI,.65*Math.PI);c.stroke();
  oval(c,0,-6,43,43,'#3d92dd');c.save();c.beginPath();c.arc(0,-6,43,0,TAU);c.clip();oval(c,-16,-18,19,13,'#57b36b',.3);oval(c,18,6,18,22,'#57b36b',-.4);oval(c,-14,24,15,9,'#57b36b',.2);oval(c,-18,-26,24,20,'#ffffff30');c.restore();
 }else if(item==='lamp'){
  oval(c,0,60,38,10,'#2c3a4a');bone(c,[[0,56],[-24,10],[10,-28]],9,'#6d7f94');oval(c,-24,10,8,8,'#3a4654');
  poly(c,[[14,-18],[62,58],[-46,58]],'#fff1a033');poly(c,[[-8,-56],[24,-52],[46,-12],[-26,-12]],'#f0ad38');oval(c,10,-12,36,8,'#fff4b8');
 }else if(item==='mug'){
  c.strokeStyle='#c9543a';c.lineWidth=12;c.beginPath();c.arc(36,16,20,-.5*Math.PI,.5*Math.PI);c.stroke();box(c,-36,-24,72,84,14,'#e0694c');box(c,-28,-10,9,56,5,'#ffffff45');oval(c,0,-24,36,10,'#f3e4d4');oval(c,0,-23,29,7,'#4b2b1d');
  c.strokeStyle='#ffffff99';c.lineWidth=5;c.lineCap='round';c.beginPath();for(const x of [-12,10]){c.moveTo(x,-42);c.quadraticCurveTo(x-10,-56,x+2,-72);}c.stroke();
 }else{
  box(c,-44,-44,88,104,7,'#29527c');box(c,34,-38,10,92,2,'#f4ebd9');box(c,-44,-44,16,104,7,'#1d3a5a');box(c,-16,-26,42,30,5,'#e5a93c');poly(c,[[10,-44],[24,-44],[24,8],[17,-2],[10,8]],'#e5383b');
 }
}
function desk(c:C,s:Extract<DetectiveScene,{kind:'desk'}>,t:number){
 sky(c,H,'#31506b','#46708a');
 for(let y=30;y<470;y+=56)for(let x=(y/56|0)%2*56;x<W;x+=112)oval(c,x,y,5,5,'#ffffff12');
 box(c,452,40,376,268,14,'#e9dcc6');box(c,470,58,340,232,6,'#101f45');
 for(const [x,y,r] of [[505,96,2.5],[560,150,2],[620,86,3],[688,132,2],[770,90,2.5],[540,220,2],[745,206,2.5]])oval(c,x,y,r,r,'#fff');
 oval(c,718,110,28,28,'#ffeeb0');oval(c,706,102,24,24,'#101f45');poly(c,[[470,290],[470,252],[560,214],[660,262],[770,226],[810,248],[810,290]],'#1f3a5c');
 box(c,632,58,14,232,0,'#e9dcc6');box(c,470,166,340,12,0,'#e9dcc6');
 for(const x0 of [60,900]){
  box(c,x0,96,320,14,3,'#a8764c');box(c,x0,232,320,14,3,'#a8764c');
  const books=['#c9543a','#e5a93c','#4c8bbf','#7aa35a','#8c5aa8','#d98b5f','#3d6b99'];
  for(let i=0;i<9;i++){const h=62+(i*37%34);box(c,x0+12+i*33,96-h,26,h,3,books[(i+(x0>99?3:0))%7]);const g=60+(i*53%38);if(i!==4)box(c,x0+12+i*33,232-g,26,g,3,books[(i*2+1)%7]);}
 }
 box(c,0,470,W,H,0,'#8c5938');box(c,0,452,W,26,0,'#bd8357');for(let i=0;i<4;i++)box(c,0,520+i*52,W,3,0,'#00000018');
 const xs=[205,495,785,1075],[a,b]=s.swapPair,swap=during(t,1500,3900),plane=during(t,4300,6400);
 const spots=xs.map((x,i)=>{const other=i===a?xs[b]:i===b?xs[a]:x;return {x:x+(other-x)*swap,y:424+(i===a?-150:i===b?70:0)*Math.sin(swap*Math.PI),front:i===b};});
 for(const x of xs)oval(c,x,520,92,15,'#00000022');
 for(const i of [0,1,2,3].sort((m,n)=>Number(spots[m].front)-Number(spots[n].front)))at(c,spots[i].x,spots[i].y,1.55,()=>deskObject(c,s.items[i]));
 if(plane>0){
  const tx=xs[s.planeTarget],x=-120+(tx+120)*plane,y=110+(322-110)*plane-Math.sin(plane*Math.PI)*70;
  at(c,x,y,1.5,()=>{c.rotate(plane<1?.1+Math.sin(t/160)*.08:0);poly(c,[[-46,-18],[48,2],[-22,10]],'#fff');poly(c,[[-22,10],[48,2],[-30,28]],'#cfdbe6');poly(c,[[-22,10],[-30,28],[-16,16]],'#9fb0c0');});
 }
}

// ------------------------------------------------------------------------------------------------ Harbour
function boat(c:C,kind:HarborBoat){
 if(kind==='sailboat'){
  bone(c,[[0,10],[0,-112]],6,'#5c3d22');poly(c,[[6,-106],[6,-6],[70,-6]],'#fffaf2');poly(c,[[-6,-92],[-6,-6],[-52,-6]],'#f3c15c');poly(c,[[1,-112],[1,-126],[24,-118]],'#e5383b');
  poly(c,[[-66,4],[70,4],[46,36],[-46,36]],'#d94848');poly(c,[[-62,10],[66,10],[62,17],[-57,17]],'#fff');
 }else if(kind==='tugboat'){
  box(c,-6,-82,24,48,3,'#2c3a47');box(c,-6,-68,24,12,0,'#e5383b');for(const [x,y,r] of [[10,-98,13],[26,-114,17],[50,-126,21]])oval(c,x,y,r,r*.75,'#f3f7fabb');
  box(c,-42,-40,78,48,9,'#f4ead5');box(c,-48,-48,90,12,5,'#c9543a');for(const x of [-32,-6,18])box(c,x,-28,16,16,3,'#4f9fd6');
  poly(c,[[-72,4],[76,-6],[60,38],[-58,38]],'#24507f');for(const x of [-44,-10,24])oval(c,x,22,9,9,'#1b1b2f');
 }else{
  poly(c,[[-96,8],[-40,2],[40,2],[96,8],[46,32],[-46,32]],'#f0952e');poly(c,[[-82,12],[82,12],[70,18],[-70,18]],'#fff3d6');oval(c,0,6,26,8,'#3d2b1f');
  bone(c,[[0,4],[0,-22]],22,'#2f9e8f');oval(c,0,-44,14,15,'#e8b48c');c.beginPath();c.arc(0,-46,15,Math.PI,TAU);c.fillStyle='#e5383b';c.fill();
  bone(c,[[-58,-34],[56,-4]],6,'#5a3b20');oval(c,-64,-36,18,8,'#22c7e8',.26);oval(c,62,-2,18,8,'#22c7e8',.26);
 }
}
function harbor(c:C,s:Extract<DetectiveScene,{kind:'harbor'}>,t:number){
 sky(c,410,'#4f9fdc','#a9dcf5','#fdeccb');oval(c,1050,120,46,46,'#fff0b3');oval(c,1050,120,64,64,'#fff0b344');
 for(const [x,y,k] of [[380,96,1],[760,70,.8],[1150,210,.7]])at(c,x+t/130,y,k,()=>{oval(c,0,0,64,24,'#fff');oval(c,-28,-14,30,24,'#fff');oval(c,18,-20,38,30,'#fff');});
 poly(c,[[240,410],[420,300],[600,376],[800,270],[1030,370],[1280,300],[1280,410]],'#7fb59a');poly(c,[[420,410],[620,350],[860,396],[1080,340],[1280,390],[1280,410]],'#5b9c82');
 for(const [x,f] of [[640,'#e5735b'],[706,'#f4ead5'],[772,'#e5a93c'],[930,'#7ab6d9'],[996,'#f4ead5']] as const){box(c,x,346,50,64,2,f);poly(c,[[x-6,348],[x+56,348],[x+25,318]],'#7a4434');box(c,x+17,374,16,20,2,'#3d5a73');}
 const sea=c.createLinearGradient(0,408,0,H);sea.addColorStop(0,'#3f93bd');sea.addColorStop(1,'#14507a');c.fillStyle=sea;c.fillRect(0,408,W,H-408);
 c.strokeStyle='#ffffff2e';c.lineWidth=4;c.lineCap='round';
 for(let i=0;i<26;i++){const x=(i*197+t/40)%(W+80)-40,y=432+(i*61%270);c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+18,y-7,x+36,y);c.stroke();}
 // Lighthouse on its rock, with the flag.
 poly(c,[[0,470],[0,402],[60,376],[210,384],[262,440],[240,482]],'#6d6a72');
 poly(c,[[76,388],[96,160],[164,160],[184,388]],'#fff');
 for(const [y1,y2] of [[340,296],[250,206]])poly(c,[[76+(388-y1)*.088,y1],[184-(388-y1)*.088,y1],[184-(388-y2)*.088,y2],[76+(388-y2)*.088,y2]],'#d94848');
 box(c,84,148,92,14,4,'#2c3a47');box(c,102,106,56,44,4,'#ffe27a');poly(c,[[92,108],[168,108],[130,70]],'#2c3a47');bone(c,[[130,72],[130,8]],5,'#2c3a47');
 const last=s.flagDir==='right'?1:-1,turn=during(t,2700,3500),d=last*(turn*2-1),wave=Math.sin(t/140)*5;
 poly(c,[[130,10],[130+d*88,22+wave],[130,46]],'#ffb020');
 box(c,226,452,900,22,3,'#8a5f3e');for(let x=250;x<1110;x+=94)box(c,x,470,18,62,2,'#6b472d');for(let x=236;x<1110;x+=36)box(c,x,452,2,22,0,'#00000022');
 const xs=[400,690,980],go=during(t,1700,5600);
 const draw=(i:number)=>{
  const g=i===s.departedIndex?go:0,x=xs[i]+g*(W+230-xs[i]),y=548+Math.sin(t/430+i*2)*5+Math.min(1,g*3)*72;
  if(g>.04&&g<1){c.strokeStyle='#ffffffb0';c.lineWidth=7;c.beginPath();c.moveTo(Math.max(xs[i],x-360),y+44);c.quadraticCurveTo(x-160,y+58,x-76,y+44);c.stroke();}
  oval(c,x,y+62,104,12,'#0a2c4a55');at(c,x,y,1.4,()=>boat(c,s.boats[i]));
 };
 for(const i of [0,1,2])if(i!==s.departedIndex)draw(i);
 if(go<1)draw(s.departedIndex);
}

// ------------------------------------------------------------------------------------------------ Parade
function animal(c:C,kind:ParadeAnimal,step:number){
 const leg=(x:number,phase:number,color:string,w=15)=>bone(c,[[x,40],[x+Math.sin(step+phase)*17,88]],w,color);
 if(kind==='duck'){
  leg(-6,0,'#f0952e',9);leg(16,Math.PI,'#f0952e',9);oval(c,0,20,60,42,'#ffd23f');poly(c,[[-50,6],[-92,-18],[-60,34]],'#f5bd22');oval(c,-8,18,32,20,'#f5bd22',.2);
  oval(c,44,-34,32,32,'#ffd23f');poly(c,[[70,-42],[108,-30],[70,-20]],'#f0952e');oval(c,54,-42,5,6,'#1d1a2b');
 }else if(kind==='penguin'){
  leg(-14,0,'#f0952e',12);leg(18,Math.PI,'#f0952e',12);oval(c,0,-2,46,76,'#2b3350');oval(c,12,10,32,58,'#fff');oval(c,8,-68,34,32,'#2b3350');oval(c,18,-62,21,21,'#fff');
  poly(c,[[34,-66],[62,-58],[34,-50]],'#f0952e');oval(c,22,-70,4.5,5.5,'#1d1a2b');bone(c,[[-30,-18],[-56-Math.sin(step)*8,28]],17,'#1f2640');
 }else if(kind==='rabbit'){
  leg(-28,0,'#cfc6d8');leg(26,Math.PI,'#e6dfec');oval(c,-4,22,56,38,'#e6dfec');oval(c,-60,14,15,15,'#fff');oval(c,48,-22,33,30,'#e6dfec');
  for(const [x,a] of [[34,-.22],[56,.12]]){oval(c,x,-78,11,38,'#e6dfec',a);oval(c,x,-76,5,28,'#f4a7b9',a);}
  oval(c,60,-28,5,6.5,'#1d1a2b');oval(c,80,-16,5,4,'#f4a7b9');
 }else{
  leg(-38,0,'#5f9d56',18);leg(36,Math.PI,'#6fae62',18);oval(c,84,8,29,24,'#7dbb6e');oval(c,94,2,4.5,5.5,'#1d1a2b');poly(c,[[-64,40],[-92,46],[-60,54]],'#6fae62');
  c.beginPath();c.arc(0,40,68,Math.PI,TAU);c.closePath();c.fillStyle='#8a6a3c';c.fill();for(const [x,y] of [[-32,14],[0,-6],[32,14],[0,24]])oval(c,x,y,15,12,'#b08c55');box(c,-72,36,144,12,6,'#e0c58e');
 }
}
function parade(c:C,s:Extract<DetectiveScene,{kind:'parade'}>,t:number){
 sky(c,H,'#ffd9a0','#ffb6a0','#e58fa8');oval(c,1090,150,60,60,'#fff3cf');
 const fronts=['#6f7fd1','#f0bd57','#5fb8a5','#e5735b','#a678d4','#4f9fdc'];
 for(const [i,f] of fronts.entries()){
  const x=i*216-8,h=300+(i*71%90),y=500-h;box(c,x,y,212,h,4,f);poly(c,[[x-6,y+4],[x+106,y-56],[x+218,y+4]],'#5b3a4e');
  for(const wx of [26,122])for(const wy of [36,128]){box(c,x+wx,y+wy,64,68,8,'#fff6df');box(c,x+wx+6,y+wy+6,52,56,4,i%2?'#ffe9a6':'#7db9dc');}
  box(c,x+78,420,56,80,6,'#5b3a4e');
 }
 // Bunting.
 c.strokeStyle='#5b3a4e';c.lineWidth=4;c.beginPath();c.moveTo(0,40);c.quadraticCurveTo(320,120,640,44);c.quadraticCurveTo(960,120,1280,40);c.stroke();
 for(let i=0;i<20;i++){const x=32+i*64,u=(x%640)/640,y=42+Math.sin(u*Math.PI)*39;poly(c,[[x-17,y-2],[x+17,y-2],[x,y+36]],['#e5383b','#ffd23f','#3aa0ff','#2fb344'][i%4]);}
 box(c,0,496,W,34,0,'#d9c5b2');box(c,0,530,W,190,0,'#6a6479');for(let x=20;x<W;x+=150)box(c,x,664,84,9,4,'#ffffff66');
 const lead=-190+(t-900)/5900*(W+1400);
 for(const [i,kind] of s.animals.entries()){
  const x=lead-i*262;if(x<-190||x>W+190)continue;
  const step=t/120+i*1.7,y=548+Math.abs(Math.sin(step))*-9;
  oval(c,x,650,86,12,'#00000030');
  if(i===s.balloon){c.strokeStyle='#fff';c.lineWidth=3;c.beginPath();c.moveTo(x-6,y);c.quadraticCurveTo(x-34,y-90,x-18,y-170);c.stroke();oval(c,x-16,y-212,38,46,'#e5383b');oval(c,x-28,y-228,9,13,'#ffffff80');poly(c,[[x-24,y-160],[x-8,y-160],[x-16,y-172]],'#e5383b');}
  at(c,x,y,1.12,()=>animal(c,kind,step));
 }
 if(t>6200)for(let i=0;i<46;i++)box(c,(i*173)%W,548+(i*67%150),13,8,2,['#e5383b','#ffd23f','#3aa0ff','#2fb344','#fff'][i%5]);
}

// ------------------------------------------------------------------------------------------------ Cups
const SWAPS:[number,number][]=[[1700,3000],[3300,4600],[4900,6200]];
function cups(c:C,s:Extract<DetectiveScene,{kind:'cups'}>,t:number){
 sky(c,H,'#3a1650','#7a2a62');
 for(let i=0;i<9;i++){const x=i*160;c.fillStyle=i%2?'#a63a5c':'#8f2f55';c.beginPath();c.moveTo(x,0);c.quadraticCurveTo(x+34,230,x,470);c.lineTo(x+162,470);c.quadraticCurveTo(x+126,230,x+162,0);c.fill();}
 const glow=c.createRadialGradient(640,300,40,640,360,620);glow.addColorStop(0,'#ffe9a855');glow.addColorStop(1,'#ffe9a800');c.fillStyle=glow;c.fillRect(0,0,W,H);
 for(let i=0;i<22;i++)oval(c,30+i*58,26,10,10,(i+Math.floor(t/260))%2?'#fff2b8':'#ffb020');
 oval(c,640,612,620,120,'#4a2a18');oval(c,640,594,600,108,'#2f7a55');oval(c,640,588,560,92,'#38905f');
 const xs=[330,640,950],where=[0,1,2];// where[cup] is its place
 const now=[0,1,2].map(i=>({x:xs[i],y:0}));
 s.swaps.forEach(([a,b],n)=>{
  const p=during(t,...SWAPS[n]),one=where.indexOf(a),two=where.indexOf(b);
  if(p>0){now[one]={x:xs[a]+(xs[b]-xs[a])*p,y:-Math.sin(p*Math.PI)*62};now[two]={x:xs[b]+(xs[a]-xs[b])*p,y:Math.sin(p*Math.PI)*62};}
  if(p>=1){where[one]=b;where[two]=a;}
  // Which way the cups go, for a still picture.
  if(p>.05&&p<.95){
   const left=Math.min(xs[a],xs[b]),right=Math.max(xs[a],xs[b]),mid=(left+right)/2;
   c.strokeStyle='#ffe27a';c.fillStyle='#ffe27a';c.lineWidth=9;c.lineCap='round';
   c.beginPath();c.moveTo(left,250);c.quadraticCurveTo(mid,170,right,250);c.stroke();
   poly(c,[[left-6,266],[left+4,228],[left+34,248]],'#ffe27a');poly(c,[[right+6,266],[right-4,228],[right-34,248]],'#ffe27a');
  }
 });
 const lift=1-during(t,900,1500);
 const ball=now[s.start];
 if(lift>0){oval(c,ball.x,574,40,12,'#0000003a');oval(c,ball.x,546,31,31,'#e5383b');oval(c,ball.x-10,535,9,8,'#ffffffa0');}
 for(const i of [0,1,2].sort((m,n)=>now[m].y-now[n].y)){
  const up=i===s.start?lift*165:0,{x,y}=now[i],k=1+y/420;
  oval(c,x,574+y,92*k,17,'#00000038');
  at(c,x,y+566-up,k,()=>{
   const g=c.createLinearGradient(-84,0,84,0);g.addColorStop(0,'#d08a1c');g.addColorStop(.35,'#ffd977');g.addColorStop(1,'#b06f12');
   poly(c,[[-84,0],[-60,-168],[60,-168],[84,0]],g);oval(c,0,0,84,18,'#b06f12');oval(c,0,-168,60,13,'#ffe6a0');
   box(c,-82,-34,164,14,6,'#a8322f');box(c,-65,-150,130,12,6,'#a8322f');
  });
 }
}

// ------------------------------------------------------------------------------------------------ Toy shelf
function toy(c:C,kind:ShelfToy){
 if(kind==='robot'){
  bone(c,[[0,-86],[0,-108]],5,'#7a8699');oval(c,0,-112,8,8,'#e5383b');box(c,-34,-88,68,48,9,'#a9b8c9');box(c,-26,-78,52,26,8,'#1f2b3d');oval(c,-12,-65,7,7,'#3be8ff');oval(c,12,-65,7,7,'#3be8ff');
  box(c,-42,-36,84,68,9,'#8fa1b8');box(c,-24,-22,48,28,5,'#5a6b80');for(const [x,f] of [[-14,'#e5383b'],[0,'#ffd23f'],[14,'#2fb344']] as const)oval(c,x,-8,5,5,f);
  for(const s of [-1,1]){bone(c,[[s*46,-24],[s*60,14]],14,'#7a8699');box(c,s*22-13,32,26,28,5,'#6b7a8d');}
 }else if(kind==='teddy'){
  for(const s of [-1,1]){oval(c,s*30,-86,17,17,'#a8703f');oval(c,s*30,-86,9,9,'#e2b07c');oval(c,s*47,-4,16,27,'#a8703f',s*-.5);oval(c,s*28,42,21,18,'#a8703f');oval(c,s*30,44,11,9,'#e2b07c');}
  oval(c,0,8,44,46,'#b87c48');oval(c,0,14,26,28,'#e2b07c');oval(c,0,-56,42,38,'#b87c48');oval(c,0,-44,18,14,'#efd0a4');eyes(c,0,-62,14,5);oval(c,0,-49,7,5,'#3a2418');
  poly(c,[[0,-20],[-24,-32],[-24,-6]],'#e5383b');poly(c,[[0,-20],[24,-32],[24,-6]],'#e5383b');
 }else if(kind==='drum'){
  box(c,-58,-34,116,86,8,'#d94848');c.strokeStyle='#ffe27a';c.lineWidth=5;c.beginPath();for(let i=0;i<4;i++){const x=-56+i*28;c.moveTo(x,-30);c.lineTo(x+14,46);c.lineTo(x+28,-30);}c.stroke();
  oval(c,0,52,58,12,'#f0bd57');oval(c,0,-34,58,15,'#f0bd57');oval(c,0,-37,50,11,'#fff6df');bone(c,[[-50,-86],[8,-46]],8,'#a86f49');oval(c,8,-46,9,8,'#7a4b2a');bone(c,[[56,-84],[-2,-52]],8,'#a86f49');
 }else if(kind==='dinosaur'){
  for(const [x,y] of [[-46,0],[-30,-24],[-8,-44],[8,-72]])poly(c,[[x-13,y+8],[x-10,y-20],[x+12,y]],'#f0bd57');
  bone(c,[[-20,20],[-66,44]],24,'#4faa74');oval(c,-2,14,40,40,'#4faa74');oval(c,8,20,24,27,'#c4e6b8');bone(c,[[8,-4],[24,-58]],32,'#4faa74');oval(c,40,-68,37,24,'#4faa74');oval(c,40,-80,6.5,7.5,'#1d1a2b');
  c.strokeStyle='#1f5a3a';c.lineWidth=4;c.beginPath();c.moveTo(46,-58);c.quadraticCurveTo(62,-52,74,-60);c.stroke();for(const x of [-18,20])box(c,x-12,40,26,20,7,'#3f9163');bone(c,[[34,0],[50,8]],11,'#3f9163');
 }else{
  poly(c,[[-24,20],[-50,56],[-24,48]],'#e5383b');poly(c,[[24,20],[50,56],[24,48]],'#e5383b');
  c.fillStyle='#f4f7fb';c.beginPath();c.moveTo(-28,46);c.quadraticCurveTo(-36,-48,0,-106);c.quadraticCurveTo(36,-48,28,46);c.fill();
  c.save();c.clip();box(c,-40,-110,80,44,0,'#e5383b');box(c,-40,28,80,10,0,'#3aa0ff');c.restore();oval(c,0,-30,17,17,'#2c5282');oval(c,0,-30,11,11,'#9fd8f5');poly(c,[[-16,46],[16,46],[0,64]],'#ffb020');
 }
}
function shelf(c:C,s:Extract<DetectiveScene,{kind:'shelf'}>,t:number){
 sky(c,H,'#8fd0c4','#6fb8b4');for(let y=0;y<9;y++)for(let x=0;x<14;x++)oval(c,x*98+(y%2)*49,y*82+20,9,9,'#ffffff2c');
 box(c,60,470,1160,34,8,'#b9774a');box(c,60,498,1160,12,6,'#8f5832');for(const x of [150,1100]){box(c,x,504,28,72,4,'#8f5832');}
 box(c,0,630,W,90,0,'#d8a878');box(c,0,626,W,12,0,'#f4ead5');
 at(c,1130,130,1,()=>{oval(c,0,0,58,58,'#fff');oval(c,0,0,50,50,'#fdf3df');bone(c,[[0,0],[0,-32]],6,'#3a3352');bone(c,[[0,0],[22,12]],6,'#3a3352');});
 for(const [x,f] of [[90,'#ffd9e2'],[210,'#fff3cf']] as const){box(c,x,56,100,124,6,'#fff');box(c,x+9,65,82,106,3,f);oval(c,x+50,124,24,24,f==='#fff3cf'?'#ffb020':'#e58fa8');}
 const xs=[220,500,780,1060],swapped=t>3350;
 for(const [i,x] of xs.entries()){oval(c,x,473,82,9,'#00000030');at(c,x,384,1.42,()=>toy(c,i===s.changed&&swapped?s.arrival:s.toys[i]));}
 // The lights go out for a moment.
 const dark=Math.min(during(t,2500,2800),1-during(t,3900,4200));
 if(dark>0){c.fillStyle=`rgba(12,10,32,${dark*.985})`;c.fillRect(0,0,W,H);if(dark>.6)for(const [x,y] of [[560,210],[720,210]])oval(c,x,y,24,28*(Math.floor(t/160)%6?1:.1),'#ffe37a');if(dark>.6)for(const x of [566,714])oval(c,x,212,9,18,'#0c0a20');}
}

/** One moment of a scene. `t` is 0 to 8000 ms, and the action is over at about 6500. */
export function renderDetective(c:C,scene:DetectiveScene,t:number){
 c.save();
 switch(scene.kind){
  case 'cafe':cafe(c,scene,t);break;
  case 'desk':desk(c,scene,t);break;
  case 'harbor':harbor(c,scene,t);break;
  case 'parade':parade(c,scene,t);break;
  case 'cups':cups(c,scene,t);break;
  case 'shelf':shelf(c,scene,t);break;
 }
 c.restore();
}

/** Three moments that show what moved, so that each question can be answered from the pictures. */
const MOMENTS:Record<DetectiveScene['kind'],[number,number,number]>={
 cafe:[2300,3500,4600],desk:[2700,5200,6500],harbor:[2500,3300,4100],parade:[2500,3700,4900],cups:[2350,3950,5550],shelf:[2400,3300,4300],
};
let kept:{key:string;picture:HTMLCanvasElement}|undefined;
/** Large BEFORE and AFTER, with three moments between them. Everybody, and the AI's video, sees this same picture. */
export function renderDetectiveReview(c:C,scene:DetectiveScene){
 const key=JSON.stringify(scene);
 if(kept?.key!==key){
  const picture=document.createElement('canvas');picture.width=W;picture.height=H;
  review(picture.getContext('2d')!,scene);kept={key,picture};
 }
 c.drawImage(kept.picture,0,0);
}
function review(c:C,scene:DetectiveScene){
 const back=c.createLinearGradient(0,0,0,H);back.addColorStop(0,'#1c1840');back.addColorStop(1,'#2b2560');c.fillStyle=back;c.fillRect(0,0,W,H);
 const panel=(t:number,x:number,y:number,w:number,label:string,color:string,size:number)=>{
  const h=w*H/W;
  c.save();c.beginPath();c.roundRect(x,y,w,h,14);c.clip();c.translate(x,y);c.scale(w/W,h/H);renderDetective(c,scene,t);c.restore();
  c.strokeStyle=color;c.lineWidth=5;c.beginPath();c.roundRect(x,y,w,h,14);c.stroke();
  c.font=`400 ${size}px 'Lilita One', system-ui, sans-serif`;c.textAlign='center';c.textBaseline='middle';
  const wide=c.measureText(label).width+size*1.3;box(c,x+10,y+10,wide,size*1.45,size*.5,color);c.fillStyle='#14112e';c.fillText(label,x+10+wide/2,y+10+size*.76);
 };
 panel(0,16,20,616,'BEFORE','#ffffff',27);panel(8000,648,20,616,'AFTER','#ffb020',27);
 MOMENTS[scene.kind].forEach((t,i)=>panel(t,16+i*418,428,412,String(i+1),'#3be8ff',22));
 c.fillStyle='#d9d3f7';c.font=`400 24px 'Lilita One', system-ui, sans-serif`;c.textAlign='center';c.textBaseline='middle';c.fillText('What happened in between',W/2,401);
}
