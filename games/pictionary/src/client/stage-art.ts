import {BOARD,type SealedReveal} from '../shared/protocol';
import {CLAY_COLORS,MODE_META,type CafeItem,type ClayPiece,type DeskItem,type DetectiveScene,type FaceExpression,type HandPose,type HarborBoat,type Pose,type RoundMode} from '../shared/stage';

const W=BOARD.width;
const H=BOARD.height;
const RAD=Math.PI/180;
type XY=[number,number];

const joint=([x,y]:XY,len:number,degrees:number):XY=>[
 x+Math.sin(degrees*RAD)*len,
 y+Math.cos(degrees*RAD)*len,
];

function oval(c:CanvasRenderingContext2D,x:number,y:number,a:number,b:number,fill:string|CanvasGradient,rot=0){
 c.beginPath();
 c.ellipse(x,y,Math.max(.5,a),Math.max(.5,b),rot,0,2*Math.PI);
 c.fillStyle=fill;
 c.fill();
}

function poly(c:CanvasRenderingContext2D,points:XY[],fill:string|CanvasGradient){
 c.beginPath();
 for(const [i,p] of points.entries()){if(i)c.lineTo(p[0],p[1]);else c.moveTo(p[0],p[1]);}
 c.closePath();
 c.fillStyle=fill;
 c.fill();
}

function bone(c:CanvasRenderingContext2D,points:XY[],width:number,color:string){
 c.strokeStyle=color;
 c.lineWidth=width;
 c.lineCap='round';
 c.lineJoin='round';
 c.beginPath();
 c.moveTo(points[0][0],points[0][1]);
 for(const p of points.slice(1))c.lineTo(p[0],p[1]);
 c.stroke();
}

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
  grad.addColorStop(0,'#f4e7d8');
  grad.addColorStop(0.72,'#ead7c3');
  grad.addColorStop(1,'#d8be9f');
  c.fillStyle=grad;
  c.fillRect(0,0,W,H);
  // Subtle sunlit workshop wall band
  c.fillStyle='rgba(255,250,240,0.42)';
  c.fillRect(0,0,W,H*0.66);
  c.fillStyle='rgba(166,125,92,0.16)';
  c.fillRect(0,H*0.66,W,6);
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
 * and expressive illustrated face (no photorealism or face cloning).
 */
export function renderAvatar(c:CanvasRenderingContext2D,p:Pose,now:number){
 renderBackdrop(c,'stage');
 const figureX=(W*p.x)/100;
 const crouchPx=p.crouch*1.55;
 const hip:XY=[figureX,412+crouchPx];
 const torso:XY=joint(hip,-164,-p.lean);
 const neck:XY=joint(torso,-30,-p.lean);
 const twistRad=p.twist*RAD;
 const shoulderSpan=60*Math.max(0.68,Math.cos(twistRad*0.72));
 const twistShift=Math.sin(twistRad)*20;
 const leftShoulder:XY=[torso[0]-shoulderSpan+twistShift*0.35,torso[1]+Math.sin(twistRad)*5];
 const rightShoulder:XY=[torso[0]+shoulderSpan+twistShift*0.35,torso[1]-Math.sin(twistRad)*5];

 // Ground contact shadow
 const shadow=c.createRadialGradient(figureX+p.lean*0.7,642,16,figureX+p.lean*0.7,642,168);
 shadow.addColorStop(0,'rgba(10,18,22,0.58)');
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
  foot[1]=Math.min(636,foot[1]);
  // Individual shoe contact shadow
  oval(c,foot[0]+side*10,644,40,10,'rgba(9,16,20,0.45)');
  const trouser=left?'#27334d':'#3c486b';
  bone(c,[start,knee],48,trouser);
  bone(c,[knee,foot],38,trouser);
  // Crisp illustrated sneaker
  oval(c,foot[0]+side*12,foot[1]+6,38,15,'#eae2d4');
  bone(c,[[foot[0]-20,foot[1]+15],[foot[0]+24,foot[1]+15]],6,'#b3a79a');
 }

 // Compute arm joint positions up front so upper arms sit cleanly on shoulders and forearms layer IN FRONT of chest!
 const upperLen=100,foreLen=94;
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
// Sculpt: Matte Polymer Clay & Grounded Turntable (Zero Floating Beads!)
// ---------------------------------------------------------------------------
const WHEEL_Y=586;

