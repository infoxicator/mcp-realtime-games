import {Board,type Tool} from './board';
import {createCanvasLine,STREAM} from './canvas-line';
import {createEffects} from './effects';
import {fetchLiveStatus,GptLiveBridge,type LiveStatusInfo} from './live-bridge';
import {connectRoom,store,type RoomAccess} from './room';
import {createSound} from './sound';
import {renderSVG} from 'uqr';
import {renderAvatar,renderSculpt} from './stage-art';
import {MockStandInBridge} from './stand-in';
import {StageController} from './stage-view';
import type {Look} from '../shared/shapes';
import {BOARD,MAX_TIMER_SECONDS,MIN_TIMER_SECONDS,PALETTE,WIDTHS,toUnits,type Drawing,type FeedItem,type GuessResult,type LinkCheck,type LiveProviderKind,type PlayerView,type ServerMessage,type Settings,type View} from '../shared/protocol';
import {MODE_META,samplePose,type DeckMode,type RoundMode} from '../shared/stage';

export interface HostPage{
 embeddedHost?:boolean;
 realtimeMetaForwarded?:boolean;
 askForVoice?:()=>void;
 fullscreen?:()=>Promise<void>;
}

const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
function el(tag:string,cls='',text=''){const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;return node;}
const TOOLS=['pen','rectangle','ellipse','fill','eraser'] as const;
const PEN_SEND_MS=33,WHITE='#ffffff';
const REPLIES:Record<GuessResult,string>={correct:'',close:'',wrong:'',long:'One guess at a time',slow:'Slow down a little',closed:''};
const PROVIDER_LABELS:Record<LiveProviderKind,string>={
 none:'off',
 'mcp-realtime':'MCP Realtime (WebRTC)',
 'gpt-live-1.2':'GPT Live 1.2 (live OpenAI)',
 'mock-stand-in':'Mock Stand-in (not GPT Live 1.2)',
};

/** One line for the performer, one for everybody else. */
const RULES:Record<RoundMode,[string,string]>={
 draw:['Draw it. No letters or numbers.','Guess early for more points.'],
 act:['Act it out. No words, no sound.','What are they doing?'],
 sculpt:['Build it in clay. The platter turns.','What is it? Guess early for more points.'],
 detective:['','Watch closely. One question follows.'],
 wordplay:['','One puzzle. One sealed answer.'],
};
const REVEAL_MS=8000,GAIN_MS=2400;
const icon=(mode:string)=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),use=document.createElementNS('http://www.w3.org/2000/svg','use');use.setAttribute('href','#i-'+mode);svg.append(use);return svg;};

