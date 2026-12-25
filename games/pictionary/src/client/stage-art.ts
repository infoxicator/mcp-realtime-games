import {BOARD,type SealedReveal} from '../shared/protocol';
import {fitZoom,halfSize,PLATTER_R,PLATTER_Y,project} from '../shared/clay';
import {body,CLAY_COLORS,FORE_ARM,MODE_META,UPPER_ARM,type ClayPiece,type FaceExpression,type HandPose,type Pose,type RoundMode} from '../shared/stage';
import {clayPicture} from './clay-gl';
import {bone,oval,poly,type XY} from './draw-kit';

const W=BOARD.width;
const H=BOARD.height;
const RAD=Math.PI/180;

const joint=([x,y]:XY,len:number,degrees:number):XY=>[
 x+Math.sin(degrees*RAD)*len,
 y+Math.cos(degrees*RAD)*len,
];

function shadeHex(hex:string,factor:number){
 const n=parseInt(hex.slice(1),16);
 const clamp=(v:number)=>Math.max(0,Math.min(255,Math.round(v)));
 const r=clamp(((n>>16)&255)*factor);
 const g=clamp(((n>>8)&255)*factor);
 const b=clamp((n&255)*factor);
 return `rgb(${r},${g},${b})`;
}

export function renderBackdrop(c:CanvasRenderingContext2D,theme:'stage'|'studio'|'parlor'='stage'){
 const grad=c.createLinearGradient(0,0,0,H);
 if(theme==='studio'){
  grad.addColorStop(0,'#5b7f86');grad.addColorStop(.62,'#86a5a2');grad.addColorStop(1,'#a9bcb0');
  c.fillStyle=grad;c.fillRect(0,0,W,H);
  const sun=c.createRadialGradient(360,110,30,480,300,760);
  sun.addColorStop(0,'rgba(255,240,205,.62)');sun.addColorStop(1,'rgba(255,240,205,0)');
  c.fillStyle=sun;c.fillRect(0,0,W,H);
  const bench=c.createLinearGradient(0,540,0,H);
  bench.addColorStop(0,'#8c6a50');bench.addColorStop(1,'#5f4433');
  c.fillStyle=bench;c.fillRect(0,548,W,H-548);
  c.fillStyle='rgba(255,235,205,.25)';c.fillRect(0,548,W,4);
  return;
 }
 if(theme==='parlor'){
  grad.addColorStop(0,'#241b44');
  grad.addColorStop(1,'#36285e');
  c.fillStyle=grad;
  c.fillRect(0,0,W,H);
  // Subtle art-deco corner glow
  const glow=c.createRadialGradient(W/2,H*0.42,40,W/2,H*0.46,W*0.55);
  glow.addColorStop(0,'rgba(255,196,92,0.12)');
  glow.addColorStop(1,'rgba(0,0,0,0)');
  c.fillStyle=glow;
  c.fillRect(0,0,W,H);
  return;
 }
 grad.addColorStop(0,'#162a31');
 grad.addColorStop(0.74,'#223c44');
 grad.addColorStop(1,'#182d33');
 c.fillStyle=grad;
 c.fillRect(0,0,W,H);
 const spot=c.createRadialGradient(W/2,H*0.24,40,W/2,H*0.5,W*0.54);
 spot.addColorStop(0,'rgba(255,244,214,0.13)');
 spot.addColorStop(1,'rgba(0,0,0,0)');
 c.fillStyle=spot;
 c.fillRect(0,0,W,H);
 // Generous stage floor plinth
 oval(c,W/2,H*0.90,W*0.40,H*0.088,'#35535a');
 oval(c,W/2,H*0.90,W*0.37,H*0.068,'#2a444b');
}

