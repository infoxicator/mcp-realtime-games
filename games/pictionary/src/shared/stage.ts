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
 leftElbow:number;      // -150..150 elbow bend added to arm angle (negative bends inward toward chest)
 rightElbow:number;     // -150..150
 leftWrist:number;      // -90..90 wrist twist/rotation
 rightWrist:number;     // -90..90
 leftHand:HandPose;
 rightHand:HandPose;
 leftLeg:number;        // -50..60 leg stride/stance (positive = wider outward stance)
 rightLeg:number;       // -50..60
}

export const BASE_POSE:Pose={
 x:50,crouch:0,lean:0,twist:0,look:0,headTilt:0,
 expression:'neutral',
 leftArm:14,rightArm:14,leftElbow:-10,rightElbow:-10,
 leftWrist:0,rightWrist:0,
 leftHand:'open',rightHand:'open',
 leftLeg:10,rightLeg:10,
};

export interface PoseFrame{ms:number;pose:Pose}
export const MAX_ACT_FRAMES=8;
export const MIN_ACT_FRAMES=2;
export const MAX_ACT_MS=8500;
export const MIN_FRAME_MS=200;
export const MAX_FRAME_MS=1500;

export const POSE_BOUNDS={
 x:[20,80],crouch:[0,75],lean:[-35,35],twist:[-45,45],look:[-50,50],headTilt:[-30,30],
 leftArm:[-170,170],rightArm:[-170,170],leftElbow:[-150,150],rightElbow:[-150,150],
 leftWrist:[-90,90],rightWrist:[-90,90],
 leftLeg:[-50,60],rightLeg:[-50,60],
} as const;

const isObj=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const isHand=(v:unknown):v is HandPose=>typeof v==='string'&&(HAND_POSES as readonly string[]).includes(v);
const isExpr=(v:unknown):v is FaceExpression=>typeof v==='string'&&(FACE_EXPRESSIONS as readonly string[]).includes(v);

/** Validates 2–8 keyframes and fills omitted pose fields from the previous keyframe. */
export function parsePoseFrames(raw:unknown):{frames:PoseFrame[]}|{error:string}{
 if(!Array.isArray(raw)||raw.length<MIN_ACT_FRAMES||raw.length>MAX_ACT_FRAMES)
  return {error:`Provide between ${MIN_ACT_FRAMES} and ${MAX_ACT_FRAMES} pose frames.`};
 let last:Pose={...BASE_POSE};
 let totalMs=0;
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
  };
 }
 return frames[0].pose;
}

/**
 * Offline rehearsal sequences for the "Preview avatar" modal (no camera, no AI call).
 * "Opening a stuck jar" places left hand firmly gripping the lower jar body at center chest
 * and right hand directly stacked on the lid above it: planted stance -> first failed twist ->
 * regrip -> maximum grimacing strain -> sharp asymmetric lid pop while left hand keeps holding the jar!
 */