export function mountGame(access:RoomAccess,page:HostPage={}){
 const embedded=Boolean(page.embeddedHost||page.askForVoice);
 const board=new Board($('board'),()=>notice('Click inside a closed shape to fill it.',2200));
 const effects=createEffects($<HTMLCanvasElement>('fx'));
 const sound=createSound(store.get('sound')?store.get('sound')==='on':!embedded);
 let view:View|undefined,me='',host=false,shownTurn=-1,shownPhase='',clock=0;
 let video=false,provider:LiveProviderKind='none',check:LinkCheck|undefined,aiCalled=false,problem='';
 let gallery:Drawing[]=[],hanging=false;
 const pictures=new Map<Drawing,HTMLElement>();
 /** The AI's Cameo turns, which play again in the gallery. */
 const encores:{ctx:CanvasRenderingContext2D;drawing:Drawing}[]=[];
 const gains=new Map<string,{points:number;at:number}>();
 let introTimer:ReturnType<typeof setTimeout>|undefined;
 let color:string=PALETTE[0],width:number=WIDTHS[1],tool:Tool='pen';
 let noticeTimer:ReturnType<typeof setTimeout>|undefined,lastTick=0,streamFps=0;
 let liveStatus:LiveStatusInfo={realAvailable:false,model:'gpt-live-1.2',delegationModel:'gpt-6.3-astra',mockAvailable:true};
 let gptLive:GptLiveBridge|undefined;
 let mockStandIn:MockStandInBridge|undefined;
 let liveStateText='Not connected';
 let liveMicMuted=false;

 $('game').hidden=false;

 const room=connectRoom(access,{
  message:receive,
  status(status,why){
   if(status!=='open')stageView.onDisconnect();
   problem=status==='open'?'':status==='waiting'?'Reconnecting…':why||'The connection has ended.';
   notice(problem,0);
   if(status==='ended'){
    const again=el('button','btn slim','Open here');again.onclick=()=>room.retry();$('notice').append(' ',again);
   }
  },
 });
 const stageView=new StageController(room.send,notice);
 const line=createCanvasLine(room.send,paintStream);

 function paintStream(ctx:CanvasRenderingContext2D){
  if(view&&(view.phase==='drawing'||view.phase==='reveal')){
   const mode=view.stage?.mode??'draw';
   if(mode==='draw'){board.paint(ctx);return;}
   // Hard camera privacy guard: never transmit human Cameo camera frames to an unseated AI viewer!
   if(mode==='act'&&view.drawerId&&view.drawerId!=='gpt-live'&&!view.settings.aiPlays){
    ctx.fillStyle='#15282e';ctx.fillRect(0,0,STREAM.width,STREAM.height);
    ctx.fillStyle='#eef5ef';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='700 38px system-ui, sans-serif';
    ctx.fillText('Human Cameo in progress · Camera hidden (AI unseated)',STREAM.width/2,STREAM.height/2);
    return;
   }
   stageView.paintMode(ctx,view,true,Date.now());
   return;
  }
  ctx.fillStyle=WHITE;ctx.fillRect(0,0,STREAM.width,STREAM.height);
  ctx.fillStyle='#231f4f';ctx.textAlign='center';ctx.textBaseline='middle';
  if(check&&!check.passed){ctx.font='700 340px system-ui';ctx.fillText(check.code,STREAM.width/2,STREAM.height/2);}
  else{ctx.font='700 72px system-ui';ctx.fillText('Doodle Duplex',STREAM.width/2,STREAM.height/2);}
 }

 void fetchLiveStatus(access.origin).then(info=>{liveStatus=info;renderLink();});

 // -------------------------------------------------------------------------
 // Built-in GPT Live 1.2 & Zero-Key Mock Stand-in Controls (Host only)
 // -------------------------------------------------------------------------
 function stopDirectBridges(){
  if(gptLive){gptLive.stop();gptLive=undefined;}
  if(mockStandIn){mockStandIn.stop();mockStandIn=undefined;}
 }

 async function connectDirectGptLive(){
  if(!host||!access.hostKey)return;
  stopDirectBridges();
  const bridge=gptLive=new GptLiveBridge({
   origin:access.origin,
   code:access.code,
   hostKey:access.hostKey,
   paintStage:paintStream,
   onState({connected,provider:nextProvider,status,micMuted}){
    liveStateText=status;
    liveMicMuted=micMuted;
    video=connected||line.connected;
    provider=connected?nextProvider:(line.connected?'mcp-realtime':'none');
    room.send({t:'video',connected:video,provider});
    renderHud();renderLink();
   },
   onError(message){notice(message,4500);},
  });
  try{
   await bridge.start();
   if(view)bridge.syncView(view,stageView.hasVisualEvidence(view,board.empty));
  }catch(error){
   bridge.stop();
   if(gptLive===bridge)gptLive=undefined;
   notice(error instanceof Error?error.message:String(error),5000);
   renderLink();
  }
 }

 async function connectMockStandIn(){
  if(!host||!access.hostKey)return;
  stopDirectBridges();
  const bridge=mockStandIn=new MockStandInBridge({
   origin:access.origin,
   code:access.code,
   hostKey:access.hostKey,
   onState({connected,provider:nextProvider,status}){
    liveStateText=status;
    video=connected||line.connected;
    provider=connected?nextProvider:(line.connected?'mcp-realtime':'none');
    room.send({t:'video',connected:video,provider});
    renderHud();renderLink();
   },
  });
  await bridge.start();
  if(view)bridge.syncView(view,stageView.hasVisualEvidence(view,board.empty));
 }

 window.addEventListener('pagehide',()=>stopDirectBridges());

 // -------------------------------------------------------------------------
 // Server Messages
 // -------------------------------------------------------------------------
 function receive(m:ServerMessage){
  switch(m.t){
   case 'welcome':
    me=m.you;host=m.host;
    video=m.video&&(line.connected||Boolean(gptLive?.active)||Boolean(mockStandIn?.active));
    provider=video?m.provider:m.view.aiProvider;
    check=m.check;gallery=m.gallery;
    shownTurn=m.turn;board.reset(m.shapes);
    $('feed').replaceChildren();m.feed.forEach(item=>addFeed(item));
    $<HTMLInputElement>('join-url').value=m.joinUrl;$('lobby-code').textContent=m.view.code;showQr(m.joinUrl);
    if(m.seat)$<HTMLInputElement>('seat').value=m.seat;
    $<HTMLInputElement>('mcp-url').value=new URL(m.joinUrl).origin+'/mcp';
    if(host&&(line.connected||gptLive?.active||mockStandIn?.active))room.send({t:'video',connected:true,provider});
    else if(host)page.askForVoice?.();
    setView(m.view,true);
    break;
   case 'view':setView(m.view);break;
   case 'edit':if(m.turn===shownTurn)board.edit(m.diff);break;
   case 'board':if(m.turn===shownTurn)board.reset(m.shapes);break;
   case 'cursor':movePen('human',m.x,m.y);break;
   case 'clay':stageView.onClay(m.turn,m.pieces);break;
   case 'gesture':stageView.onGesture(m.turn,m.at,m.frames);break;
   case 'cam-frame':stageView.onRemoteCamFrame(m.turn,m.jpeg);break;
   case 'cam-clear':stageView.onCamClear(m.turn);break;
   case 'feed':addFeed(m.item,true);break;
   case 'cmd':
    aiCalled=true;
    if(m.turn===shownTurn)board.command(m);
    room.send({t:'ack',n:m.n});
    logCommand(m.n,m.name,m.detail);
    if(view?.phase==='lobby')renderLink();
    break;
   case 'acked':{
    const ack=document.querySelector(`#hud-log [data-n="${m.n}"] .ack`);
    if(ack){ack.textContent=`↑ WS ACK #${m.n}: ${m.ms} ms`;ack.classList.add('done');}
    break;
   }
   case 'guess-result':{
    const note=REPLIES[m.result];
    if(m.result==='wrong')sound.play('wrong');
    if(note)notice(note);
    if(m.result==='wrong'){const form=$('guess');form.classList.remove('shake');void form.offsetWidth;form.classList.add('shake');}
    break;
   }
   case 'lock-result':
    if(m.ok)sound.play('mark');
    else if(m.reason)notice(m.reason,2400);
    break;
   case 'drawing':gallery=[...gallery.filter(d=>d.turn!==m.drawing.turn),m.drawing];break;
   case 'video':video=m.connected;provider=m.provider;renderHud();renderLink();break;
   case 'check':
    if(m.check.passed&&!check?.passed)sound.play('correct');
    check=m.check;renderLink();break;
   case 'rtc-offer':void line.answer(m);break;
   case 'rtc-close':line.close(m.id);break;
   case 'say':line.say(m);break;
   case 'error':notice(m.message,4000);break;
  }
 }

 const player=(id?:string)=>view?.players.find(p=>p.id===id);
 const aiName=()=>player('gpt-live')?.name??(view?.aiProvider==='mock-stand-in'?'Mock Stand-in':'GPT Live 1.2');
 const nameOf=(p?:PlayerView)=>!p?'A player':p.id===me?'You':p.name;
 const currentMode=():RoundMode=>view?.stage?.mode??'draw';
 const drawing=()=>view?.phase==='drawing'&&currentMode()==='draw'&&view.drawerId===me;

 function clearTransientNotice(){
  clearTimeout(noticeTimer);
  const box=$('notice');
  box.textContent=problem;
  box.hidden=!problem;
 }

 /** `loaded`: the board already shows this view's marks. */
 function setView(next:View,loaded=false){
  clock=next.now-Date.now();
  const before=view;view=next;
  if(next.aiProvider!=='none')provider=next.aiProvider;
  for(const p of next.players){
   const was=before?.players.find(b=>b.id===p.id)?.score;
   if(was!==undefined&&p.score>was)gains.set(p.id,{points:p.score-was,at:performance.now()});
  }
  stageView.setView(next,me,clock);
  // Every game counts its turns from 1, so a new game can start on the number that the last one ended on.
  const newGame=!loaded&&next.phase==='drawing'&&before?.phase==='finished';
  if(next.turn!==shownTurn||newGame){
   shownTurn=next.turn;board.reset([]);
   $('shouts').replaceChildren();
   $<HTMLInputElement>('lock-text').value='';
   clearTransientNotice();
  }
  const phase=next.phase+next.turn;
  if(phase!==shownPhase){
   shownPhase=phase;
   $('pen').hidden=true;
   clearTransientNotice();
   if(next.phase==='drawing'&&before){
    if(next.turn===1){
     // The heading of this turn came before the view.
     const feed=$('feed'),heading=feed.lastElementChild;
     gallery=[];encores.length=0;feed.replaceChildren(...(heading?.classList.contains('turn')?[heading]:[]));
    }
    intro(next);
    sound.play('turn');setTool('pen');pickColor(PALETTE[0]);
    const input=$<HTMLInputElement>('guess-text');input.value='';
    if(next.canGuess&&matchMedia('(pointer: fine)').matches)input.focus({preventScroll:true});
   }
   if(next.phase==='reveal'){board.finish();if(before&&!next.reveal!.gains.length)sound.play('reveal');}
   if(next.phase==='finished'&&before){sound.play('finish');effects.confetti(performance.now());}
  }
  const hasEvidence=stageView.hasVisualEvidence(next,board.empty);
  gptLive?.syncView(next,hasEvidence);
  mockStandIn?.syncView(next,hasEvidence);
  render();
 }

 /** Says whose turn it is and what to do, before the stage shows anything. */
 function intro(v:View){
  const mode=v.stage?.mode??'draw',mine=v.drawerId===me,meta=MODE_META[mode],box=$('intro');
  // The Detective scene starts at once, so its title is short.
  const ms=meta.sealed?1300:mine?1900:1600;
  $('intro-icon').setAttribute('href','#i-'+mode);
  $('intro-mode').textContent=meta.label;
  $('intro-who').textContent=!meta.performer?'Everybody plays':mine?'Your turn!':`${player(v.drawerId)?.name??'Somebody'} ${meta.verb}`;
  $('intro-rule').textContent=RULES[mode][mine?0:1];
  box.dataset.mode=mode;box.style.setProperty('--ms',ms+'ms');
  clearTimeout(introTimer);
  box.hidden=true;void box.offsetWidth;box.hidden=false;
  introTimer=setTimeout(()=>{box.hidden=true;},ms);
 }
 function showQr(url:string){
  // A phone cannot open the localhost of this computer.
  const local=/^(localhost|127\.|\[::1\])/.test(new URL(url).host),box=$('qr');
  box.hidden=local;
  if(!local)box.innerHTML=renderSVG(url,{border:1});
 }

 // -------------------------------------------------------------------------
 // Rendering
 // -------------------------------------------------------------------------
 function render(){
  if(!view)return;
  const v=view,mode=currentMode(),meta=MODE_META[mode];
  const ai=v.drawerId==='gpt-live',mine=v.phase==='drawing'&&v.drawerId===me,drawer=player(v.drawerId);
  const drawMode=mode==='draw';

  document.body.dataset.phase=v.phase;
  document.body.dataset.mode=mode;
  document.body.dataset.drawer=v.phase==='drawing'?(meta.sealed?'sealed':ai?'ai':'human'):'';

  $('lobby').hidden=v.phase!=='lobby';
  $('results').hidden=v.phase!=='finished';
  $('hud').hidden=!host;
  if(v.phase!=='drawing')$('intro').hidden=true;
  $('board').hidden=!drawMode;
  $('stage-canvas').hidden=drawMode;

  const modeBadge=$('mode-badge');
  modeBadge.hidden=v.phase==='lobby'||v.phase==='finished';
  modeBadge.replaceChildren(icon(mode),meta.label);
  modeBadge.dataset.mode=mode;

  $('round').textContent=v.round&&v.phase!=='finished'?`Turn ${v.turn} · Round ${v.round}/${v.settings.rounds}`:`Room ${v.code}`;

  board.allow(drawing());
  $('tools').hidden=!drawing();
  $('swap').hidden=!(mine&&(mode==='draw'||mode==='act'||mode==='sculpt'))||(drawMode&&!board.empty)||(mode==='sculpt'&&Boolean(v.stage?.clay.length));

  const watchingDetective=Boolean(v.phase==='drawing'&&mode==='detective'&&v.stage?.watchUntil&&(Date.now()+clock)<v.stage.watchUntil);
  $('guess').hidden=!v.canGuess;

  // Sealed answer lock form (Detective post-scene & Wordplay) — hidden on reveal!
  const sealedActive=v.phase==='drawing'&&meta.sealed;
  const alreadyLocked=Boolean(v.stage?.locked.includes(me));
  $('lock-form').hidden=!sealedActive;
  if(sealedActive){
   $<HTMLInputElement>('lock-text').disabled=!v.canLock;
   $<HTMLButtonElement>('lock-submit').disabled=!v.canLock;
   $('lock-status').textContent=watchingDetective
    ?'Watch closely. The question comes when the scene ends.'
    :alreadyLocked
     ?'Your answer is sealed. All answers open together.'
     :'One answer, sealed until everybody is ready. Taking your time costs nothing.';
  }

  $('host-bar').hidden=!host||v.phase==='lobby'||v.phase==='finished';
  $('skip').textContent=v.phase==='reveal'?'Next round':'Skip turn';
  const nextSel=$<HTMLSelectElement>('next-mode');
  const wantedMode=v.nextMode??'auto';
  if(document.activeElement!==nextSel)nextSel.value=wantedMode;
  const liveTimer=$<HTMLInputElement>('live-timer-input');
  if(document.activeElement!==liveTimer)liveTimer.value=String(v.settings.seconds);

  // Prompt / clue header (equal hints: zero hidden letter masks for humans!)
  const label=$('prompt-label'),mask=$('mask');
  if(v.phase==='drawing'){
   if(meta.sealed){
    if(mode==='wordplay'){
     // Do not repeat the Wordplay prompt twice — stage card holds the hero prompt!
     label.textContent='Solve the card and seal one answer';
     mask.className='clue-line';
     mask.setAttribute('aria-label',v.stage?.clue??'');
     mask.textContent=`${v.stage?.locked.length??0} of ${v.players.filter(p=>p.connected).length} answers sealed`;
    }else{
     label.textContent=watchingDetective?'A question follows':'The evidence is on the stage';
     const clueText=watchingDetective?'Watch closely…':(v.stage?.clue??'');
     mask.className='clue-line';
     mask.setAttribute('aria-label',clueText);
     mask.textContent=clueText;
    }
   }else if(v.word){
    label.textContent=mine
     ?(mode==='act'?'Act this silently on camera':mode==='sculpt'?'Sculpt this in clay':'Draw this')
     :ai?`${aiName()} ${meta.verb}`:'You got it!';
    mask.className='known';
    mask.setAttribute('aria-label',v.word);
    mask.textContent=v.word;
   }else{
    label.textContent=v.waitingForAi
     ?`${aiName()} is preparing (${meta.label})`
     :v.stage?.waitingForCamera
      ?`${nameOf(drawer)} is setting up their camera`
      :`${nameOf(drawer)} ${meta.verb}`;
    mask.className='clue-line';
    mask.setAttribute('aria-label','Guess from the shared stage');
    mask.textContent=v.waitingForPerformer?'The clock starts when they are ready':mode==='act'?'What are they doing?':'What is it?';
   }
  }else if(v.phase==='reveal'){
   label.textContent=v.upNext?'Next up':'That was the last turn';
   mask.className='next';mask.removeAttribute('aria-label');
   mask.replaceChildren(v.upNext?MODE_META[v.upNext].label:'Final scores');
  }else{label.textContent='';mask.className='';mask.replaceChildren();}

  // Reveal banner: for Draw/Cameo/Sculpt show crisp bottom overlay; for Detective/Wordplay full-stage canvas handles reveal!
  const banner=$('banner');
  const fullStageSealedReveal=Boolean(v.phase==='reveal'&&v.reveal?.sealed&&(mode==='wordplay'||mode==='detective'));
  banner.hidden=v.phase!=='reveal'||fullStageSealedReveal;
  if(v.reveal){
   const {word,mode:revealMode,reason,gains,sealed}=v.reveal;
   const title=el('div','word',word);
   const why={solved:MODE_META[revealMode].sealed?'All seats locked':'Everybody got it',time:'Time is up',skipped:'Skipped',left:'The performer left','no-ai':`${aiName()} did not start in time`}[reason];
   const nodes:HTMLElement[]=[
    el('small','',`${MODE_META[revealMode].label} · ${why}. The answer was`),
    title,
   ];
   if(sealed?.length){
    const list=el('div','sealed-reveal');
    for(const entry of sealed){
     const who=entry.playerId===me?'You':entry.name;
     list.append(el('span',entry.correct?'chip good':'chip',`${who}: “${entry.text}” ${entry.correct?'✓ +300':'✗'}`));
    }
    nodes.push(list);
   }else if(gains.length){
    nodes.push(el('div','gains',gains.map(g=>`${nameOf(player(g.playerId))} +${g.points}`).join('   ')));
   }
   banner.replaceChildren(...nodes);
  }

  // Scoreboard
  $('players').replaceChildren(...[...v.players].sort((a,b)=>b.score-a.score).map(p=>{
   const performing=p.id===v.drawerId&&v.phase==='drawing';
   const row=el('li',`${p.kind}${p.connected?'':' away'}${p.solved?' solved':''}${performing?' drawing':''}`);
   const stateText=performing?meta.verb
    :p.solved?'got it'
    :p.locked?'locked'
    :p.connected?'':'away';
   row.append(el('i','dot'),el('span','name',p.name+(p.id===me?' (you)':'')),el('span','state',stateText));
   const gain=gains.get(p.id),age=gain?performance.now()-gain.at:Infinity;
   if(gain&&age<GAIN_MS){const up=el('span','gain','+'+gain.points);up.style.animationDelay=`-${Math.round(age)}ms`;row.append(up);}
   row.append(el('b','',String(p.score)));
   if(host&&p.kind==='human'&&p.id!==me){
    const kick=el('button','kick','×');kick.setAttribute('aria-label',`Remove ${p.name}`);kick.onclick=()=>room.send({t:'kick',id:p.id});row.append(kick);
   }
   return row;
  }));

  stageView.renderControls();
  if(v.phase==='lobby')renderLobby(v);
  if(v.phase==='finished')renderResults(v);
  renderHud();
 }

 function renderLobby(v:View){
  const name=$<HTMLInputElement>('my-name');
  if(document.activeElement!==name)name.value=player(me)?.name??'';
  $('host-settings').hidden=!host;$('link-panel').hidden=!host;$('start').hidden=!host;
  $('deck-title').textContent=host?'What shall we play?':'The host picks the game';
  for(const tile of $('deck').querySelectorAll<HTMLButtonElement>('button')){tile.setAttribute('aria-pressed',String(tile.dataset.deck===v.settings.deck));tile.disabled=!host;}
  $<HTMLSelectElement>('set-rounds').value=String(v.settings.rounds);
  $<HTMLInputElement>('set-seconds').value=String(v.settings.seconds);
  $<HTMLInputElement>('set-ai').checked=v.settings.aiPlays;
  $<HTMLInputElement>('set-ai').disabled=!(v.aiReady||(v.settings.deck==='wordplay'&&v.aiToolsReady));
  $<HTMLInputElement>('set-hide').checked=v.settings.hideAiWord;
  $<HTMLInputElement>('set-hide').disabled=!(v.aiReady&&v.settings.aiPlays);

  // Visible Lobby Roster showing all connected humans + truthful AI readiness (never green without video!)
  const roster=$('lobby-players');
  const rows=v.players.map(p=>{
   const li=el('li',p.kind);
   const badge=p.kind==='ai'
    ?(v.aiProvider==='mock-stand-in'?'Scripted, not an AI':v.aiVideoReady?'Live AI · Video':'Tools only (no video)')
    :(p.host?'Host':'Guest');
   li.append(el('i','dot'),el('span','name',p.name+(p.id===me?' (you)':'')),el('span','state',badge));
   return li;
  });
  if(!v.players.some(p=>p.kind==='ai')){
   const emptyAi=el('li','ai away');
   const aiLabel=v.aiToolsReady&&!v.aiVideoReady?'GPT Live 1.2 (tools only — no video)':'AI seat (not connected)';
   const aiBadge=v.aiToolsReady&&!v.aiVideoReady?'Needs video':'Optional';
   emptyAi.append(el('i','dot'),el('span','name',aiLabel),el('span','state',aiBadge));
   rows.push(emptyAi);
  }
  roster.replaceChildren(...rows);

  const enough=v.players.filter(p=>p.connected).length>1;
  $<HTMLButtonElement>('start').disabled=!enough;
  $('lobby-wait').textContent=!host
   ?'You are in. The host starts the game.'
   :enough?'':v.aiToolsReady&&!v.aiVideoReady
    ?'The AI has the game tools, but it cannot see the stage yet. Attach the stage video, or invite a friend.'
    :'Two players start a game: invite a friend, or let an AI join.';
  $('manual').hidden=embedded;
  renderLink();
 }

 function renderLink(){
  if(!host)return;
  const step=(id:string,done:boolean,text:string)=>{const li=$(id);li.classList.toggle('done',done);li.querySelector('span')!.textContent=text;};
  const activeProvider=view?.aiProvider??provider;
  const provLabel=PROVIDER_LABELS[activeProvider];
  const videoLive=Boolean(view?.aiVideoReady||video);
  const isMock=activeProvider==='mock-stand-in';
  step('step-video',videoLive||isMock,
   videoLive?`Live stage video connected via ${provLabel}.`
    :isMock?'The Mock Stand-in is seated. It is a script, not GPT Live 1.2, and gets no video.'
     :view?.aiToolsReady?'Tools connected, but live stage video (WebRTC) is NOT connected yet.'
      :embedded?'Waiting for the host to connect the stage video.'
       :'No AI is connected yet.');
  const testing=check&&!check.passed;
  const toolsOk=Boolean(check?.passed||view?.aiToolsReady||aiCalled);
  step('step-tools',toolsOk,check?.passed?`Verified: read ${check.code} from stage video & called link_check.`
   :testing?'A number is on the stage video now. Waiting for link_check tool call.':toolsOk?'AI tool call received and validated by server.':'Connect AI or run a link test.');

  const joinReal=$<HTMLButtonElement>('join-gpt-live');
  const joinMock=$<HTMLButtonElement>('join-mock-live');
  const endLive=$<HTMLButtonElement>('end-live-call');
  const muteLive=$<HTMLButtonElement>('mute-live-mic');
  const liveDirect=Boolean(gptLive?.active||mockStandIn?.active);
  joinReal.hidden=liveDirect;
  joinReal.disabled=!liveStatus.realAvailable;
  joinReal.title=liveStatus.realAvailable?`Connect live ${liveStatus.model} via server-side API key`:'Configure server-side OPENAI_API_KEY or DOODLE_OPENAI_API_KEY to enable live GPT Live 1.2';
  joinMock.hidden=liveDirect;
  endLive.hidden=!liveDirect;
  endLive.textContent=mockStandIn?.active?'Remove the Stand-in':'End AI call';
  muteLive.hidden=!gptLive?.active;
  muteLive.textContent=liveMicMuted?'Unmute mic':'Mute mic';
  $('live-provider-note').textContent=liveDirect
   ?liveStateText+(gptLive?.active?' · Mic & speaker auto-mute during scored rounds.':'')
   :liveStatus.realAvailable
    ?`${liveStatus.model} sees the stage, plays every mode and talks between turns. The Mock Stand-in is a scripted player for trying things out.`
    :`${liveStatus.model} needs an API key on the server, and there is none here. The Mock Stand-in is a scripted player, not an AI.`;

  $('ask-video').hidden=video||!embedded||Boolean(page.realtimeMetaForwarded);
  $<HTMLButtonElement>('link-check').disabled=!video;
 }

 function renderResults(v:View){
  const ranks=[...v.players].sort((a,b)=>b.score-a.score),[first,second]=ranks;
  $('winner').textContent=second&&first.score===second.score?(first.score?'It’s a tie!':'Nobody scored. Again?'):first.id===me?'You win!':`${first.name} wins!`;
  $('podium').replaceChildren(...ranks.map(p=>{const li=el('li',p.kind);li.append(el('span','place',String(1+ranks.findIndex(r=>r.score===p.score))),el('span','name',nameOf(p)),el('b','',String(p.score)));return li;}));
  $('awards').replaceChildren(...(v.awards??[]).flatMap(a=>{
   const winner=player(a.playerId);if(!winner)return [];
   const li=el('li',winner.kind);li.append(el('small','',a.title),el('b','',nameOf(winner)),el('small','',a.detail));return [li];
  }));
  $('gallery-title').hidden=!gallery.length;
  $('gallery').replaceChildren(...gallery.map(d=>{
   const card=el('figure',d.by),picture=el('div','picture'),caption=el('figcaption');
   picture.setAttribute('role','img');picture.setAttribute('aria-label',`${d.word}, ${MODE_META[d.mode].label} by ${d.name}`);
   const image=pictures.get(d);if(image)picture.append(image);
   caption.append(el('b','',d.word),el('span','',`${MODE_META[d.mode].short} · `+(d.name===player(me)?.name?'You':d.name)));
   card.append(picture,caption);return card;
  }));
  void hang();
  $('again').hidden=!host;$('results-wait').textContent=host?'':'The host can start another game.';
 }

 async function hang(){
  if(hanging)return;
  hanging=true;
  try{
   for(let next;view?.phase==='finished'&&(next=gallery.find(d=>!pictures.has(d)));){
    let image:HTMLElement|null=null;
    if(next.mode==='sculpt'&&next.clay){
     const c=document.createElement('canvas');c.width=BOARD.width;c.height=BOARD.height;
     renderSculpt(c.getContext('2d')!,next.clay,{turn:24});
     const still=new Image();still.src=c.toDataURL('image/png');image=still;
    }else if(next.frames){
     const c=document.createElement('canvas');c.width=BOARD.width/2;c.height=BOARD.height/2;
     const ctx=c.getContext('2d')!;ctx.scale(.5,.5);encores.push({ctx,drawing:next});image=c;
    }else{
     image=await board.picture(next.shapes).catch(()=>null);
    }
    if(!image)return void setTimeout(()=>{if(view?.phase==='finished')void hang();},300);
    pictures.set(next,image);
    const at=gallery.indexOf(next);
    $('gallery').children[at]?.querySelector('.picture')?.replaceChildren(image);
   }
  }finally{hanging=false;}
 }

 function renderHud(){
  const activeProvider=view?.aiProvider??provider;
  const connected=Boolean(video||activeProvider==='mock-stand-in'||activeProvider==='gpt-live-1.2');
  $('hud-led').className='led'+(connected?' live':'')+(activeProvider==='mock-stand-in'?' mock':'');
  const detail=activeProvider==='mock-stand-in'?'AI Seat: Mock Stand-in (not GPT Live 1.2)'
   :activeProvider==='gpt-live-1.2'?'→ Stage (WebRTC): GPT Live 1.2 (12 fps)'
   :host&&line.connected?`→ Stage (WebRTC): ${streamFps} fps canvas`
   :video?'→ Stage (MCP Realtime): connected'
   :activeProvider==='mcp-realtime'?'→ Stage (WebRTC): off'
   :'Stage: local play (no AI connected)';
  $('hud-video').textContent=detail;
  $('hud-voice').textContent=gptLive?.active
   ?(view?.phase==='drawing'?'Voice: muted during play':'Voice: banter open')
   :'';
 }

 function logCommand(n:number,name:string,detail:string){
  const log=$('hud-log'),item=el('li');
  item.dataset.n=String(n);
  const call=name==='submit_guess'?`${name}(${detail})`:detail?`${name} · ${detail}`:name;
  item.append(el('span','cmd',`← WS Cmd #${n}: ${call}`),el('span','ack',''));
  log.prepend(item);
  while(log.children.length>8)log.lastChild!.remove();
 }

 function addFeed(item:FeedItem,fresh=false){
  const feed=$('feed'),row=el('li',`${item.kind} ${item.by??''}${item.kind==='system'&&/^\d+ · /.test(item.text)?' turn':''}`);
  if(item.kind==='system')row.textContent=item.text;
  else{
   row.append(el('b','',item.playerId===me?'You':item.name),el('span','',item.text));
   if(item.points)row.append(el('em','',`+${item.points}`));
  }
  feed.append(row);
  while(feed.children.length>60)feed.firstChild!.remove();
  feed.scrollTop=feed.scrollHeight;
  if(!fresh||item.kind==='system')return;
  shout(item);
  if(item.kind==='correct'){sound.play('correct');effects.confetti(performance.now());}
 }
 function shout(item:FeedItem){
  const box=$('shouts'),bubble=el('div',`shout ${item.by} ${item.kind}`);
  const who=item.playerId===me?'You':item.name!;
  bubble.append(el('small','',who),el('b','',item.kind==='correct'?`Got it! +${item.points}`:`${item.text}?`));
  bubble.style.setProperty('--at',String(Math.random()));
  box.append(bubble);
  while(box.children.length>4)box.firstChild!.remove();
  setTimeout(()=>bubble.remove(),item.kind==='correct'?3400:2600);
 }
 function notice(text:string,ms=1600){
  clearTimeout(noticeTimer);
  const box=$('notice');box.textContent=text;box.hidden=!text;
  if(ms)noticeTimer=setTimeout(()=>{box.textContent=problem;box.hidden=!problem;},ms);
 }

 // -------------------------------------------------------------------------
 // Pens (Draw mode)
 // -------------------------------------------------------------------------
 const pen=$('pen');
 let penAt=0;
 function placePen(by:Look['by'],px:number,py:number,name:string){
  if(!Number.isFinite(px))return;
  pen.hidden=false;pen.className='pen '+by;
  const label=pen.querySelector('b')!;if(label.textContent!==name)label.textContent=name;
  pen.style.left=`${px/BOARD.width*100}%`;pen.style.top=`${py/BOARD.height*100}%`;
  pen.classList.toggle('flip',px>BOARD.width*.8);
  penAt=performance.now();
 }
 function movePen(by:Look['by'],x:number,y:number){placePen(by,x*BOARD.scale+BOARD.offsetX,y*BOARD.scale,player(view?.drawerId)?.name??'');}
 board.onPen=tip=>{placePen('ai',tip.x,tip.y,aiName());pen.classList.toggle('down',tip.down);effects.pen(tip,performance.now());};
 board.onMark=()=>sound.play('mark');

 let cursorAt=0;
 board.element.addEventListener('pointermove',event=>{
  if(!drawing()||event.pointerType==='touch'&&!event.buttons)return;
  const box=board.element.getBoundingClientRect(),clamp=(v:number,max:number)=>Math.max(0,Math.min(max,v));
  const [x,y]=toUnits(clamp((event.clientX-box.left)/box.width*BOARD.width,BOARD.width),clamp((event.clientY-box.top)/box.height*BOARD.height,BOARD.height));
  movePen('human',x,y);
  const now=performance.now();
  if(now-cursorAt>(event.buttons?PEN_SEND_MS:60)){cursorAt=now;room.send({t:'cursor',x,y});}
 },{capture:true});
 board.onEdit=(diff,end)=>{
  room.send({t:'edit',diff,...(end?{end}:{})});
  $('swap').hidden=!board.empty;
  if(end&&view){const has=stageView.hasVisualEvidence(view,board.empty);gptLive?.syncView(view,has);mockStandIn?.syncView(view,has);}
 };

 // -------------------------------------------------------------------------
 // Controls
 // -------------------------------------------------------------------------
 function pickColor(next:string){color=next;if(tool==='eraser')setTool('pen');else choose();for(const b of $('colors').children)b.setAttribute('aria-pressed',String((b as HTMLElement).dataset.color===next));}
 function choose(){board.choose(tool,color,width);}
 function setTool(next:Tool){tool=next;choose();for(const t of TOOLS)$('tool-'+t).setAttribute('aria-pressed',String(t===next));}
 $('colors').replaceChildren(...PALETTE.map(c=>{const b=el('button');b.dataset.color=c;b.style.setProperty('--c',c);b.setAttribute('aria-label',c);b.onclick=()=>pickColor(c);return b;}));
 $('sizes').replaceChildren(...WIDTHS.map(w=>{const b=el('button');b.style.setProperty('--w',`${Math.max(4,w*.4)}px`);b.setAttribute('aria-label',`Brush ${w}`);b.setAttribute('aria-pressed',String(w===width));
  b.onclick=()=>{width=w;choose();for(const other of $('sizes').children)other.setAttribute('aria-pressed',String(other===b));};return b;}));
 pickColor(color);
 for(const t of TOOLS)$('tool-'+t).onclick=()=>setTool(t);
 $('undo').onclick=()=>board.undo();$('clear').onclick=()=>board.clear();$('swap').onclick=()=>room.send({t:'swap'});
 window.addEventListener('keydown',event=>{
  if(drawing()&&(event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='z'){event.preventDefault();if(event.shiftKey)board.redo();else board.undo();}
 });

 $('guess').onsubmit=event=>{
  event.preventDefault();
  const input=$<HTMLInputElement>('guess-text'),text=input.value.trim();
  if(text&&view)room.send({t:'guess',text,turn:view.turn});
  input.value='';
 };
 $('lock-form').onsubmit=event=>{
  event.preventDefault();
  const input=$<HTMLInputElement>('lock-text'),text=input.value.trim();
  if(text&&view)room.send({t:'lock',turn:view.turn,text});
 };
 $('start').onclick=$('again').onclick=()=>room.send({t:'start'});
 $<HTMLSelectElement>('next-mode').onchange=e=>{
  const val=(e.target as HTMLSelectElement).value;
  room.send({t:'next-mode',mode:val==='auto'?null:val as RoundMode});
 };
 $('skip').onclick=()=>{
  const pick=$<HTMLSelectElement>('next-mode').value;
  room.send({t:'skip',...(pick&&pick!=='auto'?{mode:pick as RoundMode}:{})});
 };
 $('end').onclick=()=>room.send({t:'end'});
 $('live-timer-apply').onclick=()=>{
  const val=Number($<HTMLInputElement>('live-timer-input').value);
  if(Number.isFinite(val))room.send({t:'timer',seconds:Math.max(MIN_TIMER_SECONDS,Math.min(MAX_TIMER_SECONDS,Math.round(val)))});
 };
 $('hud-toggle').onclick=()=>{
  const log=$('hud-log');
  const open=log.hidden;
  log.hidden=!open;
  $('hud-toggle').setAttribute('aria-expanded',String(open));
  $('hud-toggle').textContent=open?'Hide diagnostics ▴':'Diagnostics ▾';
 };
 $('ask-video').onclick=()=>page.askForVoice?.();
 $('link-check').onclick=()=>room.send({t:'link-check'});
 $('join-gpt-live').onclick=()=>void connectDirectGptLive();
 $('join-mock-live').onclick=()=>void connectMockStandIn();
 $('end-live-call').onclick=()=>stopDirectBridges();
 $('mute-live-mic').onclick=()=>gptLive?.setMicMuted(!liveMicMuted);

 $<HTMLInputElement>('my-name').onchange=event=>{const name=(event.target as HTMLInputElement).value.trim();if(name){store.set('name',name);room.send({t:'name',name});}};
 const set=(settings:Partial<Settings>)=>room.send({t:'settings',settings});
 for(const tile of $('deck').querySelectorAll<HTMLButtonElement>('button'))tile.onclick=()=>set({deck:tile.dataset.deck as DeckMode});
 $<HTMLSelectElement>('set-rounds').onchange=e=>set({rounds:Number((e.target as HTMLSelectElement).value)});
 $<HTMLInputElement>('set-seconds').onchange=e=>{
  const val=Number((e.target as HTMLInputElement).value);
  if(Number.isFinite(val))set({seconds:Math.max(MIN_TIMER_SECONDS,Math.min(MAX_TIMER_SECONDS,Math.round(val)))});
 };
 $<HTMLInputElement>('set-ai').onchange=e=>set({aiPlays:(e.target as HTMLInputElement).checked});
 $<HTMLInputElement>('set-hide').onchange=e=>set({hideAiWord:(e.target as HTMLInputElement).checked});

 for(const button of document.querySelectorAll<HTMLElement>('[data-copy]'))button.onclick=async()=>{
  const input=$<HTMLInputElement>(button.dataset.copy!);
  input.select();
  const copied=await navigator.clipboard?.writeText(input.value).then(()=>true,()=>false)??false;
  notice(copied||document.execCommand('copy')?'Copied':'Press Ctrl+C to copy');
 };
 const syncSound=()=>$('sound').setAttribute('aria-pressed',String(sound.on));
 $('sound').onclick=()=>{sound.on=!sound.on;store.set('sound',sound.on?'on':'off');syncSound();sound.play('turn');};
 syncSound();
 if(page.fullscreen||!embedded&&document.fullscreenEnabled){
  $('full').hidden=false;
  $('full').onclick=()=>void(page.fullscreen?.()??(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen())).catch(()=>{});
 }

 setInterval(()=>void line.stats().then(stats=>{if(stats){streamFps=stats.fps;renderHud();}}).catch(()=>{}),1000);
 setInterval(()=>{if(board.locked&&!problem&&currentMode()==='draw'){problem='tldraw has closed the canvas: this address needs a tldraw licence key.';notice(problem,0);}},1000);

 let detectiveOpenedTurn=-1;
 function frame(now:number){
  board.frame(now);effects.frame(now);stageView.frame(now);
  if(!pen.hidden&&now-penAt>(pen.classList.contains('ai')?900:2500))pen.hidden=true;

  if(view?.phase==='finished')for(const {ctx,drawing} of encores)renderAvatar(ctx,samplePose(drawing.frames!,now),now);

  const serverNow=Date.now()+clock;
  if(view?.phase==='drawing'&&view.stage?.mode==='detective'&&view.stage.watchUntil&&serverNow>=view.stage.watchUntil&&detectiveOpenedTurn!==view.turn){
   detectiveOpenedTurn=view.turn;
   render();
   gptLive?.syncView(view,true);
   mockStandIn?.syncView(view,true);
  }

  // Separate Detective's 8s watch countdown AND Cameo/AI 45s prep countdown from the scored timer!
  const timer=$('timer');
  const watchingDetective=Boolean(view?.phase==='drawing'&&view.stage?.mode==='detective'&&view.stage.watchUntil&&serverNow<view.stage.watchUntil);
  const inPrep=Boolean(view?.phase==='drawing'&&view.waitingForPerformer&&view.graceUntil);
  const resting=view?.phase==='reveal'&&view.reveal;
  timer.hidden=!(resting||view?.phase==='drawing'&&(view.endsAt||watchingDetective||inPrep));
  timer.classList.toggle('resting',Boolean(resting));
  if(!timer.hidden){
   if(resting){
    const left=Math.max(0,resting.nextAt-serverNow);
    timer.classList.remove('watching','urgent');
    $('timer-ring').style.strokeDashoffset=String(100-100*Math.min(1,left/REVEAL_MS));
    $('timer-text').textContent=String(Math.ceil(left/1000));
   }else if(watchingDetective){
    const watchLeft=Math.max(0,view!.stage!.watchUntil!-serverNow);
    const watchSec=Math.ceil(watchLeft/1000);
    timer.classList.add('watching');
    timer.classList.remove('urgent');
    $('timer-ring').style.strokeDashoffset=String(100-100*Math.min(1,watchLeft/8000));
    $('timer-text').textContent=`${watchSec}s`;
   }else if(inPrep){
    const prepLeft=Math.max(0,view!.graceUntil!-serverNow);
    const prepSec=Math.ceil(prepLeft/1000);
    timer.classList.add('watching');
    timer.classList.toggle('urgent',prepSec<=10);
    $('timer-ring').style.strokeDashoffset=String(100-100*Math.min(1,prepLeft/45_000));
    $('timer-text').textContent=`${prepSec}s`;
   }else{
    timer.classList.remove('watching');
    const base=view!.stage?.watchUntil??view!.startedAt!;
    const left=Math.max(0,view!.endsAt!-serverNow),seconds=Math.ceil(left/1000);
    const span=Math.max(1000,view!.endsAt!-base);
    $('timer-ring').style.strokeDashoffset=String(100-100*Math.min(1,left/span));
    if($('timer-text').textContent!==String(seconds)){
     $('timer-text').textContent=String(seconds);timer.classList.toggle('urgent',seconds<=10);
     if(seconds<=10&&seconds>0&&seconds!==lastTick){lastTick=seconds;sound.play('tick');}
    }
   }
  }
  requestAnimationFrame(frame);
 }
 requestAnimationFrame(frame);
 return {board,stageView};
}