function projectClay(piece:ClayPiece,viewDeg:number){
 const q=viewDeg*RAD;
 const depth=(piece.x-50)*Math.sin(q)+piece.z*Math.cos(q);
 const scale=1+depth/260;
 const r=piece.size*4.4*scale;
 // Calibrated so y=81 with size=15 sits flush on WHEEL_Y!
 const x=W/2+((piece.x-50)*Math.cos(q)-piece.z*Math.sin(q))*9.8;
 const y=96+piece.y*5.22-depth*0.92;
 const stretchFactor=(piece.stretch||100)/100;
 const baseAx=piece.shape==='ball'?r:piece.shape==='roll'?r*1.45:r*1.2;
 const baseAy=piece.shape==='ball'?r:piece.shape==='roll'?r*0.48:r*0.64;
 // Subtle 3D foreshortening of non-spherical pieces as the turntable rotates
 const foreshorten=piece.shape==='ball'?1:(0.72+0.28*Math.abs(Math.cos(q)));
 const ax=baseAx*Math.sqrt(stretchFactor)*foreshorten;
 const ay=baseAy/Math.sqrt(stretchFactor);
 return {piece,depth,scale,x,y,r,ax,ay};
}

/** Direct canvas hit-test so humans can click any clay piece on the workbench to select it. */
export function hitTestClay(pieces:ClayPiece[],canvasX:number,canvasY:number,viewDeg=0):number{
 const projected=pieces.map((p,i)=>({i,...projectClay(p,viewDeg)})).sort((a,b)=>b.depth-a.depth);
 for(const item of projected){
  const dx=canvasX-item.x,dy=canvasY-item.y;
  const ang=-item.piece.angle*RAD;
  const lx=dx*Math.cos(ang)-dy*Math.sin(ang);
  const ly=dx*Math.sin(ang)+dy*Math.cos(ang);
  if((lx*lx)/(item.ax*item.ax+1)+(ly*ly)/(item.ay*item.ay+1)<=1.15)return item.i;
 }
 return -1;
}