export const PREVIEW_SEQUENCES:Record<'stuck-jar'|'wave',{label:string;frames:PoseFrame[]}>={
 'stuck-jar':{
  label:'Opening a stuck jar',
  frames:[
   // 1. Hold imaginary jar upright at center chest: left hand cups jar body (flat cradle), right hand directly above gripping the lid!
   {ms:460,pose:{...BASE_POSE,x:50,crouch:8,lean:0,twist:2,look:0,headTilt:4,expression:'focused',leftArm:26,leftElbow:-128,leftWrist:-10,leftHand:'flat',rightArm:20,rightElbow:-136,rightWrist:14,rightHand:'grip',leftLeg:22,rightLeg:22}},
   // 2. First firm twist attempt — right wrist torques counter-clockwise directly over the supporting hand
   {ms:500,pose:{...BASE_POSE,x:49,crouch:20,lean:-7,twist:-16,look:-5,headTilt:-10,expression:'effort',leftArm:24,leftElbow:-126,leftWrist:-28,leftHand:'flat',rightArm:22,rightElbow:-142,rightWrist:-76,rightHand:'grip',leftLeg:28,rightLeg:24}},
   // 3. Lid refuses to budge — quick regrip on the lid
   {ms:340,pose:{...BASE_POSE,x:50,crouch:14,lean:3,twist:6,look:2,headTilt:4,expression:'focused',leftArm:26,leftElbow:-128,leftWrist:-8,leftHand:'flat',rightArm:18,rightElbow:-135,rightWrist:54,rightHand:'grip',leftLeg:26,rightLeg:26}},
   // 4. Maximum gritted-teeth strain! Deep planted stance, hands vertically stacked on jar & lid, right wrist twisting hard
   {ms:680,pose:{...BASE_POSE,x:48,crouch:34,lean:-12,twist:-22,look:-8,headTilt:-16,expression:'strain',leftArm:22,leftElbow:-124,leftWrist:-38,leftHand:'flat',rightArm:24,rightElbow:-145,rightWrist:-88,rightHand:'grip',leftLeg:36,rightLeg:30}},
   // 5. Hold peak strain quiver
   {ms:340,pose:{...BASE_POSE,x:49,crouch:36,lean:-10,twist:-19,look:-6,headTilt:-14,expression:'strain',leftArm:23,leftElbow:-125,leftWrist:-34,leftHand:'flat',rightArm:25,rightElbow:-145,rightWrist:-82,rightHand:'grip',leftLeg:36,rightLeg:32}},
   // 6. SUDDEN ASYMMETRIC POP! Left hand STILL cradles the jar at chest while right hand recoils high holding the popped lid!
   {ms:460,pose:{...BASE_POSE,x:52,crouch:6,lean:10,twist:18,look:16,headTilt:-14,expression:'surprised',leftArm:26,leftElbow:-128,leftWrist:0,leftHand:'flat',rightArm:114,rightElbow:22,rightWrist:55,rightHand:'grip',leftLeg:22,rightLeg:28}},
   // 7. Relieved proud inspection: gazes up at the conquered lid in right hand while cradling the open jar in left
   {ms:780,pose:{...BASE_POSE,x:51,crouch:2,lean:5,twist:10,look:20,headTilt:-6,expression:'happy',leftArm:26,leftElbow:-126,leftWrist:0,leftHand:'flat',rightArm:96,rightElbow:40,rightWrist:22,rightHand:'grip',leftLeg:18,rightLeg:20}},
  ],
 },
 wave:{
  label:'Friendly wave',
  frames:[
   {ms:460,pose:{...BASE_POSE,expression:'happy'}},
   {ms:520,pose:{...BASE_POSE,rightArm:124,rightElbow:24,rightWrist:-25,lean:7,twist:10,look:14,headTilt:6,expression:'happy',rightHand:'open',leftLeg:14,rightLeg:16,x:52}},
   {ms:340,pose:{...BASE_POSE,rightArm:116,rightElbow:62,rightWrist:32,lean:4,twist:6,look:10,headTilt:3,expression:'happy',rightHand:'open',leftLeg:14,rightLeg:16,x:52}},
   {ms:420,pose:{...BASE_POSE,rightArm:126,rightElbow:20,rightWrist:-28,lean:8,twist:12,look:14,headTilt:6,expression:'happy',rightHand:'open',leftLeg:14,rightLeg:18,x:53}},
   {ms:340,pose:{...BASE_POSE,rightArm:112,rightElbow:58,rightWrist:28,lean:5,twist:6,look:8,headTilt:2,expression:'happy',rightHand:'open',leftLeg:14,rightLeg:16,x:52}},
   {ms:620,pose:{...BASE_POSE,rightArm:44,rightElbow:-4,lean:-3,twist:-3,expression:'happy',x:50}},
   {ms:580,pose:{...BASE_POSE,expression:'happy'}},
  ],
 },
};

// ---------------------------------------------------------------------------
// Sculpt: bounded clay pieces (shared workbench & turntable)
// ---------------------------------------------------------------------------
export const CLAY_LIMIT=18;
export const CLAY_SHAPES=['ball','block','roll'] as const;
export type ClayShape=typeof CLAY_SHAPES[number];
export const CLAY_COLORS=['#c97052','#648bd2','#65a98b','#dfa948','#ae87cc','#f5ede3'] as const;
export const CLAY_COLOR_NAMES=['Terracotta','Blue','Green','Gold','Lilac','Ivory'] as const;

export interface ClayPiece{
 shape:ClayShape;
 color:number;   // 0..5
 x:number;       // 6..94
 y:number;       // 6..94
 z:number;       // -35..35
 size:number;    // 3..30
 stretch:number; // 50..200 (% aspect stretch; 100 = default)
 angle:number;   // -180..180
}

/** Geometry-aware y coordinate (6..94) where a clay piece rests flush on the wooden pottery platter. */
export function groundYFor(piece:Pick<ClayPiece,'shape'|'size'|'stretch'|'angle'>):number{
 const rx=piece.size*4.4*(piece.stretch/100);
 const ry=piece.size*4.4*(piece.shape==='roll'?0.42:piece.shape==='block'?0.76:0.96);
 const rad=(piece.angle??0)*Math.PI/180;
 const halfPx=Math.abs(Math.sin(rad))*rx+Math.abs(Math.cos(rad))*ry;
 // Matches WHEEL_Y=586 and scale y=(piece.y/100)*540+80 in stage-art.ts
 return Math.max(12,Math.min(92,Math.round(((586-halfPx-80)/540)*100)));
}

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
  const x=intIn(item.x,6,94);
  const y=intIn(item.y,6,94);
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

export type DetectiveScene=
 |{kind:'cafe';items:[CafeItem,CafeItem,CafeItem];takenIndex:0|1|2;pawSide:'left'|'right'}
 |{kind:'desk';items:[DeskItem,DeskItem,DeskItem,DeskItem];swapPair:[0|1|2|3,0|1|2|3];planeTarget:0|1|2|3}
 |{kind:'harbor';boats:[HarborBoat,HarborBoat,HarborBoat];departedIndex:0|1|2;flagDir:'left'|'right'};
