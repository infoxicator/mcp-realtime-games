import type {LiveProviderKind,View} from '../shared/protocol';
import {drop} from '../shared/clay';
import {MODE_META,PREVIEW_SEQUENCES,type ClayPiece,type ClayShape,type DetectiveScene,type HandPlace,type Pose,type RoundMode} from '../shared/stage';
import type {StandInCard} from '../shared/stand-in';

type Frame={ms:number;pose:Partial<Pose>&{leftHandAt?:HandPlace;rightHandAt?:HandPlace}};
const at=(x:number,y:number):HandPlace=>({x,y});
/** One frame: both hands, and whatever else changes. */
const f=(ms:number,left:[number,number],right:[number,number],rest:Partial<Pose>={}):Frame=>({ms,pose:{leftHandAt:at(...left),rightHandAt:at(...right),...rest}});

export const ACTS:Record<StandInCard<'act'>,Frame[]>={
 'trying to open a stuck jar':PREVIEW_SEQUENCES['stuck-jar'].frames,
 'climbing a ladder':[
  f(480,[-9,116],[9,90],{leftHand:'grip',rightHand:'grip',crouch:12,leftLeg:34,rightLeg:4,look:0,headTilt:-6,expression:'focused',lift:2}),
  f(480,[-9,92],[9,116],{crouch:12,leftLeg:4,rightLeg:34,lift:4,expression:'effort'}),
  f(480,[-9,116],[9,98],{leftLeg:34,rightLeg:4,lift:6}),
  f(480,[-9,100],[9,116],{leftLeg:4,rightLeg:34,lift:8}),
  f(480,[-9,116],[9,106],{leftLeg:34,rightLeg:4,lift:9,expression:'happy'}),
  f(500,[-9,108],[9,116],{leftLeg:4,rightLeg:34,lift:5}),
 ],
 'rowing a boat':[
  f(560,[20,42],[27,38],{leftHand:'grip',rightHand:'grip',crouch:62,lean:24,twist:18,leftLeg:34,rightLeg:44,look:20,expression:'focused'}),
  f(620,[-6,38],[3,34],{lean:-20,twist:4,expression:'strain'}),
  f(420,[-4,48],[5,45],{lean:-10,expression:'effort'}),
  f(560,[20,48],[27,44],{lean:22,twist:18,expression:'focused'}),
  f(620,[-6,38],[3,34],{lean:-20,twist:4,expression:'strain'}),
 ],
 'juggling oranges':[
  f(330,[-20,58],[16,80],{look:-12,headTilt:-12,crouch:8,expression:'focused',lean:-4}),
  f(330,[-16,80],[20,58],{look:12,headTilt:-14,lean:4}),
  f(330,[-20,58],[16,82],{look:-12,lean:-4,expression:'happy'}),
  f(330,[-16,82],[20,58],{look:12,lean:4}),
  f(330,[-22,56],[14,84],{look:-14,lean:-6,expression:'surprised',crouch:16}),
  f(330,[-14,84],[22,56],{look:14,lean:6,expression:'happy',crouch:8}),
 ],
 'flying a kite':[
  f(620,[8,72],[16,80],{leftHand:'grip',rightHand:'grip',x:58,lean:-8,look:36,headTilt:-20,expression:'happy',leftLeg:22,rightLeg:14}),
  f(520,[2,60],[11,68],{x:54,lean:-18,crouch:18,expression:'effort',leftLeg:34}),
  f(620,[12,70],[20,86],{x:48,lean:-8,crouch:4,expression:'happy',leftLeg:12,rightLeg:26}),
  f(520,[2,60],[11,68],{x:44,lean:-20,crouch:20,expression:'strain',leftLeg:36}),
  f(620,[10,70],[18,84],{x:52,lean:-6,crouch:0,expression:'surprised',leftLeg:16}),
 ],
 'lifting weights':[
  f(520,[-20,14],[20,14],{leftHand:'grip',rightHand:'grip',crouch:72,leftLeg:44,rightLeg:44,expression:'focused'}),
  f(700,[-20,56],[20,56],{crouch:26,leftLeg:34,rightLeg:34,expression:'strain'}),
  f(560,[-20,72],[20,72],{crouch:36,expression:'effort'}),
  f(900,[-22,122],[22,122],{crouch:0,expression:'strain',leftLeg:26,rightLeg:26}),
  f(420,[-20,119],[24,119],{lean:4,expression:'strain'}),
  f(700,[-22,122],[22,122],{lean:0,expression:'happy'}),
  f(420,[-20,16],[20,16],{crouch:66,leftLeg:44,rightLeg:44,expression:'surprised'}),
 ],
 'driving a car':[
  f(600,[-13,45],[13,45],{leftHand:'grip',rightHand:'grip',crouch:62,leftLeg:40,rightLeg:40,expression:'focused'}),
  f(560,[-6,57],[6,33],{lean:12,look:28,expression:'neutral'}),
  f(500,[-13,45],[13,45],{lean:0,look:0}),
  f(560,[-6,33],[6,57],{lean:-12,look:-28}),
  f(420,[-13,45],[13,45],{lean:0,look:0,expression:'surprised'}),
  f(360,[-13,45],[2,45],{rightHand:'flat',expression:'effort'}),
  f(360,[-13,45],[13,45],{rightHand:'grip',expression:'focused'}),
 ],
 'playing the violin':[
  f(620,[-33,84],[-4,88],{leftHand:'grip',rightHand:'grip',headTilt:-22,look:-24,lean:-4,expression:'neutral'}),
  f(620,[-32,83],[20,70],{lean:5}),
  f(560,[-33,85],[-6,90],{lean:-6,expression:'happy'}),
  f(560,[-32,84],[21,68],{lean:7}),
  f(300,[-31,83],[4,82],{lean:0,expression:'focused'}),
  f(300,[-33,84],[14,74]),
  f(300,[-31,83],[4,82]),
  f(420,[-33,86],[23,68],{lean:9,expression:'happy'}),
 ],
 'brushing your teeth':[
  f(260,[-15,50],[13,86],{leftHand:'flat',rightHand:'grip',expression:'effort',headTilt:4}),
  f(260,[-15,50],[3,86]),
  f(260,[-15,50],[14,87],{headTilt:-3}),
  f(260,[-15,50],[3,85]),
  f(260,[-15,50],[12,90],{headTilt:6}),
  f(260,[-15,50],[4,82]),
  f(700,[-15,50],[24,72],{crouch:18,lean:-20,look:-30,headTilt:-18,expression:'surprised'}),
  f(500,[-15,50],[22,78],{crouch:0,lean:0,look:0,headTilt:0,expression:'happy'}),
 ],
 'playing the drums':[
  f(230,[-16,61],[14,33],{leftHand:'grip',rightHand:'grip',crouch:54,leftLeg:42,rightLeg:42,expression:'effort',headTilt:-8}),
  f(230,[-12,33],[18,63],{headTilt:8}),
  f(230,[-18,63],[12,33],{headTilt:-8,expression:'happy'}),
  f(230,[-12,33],[18,63],{headTilt:8}),
  f(300,[-30,65],[30,69],{headTilt:-14,expression:'surprised'}),
  f(300,[-30,43],[34,47],{headTilt:12,expression:'happy'}),
  f(230,[-14,61],[14,33],{headTilt:-8}),
  f(230,[-12,33],[16,63],{headTilt:8}),
 ],
 'shooting an arrow':[
  f(500,[-26,66],[-16,66],{leftHand:'grip',rightHand:'grip',look:-34,twist:-14,leftLeg:30,rightLeg:24,expression:'focused'}),
  f(500,[-44,78],[-20,78],{lean:-2}),
  f(900,[-44,79],[4,80],{lean:5,expression:'strain'}),
  f(600,[-44,79],[6,81],{expression:'focused'}),
  f(240,[-44,80],[24,86],{rightHand:'open',lean:-4,expression:'surprised'}),
  f(900,[-40,74],[26,92],{lean:0,expression:'happy'}),
 ],
 'directing traffic':[
  f(850,[-14,122],[42,74],{leftHand:'flat',rightHand:'point',look:32,expression:'focused'}),
  f(300,[-14,122],[14,78],{rightHand:'flat'}),
  f(300,[-14,122],[42,74],{rightHand:'point'}),
  f(300,[-14,122],[14,78],{rightHand:'flat'}),
  f(850,[-42,74],[14,122],{leftHand:'point',rightHand:'flat',look:-32,expression:'effort'}),
  f(300,[-14,78],[14,122],{leftHand:'flat'}),
  f(300,[-42,74],[14,122],{leftHand:'point'}),
  f(300,[-14,78],[14,122],{leftHand:'flat'}),
 ],
};

