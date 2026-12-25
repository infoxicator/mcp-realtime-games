/** The five Cranium-inspired party modes. No general-knowledge trivia. */
export const MODES=['draw','act','sculpt','detective','wordplay'] as const;
export type RoundMode=typeof MODES[number];
export type DeckMode=RoundMode|'mix';

export const MODE_META:Record<RoundMode,{label:string;short:string;verb:string;performer:boolean;sealed:boolean}>={
 draw:{label:'Draw',short:'Draw',verb:'draws',performer:true,sealed:false},
 act:{label:'Cameo',short:'Cameo',verb:'acts',performer:true,sealed:false},
 sculpt:{label:'Sculpt',short:'Sculpt',verb:'sculpts',performer:true,sealed:false},
 detective:{label:'Detective',short:'Detective',verb:'watches',performer:false,sealed:true},
 wordplay:{label:'Wordplay',short:'Wordplay',verb:'solves',performer:false,sealed:true},
};

// ---------------------------------------------------------------------------
// Cameo Avatar: bounded full-body pose & motion contract
// ---------------------------------------------------------------------------
export const HAND_POSES=['open','grip','point','flat'] as const;
export type HandPose=typeof HAND_POSES[number];

export const FACE_EXPRESSIONS=['neutral','focused','effort','strain','surprised','happy'] as const;
export type FaceExpression=typeof FACE_EXPRESSIONS[number];

/**
 * 100×100 stage coordinates & bounded joint angles (degrees relative to neutral).
 * Supports planted wide stances, 2.5D torso twist, independent wrist rotation,
 * front-of-chest two-handed contact, articulated hand shapes, and expressive faces
 * so physical actions like "opening a stuck jar" read unmistakably without labels.
 */
export interface Pose{
 x:number;              // 20..80 horizontal stage position (50 center)
 crouch:number;         // 0..75 knee bend & drop
 lean:number;           // -35..35 lateral torso lean (deg)
 twist:number;          // -45..45 torso/shoulder yaw twist (deg)
 look:number;           // -50..50 gaze & head yaw (deg)
 headTilt:number;       // -30..30 head tilt / strain / recoil (deg)
 expression:FaceExpression;
 leftArm:number;        // -170..170 shoulder angle (0 down, +90 out, +155 up, <0 across chest)
 rightArm:number;       // -170..170
 leftElbow:number;      // -165..165 elbow bend added to arm angle (negative bends inward toward chest)
 rightElbow:number;     // -165..165
 leftWrist:number;      // -90..90 wrist twist/rotation
 rightWrist:number;     // -90..90
 leftHand:HandPose;
 rightHand:HandPose;
 leftLeg:number;        // -50..60 leg stride/stance (positive = wider outward stance)
 rightLeg:number;       // -50..60
 lift:number;           // 0..40 how far the feet are off the floor (a jump or a fall)
}

export const BASE_POSE:Pose={
 x:50,crouch:0,lean:0,twist:0,look:0,headTilt:0,
 expression:'neutral',
 leftArm:14,rightArm:14,leftElbow:-10,rightElbow:-10,
 leftWrist:0,rightWrist:0,
 leftHand:'open',rightHand:'open',
 leftLeg:10,rightLeg:10,lift:0,
};

export interface PoseFrame{ms:number;pose:Pose}
export const MAX_ACT_FRAMES=8;
export const MIN_ACT_FRAMES=2;
export const MAX_ACT_MS=8500;
export const MIN_FRAME_MS=200;
export const MAX_FRAME_MS=1500;

export const POSE_BOUNDS={
 x:[20,80],crouch:[0,75],lean:[-35,35],twist:[-45,45],look:[-50,50],headTilt:[-30,30],
 leftArm:[-170,170],rightArm:[-170,170],leftElbow:[-165,165],rightElbow:[-165,165],
 leftWrist:[-90,90],rightWrist:[-90,90],
 leftLeg:[-50,60],rightLeg:[-50,60],lift:[0,40],
} as const;

