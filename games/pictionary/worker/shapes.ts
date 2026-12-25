import {b64Vecs,createShapeValidator,drawShapeProps,geoShapeProps,type TLDrawShape,type TLDrawShapeSegment} from '@tldraw/tlschema';
import {clampX,clampY,toPx} from '../src/shared/protocol';
import {GEOS,PAGE,applyChange,changeOf,isClosed,lookOf,type BoardDiff,type BoardShape,type Look} from '../src/shared/shapes';
import {penTime} from './drawing';

type Point=[number,number];
const validators={draw:createShapeValidator('draw',drawShapeProps as any),geo:createShapeValidator('geo',geoShapeProps as any)};
const MAX_PATH=24_000,FAR=4000;
const hex=(v:unknown):v is string=>typeof v==='string'&&/^#[0-9a-f]{6}$/.test(v);

/** Checks a shape from a browser with tldraw's own rules and with the game's, or returns null. */
export function checkShape(value:unknown,id:string):BoardShape|null{
 try{
  const type=(value as {type?:unknown})?.type;
  if(type!=='draw'&&type!=='geo')return null;
  const shape=validators[type].validate(value) as unknown as BoardShape;
  const {ink,size,paint}=shape.meta as Partial<Look>;
  if(shape.id!==id||!hex(ink)||typeof size!=='number'||!(size>=1&&size<=80)||Math.abs(shape.x)>FAR||Math.abs(shape.y)>FAR)return null;
  if(paint!==undefined&&!(Array.isArray(paint)&&paint.length===1&&hex(paint[0]?.[1])))return null;
  if(shape.type==='draw'){
   if(pathSize(shape)>MAX_PATH||shape.props.segments.length>600||shape.props.scale!==1||shape.props.scaleX!==1||shape.props.scaleY!==1)return null;
  }else{
   const {geo,w,h,growY,scale,url,richText}=shape.props;
   // A label would be a way to write the word.
   if(!GEOS.some(g=>g===geo)||Math.abs(w)>FAR||Math.abs(h)>FAR||growY||scale!==1||url||/"text":/.test(JSON.stringify(richText)))return null;
  }
  const look:Look={by:'human',ink,size,...(paint?{paint:[[0,paint[0][1]]]}:{})};
  return {...shape,parentId:PAGE,opacity:1,isLocked:false,meta:look} as unknown as BoardShape;
 }catch{return null;}
}
export const pathSize=(shape:BoardShape)=>shape.type==='draw'?shape.props.segments.reduce((sum,s)=>sum+s.path.length,0):0;

/** Applies a change, all of it or nothing. It returns the same change as the server understood it, for the others. */
export function applyEdit(shapes:Map<string,BoardShape>,diff:BoardDiff):BoardDiff|null{
 const next:[string,BoardShape|null][]=[];
 for(const [id,op] of Object.entries(diff)){
  if(!op){next.push([id,null]);continue;}
  const before=shapes.get(id);
  // A late change to a shape that is gone is harmless.
  if(!('put' in op)&&!before)continue;
  let shape:BoardShape|null=null;
  try{shape=checkShape('put' in op?op.put:applyChange(before!,op),id);}catch{/* It does not fit what is here. */}
  if(!shape)return null;
  next.push([id,shape]);
 }
 const out:BoardDiff={};
 for(const [id,shape] of next){
  const before=shapes.get(id);
  if(!shape){if(shapes.delete(id))out[id]=null;continue;}
  shapes.set(id,shape);
  const change=changeOf(before,shape);
  if(change)out[id]=change;
 }
 return out;
}

/** ChatGPT's line as a tldraw stroke. Long steps are straight, so corners stay sharp. Short steps are a curve. */
export function strokeShape(id:string,index:string,mark:number,points:Point[],look:{closed?:boolean;color:string;width:number;fill?:string}):TLDrawShape{
 const units=points.map(([x,y]):Point=>[clampX(x),clampY(y)]),px=units.map(([x,y])=>toPx(x,y)),[ox,oy]=px[0];
 const vec=([x,y]:Point)=>({x:x-ox,y:y-oy,z:.5}),segments:TLDrawShapeSegment[]=[];
 let curve:Point[]=[];
 const add=(type:'free'|'straight',list:Point[])=>segments.push({type,path:b64Vecs.encodePoints(list.map(vec),2),dim:2});
 for(let i=1;i<px.length;i++){
  const [a,b]=[px[i-1],px[i]];
  if(Math.hypot(b[0]-a[0],b[1]-a[1])>24){
   if(curve.length)add('free',curve);
   curve=[];add('straight',[a,b]);
  }else{if(!curve.length)curve.push(a);curve.push(b);}
 }
 if(curve.length||!segments.length)add('free',curve.length?curve:[px[0]]);
 const [first,last]=[units[0],units.at(-1)!],closed=look.closed||units.length>3&&Math.hypot(first[0]-last[0],first[1]-last[1])<=12;
 const meta:Look={by:'ai',ink:look.color,size:Math.max(1.5,Math.min(80,look.width)*.72),mark,ms:penTime(units.flat()),...(look.fill&&closed?{paint:[[mark,look.fill]]}:{})};
 return validators.draw.validate({id,typeName:'shape',type:'draw',x:ox,y:oy,rotation:0,index,parentId:PAGE,isLocked:false,opacity:1,meta,
  props:{color:'black',fill:meta.paint?'fill':'none',dash:'draw',size:'m',segments,isComplete:true,isClosed:Boolean(closed),isPen:false,scale:1,scaleX:1,scaleY:1}}) as unknown as TLDrawShape;
}

export const inOrder=(shapes:Iterable<BoardShape>)=>[...shapes].sort((a,b)=>a.index<b.index?-1:a.index>b.index?1:0);
/** The closed stroke on top of the others that has this point, in ChatGPT's units, inside it. */
export function closedAt(shapes:Iterable<BoardShape>,x:number,y:number){
 const [px,py]=toPx(x,y);
 return inOrder(shapes).findLast((shape):shape is TLDrawShape=>{
  if(shape.type!=='draw'||!isClosed(shape))return false;
  const points=shape.props.segments.flatMap(s=>b64Vecs.decodePoints(s.path,s.dim)).map(p=>[p.x+shape.x,p.y+shape.y]);
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
   const [ax,ay]=points[i],[bx,by]=points[j];
   if(ay>py!==by>py&&px<(bx-ax)*(py-ay)/(by-ay)+ax)inside=!inside;
  }
  return inside;
 });
}

/** Takes ChatGPT's last mark away: a coat of paint, or a whole shape. */
export function lastMark(shapes:Iterable<BoardShape>):{remove:string}|{replace:BoardShape}|null{
 const newest=(shape:BoardShape)=>Math.max(lookOf(shape).mark??0,lookOf(shape).paint?.at(-1)?.[0]??0);
 const shape=[...shapes].sort((a,b)=>newest(b)-newest(a))[0];
 if(!shape)return null;
 const {mark,paint=[]}=lookOf(shape);
 if(!paint.length||paint.at(-1)![0]===mark)return {remove:shape.id};
 const {paint:_,...meta}=shape.meta,coats=paint.slice(0,-1);
 return {replace:{...shape,props:{...shape.props,fill:coats.length?'fill':'none'},meta:{...meta,...(coats.length?{paint:coats}:{})}} as BoardShape};
}
export const nextMark=(shapes:Iterable<BoardShape>)=>1+Math.max(0,...[...shapes].map(s=>Math.max(lookOf(s).mark??0,lookOf(s).paint?.at(-1)?.[0]??0)));
