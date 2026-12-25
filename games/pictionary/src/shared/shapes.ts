import type {TLDrawShape,TLGeoShape,TLShape} from '@tldraw/tlschema';

/** The board is a tldraw document, and its marks are tldraw's own shapes. */
export type BoardShape=TLDrawShape|TLGeoShape;
export const PAGE='page:page';
/** What a person may draw, apart from strokes. Text would answer the question. */
export const GEOS=['rectangle','ellipse'] as const;

/**
 * How a shape looks. tldraw's own styles have 13 colours and 4 sizes. The game's palette, and what ChatGPT asks
 * for, are exact, so they are in the shape's `meta`, and the shape utilities read them from there.
 */
export interface Look{
 by:'human'|'ai';ink:string;
 /** In pixels of the board. */
 size:number;
 /** Coats of paint inside a closed shape, the last one on top: the number of the mark, and the colour. */
 paint?:[number,string][];
 /** ChatGPT's marks have a number, for undo, and a time that the pen takes. */
 mark?:number;ms?:number;
}
export const lookOf=(shape:TLShape)=>shape.meta as unknown as Look;
export const isClosed=(shape:TLShape)=>shape.type==='geo'||shape.type==='draw'&&shape.props.isClosed;
export function painted<T extends BoardShape>(shape:T,color:string,mark=0):T{
 const look=lookOf(shape),coats=[...(mark?look.paint??[]:[]),[mark,color]];
 return {...shape,props:{...shape.props,fill:'fill'},meta:{...shape.meta,paint:coats}} as T;
}

/**
 * A change to one shape: all of it, only what is different, or null when it is gone. `more` is new points at the
 * end of a stroke, in place of what comes after so many characters, so a long stroke does not go over the network again and again.
 */
export type ShapeChange={put:BoardShape}|{set:Record<string,unknown>;props?:Record<string,unknown>;more?:[number,string]}|null;
export type BoardDiff=Record<string,ShapeChange>;
const same=(a:unknown,b:unknown)=>a===b||JSON.stringify(a)===JSON.stringify(b);
const changed=(a:object,b:object)=>Object.fromEntries(Object.entries(b).filter(([key,value])=>!same((a as Record<string,unknown>)[key],value)));

export function changeOf(before:BoardShape|undefined,after:BoardShape):ShapeChange|undefined{
 if(!before||before.type!==after.type)return {put:after};
 const {props:p,...a}=before,{props:q,...b}=after,set=changed(a,b),props=changed(p,q);
 let more:[number,string]|undefined;
 if(props.segments&&before.type==='draw'&&after.type==='draw'){
  const s=before.props.segments,t=after.props.segments,i=s.length-1,{path:old,...x}=s[i]??{path:''},{path:now,...y}=t[i]??{path:''};
  // The last four characters of base64 can hold a part of a point, and change when the next one comes.
  const keep=old.endsWith('=')?old.length-4:old.length;
  if(i>=0&&s.length===t.length&&now.length>=old.length&&now.startsWith(old.slice(0,keep))&&same(x,y)&&same(s.slice(0,i),t.slice(0,i))){more=[keep,now.slice(keep)];delete props.segments;}
 }
 if(!Object.keys(set).length&&!Object.keys(props).length&&!more?.[1])return undefined;
 return {set,...(Object.keys(props).length?{props}:{}),...(more?.[1]?{more}:{})};
}
/** The result still needs a check when it comes from somebody else. */
export function applyChange(before:BoardShape,{set,props,more}:Exclude<ShapeChange,{put:BoardShape}|null>):BoardShape{
 const next={...before,...set,props:{...before.props,...props}} as BoardShape;
 if(more&&next.type==='draw'){
  const segments=[...next.props.segments],last=segments.at(-1);
  if(!last||last.path.length<more[0]||last.path.length>more[0]+4)throw new Error('These points belong to another version of the stroke.');
  segments[segments.length-1]={...last,path:last.path.slice(0,more[0])+more[1]};
  next.props={...next.props,segments};
 }
 return next;
}
