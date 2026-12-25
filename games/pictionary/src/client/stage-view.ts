import {BOARD,type ClientMessage,type View} from '../shared/protocol';
import {BASE_POSE,CLAY_COLOR_NAMES,CLAY_COLORS,CLAY_LIMIT,CLAY_SHAPES,DETECTIVE_WATCH_MS,PREVIEW_SEQUENCES,samplePose,type ClayPiece,type ClayShape} from '../shared/stage';
import {drop,fitZoom,floating,groundYFor,onPlane,pick} from '../shared/clay';
import {renderDetective,renderDetectiveReview} from './detective-art';
import {renderAvatar,renderBackdrop,renderSculpt,renderSealedReveal,renderWordplay} from './stage-art';

const CAM_FRAME_MS=165;
const CAM_FRESH_MS=1500;
const CLAY_DEBOUNCE_MS=95;
const REVEAL_MS=8000;
const calm=matchMedia('(prefers-reduced-motion: reduce)');

const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const stopStream=(stream:MediaStream)=>{for(const t of stream.getTracks())t.stop();};

/**
 * Manages the non-Draw stage modes on `#stage-canvas` (Cameo camera/avatar, Sculpt workbench/turntable,
 * Detective illustrated scenes & BEFORE/AFTER, Wordplay parlor card & full-stage simultaneous reveal)
 * plus the offline Avatar Preview modal.
 */
export class StageController{
 private canvas:HTMLCanvasElement;
 private ctx:CanvasRenderingContext2D;
 private view?:View;
 private me='';
 private clock=0;
 private clay:ClayPiece[]=[];
 private clayHistory:ClayPiece[][]=[];
 private selectedClay=0;
 private clayColor=0;
 /** Follows the size of the sculpture. It holds still during a drag. */
 private zoom=1;
 private draggingClay=false;
 private dragMoved=false;
 private dragStartX=0;
 private dragStartY=0;
 private dragOffsetX=0;
 private dragOffsetY=0;
 private sliderUndoArmed=false;
 private clayPreviewSpin=false;
 private claySendTimer?:ReturnType<typeof setTimeout>;
 private clayPendingSync=false;

 // Local Cameo performer camera state
 private camState:'off'|'asking'|'on'='off';
 private camTurn=-1;
 private camGen=0;
 private camVideo:HTMLVideoElement|null=null;
 private camTimer?:ReturnType<typeof setInterval>;
 private camScratch=document.createElement('canvas');

 // Remote Cameo camera frame (ephemeral in-memory only)
 private remoteFrame:{turn:number;img:HTMLImageElement;at:number}|null=null;

 // Offline Avatar Preview modal state
 private previewOpen=false;
 private previewKey:'stuck-jar'|'wave'='stuck-jar';
 private previewStart=0;
 private previewCanvas:HTMLCanvasElement;
 private previewCtx:CanvasRenderingContext2D;

 constructor(
  private send:(msg:ClientMessage)=>void,
  private notice:(text:string,ms?:number)=>void,
 ){
  this.canvas=$<HTMLCanvasElement>('stage-canvas');
  this.ctx=this.canvas.getContext('2d')!;
  this.camScratch.width=480;
  this.camScratch.height=270;
  this.previewCanvas=$<HTMLCanvasElement>('avatar-preview-canvas');
  this.previewCtx=this.previewCanvas.getContext('2d')!;
  this.bindControls();
  window.addEventListener('pagehide',()=>this.stopCamera());
 }

 get cameraOn(){return this.camState==='on';}

 hasVisualEvidence(view:View|undefined,boardEmpty:boolean):boolean{
  if(!view||view.phase!=='drawing'||!view.stage)return false;
  const mode=view.stage.mode;
  if(mode==='draw')return !boardEmpty;
  if(mode==='sculpt')return view.stage.clay.length>0;
  if(mode==='detective')return Boolean(view.stage.scene);
  if(mode==='wordplay')return Boolean(view.stage.clue);
  if(mode==='act'){
   if(view.drawerId==='gpt-live')return Boolean(view.stage.gesture);
   if(this.camState==='on'&&this.camTurn===view.turn)return true;
   return Boolean(this.remoteFrame&&this.remoteFrame.turn===view.turn&&performance.now()-this.remoteFrame.at<CAM_FRESH_MS);
  }
  return false;
 }

