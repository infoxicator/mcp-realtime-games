import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {DrawShapeTool,DrawShapeUtil,EraserTool,DocumentRecordType,GeoShapeGeoStyle,GeoShapeTool,GeoShapeUtil,PageRecordType,SelectTool,StateNode,TLDOCUMENT_ID,TldrawEditor,b64Vecs,createTLStore,
 type Editor,type TLDrawShape,type TLDrawShapeSegment,type TLShape,type TLShapeId,type TLPageId,type IndexKey,type TLStateNodeConstructor} from 'tldraw';
import '@tldraw/editor/editor.css';
import {BOARD,toPx,type BoardCommand} from '../shared/protocol';
import {PAGE,applyChange,changeOf,isClosed,lookOf,painted,type BoardDiff,type BoardShape,type Look} from '../shared/shapes';
import {createPainter} from './painter';

export interface PenTip{x:number;y:number;by:Look['by'];down:boolean}
export type Tool='pen'|'fill'|'eraser'|'rectangle'|'ellipse';
const SEND_MS=33,TRAVEL_MS=110;

/** The colours and widths of the game, in tldraw's own shapes. */
const custom=(shape:TLShape,wider:number)=>{
 const {ink,size,paint}=lookOf(shape);
 return {strokeColor:ink,strokeWidth:size-wider,...(paint?{fillColor:paint.at(-1)![1]}:{})};
};
// tldraw adds one to the width of a stroke, and not to that of a geo shape.
const shapeUtils=[
 DrawShapeUtil.configure({getCustomDisplayValues:(_editor,shape)=>custom(shape,1)}),
 GeoShapeUtil.configure({getCustomDisplayValues:(_editor,shape)=>custom(shape,0)}),
];
let bucketColor='#1b1b2f',onMiss=()=>{};
/** Paints the closed shape under the pointer. tldraw has no bucket, because its shapes have an inside of their own. */
class BucketTool extends StateNode{
 static override id='fill';
 override onEnter(){this.editor.setCursor({type:'cross',rotation:0});}
 override onPointerDown(){
  const {editor}=this,point=editor.inputs.getCurrentPagePoint();
  const target=editor.getShapesAtPoint(point,{hitInside:true}).find(isClosed) as BoardShape|undefined;
  if(!target)return onMiss();
  editor.markHistoryStoppingPoint('fill');
  editor.updateShape(painted(target,bucketColor) as TLShape);
 }
}
const tools:TLStateNodeConstructor[]=[SelectTool,DrawShapeTool,GeoShapeTool,EraserTool,BucketTool];
const TOOL_IDS:Record<Tool,string>={pen:'draw',fill:'fill',eraser:'eraser',rectangle:'geo',ellipse:'geo'};
const LICENSE=import.meta.env.VITE_TLDRAW_LICENSE_KEY as string|undefined;

interface Step{shape:BoardShape;at?:[number,number]}
interface Trace{step:Step;start:number;from:[number,number];length:number;parts:{type:TLDrawShapeSegment['type'];pts:{x:number;y:number}[];length:number}[]}

/**
 * The shared canvas: a tldraw editor on a store that the room keeps the same for everybody. The person who draws
 * uses tldraw's own tools. ChatGPT's shapes arrive whole, and its pen draws them point by point on every screen.
 */
export class Board{
 readonly element:HTMLElement;
 private store=createTLStore({shapeUtils,bindingUtils:[]});
 private editor?:Editor;
 /** What the server has. A change that is only on this screen is still to be sent. */
 private known=new Map<string,BoardShape>();
 private touched=new Set<string>();
 private sentAt=0;
 private queue:Step[]=[];
 private trace?:Trace;
 private tip:[number,number]=toPx(500,500);
 private mine=false;
 private tool:Tool='pen';
 private look={ink:'#1b1b2f',size:10};
 private zoom=0;
 private painter=createPainter(this.store,()=>this.editor);
 onEdit:(diff:BoardDiff,end:boolean)=>void=()=>{};
 onPen:(tip:PenTip)=>void=()=>{};
 /** ChatGPT's pen touches the paper. */
 onMark:()=>void=()=>{};

