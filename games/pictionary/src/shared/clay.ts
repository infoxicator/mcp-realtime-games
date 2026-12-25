import type {ClayPiece} from './stage';

/**
 * The one definition of clay geometry. The renderer, the workbench (picking, dragging, snapping) and the server's
 * "is it floating?" feedback all use it, so what a tool call says is what everybody sees.
 *
 * One unit is the same length on every axis: a ball of size 15 is 15 units from its middle to its surface.
 * x goes right, y goes DOWN (like the piece coordinates), z comes towards the viewer. The platter is at y = PLATTER_Y.
 */
export const PLATTER_Y=94;
export const PLATTER_R=57;
/** Pieces this close count as pressed together. */
export const TOUCH=1.4;

export type V3=[number,number,number];
export interface Solid{at:V3;half:V3;r:number;cos:number;sin:number;ball:boolean}
type Form=Pick<ClayPiece,'shape'|'size'|'stretch'|'angle'>;

/** Stretch keeps the amount of clay: wider means flatter. */
export function halfSize({shape,size,stretch}:Form):{half:V3;r:number}{
 const s=Math.sqrt((stretch||100)/100);
 if(shape==='ball')return {half:[size*s,size/s,size],r:0};
 if(shape==='roll'){const r=size*.46/s;return {half:[Math.max(r,size*1.5*s),r,r],r};}
 const half:V3=[size*s,size*.72/s,size*.8];
 return {half,r:Math.min(...half)*.3};
}
export function solid(p:ClayPiece):Solid{
 const {half,r}=halfSize(p),a=p.angle*Math.PI/180;
 return {at:[p.x,p.y,p.z],half,r,cos:Math.cos(a),sin:Math.sin(a),ball:p.shape==='ball'};
}
/** From the middle of a piece down to its lowest point, after it is turned. */
export function reachDown(p:Form):number{
 const {half:[w,h],r}=halfSize(p),a=p.angle*Math.PI/180,sin=Math.abs(Math.sin(a)),cos=Math.abs(Math.cos(a));
 return p.shape==='ball'?Math.hypot(w*sin,h*cos):(w-r)*sin+(h-r)*cos+r;
}
const tenth=(v:number)=>Math.round(v*10)/10;
/** The y at which a piece rests on the platter. */
export function groundYFor(p:Form):number{return tenth(Math.max(6,PLATTER_Y-reachDown(p)));}

/** Distance from a point to the surface of a piece; negative inside. */
export function distanceTo(s:Solid,[x,y,z]:V3):number{
 const dx=x-s.at[0],dy=y-s.at[1],dz=z-s.at[2],px=dx*s.cos+dy*s.sin,py=dy*s.cos-dx*s.sin;
 if(s.ball){
  const k0=Math.hypot(px/s.half[0],py/s.half[1],dz/s.half[2]),k1=Math.hypot(px/s.half[0]**2,py/s.half[1]**2,dz/s.half[2]**2);
  return k1<1e-6?-Math.min(...s.half):k0*(k0-1)/k1;
 }
 const qx=Math.abs(px)-s.half[0]+s.r,qy=Math.abs(py)-s.half[1]+s.r,qz=Math.abs(dz)-s.half[2]+s.r;
 return Math.hypot(Math.max(qx,0),Math.max(qy,0),Math.max(qz,0))+Math.min(Math.max(qx,qy,qz),0)-s.r;
}

/** Even directions around a sphere, to sample the surface of a piece. */
const DIRECTIONS:V3[]=Array.from({length:90},(_,i)=>{
 const y=1-2*(i+.5)/90,r=Math.sqrt(1-y*y),a=i*2.399963;
 return [Math.cos(a)*r,y,Math.sin(a)*r];
});
function surface(s:Solid):V3[]{
 return DIRECTIONS.map(d=>{
  const local:V3=s.ball?[d[0]*s.half[0],d[1]*s.half[1],d[2]*s.half[2]]:(()=>{
   const m=Math.max(Math.abs(d[0]),Math.abs(d[1]),Math.abs(d[2]));
   return d.map((v,i)=>v/m*(s.half[i]-s.r)+v*s.r) as V3;
  })();
  return [s.at[0]+local[0]*s.cos-local[1]*s.sin,s.at[1]+local[0]*s.sin+local[1]*s.cos,s.at[2]+local[2]];
 });
}
export function gap(a:ClayPiece,b:ClayPiece):number{
 const A=solid(a),B=solid(b);
 return Math.min(...surface(A).map(p=>distanceTo(B,p)),...surface(B).map(p=>distanceTo(A,p)));
}
export const onPlatter=(p:ClayPiece)=>PLATTER_Y-p.y-reachDown(p)<=TOUCH;