/** Grounded matte clay workbench & rotating studio turntable (1280×720). */
export function renderSculpt(c:CanvasRenderingContext2D,pieces:ClayPiece[],viewDeg:number,selectedIndex=-1){
 renderBackdrop(c,'studio');
 const q=viewDeg*RAD;

 // Studio pottery wheel pedestal + wooden turntable with strong rotation reference spokes
 oval(c,W/2,WHEEL_Y+58,W*0.33,H*0.06,'rgba(88,58,38,0.22)');
 c.fillStyle='#8d6748';
 c.fillRect(W/2-82,WHEEL_Y+14,164,46);
 // Side thickness of wheel
 oval(c,W/2,WHEEL_Y+16,W*0.30,H*0.068,'#9d7553');
 // Top wooden platter surface
 const platter=c.createLinearGradient(W/2-380,WHEEL_Y-40,W/2+380,WHEEL_Y+40);
 platter.addColorStop(0,'#e6d0b7');
 platter.addColorStop(0.55,'#d9bd9f');
 platter.addColorStop(1,'#c7a482');
 oval(c,W/2,WHEEL_Y,W*0.30,H*0.064,platter);
 c.strokeStyle='#a98360';c.lineWidth=3;
 c.beginPath();c.ellipse(W/2,WHEEL_Y,W*0.30,H*0.064,0,0,Math.PI*2);c.stroke();
 // Concentric groove + rotating radial alignment spokes so turntable motion is unmistakable!
 c.strokeStyle='rgba(122,86,56,0.34)';c.lineWidth=2.5;
 c.beginPath();c.ellipse(W/2,WHEEL_Y,W*0.21,H*0.044,0,0,Math.PI*2);c.stroke();
 for(let i=0;i<8;i++){
  const a=q+(i*Math.PI)/4;
  const x1=W/2+Math.cos(a)*W*0.08,y1=WHEEL_Y+Math.sin(a)*H*0.017;
  const x2=W/2+Math.cos(a)*W*0.285,y2=WHEEL_Y+Math.sin(a)*H*0.060;
  c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();
  if(Math.sin(a)>-0.25)oval(c,x2,y2,6,3,'#7a5436');
 }

 const projected=pieces
  .map((piece,index)=>({index,...projectClay(piece,viewDeg)}))
  .sort((a,b)=>a.depth-b.depth);

 // Grounded contact shadows on the turntable platter
 for(const item of projected){
  const heightAbove=Math.max(0,WHEEL_Y-(item.y+item.ay));
  const spread=1+heightAbove/220;
  const alpha=Math.max(0.08,0.34-heightAbove/420);
  oval(c,item.x+heightAbove*0.08,WHEEL_Y+2,item.ax*0.86*spread,Math.max(6,item.ax*0.20*spread),`rgba(72,46,32,${alpha.toFixed(2)})`);
 }

 // Matte polymer clay pieces with soft diffuse shading, contact AO, and organic matte texture
 for(const item of projected){
  const {piece,index,x,y,ax,ay}=item;
  const baseHex=CLAY_COLORS[piece.color]??CLAY_COLORS[0];
  c.save();
  c.translate(x,y);
  c.rotate(piece.angle*RAD);

  const radius=piece.shape==='block'?Math.min(ax,ay)*0.24:Math.min(ax,ay);
  // Soft matte diffuse gradient (no metallic white hotspot!)
  const shade=c.createRadialGradient(-ax*0.28,-ay*0.32,Math.min(ax,ay)*0.15,0,ay*0.18,Math.max(ax,ay)*1.38);
  shade.addColorStop(0,shadeHex(baseHex,1.14));
  shade.addColorStop(0.55,baseHex);
  shade.addColorStop(1,shadeHex(baseHex,0.72));

  c.beginPath();
  c.roundRect(-ax,-ay,ax*2,ay*2,radius);
  c.fillStyle=shade;
  c.fill();

  // Gentle soft rim light & warm occluded bottom shadow inside clip
  c.save();
  c.clip();
  oval(c,-ax*0.24,-ay*0.36,ax*0.65,ay*0.42,'rgba(255,248,236,0.14)');
  oval(c,ax*0.1,ay*0.72,ax*1.05,ay*0.48,'rgba(48,26,20,0.18)');
  // Deterministic subtle clay speckle texture
  c.fillStyle='rgba(55,34,26,0.09)';
  for(let s=0;s<9;s++){
   const sx=Math.sin((index+1)*13.7+s*4.3)*ax*0.72;
   const sy=Math.cos((index+1)*9.1+s*6.1)*ay*0.68;
   c.fillRect(sx,sy,2.5,2.5);
  }
  c.restore();

  // Crisp subtle edge definition so stacked clay parts separate cleanly
  c.strokeStyle=index===selectedIndex?'#231f4f':'rgba(54,32,26,0.28)';
  c.lineWidth=index===selectedIndex?4.5:2;
  if(index===selectedIndex)c.setLineDash([9,6]);
  c.beginPath();
  c.roundRect(-ax,-ay,ax*2,ay*2,radius);
  c.stroke();
  c.setLineDash([]);
  c.restore();
 }
}

// ---------------------------------------------------------------------------
// Illustrated Detective Mini-Mysteries (Non-Color Visual Storytelling!)
// ---------------------------------------------------------------------------
function drawPastry(c:CanvasRenderingContext2D,item:CafeItem,x:number,y:number){
 c.save();
 c.translate(x,y);
 if(item==='croissant'){
  // Golden layered crescent croissant
  c.fillStyle='#e29b38';c.strokeStyle='#7a4412';c.lineWidth=4;
  c.beginPath();
  c.moveTo(-64,20);
  c.quadraticCurveTo(0,-58,64,20);
  c.quadraticCurveTo(0,-6,-64,20);
  c.closePath();
  c.fill();c.stroke();
  // Flaky golden ridges
  bone(c,[[-22,-16],[-14,6]],4,'#9e5a1b');
  bone(c,[[0,-20],[0,4]],4,'#9e5a1b');
  bone(c,[[22,-16],[14,6]],4,'#9e5a1b');
 }else if(item==='cupcake'){
  // Fluted paper cup
  poly(c,[[-38,2],[38,2],[28,44],[-28,44]],'#d85a7a');
  c.strokeStyle='#7a243d';c.lineWidth=3.5;
  c.beginPath();c.moveTo(-38,2);c.lineTo(38,2);c.lineTo(28,44);c.lineTo(-28,44);c.closePath();c.stroke();
  for(const fx of [-16,0,16])bone(c,[[fx,4],[fx*0.75,42]],2.5,'#9e3452');
  // Swirled frosting + bright cherry on top
  oval(c,0,-6,44,24,'#fff4e4');
  oval(c,0,-24,30,18,'#ffcad8');
  oval(c,0,-40,11,11,'#e5383b');
  bone(c,[[2,-49],[12,-60]],3,'#2f7a3e');
 }else{
  // Twisted baked pretzel silhouette
  c.strokeStyle='#a85b22';c.lineWidth=18;c.lineCap='round';c.lineJoin='round';
  c.beginPath();
  c.moveTo(-46,16);
  c.bezierCurveTo(-68,-44,-6,-52,0,-6);
  c.bezierCurveTo(6,-52,68,-44,46,16);
  c.bezierCurveTo(30,42,-30,42,-46,16);
  c.stroke();
  // Salt crystals
  c.fillStyle='#fffaf0';
  for(const [sx,sy] of [[-32,-16],[0,-28],[32,-16],[-18,16],[18,16]])c.fillRect(sx-3,sy-3,6,6);
 }
 c.restore();
}