 setView(view:View,me:string,clock:number){
  const prevTurn=this.view?.turn;
  const prevMode=this.view?.stage?.mode;
  this.view=view;
  this.me=me;
  this.clock=clock;

  const isHumanActPerformer=view.phase==='drawing'&&view.stage?.mode==='act'&&view.drawerId===me&&me!=='';
  if(!isHumanActPerformer||(prevTurn!==undefined&&prevTurn!==view.turn)){
   this.stopCamera();
  }
  if(prevTurn!==view.turn||prevMode!==view.stage?.mode){
   this.remoteFrame=null;
   this.clay=view.stage?.clay?[...view.stage.clay]:[];
   this.clayHistory=[];
   this.selectedClay=0;
   this.clayPreviewSpin=false;
   this.zoom=1;
   this.clayPendingSync=false;
   if(this.claySendTimer){clearTimeout(this.claySendTimer);this.claySendTimer=undefined;}
  }else if(view.stage?.mode==='sculpt'&&view.drawerId!==me){
   this.clay=[...view.stage.clay];
  }
  this.renderControls();
 }

 onDisconnect(){
  this.stopCamera();
  this.remoteFrame=null;
 }

 onClay(turn:number,pieces:ClayPiece[]){
  if(this.view?.turn!==turn)return;
  if(this.view.stage)this.view.stage.clay=pieces;
  if(this.view.drawerId!==this.me||!this.clayPendingSync)this.clay=[...pieces];
  this.renderControls();
 }

 onGesture(turn:number,at:number,frames:NonNullable<NonNullable<View['stage']>['gesture']>['frames']){
  if(this.view?.turn!==turn||!this.view.stage)return;
  this.view.stage.gesture={at,frames};
 }

 onRemoteCamFrame(turn:number,jpeg:string){
  if(this.view?.turn!==turn||this.view.phase!=='drawing'||this.view.stage?.mode!=='act')return;
  const img=new Image();
  img.onload=()=>{
   if(this.view?.turn===turn&&this.view.phase==='drawing')this.remoteFrame={turn,img,at:performance.now()};
  };
  img.src=`data:image/jpeg;base64,${jpeg}`;
 }

 onCamClear(turn:number){
  if(!this.remoteFrame||this.remoteFrame.turn===turn)this.remoteFrame=null;
 }