const RAD=Math.PI/180;
export const UPPER_ARM=100,FORE_ARM=94;
const FLOOR=640,BODY_UNIT=5.4;
/** The skeleton in stage pixels. The avatar is drawn on it, and hand targets are solved with it. */
export function body(p:Pose){
 const figureX=12.8*p.x,up=p.lift*3.2,along=([x,y]:[number,number],l:number):[number,number]=>[x+Math.sin(p.lean*RAD)*l,y-Math.cos(p.lean*RAD)*l];
 const hip:[number,number]=[figureX,412+p.crouch*1.55-up],torso=along(hip,164),neck=along(torso,30),twist=p.twist*RAD;
 const span=60*Math.max(.68,Math.cos(twist*.72)),shift=Math.sin(twist)*7,tip=Math.sin(twist)*5;
 return {figureX,up,hip,torso,neck,leftShoulder:[torso[0]-span+shift,torso[1]+tip] as [number,number],rightShoulder:[torso[0]+span+shift,torso[1]-tip] as [number,number]};
}
/** A place for a hand: x from the middle of the body (minus is stage left), y up from the floor; 100 is the top of the head. */
export interface HandPlace{x:number;y:number}
export const HAND_BOUNDS={x:[-60,60],y:[0,140]} as const;
/** Shoulder and elbow angles that put a hand at a place, or as near as the arm reaches, with the elbow outwards. */
export function reach(pose:Pose,side:-1|1,{x,y}:HandPlace):{arm:number;elbow:number}{
 const {figureX,leftShoulder,rightShoulder}=body(pose),from=side<0?leftShoulder:rightShoulder;
 const dx=figureX+x*BODY_UNIT-from[0],dy=FLOOR-y*BODY_UNIT-from[1],d=Math.max(24,Math.min(UPPER_ARM+FORE_ARM-1,Math.hypot(dx,dy)));
 const base=Math.atan2(dx,dy)/RAD,bend=Math.acos(Math.max(-1,Math.min(1,(UPPER_ARM**2+d*d-FORE_ARM**2)/(2*UPPER_ARM*d))))/RAD;
 const turn=(a:number)=>((a+540)%360)-180,options=[base+bend,base-bend].map(upper=>{
  const ex=from[0]+Math.sin(upper*RAD)*UPPER_ARM,ey=from[1]+Math.cos(upper*RAD)*UPPER_ARM,l=d/Math.max(1,Math.hypot(dx,dy));
  const fore=Math.atan2(from[0]+dx*l-ex,from[1]+dy*l-ey)/RAD,arm=turn(side*upper);
  return {arm:Math.round(arm),elbow:Math.round(turn(side*fore-arm)),out:side*(ex-from[0])+(ey-from[1])*.25};
 }).sort((a,b)=>b.out-a.out);
 const {arm,elbow}=options.find(o=>Math.abs(o.arm)<=170&&Math.abs(o.elbow)<=165)??options[0],keep=(v:number,m:number)=>Math.max(-m,Math.min(m,v));
 return {arm:keep(arm,170),elbow:keep(elbow,165)};
}
/** For the model: how to choreograph without guessing joint angles. */
export const POSE_GUIDE='Place hands with leftHandAt / rightHandAt {x,y}: x is from the middle of the body (-60 stage left to 60 stage right), y is height (0 floor, 50 waist, 66 chest, 85 chin, 100 top of the head, 120 overhead). '+
 'Hands that hold one thing stay about 6 apart: hold a jar with rightHandAt {x:3,y:70} and leftHandAt {x:-2,y:62}. Arms reach about 35 from the shoulders at x ±11, y 74. leftHand is the one on stage left. '+
 'Or use leftArm / leftElbow angles. lift jumps, crouch squats, lean tips sideways, x walks across the stage. Exaggerate, show effort and result with expression, and repeat the main action.';

const isObj=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const isHand=(v:unknown):v is HandPose=>typeof v==='string'&&(HAND_POSES as readonly string[]).includes(v);
const isExpr=(v:unknown):v is FaceExpression=>typeof v==='string'&&(FACE_EXPRESSIONS as readonly string[]).includes(v);