function drawDeskObject(c:CanvasRenderingContext2D,item:DeskItem,x:number,y:number){
 c.save();
 c.translate(x,y);
 if(item==='globe'){
  // Brass stand & tilted Earth globe
  bone(c,[[0,34],[0,56]],8,'#b58636');
  oval(c,0,58,34,10,'#9e7028');
  c.strokeStyle='#b58636';c.lineWidth=6;
  c.beginPath();c.arc(0,-6,50,-0.45*Math.PI,0.65*Math.PI);c.stroke();
  oval(c,0,-6,42,42,'#4a9be0');
  // Landmasses
  oval(c,-12,-14,15,10,'#4ca864',0.3);
  oval(c,14,4,16,12,'#4ca864',-0.4);
  oval(c,-8,14,10,8,'#4ca864',0.2);
 }else if(item==='lamp'){
  // Classic articulated banker/desk lamp
  oval(c,0,56,36,11,'#3a4654');
  bone(c,[[0,52],[-22,8],[8,-26]],9,'#58677a');
  // Lamp shade + warm cone
  poly(c,[[-14,-44],[26,-44],[44,-8],[-22,-8]],'#e5a93c');
  c.strokeStyle='#7a5314';c.lineWidth=3.5;c.stroke();
  oval(c,12,-4,14,6,'#fff4b8');
 }else if(item==='mug'){
  // Ceramic coffee mug with handle + steam
  c.strokeStyle='#e8edf2';c.lineWidth=11;
  c.beginPath();c.arc(32,12,20,-0.5*Math.PI,0.5*Math.PI);c.stroke();
  c.fillStyle='#d86246';
  c.beginPath();c.roundRect(-34,-26,68,84,12);c.fill();
  c.strokeStyle='#6e2c1c';c.lineWidth=4;c.stroke();
  oval(c,0,-26,32,9,'#4b2b1d');
  c.strokeStyle='rgba(255,255,255,0.65)';c.lineWidth=4;
  c.beginPath();c.moveTo(-10,-42);c.quadraticCurveTo(-18,-54,-8,-66);c.moveTo(10,-40);c.quadraticCurveTo(2,-52,12,-64);c.stroke();
 }else{
  // Standing hardcover book with ribbon bookmark
  c.fillStyle='#3d6b99';
  c.beginPath();c.roundRect(-42,-36,84,96,8);c.fill();
  c.strokeStyle='#1d354d';c.lineWidth=4;c.stroke();
  c.fillStyle='#f4ebd9';
  c.fillRect(-32,-26,64,76);
  c.fillStyle='#3d6b99';
  c.fillRect(-32,-26,56,76);
  c.fillStyle='#e5a93c';
  c.fillRect(-20,-8,32,10);
  c.fillRect(-20,10,24,6);
  // Red ribbon bookmark
  poly(c,[[12,-36],[24,-36],[24,20],[18,10],[12,20]],'#e5383b');
 }
 c.restore();
}