/** shape, colour, x, y (null: comes down on what is there), z, size, stretch, angle */
type Clay=[ClayShape,number,number,number|null,number,number,number?,number?];
const [CLAY,BLUE,GREEN,GOLD,LILAC,IVORY]=[0,1,2,3,4,5];
export const SCULPTURES:Record<StandInCard<'sculpt'>,Clay[]>={
 snowman:[
  ['ball',IVORY,50,null,0,17],['ball',IVORY,50,null,0,12],['ball',IVORY,50,null,0,9],
  ['block',BLUE,50,null,0,10,190],['block',BLUE,50,null,0,7,80],
  ['ball',CLAY,50,28,10,3,130],['ball',BLUE,46,24.5,7.5,3,60],['ball',BLUE,54,24.5,7.5,3,60],
  ['ball',BLUE,50,48,11.5,3,70],['ball',BLUE,50,55,12,3,70],['roll',CLAY,35,48,2,8,120,25],['roll',CLAY,65,48,2,8,120,-25],
 ],
 'rubber duck':[
  ['ball',GOLD,54,null,0,18,130],['ball',GOLD,38,null,0,12],['roll',CLAY,24,54,0,5,95],
  ['ball',BLUE,33,46,9,3,90],['ball',GOLD,75,66,0,7,120,-35],['ball',GOLD,57,74,15,9,150,-12],['ball',GOLD,57,74,-15,9,150,-12],
 ],
 mushroom:[
  ['ball',IVORY,50,null,0,15,75],['ball',CLAY,50,null,0,23,165],
  ['ball',IVORY,40,47,20,5,130],['ball',IVORY,58,36,20,4,130],['ball',IVORY,65,49,17,4,130],['ball',IVORY,48,30,-16,4,140],['ball',IVORY,36,46,-19,5,130],['ball',IVORY,61,46,-20,5,130],
 ],
 'traffic cone':[
  ['block',CLAY,50,null,0,14,200],['block',CLAY,50,null,0,14,125],['block',IVORY,50,null,0,11,115],['block',CLAY,50,null,0,9,105],['block',IVORY,50,null,0,7,95],['block',CLAY,50,null,0,5,80],
 ],
 rocket:[
  ['roll',IVORY,50,52,0,22,75,90],['ball',CLAY,50,24,0,10,65],
  ['block',CLAY,38,78,0,10,60,28],['block',CLAY,62,78,0,10,60,-28],['ball',BLUE,50,42,9,6],['ball',BLUE,50,58,10,4],
  ['ball',GOLD,50,86,0,9,70],['ball',CLAY,50,78,11,6,60],
 ],
 'birthday cake':[
  ['block',IVORY,50,null,0,22,190],['block',LILAC,50,72,0,18,200],['block',CLAY,50,60,0,14,160],
  ['roll',BLUE,40,44,2,6,70,90],['roll',GREEN,50,44,-3,6,70,90],['roll',IVORY,60,44,2,6,70,90],
  ['ball',GOLD,40,32,2,4,60],['ball',GOLD,50,32,-3,4,60],['ball',GOLD,60,32,2,4,60],
  ['ball',CLAY,32,70,14,4],['ball',CLAY,44,70,14,4],['ball',CLAY,56,70,14,4],['ball',CLAY,68,70,14,4],
  ['ball',CLAY,38,70,-14,4],['ball',CLAY,50,70,-14,4],['ball',CLAY,62,70,-14,4],
 ],
 cactus:[
  ['block',CLAY,50,null,0,17,90],['roll',GREEN,50,50,0,22,100,90],
  ['roll',GREEN,37,54,0,8,110],['roll',GREEN,29,44,0,9,100,90],['roll',GREEN,62,46,0,7,110],['roll',GREEN,70,37,0,8,100,90],['ball',LILAC,50,16,0,5],
 ],
 snail:[
  ['roll',GOLD,48,null,0,21,125],['ball',CLAY,57,66,0,20],['ball',IVORY,57,66,13,12,110],['ball',CLAY,57,66,20,7],
  ['ball',GOLD,20,76,0,9,85],['roll',GOLD,16,62,4,6,80,75],['roll',GOLD,22,62,-4,6,80,100],['ball',BLUE,14,52,4,3],['ball',BLUE,23,52,-4,3],
 ],
 hamburger:[
  ['ball',GOLD,50,null,0,24,200],['ball',CLAY,50,72,0,25,200],['ball',GREEN,50,65,0,27,200],['block',CLAY,50,61,0,17,200],['ball',GOLD,50,49,0,24,150],
  ['ball',IVORY,42,33,9,3,150,-15],['ball',IVORY,56,31,8,3,150,10],['ball',IVORY,50,30,-4,3,150],['ball',IVORY,62,36,6,3,150,20],
 ],
 penguin:[
  ['ball',BLUE,50,61,0,24,72],['ball',IVORY,50,66,9,18,72],['ball',BLUE,50,33,0,13],['ball',IVORY,50,35,5,10],
  ['ball',GOLD,50,37,15,4,150],['ball',BLUE,45.5,31,13.5,3,80],['ball',BLUE,54.5,31,13.5,3,80],
  ['ball',BLUE,29,62,0,11,50,22],['ball',BLUE,71,62,0,11,50,-22],['ball',GOLD,42,89,12,7,170],['ball',GOLD,58,89,12,7,170],
 ],
 turtle:[
  ['ball',GREEN,54,68,0,25,150],['ball',GOLD,20,66,0,11,115],['ball',BLUE,14,63,7,3],['ball',BLUE,14,63,-7,3],
  ['roll',GOLD,38,84,15,9,60,90],['roll',GOLD,70,84,15,9,60,90],['roll',GOLD,38,84,-15,9,60,90],['roll',GOLD,70,84,-15,9,60,90],['ball',GOLD,85,75,0,6,170,15],
  ['ball',CLAY,54,50,8,7,170],['ball',CLAY,40,58,15,6,140,-20],['ball',CLAY,68,58,15,6,140,20],
 ],
 castle:[
  ['block',GOLD,50,null,0,22,140],['block',GOLD,25,68,8,11,50],['block',GOLD,75,68,8,11,50],['block',GOLD,50,58,0,13,60],
  ['ball',CLAY,25,46,8,9,55],['ball',CLAY,75,46,8,9,55],['ball',CLAY,50,36,0,11,55],['block',CLAY,50,85,17,8,60],['roll',BLUE,50,19,0,5,60,90],['ball',LILAC,54,15,0,4,170],
 ],
};
/** Settles the pieces that have no height of their own. */
export function sculpture(card:StandInCard<'sculpt'>):ClayPiece[]{
 const pieces:ClayPiece[]=[];
 for(const [shape,color,x,y,z,size,stretch=100,angle=0] of SCULPTURES[card]){
  const piece:ClayPiece={shape,color,x,y:y??6,z:Math.round(z),size:Math.round(size),stretch,angle};
  pieces.push(piece);
  if(y===null)piece.y=drop(pieces,pieces.length-1);
 }
 return pieces;
}