// ---------------------------------------------------------------------------
// Cameo Illustrated Full-Body Avatar (Upgraded Anatomy, Front Forearms, Faces)
// ---------------------------------------------------------------------------
function drawHand(
 c:CanvasRenderingContext2D,at:XY,dirDeg:number,wristDeg:number,pose:HandPose,
 skin:string,shade:string,side:number,showTwistArc:boolean,
){
 c.save();
 c.translate(at[0],at[1]);
 c.rotate((-dirDeg+wristDeg)*RAD);

 // Subtle illustrated twist/effort motion arcs when wrist is torquing hard (no text/props!)
 if(showTwistArc){
  c.strokeStyle='rgba(255,224,150,0.72)';
  c.lineWidth=3.5;
  c.lineCap='round';
  const dir=wristDeg<0?-1:1;
  c.beginPath();
  c.arc(0,2,28,dir>0?-0.7:Math.PI-0.7,dir>0?0.9:Math.PI+0.9);
  c.stroke();
  c.beginPath();
  c.arc(0,2,37,dir>0?-0.4:Math.PI-0.4,dir>0?0.6:Math.PI+0.6);
  c.stroke();
 }

 if(pose==='grip'){
  // Clear clenched hand/fist wrapping around a handle or jar lid
  oval(c,0,5,18,16,skin);
  c.strokeStyle=shade;c.lineWidth=2.6;
  c.beginPath();c.ellipse(0,5,18,16,0,0,Math.PI*2);c.stroke();
  // Curled fingers across knuckles
  for(const ky of [-2,4,10]){
   bone(c,[[-11,ky],[11,ky]],2.4,shade);
  }
  // Opposing thumb clearly wrapping the side
  oval(c,side*-12,-3,8,12,skin,side*0.48);
  c.strokeStyle=shade;c.lineWidth=2.2;
  c.beginPath();c.ellipse(side*-12,-3,8,12,side*0.48,0,Math.PI*2);c.stroke();
 }else if(pose==='point'){
  oval(c,0,3,14,13,skin);
  bone(c,[[0,6],[0,32]],8.5,skin);
  oval(c,side*-11,0,6.5,9,skin,side*0.35);
 }else if(pose==='flat'){
  oval(c,0,11,13,22,skin);
  bone(c,[[side*-10,3],[side*-16,15]],7,skin);
 }else{
  oval(c,0,5,15,14,skin);
  for(const [fx,fy] of [[-14,22],[-5,28],[5,28],[14,21]])bone(c,[[fx*.45,8],[fx,fy]],6.5,skin);
  bone(c,[[side*-11,3],[side*-21,13]],7,skin);
 }
 c.restore();
}