function drawBoat(c:CanvasRenderingContext2D,boat:HarborBoat,x:number,y:number){
 c.save();
 c.translate(x,y);
 if(boat==='sailboat'){
  // White triangular sails + red hull
  bone(c,[[0,8],[0,-96]],6,'#5c3d22');
  poly(c,[[4,-92],[4,-4],[60,-4]],'#fff8ee');
  poly(c,[[-4,-80],[-4,-4],[-46,-4]],'#e3ecf5');
  poly(c,[[-56,6],[58,6],[40,34],[-42,34]],'#d94848');
 }else if(boat==='tugboat'){
  // Chunky cabin + striped smokestack + puff
  c.fillStyle='#2c3a47';c.fillRect(-8,-68,20,38);
  c.fillStyle='#e5383b';c.fillRect(-8,-54,20,10);
  oval(c,8,-84,14,10,'rgba(240,246,250,0.82)');
  c.fillStyle='#f4ead5';c.beginPath();c.roundRect(-34,-34,68,42,8);c.fill();
  c.fillStyle='#5ca4d6';c.fillRect(-22,-24,18,16);c.fillRect(6,-24,18,16);
  poly(c,[[-62,6],[66,6],[52,36],[-50,36]],'#2c5282');
 }else{
  // Sleek narrow kayak + double-blade paddle
  poly(c,[[-76,12],[-42,30],[42,30],[76,12],[40,10],[-40,10]],'#e8a42e');
  oval(c,0,12,24,7,'#3d2b1f');
  bone(c,[[-46,-26],[46,4]],5,'#5a3b20');
  oval(c,-52,-28,16,7,'#22c7e8',-0.3);
  oval(c,52,6,16,7,'#22c7e8',-0.3);
 }
 c.restore();
}