const INK='#1b1b2f';
const circle=(x:number,y:number,r:number,fill?:string,color=INK,strokeWidth=12)=>({type:'shape',kind:'circle',x,y,r,color,strokeWidth,...(fill?{fill}:{})});
const oval=(x:number,y:number,rx:number,ry:number,fill?:string,color=INK)=>({type:'shape',kind:'ellipse',x,y,rx,ry,color,strokeWidth:12,...(fill?{fill}:{})});
const rect=(x:number,y:number,w:number,h:number,fill?:string,color=INK)=>({type:'shape',kind:'rect',x,y,w,h,color,strokeWidth:12,...(fill?{fill}:{})});
const tri=(a:[number,number],b:[number,number],c:[number,number],fill?:string,color=INK)=>({type:'shape',kind:'triangle',x1:a[0],y1:a[1],x2:b[0],y2:b[1],x3:c[0],y3:c[1],color,strokeWidth:12,...(fill?{fill}:{})});
const line=(x1:number,y1:number,x2:number,y2:number,color=INK,strokeWidth=12)=>({type:'shape',kind:'line',x1,y1,x2,y2,color,strokeWidth});
const arc=(x:number,y:number,r:number,start:number,end:number,color=INK,strokeWidth=12)=>({type:'shape',kind:'arc',x,y,r,start,end,color,strokeWidth});
const path=(points:[number,number][],color=INK,width=12)=>({type:'stroke',points:points.map(([x,y])=>({x,y})),color,width});
const round=(n:number,draw:(cos:number,sin:number,i:number)=>object)=>Array.from({length:n},(_,i)=>draw(Math.cos(i/n*Math.PI*2),Math.sin(i/n*Math.PI*2),i));
export const DRAWINGS:Record<StandInCard<'draw'>,object[]>={
 sun:[circle(500,500,165,'#ffd23f','#ff8c1a'),...round(8,(c,s)=>line(500+c*220,500+s*220,500+c*320,500+s*320,'#ff8c1a',16)),circle(445,470,14,INK),circle(555,470,14,INK),arc(500,520,75,25,155)],
 flower:[path([[500,480],[510,700],[495,930]],'#2fb344',18),...round(6,(c,s)=>circle(500+c*125,360+s*125,78,'#ff6fb5')),circle(500,360,72,'#ffd23f'),oval(590,740,90,36,'#2fb344'),oval(410,800,90,36,'#2fb344')],
 house:[rect(300,440,400,360,'#ffd23f'),tri([250,440],[500,200],[750,440],'#e5383b'),rect(455,610,95,190,'#8b5a2b'),rect(340,520,85,85,'#9ad4ff'),rect(585,520,85,85,'#9ad4ff'),rect(610,230,60,110,'#8b5a2b')],
 bicycle:[circle(270,650,160),circle(740,650,160),path([[270,650],[410,380],[670,380],[510,650],[270,650]],'#e5383b',16),path([[410,380],[510,650]],'#e5383b',16),path([[740,650],[660,300],[740,265]],'#e5383b',16),line(350,345,455,345,INK,24),line(410,380,400,345)],
 tree:[rect(450,560,100,300,'#8b5a2b'),circle(390,430,130,'#2fb344'),circle(610,430,130,'#2fb344'),circle(500,320,160,'#2fb344'),circle(440,360,22,'#e5383b'),circle(590,440,22,'#e5383b'),circle(510,250,22,'#e5383b')],
 rocket:[tri([400,640],[300,800],[400,770],'#e5383b'),tri([600,640],[700,800],[600,770],'#e5383b'),rect(400,340,200,430,'#ffffff'),tri([400,340],[500,130],[600,340],'#e5383b'),circle(500,470,58,'#3aa0ff'),path([[430,780],[455,900],[500,820],[545,900],[570,780]],'#ff8c1a',18)],
 sailboat:[tri([505,170],[505,640],[770,640],'#ffffff'),tri([475,260],[475,640],[290,640],'#ffd23f'),path([[220,680],[800,680],[700,820],[320,820],[220,680]],'#8b5a2b',16),path([[100,880],[200,850],[300,880],[400,850],[500,880],[600,850],[700,880],[800,850],[900,880]],'#3aa0ff',16)],
 snowman:[circle(500,720,190,'#ffffff'),circle(500,440,135,'#ffffff'),circle(500,240,95,'#ffffff'),rect(425,80,150,90,INK),line(375,172,625,172,INK,18),circle(465,225,11,INK),circle(535,225,11,INK),tri([500,245],[500,270],[600,262],'#ff8c1a'),circle(500,410,12,INK),circle(500,470,12,INK),line(370,420,220,330,'#8b5a2b'),line(630,420,780,330,'#8b5a2b')],
 'ice cream':[tri([370,470],[630,470],[500,900],'#d9a873'),line(415,620,585,470,'#8b5a2b',8),line(585,620,415,470,'#8b5a2b',8),circle(425,400,105,'#ff6fb5'),circle(575,400,105,'#ffffff'),circle(500,270,110,'#8b5a2b'),circle(500,140,30,'#e5383b')],
 fish:[oval(470,500,250,150,'#ff8c1a'),tri([690,500],[860,370],[860,630],'#ff8c1a'),circle(330,460,34,'#ffffff'),circle(325,460,12,INK),arc(440,500,90,-60,60),path([[420,350],[500,270],[570,360]],INK),circle(170,400,20,undefined,'#3aa0ff'),circle(140,310,28,undefined,'#3aa0ff')],
 umbrella:[path([[220,500],[270,320],[400,220],[500,200],[600,220],[730,320],[780,500]],'#8e44ec',16),path([[220,500],[313,440],[406,500],[500,440],[593,500],[686,440],[780,500]],'#8e44ec',16),line(500,150,500,820,INK,16),arc(440,820,60,0,180,INK,16),...[340,480,620].map((x,i)=>line(x-150+i*80,80,x-170+i*80,150,'#3aa0ff'))],
 'hot air balloon':[circle(500,340,230,'#e5383b'),oval(500,340,95,230,'#ffd23f'),line(360,520,440,740),line(640,520,560,740),rect(430,740,140,110,'#8b5a2b'),path([[160,300],[200,260],[250,280],[290,250],[330,300],[160,300]],'#9ad4ff')],
 'traffic light':[rect(390,150,220,560,INK),circle(500,250,68,'#e5383b'),circle(500,430,68,'#ffd23f'),circle(500,610,68,'#2fb344'),rect(470,710,60,220,'#7a7f92')],
 rainbow:[...['#e5383b','#ff8c1a','#ffd23f','#2fb344','#3aa0ff','#8e44ec'].map((color,i)=>arc(500,740,430-i*44,180,360,color,40)),circle(110,760,70,'#ffffff'),circle(200,750,85,'#ffffff'),circle(800,750,85,'#ffffff'),circle(890,760,70,'#ffffff')],
 mushroom:[path([[430,540],[415,820],[585,820],[570,540]],INK,14),path([[230,540],[270,350],[400,240],[500,220],[600,240],[730,350],[770,540],[230,540]],'#e5383b',16),circle(500,340,52,'#ffffff','#e5383b'),circle(360,430,40,'#ffffff','#e5383b'),circle(640,430,40,'#ffffff','#e5383b'),...[330,660,720].map(x=>line(x,870,x+15,820,'#2fb344'))],
 cactus:[path([[440,780],[440,250],[470,190],[530,190],[560,250],[560,780]],'#1a936f',18),path([[440,560],[330,560],[310,530],[310,400]],'#1a936f',34),path([[560,480],[670,480],[690,450],[690,330]],'#1a936f',34),path([[360,780],[640,780],[600,920],[400,920],[360,780]],'#e5383b',16),line(500,290,500,330,'#1a936f'),line(480,420,480,460,'#1a936f'),line(520,560,520,600,'#1a936f'),circle(500,175,26,'#ff6fb5','#ff6fb5')],
};