function drawFace(c:CanvasRenderingContext2D,look:number,expr:FaceExpression,now:number){
 const blink=now%4100<110&&expr==='neutral';
 c.strokeStyle='#2c2023';
 c.fillStyle='#2c2023';
 c.lineCap='round';
 c.lineJoin='round';

 if(expr==='strain'){
  // Squeezed-shut > < eyes, heavily furrowed brows, gritted clenched teeth, sweat drop
  c.lineWidth=3.6;
  c.beginPath();
  c.moveTo(-21+look,-6);c.lineTo(-10+look,-1);c.lineTo(-21+look,4);
  c.moveTo(21+look,-6);c.lineTo(10+look,-1);c.lineTo(21+look,4);
  c.stroke();
  // Furrowed brows
  bone(c,[[-24+look,-16],[-8+look,-9]],3.8,'#3a2526');
  bone(c,[[24+look,-16],[8+look,-9]],3.8,'#3a2526');
  // Clenched teeth grimace
  c.fillStyle='#fff6eb';
  c.strokeStyle='#5a3335';
  c.lineWidth=2.6;
  c.beginPath();
  c.roundRect(-13+look,20,26,12,5);
  c.fill();c.stroke();
  bone(c,[[-11+look,26],[11+look,26]],1.8,'#7c4c4d');
  // Small illustrated sweat drop at temple
  c.fillStyle='#72dcff';
  c.beginPath();
  c.moveTo(30,-20);
  c.quadraticCurveTo(37,-9,30,-4);
  c.quadraticCurveTo(23,-9,30,-20);
  c.fill();
 }else if(expr==='effort'){
  // Narrowed focused eyes, angled determined brows, tight pursed mouth
  oval(c,-15+look,-1,4.6,2.4,'#2c2023');
  oval(c,15+look,-1,4.6,2.4,'#2c2023');
  bone(c,[[-23+look,-14],[-8+look,-9]],3.4,'#3a2526');
  bone(c,[[23+look,-14],[8+look,-9]],3.4,'#3a2526');
  bone(c,[[-8+look,26],[8+look,24]],3.4,'#6d3e40');
 }else if(expr==='surprised'){
  // Wide startled eyes, high brows, open O mouth
  oval(c,-15+look,-1,5.2,6.2,'#2c2023');
  oval(c,15+look,-1,5.2,6.2,'#2c2023');
  oval(c,-16.5+look,-3,1.8,1.8,'#ffffff');
  oval(c,13.5+look,-3,1.8,1.8,'#ffffff');
  c.lineWidth=3.2;c.strokeStyle='#3a2526';
  c.beginPath();c.arc(-15+look,-10,9,Math.PI*1.15,Math.PI*1.85);c.stroke();
  c.beginPath();c.arc(15+look,-10,9,Math.PI*1.15,Math.PI*1.85);c.stroke();
  oval(c,look,27,8.5,10,'#5d2f34');
 }else if(expr==='happy'){
  // Cheerful smiling arcs + bright smile
  c.lineWidth=3.6;c.strokeStyle='#2c2023';
  c.beginPath();c.arc(-15+look,1,7,Math.PI*1.12,Math.PI*1.88);c.stroke();
  c.beginPath();c.arc(15+look,1,7,Math.PI*1.12,Math.PI*1.88);c.stroke();
  bone(c,[[-22+look,-13],[-9+look,-15]],2.8,'#3a2526');
  bone(c,[[9+look,-15],[22+look,-13]],2.8,'#3a2526');
  c.lineWidth=3.4;c.strokeStyle='#6e3f41';
  c.beginPath();c.arc(look,20,12,0.18*Math.PI,0.82*Math.PI);c.stroke();
 }else if(expr==='focused'){
  oval(c,-15+look,0,4.2,3.8,'#2c2023');
  oval(c,15+look,0,4.2,3.8,'#2c2023');
  bone(c,[[-23+look,-12],[-8+look,-11]],3.1,'#3a2526');
  bone(c,[[8+look,-11],[23+look,-12]],3.1,'#3a2526');
  bone(c,[[-8+look,26],[9+look,25]],2.8,'#6e4344');
 }else{
  oval(c,-15+look,0,4.2,blink?1:4.6,'#2c2023');
  oval(c,15+look,0,4.2,blink?1:4.6,'#2c2023');
  bone(c,[[-22+look,-12],[-9+look,-13]],2.8,'#3a2526');
  bone(c,[[9+look,-13],[22+look,-12]],2.8,'#3a2526');
  c.lineWidth=2.8;c.strokeStyle='#6e4344';
  c.beginPath();c.moveTo(-8+look,25);c.quadraticCurveTo(1+look,30,10+look,24);c.stroke();
 }
 // Simple illustrated nose bridge
 bone(c,[[look,8],[look+2,16]],3,'#a96e58');
}

/**
 * Illustrated full-body stage performer: generous framing, planted athletic stance,
 * front-of-torso forearm & hand depth ordering, independent wrist rotation,
 * and expressive illustrated face (no photorealism or face cloning). The skeleton is body() in shared/stage.
 */