/** Authored illustrated Detective scene animation (0..8000ms). Zero metadata or text clues! */
export function renderDetective(c:CanvasRenderingContext2D,scene:DetectiveScene,elapsed:number){
 const p=Math.max(0,Math.min(1,(elapsed-1700)/2300));
 const ease=p*p*(3-2*p);

 if(scene.kind==='cafe'){
  // Warm bakery wall + striped awning + wooden counter
  c.fillStyle='#f5e6d3';c.fillRect(0,0,W,H);
  // Striped awning along top
  for(let i=0;i<12;i++){
   c.fillStyle=i%2===0?'#d94f5c':'#fff8ef';
   c.fillRect(i*(W/12),0,W/12+1,98);
   oval(c,(i+0.5)*(W/12),98,W/24,18,c.fillStyle);
  }
  // Bakery counter
  c.fillStyle='#8c5a37';c.fillRect(0,H*0.67,W,H*0.33);
  c.fillStyle='#b87e52';c.fillRect(0,H*0.64,W,26);

  const xs=[W*0.24,W*0.50,W*0.76];
  // Three ceramic plates
  for(const px of xs){
   oval(c,px,H*0.63,98,20,'#dbe3e8');
   oval(c,px,H*0.62,80,14,'#ffffff');
  }
  // Draw pastries; takenIndex gets pulled away by cat paw!
  const targetX=xs[scene.takenIndex];
  const exitX=scene.pawSide==='left'?-160:W+160;
  const grabIn=Math.max(0,Math.min(1,(elapsed-1500)/1400));
  const pullOut=Math.max(0,Math.min(1,(elapsed-3100)/1800));
  const grabEase=grabIn*grabIn*(3-2*grabIn);
  const pullEase=pullOut*pullOut*(3-2*pullOut);

  for(const [i,item] of scene.items.entries()){
   if(i===scene.takenIndex){
    if(pullEase>0.05){
     // Crumbs left behind on the empty plate
     c.fillStyle='#c98a3b';
     for(const [cx,cy] of [[-24,2],[-8,-4],[14,4],[28,-2],[2,6]])oval(c,targetX+cx,H*0.62+cy,5,3,'#c98a3b');
    }
    const px=targetX+(exitX-targetX)*pullEase;
    drawPastry(c,item,px,H*0.56-Math.sin(pullEase*Math.PI)*35);
   }else{
    drawPastry(c,item,xs[i],H*0.56);
   }
  }
  // Mischievous striped cat paw reaching in from left or right
  if(grabIn>0){
   const reach=pullOut>0?(1-pullEase):grabEase;
   const edgeX=scene.pawSide==='left'?-80:W+80;
   const pawX=edgeX+(targetX-edgeX)*reach;
   const pawY=H*0.49;
   bone(c,[[edgeX,pawY+18],[pawX,pawY]],44,'#525866');
   // Cute striped markings & paw pads
   oval(c,pawX,pawY,30,24,'#666d7d');
   for(const dy of [-10,0,10])oval(c,pawX+(scene.pawSide==='left'?18:-18),pawY+dy,9,7,'#f4a7b9');
  }
  return;
 }

 if(scene.kind==='desk'){
  // Study room wall + window + warm wooden desk
  c.fillStyle='#2a3b47';c.fillRect(0,0,W,H);
  c.fillStyle='#87c4e8';c.fillRect(W*0.36,44,W*0.28,200);
  c.strokeStyle='#efe4d4';c.lineWidth=12;c.strokeRect(W*0.36,44,W*0.28,200);
  bone(c,[[W*0.5,44],[W*0.5,244]],10,'#efe4d4');
  bone(c,[[W*0.36,144],[W*0.64,144]],10,'#efe4d4');
  // Wooden desk surface
  c.fillStyle='#8c5938';c.fillRect(0,H*0.64,W,H*0.36);
  c.fillStyle='#a86f49';c.fillRect(0,H*0.62,W,24);

  const xs=[W*0.18,W*0.39,W*0.61,W*0.82];
  for(const x of xs)oval(c,x,H*0.66,74,16,'#6b4228');
  const [a,b]=scene.swapPair;
  for(const [i,item] of scene.items.entries()){
   let x=xs[i],y=H*0.54;
   if(i===a){
    x=xs[a]+(xs[b]-xs[a])*ease;
    y=H*0.54-Math.sin(ease*Math.PI)*130;
   }else if(i===b){
    x=xs[b]+(xs[a]-xs[b])*ease;
    y=H*0.54+Math.sin(ease*Math.PI)*65;
   }
   drawDeskObject(c,item,x,y);
  }
  // Paper airplane glides in and lands on top of planeTarget!
  const planeP=Math.max(0,Math.min(1,(elapsed-3600)/1900));
  const pe=planeP*planeP*(3-2*planeP);
  if(planeP>0){
   const tx=xs[scene.planeTarget],ty=H*0.40;
   const px=-80+(tx+80)*pe;
   const py=120+(ty-120)*pe-Math.sin(pe*Math.PI)*90;
   c.save();
   c.translate(px,py);
   c.rotate((1-pe)*0.25-0.12);
   poly(c,[[-42,-16],[44,4],[-28,22],[-14,2]],'#ffffff');
   poly(c,[[-14,2],[44,4],[-20,10]],'#cfdbe6');
   c.restore();
  }
  return;
 }

 // Harbor Pier scene: coastal sky, striped lighthouse with wind flag, wooden pier, 3 boats
 const sky=c.createLinearGradient(0,0,0,H*0.56);
 sky.addColorStop(0,'#5ea6d8');sky.addColorStop(1,'#c7e5f7');
 c.fillStyle=sky;c.fillRect(0,0,W,H*0.56);
 // Ocean water
 c.fillStyle='#24648c';c.fillRect(0,H*0.56,W,H*0.44);
 // Striped lighthouse on far left
 poly(c,[[62,H*0.56],[82,168],[134,168],[154,H*0.56]],'#ffffff');
 poly(c,[[72,H*0.44],[144,H*0.44],[138,H*0.33],[78,H*0.33]],'#d94848');
 poly(c,[[80,H*0.27],[136,H*0.27],[132,190],[84,190]],'#d94848');
 c.fillStyle='#ffd23f';c.fillRect(88,136,40,34);
 poly(c,[[80,136],[108,104],[136,136]],'#2c3a47');
 // Lighthouse flag (reverses or holds direction cleanly in AFTER!)
 const flagX=108,flagY=104;
 bone(c,[[flagX,flagY],[flagX,flagY-52]],5,'#2c3a47');
 const dir=elapsed>3000?(scene.flagDir==='right'?1:-1):(scene.flagDir==='right'?-1:1);
 poly(c,[[flagX,flagY-50],[flagX+dir*58,flagY-38],[flagX,flagY-24]],'#ffb020');

 // Wooden pier pilings
 c.fillStyle='#6d4c33';c.fillRect(0,H*0.54,W*0.86,20);
 for(let px=180;px<W*0.85;px+=160)c.fillRect(px,H*0.56,22,74);

 const xs=[W*0.30,W*0.54,W*0.77];
 for(const [i,boat] of scene.boats.entries()){
  const sailOut=i===scene.departedIndex?ease:0;
  const bx=xs[i]+sailOut*(W+180-xs[i]);
  // Departing boat steers smoothly into foreground open water lane so it never overlaps moored boats!
  const by=H*0.64+Math.sin(elapsed/450+i)*5+sailOut*76;
  if(sailOut>0.08){
   // Foamy wake behind the departing boat
   c.strokeStyle='rgba(255,255,255,0.68)';c.lineWidth=6;
   c.beginPath();c.moveTo(xs[i]+16,H*0.68);c.quadraticCurveTo((xs[i]+bx)/2,by+24,Math.min(W,bx-52),by+18);c.stroke();
  }
  drawBoat(c,boat,bx,by);
 }
}