/** It has no eyes, so in an open round it says things that are often right. */
const HUNCHES:Record<'draw'|'act'|'sculpt',string[]>={
 draw:['house','cat','tree','fish','sun','car','flower','boat','apple','heart','dog','cup','star','bird','key','hat'],
 act:['swimming','fishing','bowling','playing the guitar','driving a car','walking a dog','flying a kite','hammering a nail','taking a selfie','opening an umbrella'],
 sculpt:['snowman','cactus','mug','snail','robot','elephant','teapot','turtle','ice cream cone','candle'],
};
const KNOWN='puzzle lantern penguin dolphin pirate balloon popcorn pancake kangaroo rainbow'.split(' ');
const sorted=(word:string)=>[...word.toLowerCase().replace(/[^a-z]/g,'')].sort().join('');

/** What somebody who watched the scene would say. */
export function detectiveAnswer(scene:DetectiveScene,clue:string):string{
 switch(scene.kind){
  case 'cafe':return /side/.test(clue)?scene.pawSide:scene.items[scene.takenIndex];
  case 'harbor':return /flag/.test(clue)?scene.flagDir:scene.boats[scene.departedIndex];
  case 'parade':return scene.animals[/balloon/.test(clue)?scene.balloon:/first/.test(clue)?0:/second/.test(clue)?1:/third/.test(clue)?2:3];
  case 'shelf':return /new/.test(clue)?scene.arrival:scene.toys[scene.changed];
  case 'cups':return ['left','middle','right'][scene.swaps.reduce<number>((ball,[a,b])=>ball===a?b:ball===b?a:ball,scene.start)];
  case 'desk':{
   const items=[...scene.items],[a,b]=scene.swapPair;[items[a],items[b]]=[items[b],items[a]];
   return items[/plane/.test(clue)?scene.planeTarget:0];
  }
 }
}
export function wordplayAnswer(clue:string):string{
 const mixed=clue.match(/^Unscramble: (.+)$/)?.[1],backwards=clue.match(/^Spell "(\w+)" backwards/)?.[1];
 if(backwards)return [...backwards].reverse().join('');
 return (mixed&&KNOWN.find(word=>sorted(word)===sorted(mixed)))||'no idea';
}