export function renderAvatar(c:CanvasRenderingContext2D,p:Pose,now:number){
 renderBackdrop(c,'stage');
 const {figureX,hip,torso,neck,leftShoulder,rightShoulder,up}=body(p);
 const twistRad=p.twist*RAD,twistShift=Math.sin(twistRad)*20;

 // Ground contact shadow
 const shadow=c.createRadialGradient(figureX+p.lean*0.7,642,16,figureX+p.lean*0.7,642,168-up*.5);
 shadow.addColorStop(0,`rgba(10,18,22,${.58-up/400})`);
 shadow.addColorStop(1,'rgba(10,18,22,0)');
 oval(c,figureX+p.lean*0.7,644,168,26,shadow);

 // Planted, separated legs — positive leg angle opens outward into a sturdy athletic stance!
 const hipHalf=34*Math.max(0.76,Math.cos(twistRad*0.45));
 for(const side of [-1,1]){
  const left=side<0;
  const start:XY=[hip[0]+side*hipHalf,hip[1]];
  const spread=left?p.leftLeg:p.rightLeg;
  // Positive `spread` angles each leg OUTWARD (left leg goes left [-deg], right leg goes right [+deg])
  const thighDeg=side*(spread+p.crouch*0.42);
  const knee=joint(start,116,thighDeg);
  const shinDeg=side*(spread*0.32-p.crouch*0.42);
  const foot=joint(knee,112,shinDeg);
  foot[1]=Math.min(636-up,foot[1]);
  // Individual shoe contact shadow
  oval(c,foot[0]+side*10,644,40-up*.12,10,`rgba(9,16,20,${.45-up/400})`);
  const trouser=left?'#27334d':'#3c486b';
  bone(c,[start,knee],48,trouser);
  bone(c,[knee,foot],38,trouser);
  // Crisp illustrated sneaker
  oval(c,foot[0]+side*12,foot[1]+6,38,15,'#eae2d4');
  bone(c,[[foot[0]-20,foot[1]+15],[foot[0]+24,foot[1]+15]],6,'#b3a79a');
 }

 // Compute arm joint positions up front so upper arms sit cleanly on shoulders and forearms layer IN FRONT of chest!
 const upperLen=UPPER_ARM,foreLen=FORE_ARM;
 const calcArm=(shoulder:XY,side:number,up:number,bend:number)=>{
  const armDeg=side*up;
  const foreDeg=side*(up+bend);
  const elbow=joint(shoulder,upperLen,armDeg);
  const hand=joint(elbow,foreLen,foreDeg);
  return {shoulder,elbow,hand,foreDeg};
 };
 const L=calcArm(leftShoulder,-1,p.leftArm,p.leftElbow);
 const R=calcArm(rightShoulder,1,p.rightArm,p.rightElbow);

 // Upper arms rendered behind/at torso edge
 bone(c,[L.shoulder,L.elbow],34,'#b25c33');
 bone(c,[R.shoulder,R.elbow],34,'#d98447');

 // Torso knit sweater with 2.5D twist shading
 const torsoW=68*Math.max(0.68,Math.cos(twistRad*0.58));
 const hipW=52*Math.max(0.72,Math.cos(twistRad*0.48));
 const knit=c.createLinearGradient(torso[0]-torsoW,torso[1],torso[0]+torsoW,hip[1]);
 knit.addColorStop(0,'#b85e35');
 knit.addColorStop(0.5+Math.sin(twistRad)*0.18,'#ec9a5a');
 knit.addColorStop(1,'#cb723d');
 poly(c,[
  [torso[0]-torsoW,torso[1]-8],
  [torso[0]-torsoW*0.52,torso[1]-28],
  [torso[0]+torsoW*0.52,torso[1]-28],
  [torso[0]+torsoW,torso[1]-6],
  [hip[0]+hipW,hip[1]-6],
  [hip[0]+hipW*0.58,hip[1]+10],
  [hip[0]-hipW*0.92,hip[1]-4],
 ],knit);
 // Center knit seam shows torso rotation clearly
 bone(c,[[torso[0]+twistShift*0.7,torso[1]-20],[hip[0]+twistShift*0.4,hip[1]-10]],3.5,'#c26d3a');
 bone(c,[[hip[0]-hipW*0.86,hip[1]-10],[hip[0]+hipW*0.9,hip[1]-10]],8,'#b56e40');

 // Neck & collar
 bone(c,[neck,[neck[0],neck[1]-28]],32,'#ad745b');
 oval(c,neck[0],neck[1]+10,22,8,'#763d2d');

 // Head (visibly illustrated, expressive simple face)
 c.save();
 c.translate(neck[0],neck[1]-64);
 c.rotate((p.lean*0.26+p.headTilt*0.74+p.look*0.18)*RAD);
 const skin=c.createLinearGradient(-38,-36,38,34);
 skin.addColorStop(0,'#a87159');
 skin.addColorStop(1,'#e5b18d');
 oval(c,-42,6,9,14,'#b77b64');
 oval(c,41,6,9,14,'#bd846c');
 oval(c,0,0,44,54,skin);
 // Hair silhouette
 c.beginPath();
 c.moveTo(-41,6);
 c.bezierCurveTo(-62,-64,8,-72,35,-44);
 c.quadraticCurveTo(50,-39,43,-9);
 c.quadraticCurveTo(33,-34,25,-36);
 c.quadraticCurveTo(0,-20,-28,-30);
 c.lineTo(-39,7);
 c.closePath();
 c.fillStyle='#262228';
 c.fill();
 const look=(p.look+p.twist*0.22)/5.2;
 drawFace(c,look,p.expression,now);
 c.restore();

 // Forearms & hands ALWAYS render IN FRONT of torso so two-handed acting stays 100% readable!
 const drawFore=(arm:typeof L,side:number,wrist:number,handPose:HandPose,sleeve:string,cuff:string,skinTone:string,skinShade:string)=>{
  bone(c,[arm.elbow,arm.hand],27,sleeve);
  const cuffA=joint(arm.elbow,foreLen*0.84,arm.foreDeg);
  const cuffB=joint(arm.elbow,foreLen*0.94,arm.foreDeg);
  bone(c,[cuffA,cuffB],28,cuff);
  const showArc=(p.expression==='strain'||p.expression==='effort')&&Math.abs(wrist)>=45;
  drawHand(c,arm.hand,arm.foreDeg,wrist,handPose,skinTone,skinShade,side,showArc);
 };
 // Order front-most hand last (right hand on top of jar lid renders in front of left stabilizing hand)
 drawFore(L,-1,p.leftWrist,p.leftHand,'#c87240','#944d26','#cb9275','#8c563f');
 drawFore(R,1,p.rightWrist,p.rightHand,'#e39151','#ae5d2c','#dda485','#9a6247');
}