 /** Shared stage paint routine used BOTH for `#stage-canvas` AND the WebRTC video feed. */
 paintMode(c:CanvasRenderingContext2D,view:View,forStream:boolean,nowMs:number){
  const stage=view.stage;
  if(!stage){renderBackdrop(c,'stage');return;}
  const serverNow=nowMs+this.clock;

  // Full-stage celebratory reveal composition for Detective & Wordplay!
  if(view.phase==='reveal'&&view.reveal?.sealed&&(stage.mode==='wordplay'||stage.mode==='detective')){
   renderSealedReveal(c,stage.mode,view.reveal.word,view.reveal.sealed,serverNow-(view.reveal.nextAt-REVEAL_MS),calm.matches);
   return;
  }

  if(stage.mode==='sculpt'){
   const isPerformer=view.phase==='drawing'&&view.drawerId===this.me;
   const pieces=isPerformer&&!forStream?this.clay:stage.clay;
   const spinning=forStream||!isPerformer||this.clayPreviewSpin;
   renderSculpt(c,pieces,{
    turn:spinning?48*Math.sin(nowMs/1700):0,
    zoom:forStream?fitZoom(pieces):this.zoom,
    picked:isPerformer&&!forStream&&!spinning?this.selectedClay:-1,
   });
   return;
  }

  if(stage.mode==='detective'&&stage.scene){
   const watching=view.phase==='drawing'&&Boolean(stage.watchUntil)&&serverNow<stage.watchUntil!;
   if(watching){
    const elapsed=serverNow-(stage.watchUntil!-DETECTIVE_WATCH_MS);
    renderDetective(c,stage.scene,elapsed);
   }else{
    renderDetectiveReview(c,stage.scene);
   }
   return;
  }

  if(stage.mode==='wordplay'){
   renderWordplay(c,stage.clue??'Get ready…',stage.locked.length,view.players.length);
   return;
  }

  if(stage.mode==='act'){
   if(view.drawerId==='gpt-live'){
    const pose=stage.gesture?samplePose(stage.gesture.frames,serverNow-stage.gesture.at):BASE_POSE;
    renderAvatar(c,pose,nowMs);
    return;
   }
   if(this.camState==='on'&&this.camTurn===view.turn&&this.camVideo&&this.camVideo.readyState>=2&&this.camVideo.videoWidth){
    this.paintVideoContain(c,this.camVideo);
    return;
   }
   if(this.remoteFrame&&this.remoteFrame.turn===view.turn&&performance.now()-this.remoteFrame.at<CAM_FRESH_MS){
    this.paintImageContain(c,this.remoteFrame.img);
    return;
   }
   renderBackdrop(c,'stage');
   c.fillStyle='#eef5ef';c.textAlign='center';c.textBaseline='middle';
   const mine=view.drawerId===this.me,who=view.players.find(p=>p.id===view.drawerId)?.name??'The performer';
   c.font="400 58px 'Lilita One', system-ui, sans-serif";c.fillText(mine?'The stage is yours':`${who} is getting ready`,BOARD.width/2,300);
   c.font="600 31px 'Figtree Variable', system-ui, sans-serif";c.fillStyle='#b9d0cd';
   c.fillText(mine?'Share your camera to start, or draw your turn instead.':'The clock starts when the camera is on.',BOARD.width/2,366);
  }
 }

 private paintVideoContain(c:CanvasRenderingContext2D,video:HTMLVideoElement){
  c.fillStyle='#15282e';
  c.fillRect(0,0,BOARD.width,BOARD.height);
  const scale=Math.min(BOARD.width/video.videoWidth,BOARD.height/video.videoHeight);
  const w=video.videoWidth*scale,h=video.videoHeight*scale;
  c.drawImage(video,(BOARD.width-w)/2,(BOARD.height-h)/2,w,h);
 }
 private paintImageContain(c:CanvasRenderingContext2D,img:HTMLImageElement){
  c.fillStyle='#15282e';
  c.fillRect(0,0,BOARD.width,BOARD.height);
  const scale=Math.min(BOARD.width/img.naturalWidth,BOARD.height/img.naturalHeight);
  const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
  c.drawImage(img,(BOARD.width-w)/2,(BOARD.height-h)/2,w,h);
 }

 frame(nowPerf:number){
  if(this.view&&this.view.stage&&this.view.stage.mode!=='draw'&&(this.view.phase==='drawing'||this.view.phase==='reveal')){
   if(this.view.stage.mode==='sculpt'&&!this.draggingClay){
    // The sculptor needs room to add things; everybody else gets a closer look.
    const mine=this.view.phase==='drawing'&&this.view.drawerId===this.me,wanted=Math.min(fitZoom(mine?this.clay:this.view.stage.clay),mine?1.3:2);
    this.zoom+=(wanted-this.zoom)*.09;
   }
   this.paintMode(this.ctx,this.view,false,Date.now());
  }
  if(this.previewOpen){
   const seq=PREVIEW_SEQUENCES[this.previewKey].frames;
   const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
   const pose=samplePose(seq,reduced?2100:nowPerf-this.previewStart);
   renderAvatar(this.previewCtx,pose,nowPerf);
  }
 }