/** Shared 3-panel BEFORE / DURING / AFTER visual evidence so both state AND motion clues are fully inspectable! */
export function renderDetectiveReview(c:CanvasRenderingContext2D,scene:DetectiveScene){
 c.fillStyle='#14222c';
 c.fillRect(0,0,W,H);
 const gap=18;
 const panelW=(W-40-gap*2)/3;
 const panelH=panelW*(H/W);
 const topY=Math.round((H-panelH)/2+26);
 const midTime=scene.kind==='cafe'?2950:scene.kind==='desk'?4350:3000;
 const stamps:[string,number,string,string][]=[
  ['BEFORE',0,'#2a4152','#8ca3b0'],
  ['DURING',midTime,'#1f4d57','#3be8ff'],
  ['AFTER',7200,'#ffb020','#ffb020'],
 ];
 for(const [i,[label,elapsed,pillBg,border]] of stamps.entries()){
  const x=20+i*(panelW+gap);
  c.save();
  c.beginPath();
  c.roundRect(x,topY,panelW,panelH,16);
  c.clip();
  c.translate(x,topY);
  c.scale(panelW/W,panelH/H);
  renderDetective(c,scene,elapsed);
  c.restore();
  c.strokeStyle=border;
  c.lineWidth=4;
  c.beginPath();
  c.roundRect(x,topY,panelW,panelH,16);
  c.stroke();
  // Crisp pill badge above each panel
  c.fillStyle=pillBg;
  c.beginPath();c.roundRect(x+8,topY-54,154,40,12);c.fill();
  c.font='800 24px system-ui, sans-serif';
  c.fillStyle=i===2?'#14112e':'#eef5fa';
  c.textAlign='center';
  c.textBaseline='middle';
  c.fillText(label,x+85,topY-34);
 }
}

// ---------------------------------------------------------------------------
// Wordplay Card & Full-Stage Celebratory Simultaneous Reveal
// ---------------------------------------------------------------------------
export function renderWordplay(c:CanvasRenderingContext2D,clue:string,lockedCount:number,totalPlayers:number){
 renderBackdrop(c,'parlor');
 c.fillStyle='#fcf7ec';
 c.strokeStyle='#ffb020';
 c.lineWidth=6;
 c.beginPath();
 c.roundRect(W*0.08,H*0.14,W*0.84,H*0.72,30);
 c.fill();
 c.stroke();

 // Category tag
 c.fillStyle='#231f4f';
 c.beginPath();c.roundRect(W/2-180,H*0.20,360,44,22);c.fill();
 c.fillStyle='#ffb020';
 c.font='800 22px system-ui, sans-serif';
 c.textAlign='center';
 c.textBaseline='middle';
 c.fillText('WORDPLAY · PRIVATE LOCK',W/2,H*0.20+22);

 // Bold readable prompt
 c.fillStyle='#181433';
 c.font='800 48px system-ui, sans-serif';
 const words=clue.split(' ');
 const lines:string[]=[];
 let current='';
 for(const word of words){
  const test=current?`${current} ${word}`:word;
  if(c.measureText(test).width>W*0.72&&current){lines.push(current);current=word;}
  else current=test;
 }
 if(current)lines.push(current);
 const startY=H*0.50-(lines.length-1)*32;
 for(const [i,line] of lines.entries())c.fillText(line,W/2,startY+i*64);

 c.fillStyle='#5c5280';
 c.font='700 25px system-ui, sans-serif';
 c.fillText(`${lockedCount} of ${totalPlayers} seats locked · scored together at reveal`,W/2,H*0.77);
}