/** The pieces that nothing holds up: no chain of touching pieces leads from them to the platter. */
export function floating(pieces:ClayPiece[]):number[]{
 const held=new Set(pieces.flatMap((p,i)=>onPlatter(p)?[i]:[]));
 for(const i of held)pieces.forEach((p,j)=>{if(!held.has(j)&&gap(pieces[i],p)<=TOUCH)held.add(j);});
 return pieces.flatMap((_,i)=>held.has(i)?[]:[i]);
}
/** Lowers one piece until it touches the platter or another piece, and presses it in a little. */
export function drop(pieces:ClayPiece[],index:number,from=pieces[index].y):number{
 const ground=groundYFor(pieces[index]),others=pieces.filter((_,i)=>i!==index);
 for(let y=from;y<ground;y+=.5){
  const piece={...pieces[index],y};
  if(others.some(other=>gap(other,piece)<=.2))return tenth(Math.min(ground,y+.8));
 }
 return ground;
}

// ---------------------------------------------------------------------------
// The camera: a little above the platter, which turns under it.
// ---------------------------------------------------------------------------
export const CAMERA={distance:300,pitch:.21,unit:5.55,baseX:640,baseY:598} as const;
/** World point (relative to the middle of the platter, y up) to camera space: right, up, towards the camera. */
function toCamera([x,y,z]:V3,turn:number):V3{
 const a=turn*Math.PI/180,X=(x-50)*Math.cos(a)+z*Math.sin(a),Z=z*Math.cos(a)-(x-50)*Math.sin(a),Y=PLATTER_Y-y;
 const c=Math.cos(CAMERA.pitch),s=Math.sin(CAMERA.pitch);
 return [X,Y*c-Z*s,Y*s+Z*c];
}
/** Where a point of the clay shows up on the 1280×720 stage. */
export function project(p:V3,turn=0,zoom=1):{x:number;y:number;scale:number}{
 const [x,y,z]=toCamera(p,turn),scale=CAMERA.unit*zoom*CAMERA.distance/(CAMERA.distance-z);
 return {x:CAMERA.baseX+x*scale,y:CAMERA.baseY-y*scale,scale};
}
/** The ray through a stage pixel, in piece coordinates, with the platter not turned. */
function ray(px:number,py:number,zoom=1){
 const u=(px-CAMERA.baseX)/(CAMERA.unit*zoom),v=(CAMERA.baseY-py)/(CAMERA.unit*zoom),c=Math.cos(CAMERA.pitch),s=Math.sin(CAMERA.pitch);
 const world=([x,y,z]:V3):V3=>[x+50,PLATTER_Y-(y*c+z*s),z*c-y*s];
 const from=world([0,0,CAMERA.distance]),to=world([u,v,0]),d=to.map((t,i)=>t-from[i]) as V3,l=Math.hypot(...d);
 return {from,dir:d.map(n=>n/l) as V3};
}
/** The piece under a stage pixel, or -1. */
export function pick(pieces:ClayPiece[],px:number,py:number,zoom=1):number{
 const {from,dir}=ray(px,py,zoom),solids=pieces.map(solid);
 for(let t=150,step=0;t<460&&step<110;step++){
  const p=from.map((f,i)=>f+dir[i]*t) as V3;
  let near=Infinity,which=-1;
  solids.forEach((s,i)=>{const d=distanceTo(s,p);if(d<near){near=d;which=i;}});
  if(near<.35)return which;
  t+=Math.max(.3,near*.85);
 }
 return -1;
}
/** Where a stage pixel is on the upright plane at depth z. */
export function onPlane(px:number,py:number,z:number,zoom=1):{x:number;y:number}{
 const {from,dir}=ray(px,py,zoom),t=(z-from[2])/dir[2];
 return {x:from[0]+dir[0]*t,y:from[1]+dir[1]*t};
}
/** Zoom that lets a small sculpture fill the stage, from any side. */
export function fitZoom(pieces:ClayPiece[]):number{
 if(!pieces.length)return 1;
 let top=12,side=16;
 for(const p of pieces){
  const {half}=halfSize(p),r=Math.max(...half);
  top=Math.max(top,PLATTER_Y-p.y+reachDown(p));side=Math.max(side,Math.hypot(p.x-50,p.z)+r*.8);
 }
 return Math.max(1,Math.min(1.9,88/(top+9),100/(side+6)));
}