 // -------------------------------------------------------------------------
 // Cameo Camera Opt-in & Immediate Teardown
 // -------------------------------------------------------------------------
 async startCamera(){
  const v=this.view;
  if(!v||v.phase!=='drawing'||v.stage?.mode!=='act'||v.drawerId!==this.me||this.camState!=='off')return;
  if(!navigator.mediaDevices?.getUserMedia){
   this.notice('Camera access is unavailable in this view.',3500);
   return;
  }
  const gen=++this.camGen;
  const turn=v.turn;
  this.camState='asking';
  this.renderControls();
  try{
   const stream=await navigator.mediaDevices.getUserMedia({
    audio:false,
    video:{width:{ideal:640},height:{ideal:360},frameRate:{ideal:15,max:24}},
   });
   if(gen!==this.camGen||this.view?.turn!==turn||this.view.phase!=='drawing'){
    stopStream(stream);
    return;
   }
   const video=document.createElement('video');
   video.autoplay=true;video.muted=true;video.playsInline=true;
   video.srcObject=stream;
   this.camVideo=video;
   this.camTurn=turn;
   await video.play();
   if(gen!==this.camGen){this.stopCamera();return;}
   stream.getVideoTracks()[0]?.addEventListener('ended',()=>this.stopCamera(),{once:true});
   this.camState='on';
   this.renderControls();
   const sctx=this.camScratch.getContext('2d')!;
   const sendFrame=()=>{
    if(this.camState!=='on'||!this.camVideo?.videoWidth||this.camVideo.readyState<2)return;
    const scale=Math.min(480/this.camVideo.videoWidth,270/this.camVideo.videoHeight);
    const w=this.camVideo.videoWidth*scale,h=this.camVideo.videoHeight*scale;
    sctx.fillStyle='#15282e';sctx.fillRect(0,0,480,270);
    sctx.drawImage(this.camVideo,(480-w)/2,(270-h)/2,w,h);
    let jpeg=this.camScratch.toDataURL('image/jpeg',0.62).split(',')[1];
    if(jpeg.length>56_000)jpeg=this.camScratch.toDataURL('image/jpeg',0.4).split(',')[1];
    if(jpeg.length<=56_000)this.send({t:'cam-frame',turn,jpeg});
   };
   sendFrame();
   this.camTimer=setInterval(sendFrame,CAM_FRAME_MS);
  }catch{
   if(gen!==this.camGen)return;
   this.stopCamera();
   this.notice('Camera permission declined or unavailable. You can draw your turn instead.',4000);
  }
 }

 stopCamera(){
  const wasActive=this.camState!=='off'||this.camVideo!==null;
  const turn=this.camTurn;
  this.camGen++;
  if(this.camTimer){clearInterval(this.camTimer);this.camTimer=undefined;}
  if(this.camVideo){
   this.camVideo.pause();
   if(this.camVideo.srcObject instanceof MediaStream)stopStream(this.camVideo.srcObject);
   this.camVideo.srcObject=null;
   this.camVideo=null;
  }
  this.camState='off';
  this.camTurn=-1;
  if(wasActive&&turn>0)this.send({t:'cam-stop',turn});
  this.renderControls();
 }

 // -------------------------------------------------------------------------
 // Grounded Sculpt Workbench (Direct Click-to-Select, Undo, Preview Spin, Debounced Sync)
 // -------------------------------------------------------------------------
 private queueClaySync(immediate=false){
  const v=this.view;
  if(!v||v.phase!=='drawing'||v.stage?.mode!=='sculpt'||v.drawerId!==this.me)return;
  this.clayPendingSync=true;
  if(this.claySendTimer)clearTimeout(this.claySendTimer);
  const turn=v.turn;
  const flush=()=>{
   this.claySendTimer=undefined;
   this.clayPendingSync=false;
   if(this.view?.turn===turn&&this.view.phase==='drawing')this.send({t:'clay',turn,pieces:this.clay});
  };
  if(immediate)flush();
  else this.claySendTimer=setTimeout(flush,CLAY_DEBOUNCE_MS);
 }