/** Validates 2–8 keyframes and fills omitted pose fields from the previous keyframe. */
export function parsePoseFrames(raw:unknown):{frames:PoseFrame[]}|{error:string}{
 if(!Array.isArray(raw)||raw.length<MIN_ACT_FRAMES||raw.length>MAX_ACT_FRAMES)
  return {error:`Provide between ${MIN_ACT_FRAMES} and ${MAX_ACT_FRAMES} pose frames.`};
 let last:Pose={...BASE_POSE};
 let totalMs=0;
 // A hand stays at its place while the body moves, until a frame moves it or sets an angle of that arm.
 const hands:Partial<Record<'left'|'right',HandPlace>>={};
 const frames:PoseFrame[]=[];
 for(let i=0;i<raw.length;i++){
  const item=raw[i];
  if(!isObj(item))return {error:`Frame ${i+1} must be an object with ms and pose.`};
  const ms=item.ms;
  if(typeof ms!=='number'||!Number.isFinite(ms)||!Number.isInteger(ms)||ms<MIN_FRAME_MS||ms>MAX_FRAME_MS)
   return {error:`Frame ${i+1} ms must be an integer between ${MIN_FRAME_MS} and ${MAX_FRAME_MS}.`};
  totalMs+=ms;
  if(totalMs>MAX_ACT_MS)return {error:`Total pose sequence duration must be at most ${MAX_ACT_MS} ms.`};
  const rawPose=item.pose;
  if(rawPose!==undefined&&!isObj(rawPose))return {error:`Frame ${i+1} pose must be an object.`};
  const next:Pose={...last};
  if(rawPose){
   for(const [key,value] of Object.entries(rawPose)){
    if(key==='leftHand'||key==='rightHand'){
     if(!isHand(value))return {error:`Frame ${i+1} ${key} must be one of: ${HAND_POSES.join(', ')}.`};
     next[key]=value;
     continue;
    }
    if(key==='leftHandAt'||key==='rightHandAt'){
     const at=value as Partial<HandPlace>|null;
     if(!isObj(value)||typeof at?.x!=='number'||typeof at.y!=='number'||!(Math.abs(at.x)<=HAND_BOUNDS.x[1])||!(at.y>=0&&at.y<=HAND_BOUNDS.y[1]))
      return {error:`Frame ${i+1} ${key} needs x from -60 to 60 and y from 0 to 140.`};
     hands[key==='leftHandAt'?'left':'right']={x:at.x,y:at.y};
     continue;
    }
    if(key==='expression'){
     if(!isExpr(value))return {error:`Frame ${i+1} expression must be one of: ${FACE_EXPRESSIONS.join(', ')}.`};
     next.expression=value;
     continue;
    }
    const bounds=(POSE_BOUNDS as Record<string,readonly [number,number]>)[key];
    if(!bounds)return {error:`Frame ${i+1} has unknown pose field "${key}".`};
    if(typeof value!=='number'||!Number.isFinite(value)||value<bounds[0]||value>bounds[1])
     return {error:`Frame ${i+1} ${key} must be between ${bounds[0]} and ${bounds[1]}.`};
    (next as unknown as Record<string,number>)[key]=Math.round(value);
   }
  }
  for(const [hand,side] of [['left',-1],['right',1]] as const){
   if(rawPose&&!(`${hand}HandAt` in rawPose)&&(`${hand}Arm` in rawPose||`${hand}Elbow` in rawPose))delete hands[hand];
   const place=hands[hand];
   if(place){const {arm,elbow}=reach(next,side,place);next[`${hand}Arm`]=arm;next[`${hand}Elbow`]=elbow;}
  }
  frames.push({ms,pose:next});
  last=next;
 }
 return {frames};
}

export function samplePose(frames:PoseFrame[],elapsed:number):Pose{
 const total=frames.reduce((sum,f)=>sum+f.ms,0);
 if(elapsed<0||!total)return BASE_POSE;
 let t=elapsed%total;
 for(let i=0;i<frames.length;i++){
  const f=frames[i];
  if(t>=f.ms){t-=f.ms;continue;}
  const u=t/f.ms;
  const v=u*u*(3-2*u);
  const next=frames[(i+1)%frames.length].pose;
  const lerp=(a:number,b:number)=>a+(b-a)*v;
  return {
   x:lerp(f.pose.x,next.x),
   crouch:lerp(f.pose.crouch,next.crouch),
   lean:lerp(f.pose.lean,next.lean),
   twist:lerp(f.pose.twist,next.twist),
   look:lerp(f.pose.look,next.look),
   headTilt:lerp(f.pose.headTilt,next.headTilt),
   expression:v<0.45?f.pose.expression:next.expression,
   leftArm:lerp(f.pose.leftArm,next.leftArm),
   rightArm:lerp(f.pose.rightArm,next.rightArm),
   leftElbow:lerp(f.pose.leftElbow,next.leftElbow),
   rightElbow:lerp(f.pose.rightElbow,next.rightElbow),
   leftWrist:lerp(f.pose.leftWrist,next.leftWrist),
   rightWrist:lerp(f.pose.rightWrist,next.rightWrist),
   leftHand:v<0.5?f.pose.leftHand:next.leftHand,
   rightHand:v<0.5?f.pose.rightHand:next.rightHand,
   leftLeg:lerp(f.pose.leftLeg,next.leftLeg),
   rightLeg:lerp(f.pose.rightLeg,next.rightLeg),
   lift:lerp(f.pose.lift??0,next.lift??0),
  };
 }
 return frames[0].pose;
}

