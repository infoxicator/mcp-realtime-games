import {BOARD,type ClientMessage,type View} from '../shared/protocol';
import {BASE_POSE,CLAY_COLOR_NAMES,CLAY_COLORS,CLAY_LIMIT,CLAY_SHAPES,DETECTIVE_WATCH_MS,groundYFor,PREVIEW_SEQUENCES,samplePose,type ClayPiece,type ClayShape} from '../shared/stage';
import {hitTestClay,renderAvatar,renderBackdrop,renderDetective,renderDetectiveReview,renderSculpt,renderSealedReveal,renderWordplay} from './stage-art';

const CAM_FRAME_MS=165;
const CAM_FRESH_MS=1500;
const CLAY_DEBOUNCE_MS=95;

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
   renderSealedReveal(c,stage.mode,view.reveal.word,view.reveal.sealed);
   return;
  }

  if(stage.mode==='sculpt'){
   const isPerformer=view.phase==='drawing'&&view.drawerId===this.me;
   const pieces=isPerformer&&!forStream?this.clay:stage.clay;
   const spinning=forStream||!isPerformer||this.clayPreviewSpin;
   const angle=spinning?38*Math.sin(nowMs/1550):0;
   renderSculpt(c,pieces,angle,isPerformer&&!forStream&&!this.clayPreviewSpin?this.selectedClay:-1);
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
   c.fillStyle='#eef5ef';
   c.font='700 36px system-ui, sans-serif';
   c.textAlign='center';
   c.textBaseline='middle';
   c.fillText(
    view.drawerId===this.me
     ?'Prep timer running — share camera below or switch to Draw'
     :'Waiting for the performer to start…',
    BOARD.width/2,BOARD.height/2,
   );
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
   this.notice('Camera permission declined or unavailable. You can still act without camera or skip.',4000);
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
  const rawX=50+(cx-BOARD.width/2)/9.8-this.dragOffsetX;
  const rawY=(cy-96)/5.22-this.dragOffsetY;
  // Geometry-aware grounding snap right onto the wooden pottery platter!
  const groundY=groundYFor(active);
  const clampedY=Math.max(6,Math.min(groundY,Math.round(rawY)));
  this.updateSelected({
   x:Math.max(6,Math.min(94,Math.round(rawX))),
   y:Math.abs(clampedY-groundY)<=3?groundY:clampedY,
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
   const hit=hitTestClay(this.clay,cx,cy,0);
   if(hit<0)return;
   this.selectedClay=hit;
   this.renderControls();
   const piece=this.clay[hit];
   if(!piece)return;
   const ptrX=50+(cx-BOARD.width/2)/9.8;
   const ptrY=(cy-96)/5.22;
   this.dragStartX=e.clientX;
   this.dragStartY=e.clientY;
   this.dragOffsetX=ptrX-piece.x;
   this.dragOffsetY=ptrY-piece.y;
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

  // Sculpt shape add buttons — stack tightly grounded directly on the wooden turntable surface!
  for(const shape of CLAY_SHAPES){
   const btn=$(`clay-add-${shape}`);
   btn.onclick=()=>{
    if(this.clay.length>=CLAY_LIMIT)return;
    const count=this.clay.length;
    this.selectedClay=count;
    const color=count%CLAY_COLORS.length;
    const size=shape==='ball'?13:11;
    const prev=this.clay[count-1];
    const halfH=(s:ClayShape,sz:number)=>s==='roll'?sz*0.36:s==='block'?sz*0.64:sz*0.80;
    const basePiece={shape:shape as ClayShape,color,x:50,y:80,z:0,size,stretch:100,angle:0};
    const y=prev
     ?Math.max(18,Math.round(prev.y-halfH(prev.shape,prev.size)-halfH(shape as ClayShape,size)+2))
     :groundYFor(basePiece);
    this.commitClay([...this.clay,{...basePiece,y}],true,false);
   };
  }
  $<HTMLSelectElement>('clay-piece').onchange=e=>{
   this.selectedClay=Number((e.target as HTMLSelectElement).value);
   this.renderControls();
  };
  $<HTMLSelectElement>('clay-color').replaceChildren(
   ...CLAY_COLOR_NAMES.map((name,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=name;return o;}),
  );
  $<HTMLSelectElement>('clay-color').onchange=e=>this.updateSelected({color:Number((e.target as HTMLSelectElement).value)},true,true);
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
    ?`seated players and ${aiSeat.name} (live stage video)`
    :aiSeat&&v?.aiProvider==='mock-stand-in'
     ?'seated players (Mock Stand-in does not receive camera video)'
     :v?.aiVideoReady&&!v.settings.aiPlays
      ?'seated players only (unseated AI video paused)'
      :'seated players in this room';
   const btn=$<HTMLButtonElement>('cam-toggle');
   const skipBtn=$<HTMLButtonElement>('cam-ready-skip');
   btn.hidden=!isPerformer;
   btn.textContent=this.camState==='on'?'Stop camera':this.camState==='asking'?'Cancel camera request':'Share camera for this act';
   btn.className=this.camState==='on'?'btn danger':'btn primary';
   skipBtn.hidden=!(isPerformer&&this.camState==='off');
   const ind=$('cam-indicator');
   ind.classList.toggle('live',this.camState==='on'||Boolean(stage?.cameraActive));
   ind.textContent=this.camState==='on'
    ?`● CAMERA LIVE · shared with ${audience} (video only, no audio, never recorded)`
    :isPerformer
     ?`Prep timer active (45s). Opting in shares video-only frames with ${audience} (never recorded), or switch to Draw.`
     :stage?.cameraActive
      ?'● Performer camera live · watch the stage and guess!'
      :'Waiting for the performer to share their camera (or switch to Draw)…';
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
    if(hasPieces){
     this.selectedClay=Math.max(0,Math.min(this.selectedClay,this.clay.length-1));
     const sel=$<HTMLSelectElement>('clay-piece');
     sel.replaceChildren(...this.clay.map((p,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=`#${i+1} ${p.shape}`;return o;}));
     sel.value=String(this.selectedClay);
     const activePiece=this.clay[this.selectedClay];
     $<HTMLSelectElement>('clay-color').value=String(activePiece.color);
     $<HTMLInputElement>('clay-size').value=String(activePiece.size);
     $<HTMLInputElement>('clay-stretch').value=String(activePiece.stretch);
     $<HTMLInputElement>('clay-z').value=String(activePiece.z);
     $<HTMLInputElement>('clay-angle').value=String(activePiece.angle);
    }
   }
  }
 }
}