 private commitClay(next:ClayPiece[],recordUndo=true,immediate=false){
  const v=this.view;
  if(!v||v.phase!=='drawing'||v.stage?.mode!=='sculpt'||v.drawerId!==this.me)return;
  if(recordUndo){
   this.clayHistory=[...this.clayHistory,this.clay.map(p=>({...p}))].slice(-30);
  }
  this.clay=next;
  if(v.stage)v.stage.clay=next;
  this.queueClaySync(immediate);
  this.renderControls();
 }

 private updateSelected(patch:Partial<ClayPiece>,syncNow:boolean,recordUndo=false){
  if(!this.clay[this.selectedClay])return;
  const next=this.clay.map((piece,i)=>i===this.selectedClay?{...piece,...patch}:piece);
  if(recordUndo)this.clayHistory=[...this.clayHistory,this.clay.map(p=>({...p}))].slice(-30);
  this.clay=next;
  if(this.view?.stage)this.view.stage.clay=next;
  if(syncNow)this.queueClaySync(false);
  this.renderControls();
 }

 private moveSelectedFromEvent(e:PointerEvent,syncNow:boolean){
  const active=this.clay[this.selectedClay];
  if(!active)return;
  const box=this.canvas.getBoundingClientRect();
  const cx=((e.clientX-box.left)/box.width)*BOARD.width;
  const cy=((e.clientY-box.top)/box.height)*BOARD.height;
  const {x,y}=onPlane(cx,cy,active.z,this.zoom),ground=groundYFor(active),wanted=Math.max(6,Math.min(ground,y-this.dragOffsetY));
  this.updateSelected({
   x:Math.max(6,Math.min(94,Math.round((x-this.dragOffsetX)*10)/10)),
   y:ground-wanted<=2.5?ground:Math.round(wanted*10)/10,
  },syncNow);
 }