// ---------------------------------------------------------------------------
// Sculpt: clay on the turning platter. The shapes come from shared/clay.
// ---------------------------------------------------------------------------
export interface SculptView{turn:number;zoom?:number;picked?:number}
export function renderSculpt(c:CanvasRenderingContext2D,pieces:ClayPiece[],{turn,zoom=fitZoom(pieces),picked=-1}:SculptView){
 renderBackdrop(c,'studio');
 const middle=project([50,PLATTER_Y,0],0,zoom),r=PLATTER_R*middle.scale;
 oval(c,W/2,middle.y+r*.2+30,r*1.12,r*.26,'rgba(38,22,14,.35)');
 const picture=clayPicture(pieces,{turn,zoom,picked});
 if(picture){c.drawImage(picture,0,0);return;}
 // No WebGL: flat pieces in the same places.
 oval(c,W/2,middle.y+16,r,r*.215,'#7d5636');oval(c,W/2,middle.y,r,r*.215,'#d0a878');
 for(const {piece,i,at} of pieces.map((piece,i)=>({piece,i,at:project([piece.x,piece.y,piece.z],turn,zoom)})).sort((a,b)=>a.at.scale-b.at.scale)){
  const {half,r:round}=halfSize(piece),[w,h]=half.map(v=>v*at.scale),color=CLAY_COLORS[piece.color];
  c.save();c.translate(at.x,at.y);c.rotate(piece.angle*RAD);
  const shade=c.createLinearGradient(0,-h,0,h);shade.addColorStop(0,shadeHex(color,1.12));shade.addColorStop(1,shadeHex(color,.7));
  c.beginPath();if(piece.shape==='ball')c.ellipse(0,0,w,h,0,0,Math.PI*2);else c.roundRect(-w,-h,w*2,h*2,round*at.scale);
  c.fillStyle=shade;c.fill();c.lineWidth=i===picked?6:2;c.strokeStyle=i===picked?'#ffb020':'rgba(50,28,20,.4)';c.stroke();c.restore();
 }
}