 constructor(element:HTMLElement,miss:()=>void){
  this.element=element;onMiss=miss;
  // The room can answer before the editor is there.
  this.store.put([DocumentRecordType.create({id:TLDOCUMENT_ID}),PageRecordType.create({id:PAGE as TLPageId,name:'Board',index:'a1' as IndexKey})]);
  this.store.listen(({changes})=>{
   if(!this.mine)return;
   for(const group of [changes.added,changes.updated,changes.removed])for(const id of Object.keys(group))if(id.startsWith('shape:'))this.touched.add(id);
  },{source:'user',scope:'document'});
  createRoot(element).render(createElement(TldrawEditor,{
   store:this.store,shapeUtils,bindingUtils:[],tools,initialState:'select',autoFocus:false,colorScheme:'light',licenseKey:LICENSE,
   cameraOptions:{isLocked:true,wheelBehavior:'none'},options:{maxPages:1},components:{Background:null},
   onMount:(editor:Editor)=>{
    this.editor=editor;this.zoom=0;
    // Without this, tldraw goes back to its select tool after each rectangle.
    editor.updateInstanceState({isToolLocked:true});
    editor.getInitialMetaForShape=()=>({by:'human',...this.look});
    this.apply();
   },
  }));
 }

 // ---- The person who draws -------------------------------------------------
 /** Only the drawer's screen takes a pen. The server checks it again. */
 allow(mine:boolean){if(this.mine===mine)return;this.mine=mine;this.touched.clear();this.apply();}
 choose(tool:Tool,ink:string,size:number){this.tool=tool;this.look={ink,size:size*BOARD.scale};bucketColor=ink;this.apply();}
 private apply(){
  this.element.classList.toggle('mine',this.mine);
  const {editor}=this;
  if(!editor)return;
  editor.updateInstanceState({isReadonly:!this.mine});
  editor.selectNone();
  if(!this.mine){editor.setCurrentTool('select');return;}
  if(this.tool==='rectangle'||this.tool==='ellipse')editor.setStyleForNextShapes(GeoShapeGeoStyle,this.tool);
  editor.setCurrentTool(TOOL_IDS[this.tool]);
 }
 undo(){if(this.mine)this.editor?.undo();}
 redo(){if(this.mine)this.editor?.redo();}
 clear(){
  if(!this.mine||!this.editor)return;
  this.editor.markHistoryStoppingPoint('clear');
  this.editor.deleteShapes([...this.editor.getCurrentPageShapeIds()]);
 }
 /** Sends the difference between this screen and the server. */
 private flush(now:number){
  const up=!this.editor?.inputs.getIsPointing();
  if(!this.touched.size||!up&&now-this.sentAt<SEND_MS)return;
  const diff:BoardDiff={};
  for(const id of this.touched){
   const before=this.known.get(id),after=this.store.get(id as TLShapeId) as BoardShape|undefined;
   if(!after){if(before){diff[id]=null;this.known.delete(id);}continue;}
   const change=changeOf(before,after);
   if(change)diff[id]=change;
   this.known.set(id,after);
  }
  this.touched.clear();this.sentAt=now;
  if(Object.keys(diff).length)this.onEdit(diff,up);
 }

 // ---- What the room says ----------------------------------------------------
 get empty(){return !this.known.size&&!this.touched.size;}
 get shapes(){return [...this.known.values()];}
 /** Not a change by this person, so it is neither sent back nor undone. */
 private remote(change:()=>void){this.store.mergeRemoteChanges(change);}
 private show(shape:BoardShape){this.remote(()=>this.store.put([shape as TLShape]));}
 private hide(ids:string[]){this.remote(()=>this.store.remove(ids as TLShapeId[]));}
 reset(shapes:BoardShape[]){
  this.queue=[];this.trace=undefined;this.touched.clear();
  this.known=new Map(shapes.map(shape=>[shape.id,shape]));
  this.remote(()=>{
   this.store.remove(this.store.allRecords().filter(r=>r.typeName==='shape'&&!this.known.has(r.id)).map(r=>r.id));
   this.store.put(shapes as TLShape[]);
  });
  this.editor?.clearHistory();
 }
 edit(diff:BoardDiff){
  for(const [id,op] of Object.entries(diff)){
   if(!op){this.known.delete(id);this.hide([id]);continue;}
   const before=this.known.get(id),shape='put' in op?op.put:before&&applyChange(before,op);
   if(shape){this.known.set(id,shape);this.show(shape);}
  }
 }
 /** ChatGPT's marks wait for its pen. */
 command({draw,paint,replace,remove,clear}:BoardCommand){
  if(clear)return this.reset([]);
  const step:Step|undefined=draw?{shape:draw}:paint?{shape:paint.shape,at:toPx(...paint.at)}:undefined;
  if(step){this.known.set(step.shape.id,step.shape);this.queue.push(step);return;}
  const id=replace?.id??remove;
  if(!id)return;
  // The pen may still be on its way to what is undone. For a coat of paint, only that step goes.
  const keep=({shape,at}:Step)=>shape.id!==id||Boolean(replace)&&!at;
  this.queue=this.queue.filter(keep);
  if(this.trace&&!keep(this.trace.step))this.trace=undefined;
  if(replace){
   this.known.set(id,replace);
   if(this.store.get(id as TLShapeId)&&this.trace?.step.shape.id!==id)this.show(replace);
  }else{this.known.delete(id);this.hide([id]);}
 }
 /** The round is over, so show all of it. */
 finish(){this.queue=[];this.trace=undefined;this.remote(()=>this.store.put(this.shapes as TLShape[]));}