 private bindControls(){
  $('cam-toggle').onclick=()=>{
   if(this.camState==='off')void this.startCamera();
   else this.stopCamera();
  };
  $('cam-ready-skip').onclick=()=>{
   if(this.view?.phase==='drawing'&&this.view.stage?.mode==='act')this.send({t:'cam-fallback',turn:this.view.turn});
  };

  // Sculpt pointer hit-test + drag: clicking selects WITHOUT jumping; empty clicks never move selected piece!
  this.canvas.addEventListener('pointerdown',e=>{
   const v=this.view;
   if(!v||v.phase!=='drawing'||v.stage?.mode!=='sculpt'||v.drawerId!==this.me||e.button!==0||this.clayPreviewSpin)return;
   const box=this.canvas.getBoundingClientRect();
   const cx=((e.clientX-box.left)/box.width)*BOARD.width;
   const cy=((e.clientY-box.top)/box.height)*BOARD.height;
   const hit=pick(this.clay,cx,cy,this.zoom);
   if(hit<0)return;
   this.selectedClay=hit;
   this.renderControls();
   const piece=this.clay[hit];
   if(!piece)return;
   const grabbed=onPlane(cx,cy,piece.z,this.zoom);
   this.dragStartX=e.clientX;
   this.dragStartY=e.clientY;
   this.dragOffsetX=grabbed.x-piece.x;
   this.dragOffsetY=grabbed.y-piece.y;
   this.dragMoved=false;
   this.canvas.setPointerCapture(e.pointerId);
   this.draggingClay=true;
  });
  this.canvas.addEventListener('pointermove',e=>{
   if(!this.draggingClay)return;
   if(!this.dragMoved){
    if(Math.hypot(e.clientX-this.dragStartX,e.clientY-this.dragStartY)<4)return;
    this.dragMoved=true;
    this.clayHistory=[...this.clayHistory,this.clay.map(p=>({...p}))].slice(-30);
   }
   this.moveSelectedFromEvent(e,false);
  });
  this.canvas.addEventListener('pointerup',e=>{
   if(!this.draggingClay)return;
   this.draggingClay=false;
   if(this.dragMoved)this.moveSelectedFromEvent(e,true);
  });
  this.canvas.addEventListener('pointercancel',()=>{this.draggingClay=false;this.dragMoved=false;});

  // A new piece comes down on whatever is in the middle.
  for(const shape of CLAY_SHAPES){
   $(`clay-add-${shape}`).onclick=()=>{
    if(this.clay.length>=CLAY_LIMIT)return;
    const next=[...this.clay,{shape:shape as ClayShape,color:this.clayColor,x:50,y:6,z:0,size:shape==='ball'?13:shape==='roll'?11:14,stretch:100,angle:0}];
    this.selectedClay=next.length-1;
    next[this.selectedClay].y=drop(next,this.selectedClay);
    this.commitClay(next,true,false);
   };
  }
  $('clay-drop').onclick=()=>this.updateSelected({y:drop(this.clay,this.selectedClay)},true,true);
  $<HTMLSelectElement>('clay-piece').onchange=e=>{
   this.selectedClay=Number((e.target as HTMLSelectElement).value);
   this.renderControls();
  };
  $('clay-color').replaceChildren(...CLAY_COLORS.map((color,i)=>{
   const swatch=document.createElement('button');swatch.type='button';swatch.style.setProperty('--c',color);swatch.setAttribute('aria-label',CLAY_COLOR_NAMES[i]);
   swatch.onclick=()=>{this.clayColor=i;if(this.clay.length)this.updateSelected({color:i},true,true);else this.renderControls();};
   return swatch;
  }));
  $('clay-remove').onclick=()=>{
   const next=this.clay.filter((_,i)=>i!==this.selectedClay);
   this.selectedClay=Math.max(0,Math.min(this.selectedClay,next.length-1));
   this.commitClay(next,true,false);
  };
  $('clay-undo').onclick=()=>{
   const prev=this.clayHistory.pop();
   if(!prev)return;
   this.selectedClay=Math.max(0,Math.min(this.selectedClay,prev.length-1));
   this.commitClay(prev,false,false);
  };
  $('clay-spin').onclick=()=>{
   this.clayPreviewSpin=!this.clayPreviewSpin;
   this.renderControls();
  };
  $('clay-clear').onclick=()=>{this.selectedClay=0;this.commitClay([],true,false);};

  for(const field of ['size','stretch','z','angle'] as const){
   const input=$<HTMLInputElement>(`clay-${field}`);
   const armUndo=()=>{this.sliderUndoArmed=true;};
   input.addEventListener('pointerdown',armUndo);
   input.addEventListener('keydown',armUndo);
   input.oninput=()=>{
    const record=this.sliderUndoArmed;
    this.sliderUndoArmed=false;
    this.updateSelected({[field]:Number(input.value)},false,record);
   };
   input.onchange=()=>{this.sliderUndoArmed=false;this.queueClaySync(false);};
  }

  // Offline Avatar Preview modal
  const togglePreview=(open:boolean)=>{
   this.previewOpen=open;
   $('avatar-preview-modal').hidden=!open;
   if(open)this.previewStart=performance.now();
  };
  for(const btn of document.querySelectorAll<HTMLElement>('[data-preview-avatar]')){
   btn.onclick=()=>togglePreview(true);
  }
  $('avatar-preview-close').onclick=()=>togglePreview(false);
  $('avatar-preview-jar').onclick=()=>{this.previewKey='stuck-jar';this.previewStart=performance.now();this.syncPreviewButtons();};
  $('avatar-preview-wave').onclick=()=>{this.previewKey='wave';this.previewStart=performance.now();this.syncPreviewButtons();};
  this.syncPreviewButtons();
 }

 private syncPreviewButtons(){
  $('avatar-preview-jar').setAttribute('aria-pressed',String(this.previewKey==='stuck-jar'));
  $('avatar-preview-wave').setAttribute('aria-pressed',String(this.previewKey==='wave'));
 }