// ---------------------------------------------------------------------------
// Wordplay card, and the reveal for everybody at once
// ---------------------------------------------------------------------------
const DISPLAY="'Lilita One', system-ui, sans-serif",TEXT="'Figtree Variable', system-ui, sans-serif";
function lines(c:CanvasRenderingContext2D,text:string,max:number){
 const out:string[]=[];let current='';
 for(const word of text.split(' ')){const next=current?current+' '+word:word;if(current&&c.measureText(next).width>max){out.push(current);current=word;}else current=next;}
 return [...out,current];
}
const card=(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number,fill:string,edge='#14112e',line=5)=>{
 c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill();c.strokeStyle=edge;c.lineWidth=line;c.stroke();
};
export function renderWordplay(c:CanvasRenderingContext2D,clue:string,locked:number,players:number){
 renderBackdrop(c,'parlor');
 const [kind,color,rest]=clue.startsWith('Unscramble:')?['UNSCRAMBLE','#22e0ff',clue.slice(11).trim()] as const
  :clue.startsWith('Fill in the blank:')?['FILL THE BLANK','#ffb020',clue.slice(18).trim()] as const:['WORD TWIST','#ff8fc4',clue] as const;
 c.textAlign='center';c.textBaseline='middle';
 card(c,W*.06,122,W*.88,452,34,'#14112e','#14112e');card(c,W*.06,108,W*.88,452,34,'#fcf7ec');
 c.font=`400 32px ${DISPLAY}`;const wide=c.measureText(kind).width+60;
 card(c,W/2-wide/2,78,wide,62,20,color);c.fillStyle='#14112e';c.fillText(kind,W/2,111);
 if(kind==='UNSCRAMBLE'){
  const letters=rest.split(' '),size=Math.min(116,(W*.8-(letters.length-1)*12)/letters.length),step=size+12,x0=W/2-(letters.length-1)*step/2;
  letters.forEach((letter,i)=>{
   c.save();c.translate(x0+i*step,336+Math.sin(i*2.1)*13);c.rotate(Math.sin(i*3.7+1)*.075);
   card(c,-size/2,-size/2+9,size,size,size*.17,'#b98238');card(c,-size/2,-size/2,size,size,size*.17,'#ffdf9e');
   c.fillStyle='#3a2410';c.font=`400 ${size*.66}px ${DISPLAY}`;c.fillText(letter,0,size*.03);c.restore();
  });
 }else{
  // A long sentence gets smaller letters.
  let px=64,rows:string[]=[];
  do{c.font=`800 ${px}px ${TEXT}`;rows=lines(c,rest.replace('_____','\u2007\u2007\u2007\u2007\u2007\u2007'),W*.76);px-=4;}while(rows.length*px*1.35>330&&px>34);
  px+=4;const gap=px*1.36,y0=342-(rows.length-1)*gap/2;
  rows.forEach((row,i)=>{
   const y=y0+i*gap,blank=row.indexOf('\u2007');
   if(blank>=0){
    const left=W/2-c.measureText(row).width/2+c.measureText(row.slice(0,blank)).width,w=c.measureText('\u2007\u2007\u2007\u2007\u2007\u2007').width;
    c.save();card(c,left+4,y-px*.62,w-8,px*1.16,12,'#ffe3a6','#d98c00',4);c.restore();
   }
   c.fillStyle='#1c173c';c.fillText(row,W/2,y);
  });
 }
 // One light for each seat.
 const gap=44,x0=W/2-(players-1)*gap/2;
 for(let i=0;i<players;i++){oval(c,x0+i*gap,626,15,15,'#14112e');oval(c,x0+i*gap,626,11,11,i<locked?'#4be38a':'#5a4f96');}
 c.fillStyle='#d9d3f7';c.font=`700 25px ${TEXT}`;c.fillText(locked===players?'Everybody is in':`${locked} of ${players} locked in`,W/2,672);
}