interface Options{
 origin:string;code:string;hostKey:string;
 onState:(state:{connected:boolean;provider:LiveProviderKind;status:string;micMuted:boolean})=>void;
}
/**
 * A scripted player for development and for trying the game without a key. It is NOT an AI, and every label says so.
 * It has no picture of the stage: in open rounds it has hunches, and in Detective it reads the scene that this
 * browser draws. It never reads the secret prompt of a person. Its actions pass the same server checks as an AI's.
 */
export class MockStandInBridge{
 private connected=false;
 private acted=new Set<string>();
 private epoch=1;
 private lastTurn=0;
 private view?:View;
 private evidence=false;
 readonly provider:LiveProviderKind='mock-stand-in';

 constructor(private options:Options){}

 get active(){return this.connected;}

 async start(){
  this.connected=true;
  this.reset();
  await this.callTool('get_game_state',{});
  this.options.onState({connected:true,provider:'mock-stand-in',status:'The Mock Stand-in is at the table. It follows a script and is not GPT Live 1.2.',micMuted:true});
 }

 stop(){
  this.connected=false;
  this.reset();
  this.options.onState({connected:false,provider:'none',status:'The Mock Stand-in has left',micMuted:true});
 }

 /** A new match counts its turns from 1 again, so its call ids need a new prefix. */
 private reset(){this.acted.clear();this.epoch++;this.lastTurn=0;}