/** Rehearsals for the "See the AI act" window (no camera, no AI call). */
const rehearse=(frames:unknown)=>{const parsed=parsePoseFrames(frames);if('error' in parsed)throw new Error(parsed.error);return parsed.frames;};
export const PREVIEW_SEQUENCES:Record<'stuck-jar'|'wave',{label:string;frames:PoseFrame[]}>={
 // The left hand holds the jar and the right hand is on the lid, straight above it, until the lid comes off.
 'stuck-jar':{label:'Opening a stuck jar',frames:rehearse([
  {ms:520,pose:{leftHandAt:{x:-2,y:60},rightHandAt:{x:2,y:70},leftHand:'grip',rightHand:'grip',crouch:6,headTilt:4,expression:'focused',leftLeg:20,rightLeg:20}},
  {ms:520,pose:{leftHandAt:{x:-1,y:56},rightHandAt:{x:-1,y:66},crouch:20,lean:-8,twist:-16,headTilt:-10,leftWrist:-20,rightWrist:-60,expression:'effort',leftLeg:28,rightLeg:24}},
  {ms:360,pose:{leftHandAt:{x:-2,y:59},rightHandAt:{x:4,y:69},crouch:12,lean:3,twist:6,headTilt:4,leftWrist:0,rightWrist:50,expression:'focused'}},
  {ms:760,pose:{leftHandAt:{x:-3,y:50},rightHandAt:{x:-3,y:60},crouch:38,lean:-13,twist:-22,headTilt:-16,leftWrist:-30,rightWrist:-80,expression:'strain',leftLeg:36,rightLeg:32}},
  {ms:420,pose:{leftHandAt:{x:-1,y:50},rightHandAt:{x:0,y:60},crouch:40,lean:-9,twist:-17,expression:'strain'}},
  {ms:420,pose:{leftHandAt:{x:-4,y:62},rightHandAt:{x:30,y:104},crouch:0,lean:9,twist:16,look:20,headTilt:-12,leftWrist:0,rightWrist:20,expression:'surprised',leftLeg:20,rightLeg:28,lift:5}},
  {ms:950,pose:{leftHandAt:{x:-4,y:64},rightHandAt:{x:27,y:98},crouch:0,lean:4,twist:8,look:20,headTilt:-4,expression:'happy',leftLeg:16,rightLeg:18,lift:0}},
 ])},
 wave:{label:'Friendly wave',frames:rehearse([
  {ms:460,pose:{expression:'happy'}},
  {ms:480,pose:{rightHandAt:{x:18,y:112},lean:6,twist:8,look:12,headTilt:6,leftLeg:14,rightLeg:16,x:52}},
  {ms:340,pose:{rightHandAt:{x:34,y:106},lean:4,headTilt:2}},
  {ms:380,pose:{rightHandAt:{x:17,y:112},lean:8,headTilt:6}},
  {ms:340,pose:{rightHandAt:{x:34,y:105},lean:4,headTilt:2}},
  {ms:620,pose:{rightArm:20,rightElbow:-10,lean:-2,twist:0,look:0,headTilt:0,x:50}},
 ])},
};

// ---------------------------------------------------------------------------
// Sculpt: bounded clay pieces (shared workbench & turntable)
// ---------------------------------------------------------------------------
export const CLAY_LIMIT=18;
export const CLAY_SHAPES=['ball','block','roll'] as const;
export type ClayShape=typeof CLAY_SHAPES[number];
export const CLAY_COLORS=['#d4603c','#4f86dc','#4faa74','#f0b13a','#a678d4','#f7efe2'] as const;
export const CLAY_COLOR_NAMES=['Terracotta','Blue','Green','Gold','Lilac','Ivory'] as const;