/** Every answer is shown first, and then the right one, for all seats at the same time. `age` is ms since the reveal. */
export const TRUTH_AT=1100;
export function renderSealedReveal(c:CanvasRenderingContext2D,mode:RoundMode,answer:string,sealed:SealedReveal[],age=1e6,calm=false){
 renderBackdrop(c,'parlor');
 const t=calm?1e6:age,pop=(from:number)=>{const p=Math.max(0,Math.min(1,(t-from)/320));return p<=0?0:1+2.7*(p-1)**3+1.7*(p-1)**2;};
 const truth=t>=TRUTH_AT,big=pop(TRUTH_AT),compact=sealed.length>6;
 const fit=(text:string,max:number,from:number,min:number,font:string,weight=400)=>{
  let px=from;for(;px>min;px-=2){c.font=`${weight} ${px}px ${font}`;if(c.measureText(text).width<=max)break;}
  c.font=`${weight} ${px}px ${font}`;let out=text;while(out.length>4&&c.measureText(out).width>max)out=out.slice(0,-2)+'…';return out;
 };
 c.textBaseline='middle';c.textAlign='center';
 if(truth){
  c.save();c.translate(W/2,150);c.globalAlpha=.16*Math.min(1,big);
  for(let i=0;i<14;i++){c.rotate(Math.PI/7);poly(c,[[0,0],[1000,-70],[1000,70]],'#ffd97a');}c.restore();
 }
 c.fillStyle='#ffb020';c.font=`400 30px ${DISPLAY}`;c.fillText(truth?`${MODE_META[mode].label}: the answer was`:'Everybody said…',W/2,58);
 c.save();c.translate(W/2,compact?136:150);c.scale(truth?big:1,truth?big:1);
 const high=compact?92:118;card(c,-430,-high/2,860,high,28,'#14112e',truth?'#ffb020':'#5a528a',6);
 c.fillStyle=truth?'#fff':'#5a528a';c.fillText(truth?fit(answer.toUpperCase(),790,compact?60:74,28,DISPLAY):'?',0,3);c.restore();
 const n=sealed.length,cols=n<=3?Math.max(1,n):n<=6?3:4,rows=Math.max(1,Math.ceil(n/cols)),gx=cols>3?18:26,gy=rows>2?14:22,top=compact?212:254;
 const ch=Math.min(rows===1?250:196,Math.floor((H-top-30-(rows-1)*gy)/rows)),cw=Math.min(372,Math.floor((W-80-(cols-1)*gx)/cols));
 sealed.forEach((entry,i)=>{
  const k=pop(120+i*90),row=Math.floor(i/cols),inRow=row===rows-1?n-row*cols:cols,x0=(W-(inRow*cw+(inRow-1)*gx))/2;
  if(!k)return;
  const missing=entry.text==='(no answer)',good=truth&&entry.correct;
  c.save();c.translate(x0+(i%cols)*(cw+gx)+cw/2,top+row*(ch+gy)+ch/2);c.scale(k,k);
  card(c,-cw/2,-ch/2,cw,ch,22,good?'#1a6b46':'#3a3178',good?'#4be38a':'#14112e',good?6:4);
  c.fillStyle=entry.playerId==='gpt-live'?'#22e0ff':'#ffb020';c.fillText(fit(entry.name,cw-36,compact?21:26,14,TEXT,800),0,-ch*.31);
  c.fillStyle=missing?'#9b94c2':'#fff';c.fillText(fit(missing?'No answer':entry.text,cw-40,compact?32:46,16,DISPLAY),0,ch*.01);
  if(truth){c.fillStyle=good?'#8df5ba':'#a99fdb';c.fillText(fit(good?'✓  +300':missing?'Out of time':'✗  Not this time',cw-36,compact?20:27,14,TEXT,800),0,ch*.32);}
  c.restore();
 });
}