/** Celebratory full-stage reveal composition for Wordplay & Detective — responsive up to 12 seats! */
export function renderSealedReveal(
 c:CanvasRenderingContext2D,mode:RoundMode,answer:string,sealed:SealedReveal[],
){
 renderBackdrop(c,'parlor');
 const fitText=(text:string,maxW:number,startPx:number,minPx:number,weight=800)=>{
  let px=startPx;
  while(px>minPx){
   c.font=`${weight} ${px}px system-ui, sans-serif`;
   if(c.measureText(text).width<=maxW)break;
   px-=2;
  }
  c.font=`${weight} ${px}px system-ui, sans-serif`;
  let out=text;
  while(out.length>4&&c.measureText(out).width>maxW)out=out.slice(0,-2)+'…';
  return out;
 };

 const compact=sealed.length>6;
 // Header ribbon
 c.fillStyle='#ffb020';
 c.font=`800 ${compact?24:28}px system-ui, sans-serif`;
 c.textAlign='center';
 c.textBaseline='middle';
 c.fillText(`${MODE_META[mode].label.toUpperCase()} REVEAL · THE ANSWER WAS`,W/2,compact?56:88);

 // Giant hero answer pill
 const pillY=compact?82:122,pillH=compact?84:106;
 c.fillStyle='#14112e';
 c.strokeStyle='#ffb020';
 c.lineWidth=5;
 c.beginPath();c.roundRect(W*0.16,pillY,W*0.68,pillH,24);c.fill();c.stroke();
 c.fillStyle='#ffffff';
 const heroText=fitText(answer.toUpperCase(),W*0.62,compact?50:60,26,900);
 c.fillText(heroText,W/2,pillY+pillH/2+2);

 // Responsive grid that fits 1..12 players cleanly inside 1280×720 without clipping!
 const count=sealed.length;
 const cols=count<=3?Math.max(1,count):count<=6?3:4;
 const rows=Math.max(1,Math.ceil(count/cols));
 const gapX=cols>=4?18:24,gapY=rows>=3?14:20;
 const startY=pillY+pillH+(compact?22:38);
 const availH=H-startY-26;
 const cardH=Math.min(168,Math.floor((availH-(rows-1)*gapY)/rows));
 const cardW=Math.min(350,Math.floor((W-96-(cols-1)*gapX)/cols));
 const rowW=cols*cardW+(cols-1)*gapX;
 const startX=(W-rowW)/2;

 sealed.forEach((entry,i)=>{
  const col=i%cols,row=Math.floor(i/cols);
  const x=startX+col*(cardW+gapX);
  const y=startY+row*(cardH+gapY);
  const missing=entry.text==='(no answer)';
  c.fillStyle=entry.correct?'#174a34':missing?'#241f46':'#2f275c';
  c.strokeStyle=entry.correct?'#4be38a':missing?'#5a528a':'#7b70b0';
  c.lineWidth=3.5;
  c.beginPath();c.roundRect(x,y,cardW,cardH,18);c.fill();c.stroke();

  const pad=18,maxTextW=cardW-pad*2;
  c.textAlign='left';
  c.fillStyle=entry.correct?'#9ff5c4':'#c7bfe8';
  const nameLine=fitText(entry.name,maxTextW,compact?18:22,14,700);
  c.fillText(nameLine,x+pad,y+Math.round(cardH*0.23));

  c.fillStyle=missing?'#9b94c2':'#ffffff';
  const guessRaw=missing?'No answer':`“${entry.text}”`;
  const guessLine=fitText(guessRaw,maxTextW,compact?24:31,15,800);
  c.fillText(guessLine,x+pad,y+Math.round(cardH*0.54));

  c.fillStyle=entry.correct?'#4be38a':missing?'#a7a1cf':'#ff8a8a';
  const statusText=entry.correct?'✓ CORRECT  +300':missing?'— TIMED OUT  +0':'✗ MISS  +0';
  fitText(statusText,maxTextW,compact?18:23,13,800);
  c.fillText(statusText,x+pad,y+Math.round(cardH*0.82));
 });
}