 // ---- Each frame ------------------------------------------------------------
 frame(now:number){
  this.fit();
  if(this.mine)this.flush(now);
  if(!this.trace&&this.queue.length)this.trace=this.begin(this.queue.shift()!,now);
  if(!this.trace)return;
  const {step:{shape,at},start,from,length,parts}=this.trace;
  // A long queue goes faster, so that the picture keeps up with the voice.
  const speed=1+Math.max(0,this.queue.length-4)*.2,travel=TRAVEL_MS/speed,elapsed=now-start,first=at??[shape.x,shape.y];
  if(elapsed<travel){
   const k=elapsed/travel,e=k*k*(3-2*k);
   this.tip=[from[0]+(first[0]-from[0])*e,from[1]+(first[1]-from[1])*e];
   return this.onPen({x:this.tip[0],y:this.tip[1],by:'ai',down:false});
  }
  const k=Math.min(1,(elapsed-travel)/((at?160:lookOf(shape).ms??400)/speed));
  if(at)this.tip=first as [number,number];
  else if(shape.type==='draw'){
   const segments=this.part(parts,length*(k<.5?2*k*k:1-2*(1-k)*(1-k)),shape);
   if(k<1)this.show({...shape,props:{...shape.props,segments,fill:'none',isClosed:false,isComplete:false}});
  }
  if(k>=1){this.show(shape);this.trace=undefined;this.onMark();}
  this.onPen({x:this.tip[0],y:this.tip[1],by:'ai',down:true});
 }
 private begin(step:Step,start:number):Trace{
  const parts=step.at||step.shape.type!=='draw'?[]:step.shape.props.segments.map(({type,path,dim})=>{
   const pts=b64Vecs.decodePoints(path,dim);
   return {type,pts,length:pts.reduce((sum,p,i)=>i?sum+Math.hypot(p.x-pts[i-1].x,p.y-pts[i-1].y):0,0)};
  });
  return {step,start,from:this.tip,parts,length:parts.reduce((sum,p)=>sum+p.length,0)};
 }
 /** The first pixels of a stroke, and the pen at their end. */
 private part(parts:Trace['parts'],left:number,shape:TLDrawShape){
  const out:TLDrawShapeSegment[]=[];
  for(const [i,{type,pts,length}] of parts.entries()){
   if(left>=length&&i<parts.length-1){out.push(shape.props.segments[i]);left-=length;continue;}
   const some=[pts[0]];
   for(let j=1;j<pts.length;j++){
    const a=pts[j-1],b=pts[j],step=Math.hypot(b.x-a.x,b.y-a.y);
    if(step<left||j===pts.length-1&&step<=left){some.push(b);left-=step;continue;}
    const k=left/(step||1);some.push({x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k});break;
   }
   const end=some.at(-1)!;this.tip=[shape.x+end.x,shape.y+end.y];
   out.push({type,path:b64Vecs.encodePoints(some.map(p=>({...p,z:.5})),2),dim:2});
   break;
  }
  return out;
 }
 /** The whole board is always in view, at any size of the page. */
 private fit(){
  const width=this.element.clientWidth,z=width/BOARD.width;
  if(!this.editor||!width||z===this.zoom||Math.abs(this.editor.getViewportScreenBounds().w-width)>1)return;
  this.zoom=z;this.editor.setCamera({x:0,y:0,z},{force:true,immediate:true});
 }

 // ---- Pictures --------------------------------------------------------------
 /** Paints the board on another canvas, for ChatGPT's video. */
 paint(ctx:CanvasRenderingContext2D){this.painter.paint(ctx);}
 /** A picture of other shapes. The editor shows them for a moment, so use this only while the board is hidden. */
 async picture(shapes:BoardShape[]){
  this.reset(shapes);
  return this.painter.picture(shapes);
 }
 /** Without a licence key, tldraw removes its editor on a public address after some seconds. */
 get locked(){return Boolean(this.element.querySelector('[data-testid=tl-license-expired]'));}
}