/** One unit is the same length on every axis. shared/clay.ts has the exact shapes. */
export interface ClayPiece{
 shape:ClayShape;
 color:number;   // 0..5
 x:number;       // 6..94, 50 is the middle of the platter
 y:number;       // 6..94, goes down; the platter is at 94
 z:number;       // -35..35, towards the viewer
 size:number;    // 3..30, the radius of a ball
 stretch:number; // 50..200 (% width; wider is flatter)
 angle:number;   // -180..180, clockwise as seen from the front
}
/** For the model: everything it needs to put clay where it means to. */
export const CLAY_GUIDE='x 50 is the middle; y goes down and the platter is y=94; z comes towards the viewer. One unit is the same on every axis. '+
 'ball: radius = size. block: half-width size, half-height 0.72*size, half-depth 0.8*size. roll: a sausage along x, half-length 1.5*size, radius 0.46*size (angle 90 stands it up). '+
 'stretch above 100 makes a piece wider and flatter, below 100 narrower and taller. A ball of size 15 on the platter has y=79; a ball of size 10 on top of it has y=55. '+
 'Pieces must touch: place eyes, noses and handles ON the surface (for a ball of size 15, a front detail has z about 14). The platter turns, so give the sculpture depth.';

export function parseClayPieces(raw:unknown):{pieces:ClayPiece[]}|{error:string}{
 if(!Array.isArray(raw)||raw.length>CLAY_LIMIT)
  return {error:`Provide an array of at most ${CLAY_LIMIT} clay pieces.`};
 const pieces:ClayPiece[]=[];
 for(let i=0;i<raw.length;i++){
  const item=raw[i];
  if(!isObj(item))return {error:`Piece ${i+1} must be an object.`};
  const shapeRaw=item.shape==='brick'?'block':item.shape;
  if(typeof shapeRaw!=='string'||!(CLAY_SHAPES as readonly string[]).includes(shapeRaw))
   return {error:`Piece ${i+1} shape must be ball, block, or roll.`};
  const intIn=(val:unknown,min:number,max:number)=>{
   if(typeof val!=='number'||!Number.isFinite(val))return null;
   const r=Math.round(val);
   return r>=min&&r<=max?r:null;
  };
  const color=intIn(item.color,0,CLAY_COLORS.length-1);
  // A tenth of a unit, so that pieces can rest exactly on each other.
  const tenthIn=(val:unknown)=>{
   if(typeof val!=='number'||!Number.isFinite(val))return null;
   const r=Math.round(val*10)/10;
   return r>=6&&r<=94?r:null;
  };
  const x=tenthIn(item.x);
  const y=tenthIn(item.y);
  const z=intIn(item.z??0,-35,35);
  const size=intIn(item.size,3,30);
  const stretch=intIn(item.stretch??100,50,200);
  const angle=intIn(item.angle??0,-180,180);
  if(color===null||x===null||y===null||z===null||size===null||stretch===null||angle===null)
   return {error:`Piece ${i+1} has out-of-bounds numbers (color 0-5, x/y 6-94, z -35..35, size 3-30, stretch 50-200, angle -180..180).`};
  pieces.push({shape:shapeRaw as ClayShape,color,x,y,z,size,stretch,angle});
 }
 return {pieces};
}

// ---------------------------------------------------------------------------
// Detective: illustrated mini-mysteries (distinctive objects, non-color questions!)
// ---------------------------------------------------------------------------
export const DETECTIVE_WATCH_MS=8000;

export const CAFE_ITEMS=['croissant','cupcake','pretzel'] as const;
export type CafeItem=typeof CAFE_ITEMS[number];

export const DESK_ITEMS=['globe','lamp','mug','book'] as const;
export type DeskItem=typeof DESK_ITEMS[number];

export const HARBOR_BOATS=['sailboat','tugboat','kayak'] as const;
export type HarborBoat=typeof HARBOR_BOATS[number];

export const PARADE_ANIMALS=['duck','penguin','rabbit','turtle'] as const;
export type ParadeAnimal=typeof PARADE_ANIMALS[number];

export const SHELF_TOYS=['robot','teddy','drum','dinosaur','rocket'] as const;
export type ShelfToy=typeof SHELF_TOYS[number];

type Place=0|1|2;
export type DetectiveScene=
 |{kind:'parade';animals:ParadeAnimal[];balloon:number}
 |{kind:'cups';start:Place;swaps:[Place,Place][]}
 |{kind:'shelf';toys:ShelfToy[];changed:number;arrival:ShelfToy}
 |{kind:'cafe';items:[CafeItem,CafeItem,CafeItem];takenIndex:0|1|2;pawSide:'left'|'right'}
 |{kind:'desk';items:[DeskItem,DeskItem,DeskItem,DeskItem];swapPair:[0|1|2|3,0|1|2|3];planeTarget:0|1|2|3}
 |{kind:'harbor';boats:[HarborBoat,HarborBoat,HarborBoat];departedIndex:0|1|2;flagDir:'left'|'right'};