 private async callTool(name:string,args:Record<string,unknown>,callId?:string){
  const res=await fetch(`${this.options.origin}/api/rooms/${this.options.code}/live/tool`,{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({hostKey:this.options.hostKey,name,arguments:args,callId,provider:'mock-stand-in'}),
  });
  return (await res.json()) as {ok:boolean;text:string;data?:Record<string,unknown>};
 }
 /** Does something once in a turn, after a moment, if the turn is still on. */
 private once(turn:number,what:string,after:number,act:(callId:string)=>void){
  const key=`${what}:${turn}`,epoch=this.epoch;
  if(this.acted.has(key))return;
  this.acted.add(key);
  setTimeout(()=>{
   if(this.connected&&epoch===this.epoch&&this.view?.turn===turn&&this.view.phase==='drawing')act(`mock-${epoch}-${what}-${turn}`);
  },after);
 }

 syncView(view:View,evidence:boolean){
  if(!this.connected)return;
  this.view=view;this.evidence=evidence;
  if(view.phase==='lobby'||view.phase==='finished'){
   if(this.acted.size||this.lastTurn>0)this.reset();
   return;
  }
  if(view.phase!=='drawing'||!view.stage)return;
  if(view.turn<this.lastTurn)this.reset();
  this.lastTurn=view.turn;

  const {stage,turn}=view,{mode}=stage,ai=view.players.find(p=>p.kind==='ai');
  if(!ai||ai.solved||stage.locked.includes(ai.id))return;
  if(view.drawerId===ai.id)return this.once(turn,'perform',900,()=>void this.perform(turn,mode));
  if(mode==='wordplay')return this.once(turn,'lock',1600+Math.random()*1400,id=>void this.callTool('lock_answer',{turn,text:wordplayAnswer(stage.clue??'')},id));
  if(mode==='detective'){
   if(!stage.scene||!stage.clue)return;
   // Right most of the time, like somebody who looked away once.
   const text=Math.random()<.75?detectiveAnswer(stage.scene,stage.clue):/left/.test(stage.clue)?'left':'not sure';
   return this.once(turn,'lock',2000+Math.random()*1500,id=>void this.callTool('lock_answer',{turn,text},id));
  }
  if(!MODE_META[mode].sealed&&evidence&&!view.waitingForPerformer)this.once(turn,'hunch',4500,()=>this.guess(turn,mode as 'draw'|'act'|'sculpt',0));
 }