 renderControls(){
  const v=this.view;
  const stage=v?.stage;
  const mode=stage?.mode??'draw';
  const active=v?.phase==='drawing';
  const isPerformer=Boolean(active&&v?.drawerId===this.me);

  // Cameo bar with accurate pre-consent audience disclosure + penalty-free Draw fallback!
  const cameoHuman=Boolean(active&&mode==='act'&&v?.drawerId!=='gpt-live');
  $('cameo-bar').hidden=!cameoHuman;
  if(cameoHuman){
   const aiSeat=v?.players.find(p=>p.kind==='ai');
   const audience=aiSeat&&v?.aiVideoReady
    ?`the players in this room and ${aiSeat.name}`
    :aiSeat&&v?.aiProvider==='mock-stand-in'
     ?'the players in this room (the Mock Stand-in gets no video)'
     :v?.aiVideoReady&&!v.settings.aiPlays
      ?'the players in this room, not the AI'
      :'the players in this room';
   const btn=$<HTMLButtonElement>('cam-toggle');
   const skipBtn=$<HTMLButtonElement>('cam-ready-skip');
   btn.hidden=!isPerformer;
   btn.textContent=this.camState==='on'?'Stop camera':this.camState==='asking'?'Cancel camera request':'Share camera';
   btn.className=this.camState==='on'?'btn danger':'btn primary';
   skipBtn.hidden=!(isPerformer&&this.camState==='off');
   const ind=$('cam-indicator');
   ind.classList.toggle('live',this.camState==='on'||Boolean(stage?.cameraActive));
   ind.textContent=this.camState==='on'
    ?`● CAMERA LIVE · ${audience} can see you. No sound, nothing recorded.`
    :isPerformer
     ?`Your camera would go to ${audience}. Video only, never recorded, and it stops when the turn ends.`
     :stage?.cameraActive
      ?'● Camera live. What are they doing?'
      :'They can share a camera, or draw instead.';
  }

  // Sculpt workbench bar
  const sculptActive=Boolean(active&&mode==='sculpt');
  $('sculpt-bar').hidden=!sculptActive;
  if(sculptActive){
   $('sculpt-workbench').hidden=!isPerformer;
   $('sculpt-viewer-note').hidden=isPerformer;
   if(isPerformer){
    for(const shape of CLAY_SHAPES)$<HTMLButtonElement>(`clay-add-${shape}`).disabled=this.clay.length>=CLAY_LIMIT;
    $<HTMLButtonElement>('clay-undo').disabled=this.clayHistory.length===0;
    const spinBtn=$<HTMLButtonElement>('clay-spin');
    spinBtn.setAttribute('aria-pressed',String(this.clayPreviewSpin));
    spinBtn.textContent=this.clayPreviewSpin?'Stop spin':'Preview spin';
    const hasPieces=this.clay.length>0;
    $('sculpt-edit').hidden=!hasPieces;
    $('clay-hint').hidden=hasPieces;
    if(hasPieces){
     this.selectedClay=Math.max(0,Math.min(this.selectedClay,this.clay.length-1));
     const sel=$<HTMLSelectElement>('clay-piece');
     sel.replaceChildren(...this.clay.map((p,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=`#${i+1} ${p.shape}`;return o;}));
     sel.value=String(this.selectedClay);
     const activePiece=this.clay[this.selectedClay];
     this.clayColor=activePiece.color;
     $('clay-drop').hidden=!floating(this.clay).includes(this.selectedClay);
     $<HTMLInputElement>('clay-size').value=String(activePiece.size);
     $<HTMLInputElement>('clay-stretch').value=String(activePiece.stretch);
     $<HTMLInputElement>('clay-z').value=String(activePiece.z);
     $<HTMLInputElement>('clay-angle').value=String(activePiece.angle);
    }
    [...$('clay-color').children].forEach((swatch,i)=>swatch.setAttribute('aria-pressed',String(i===this.clayColor)));
   }
  }
 }
}
