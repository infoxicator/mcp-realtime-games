
type Point=[number,number];
const NAMES:Record<string,string>={
 black:'#1b1b2f',white:'#ffffff',gray:'#7a7f92',grey:'#7a7f92',silver:'#c3c7d4',red:'#e5383b',darkred:'#8f1d20',orange:'#ff8c1a',
 yellow:'#ffd23f',gold:'#e8b007',green:'#2fb344',darkgreen:'#1a6b36',lime:'#8fdc3c',teal:'#1a936f',cyan:'#22c7e8',lightblue:'#9ad4ff',
 skyblue:'#9ad4ff',blue:'#3aa0ff',darkblue:'#2743d2',navy:'#1d2b7a',purple:'#8e44ec',violet:'#8e44ec',pink:'#ff6fb5',magenta:'#e0359b',
 brown:'#8b5a2b',tan:'#d9a873',beige:'#f4c7a1',
};
/** Takes "#f00", "#ff0000", "red" or "dark green". */
export function parseColor(color:string|undefined,fallback='#1b1b2f'):string{
 const value=(color??'').trim().toLowerCase().replace(/[\s_-]/g,'');
 if(/^#[0-9a-f]{6}$/.test(value))return value;
 if(/^#[0-9a-f]{3}$/.test(value))return '#'+[...value.slice(1)].map(c=>c+c).join('');
 return NAMES[value]??fallback;
}

/** Fast enough for a clip, slow enough to see the pen. */
export const penTime=(pts:number[])=>{
 let length=0;
 for(let i=2;i<pts.length;i+=2)length+=Math.hypot(pts[i]-pts[i-2],pts[i+1]-pts[i-1]);
 return Math.round(Math.max(180,Math.min(1300,length/1.1)));
};

/** An octagon still becomes a circle, and the corner of a bicycle frame stays. */
const CORNER=50*Math.PI/180;
/**
 * A curve through the few points that a model gives. Where the line turns sharply it keeps the corner, so that
 * a roof stays a roof and a wave becomes smooth.
 */
export function smooth(points:Point[]):Point[]{
 const pts=points.filter(([x,y],i)=>!i||x!==points[i-1][0]||y!==points[i-1][1]);
 if(pts.length<3)return pts;
 const loop=pts.length>3&&pts[0][0]===pts.at(-1)![0]&&pts[0][1]===pts.at(-1)![1];
 const at=(i:number):Point=>loop?pts[(i+pts.length-1)%(pts.length-1)]:pts[Math.max(0,Math.min(pts.length-1,i))];
 const corner=pts.map((p,i)=>{
  if(!loop&&(i===0||i===pts.length-1))return true;
  const a=at(i-1),b=at(i+1);
  const turn=Math.abs(Math.atan2(b[1]-p[1],b[0]-p[0])-Math.atan2(p[1]-a[1],p[0]-a[0]));
  return Math.min(turn,2*Math.PI-turn)>CORNER;
 });
 const out:Point[]=[pts[0]];
 for(let i=0;i<pts.length-1;i++){
  const a=pts[i],b=pts[i+1],before=at(i-1),after=at(i+2);
  const span=Math.hypot(b[0]-a[0],b[1]-a[1]);
  // Catmull–Rom, with tangents no longer than the segment, so that uneven points make no loops.
  const tangent=(from:Point,to:Point,flat:boolean):Point=>{
   if(flat)return [0,0];
   const dx=(to[0]-from[0])/2,dy=(to[1]-from[1])/2,size=Math.hypot(dx,dy)||1,k=Math.min(1,span/size);
   return [dx*k,dy*k];
  };
  const m1=tangent(before,b,corner[i]),m2=tangent(a,after,corner[i+1]);
  if(corner[i]&&corner[i+1]){out.push(b);continue;}
  const steps=Math.max(2,Math.min(24,Math.round(span/12)));
  for(let s=1;s<=steps;s++){
   const t=s/steps,t2=t*t,t3=t2*t;
   const mix=(k:0|1)=>(2*t3-3*t2+1)*a[k]+(t3-2*t2+t)*m1[k]+(-2*t3+3*t2)*b[k]+(t3-t2)*m2[k];
   out.push([mix(0),mix(1)]);
  }
 }
 return out;
}

export const SHAPES=['circle','ellipse','rect','line','triangle','arc'] as const;
export interface ShapeInput{
 kind:typeof SHAPES[number];
 x?:number;y?:number;r?:number;rx?:number;ry?:number;w?:number;h?:number;
 x1?:number;y1?:number;x2?:number;y2?:number;x3?:number;y3?:number;
 start?:number;end?:number;rotation?:number;
}
const radians=(degrees:number)=>degrees*Math.PI/180;

/** The outline of a shape, or what is missing from it. */
export function shapePath(s:ShapeInput):{pts:Point[];closed:boolean}|{error:string}{
 const need=(...keys:(keyof ShapeInput)[])=>{
  const missing=keys.filter(key=>s[key]===undefined);
  return missing.length?{error:`A ${s.kind} also needs ${missing.join(', ')}.`}:null;
 };
 const spin=(pts:Point[],cx:number,cy:number):Point[]=>{
  if(!s.rotation)return pts;
  const c=Math.cos(radians(s.rotation)),n=Math.sin(radians(s.rotation));
  return pts.map(([x,y])=>[cx+(x-cx)*c-(y-cy)*n,cy+(x-cx)*n+(y-cy)*c]);
 };
 const around=(cx:number,cy:number,rx:number,ry:number,from:number,to:number)=>{
  const steps=Math.max(8,Math.min(96,Math.ceil(Math.abs(to-from)/360*Math.max(24,Math.max(rx,ry)/3))));
  return Array.from({length:steps+1},(_,i):Point=>{const a=radians(from+(to-from)*i/steps);return [cx+rx*Math.cos(a),cy+ry*Math.sin(a)];});
 };
 switch(s.kind){
  case 'circle':case 'ellipse':{
   const missing=need('x','y');if(missing)return missing;
   const rx=s.rx??s.r??(s.w!==undefined?s.w/2:undefined),ry=s.ry??s.r??(s.h!==undefined?s.h/2:undefined);
   if(rx===undefined&&ry===undefined)return {error:s.kind==='circle'?'A circle also needs r.':'An ellipse also needs rx and ry.'};
   const a=Math.abs(rx??ry!),b=Math.abs(ry??rx!);
   return {pts:spin(around(s.x!,s.y!,a,b,-90,270),s.x!,s.y!),closed:true};
  }
  case 'arc':{
   const missing=need('x','y','start','end');if(missing)return missing;
   const rx=s.r??s.rx,ry=s.ry??rx;
   if(rx===undefined)return {error:'An arc also needs r.'};
   return {pts:around(s.x!,s.y!,Math.abs(rx),Math.abs(ry!),s.start!,s.end!),closed:false};
  }
  case 'rect':{
   const missing=need('x','y','w','h');if(missing)return missing;
   const {x,y,w,h}=s as Required<ShapeInput>;
   return {pts:spin([[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]],x+w/2,y+h/2),closed:true};
  }
  case 'line':{
   const missing=need('x1','y1','x2','y2');if(missing)return missing;
   return {pts:[[s.x1!,s.y1!],[s.x2!,s.y2!]],closed:false};
  }
  case 'triangle':{
   const missing=need('x1','y1','x2','y2','x3','y3');if(missing)return missing;
   return {pts:[[s.x1!,s.y1!],[s.x2!,s.y2!],[s.x3!,s.y3!],[s.x1!,s.y1!]],closed:true};
  }
 }
}