 private guess(turn:number,mode:'draw'|'act'|'sculpt',n:number){
  const v=this.view;
  if(!this.connected||!this.evidence||v?.turn!==turn||v.phase!=='drawing'||v.players.find(p=>p.kind==='ai')?.solved||n>4)return;
  const words=HUNCHES[mode],word=words[(turn*7+n*3+this.epoch)%words.length];
  void this.callTool('submit_guess',{turn,word},`mock-${this.epoch}-guess${n}-${turn}`);
  setTimeout(()=>this.guess(turn,mode,n+1),6500+Math.random()*4000);
 }

 private async perform(turn:number,mode:RoundMode){
  const id=(kind:string)=>`mock-${this.epoch}-${kind}-${turn}`;
  const prompt=await this.callTool('get_my_prompt',{turn},id('prompt'));
  if(!prompt.ok||!this.connected)return;
  const card=String(prompt.data?.secretWord??'').toLowerCase();
  if(mode==='act')await this.callTool('perform_pose_sequence',{turn,frames:ACTS[card as StandInCard<'act'>]??PREVIEW_SEQUENCES.wave.frames},id('act'));
  else if(mode==='sculpt')await this.callTool('shape_clay',{turn,pieces:sculpture(card in SCULPTURES?card as StandInCard<'sculpt'>:'snowman')},id('sculpt'));
  else if(mode==='draw')await this.callTool('draw_many',{turn,items:DRAWINGS[card as StandInCard<'draw'>]??DRAWINGS.house},id('draw'));
 }
}
