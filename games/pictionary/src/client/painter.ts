import {Box,type Editor,type TLShape,type TLStore} from 'tldraw';
import {BOARD} from '../shared/protocol';

const {width:W,height:H}=BOARD;
const sheet=()=>{
 const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
 const ctx=canvas.getContext('2d',{alpha:false})!;
 ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);
 return ctx;
};

/**
 * A copy of the board as pixels. tldraw draws with SVG in the page, and a video needs a canvas, so this uses
 * tldraw's export. Shapes that do not change any more stay on a sheet of their own, and only the others are
 * exported again. The export has the shapes and nothing else: no cursor, no guess and no word.
 */
export function createPainter(store:TLStore,getEditor:()=>Editor|undefined){
 const base=sheet(),front=sheet();
 let version=0,seen=-1,busy=false,last:TLShape[]=[],onBase:TLShape[]=[];
 store.listen(()=>{version++;},{scope:'document'});

 async function picture(shapes:readonly TLShape[]){
  const editor=getEditor();
  if(!editor||!shapes.length)return null;
  const result=await editor.getSvgString(shapes.map(shape=>shape.id),{bounds:new Box(0,0,W,H),padding:0,background:false,scale:1,darkMode:false});
  if(!result)return null;
  const image=new Image(W,H);
  // The App's security policy allows data addresses.
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(result.svg);
  await image.decode();
  return image;
 }
 async function refresh(){
  const editor=getEditor();
  if(busy||seen===version||!editor)return;
  busy=true;
  const at=version,all=editor.getCurrentPageShapesSorted(),before=new Set(last);
  // The shapes at the bottom that were the same last time. The rest is still moving.
  let still=0;while(still<all.length&&before.has(all[still]))still++;
  const done=all.slice(0,still),grows=onBase.length<=done.length&&onBase.every((shape,i)=>shape===done[i]);
  try{
   const [more,moving]=await Promise.all([picture(grows?done.slice(onBase.length):done),picture(all.slice(still))]);
   if(!grows){base.fillStyle='#ffffff';base.fillRect(0,0,W,H);}
   if(more)base.drawImage(more,0,0,W,H);
   onBase=done;last=all;seen=at;
   front.drawImage(base.canvas,0,0);
   if(moving)front.drawImage(moving,0,0,W,H);
  }catch(error){
   // The board changed during the export. The next frame tries again.
   onBase=[];last=[];base.fillStyle='#ffffff';base.fillRect(0,0,W,H);
   console.warn('Could not paint the board',error);
  }finally{busy=false;}
 }
 return {picture,paint(ctx:CanvasRenderingContext2D){void refresh();ctx.drawImage(front.canvas,0,0);}};
}
