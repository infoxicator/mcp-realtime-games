import {Board,type Tool} from './board';
import {createCanvasLine,STREAM} from './canvas-line';
import {createEffects} from './effects';
import {connectRoom,store,type RoomAccess} from './room';
import {createSound} from './sound';
import type {Look} from '../shared/shapes';
import {BOARD,PALETTE,WIDTHS,toUnits,type Drawing,type FeedItem,type GuessResult,type LinkCheck,type PlayerView,type ServerMessage,type Settings,type View} from '../shared/protocol';

export interface HostPage{askForVoice?:()=>void;fullscreen?:()=>Promise<void>}
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
function el(tag:string,cls='',text=''){const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;return node;}
const TOOLS=['pen','rectangle','ellipse','fill','eraser'] as const;
const PEN_SEND_MS=33,WHITE='#ffffff';
const REPLIES:Record<GuessResult,string>={correct:'',close:'So close!',wrong:'',long:'One guess at a time',slow:'Slow down a little',closed:''};

export function mountGame(access:RoomAccess,page:HostPage={}){
 const embedded=Boolean(page.askForVoice);
 const board=new Board($('board'),()=>notice('Click inside a closed shape to fill it.',2200)),effects=createEffects($<HTMLCanvasElement>('fx'));
 // In a call, the microphone would pick the sounds up.
 const sound=createSound(store.get('sound')?store.get('sound')==='on':!embedded);
 let view:View|undefined,me='',host=false,shownTurn=-1,shownPhase='',clock=0,video=false,check:LinkCheck|undefined,aiCalled=false,problem='';
 let gallery:Drawing[]=[],hanging=false;
 const pictures=new Map<Drawing,HTMLImageElement>();
 let color:string=PALETTE[0],width:number=WIDTHS[1],tool:Tool='pen';
 let noticeTimer:ReturnType<typeof setTimeout>|undefined,lastTick=0,streamFps=0;
 $('game').hidden=false;

 const room=connectRoom(access,{message:receive,status(status,why){
  problem=status==='open'?'':status==='waiting'?'Reconnecting…':why||'The connection has ended.';
  notice(problem,0);
  if(status==='ended'){
   const again=el('button','btn slim','Open here');again.onclick=()=>room.retry();$('notice').append(' ',again);
  }
 }});
 const line=createCanvasLine(room.send,paintStream);

 // -------------------------------------------------------------------------
 // What ChatGPT sees: the drawing, and nothing that would answer the question
 // -------------------------------------------------------------------------
 function paintStream(ctx:CanvasRenderingContext2D){
  if(view?.phase==='drawing'||view?.phase==='reveal'){board.paint(ctx);return;}
  ctx.fillStyle=WHITE;ctx.fillRect(0,0,STREAM.width,STREAM.height);
  ctx.fillStyle='#231f4f';ctx.textAlign='center';ctx.textBaseline='middle';
  if(check&&!check.passed){ctx.font='700 340px system-ui';ctx.fillText(check.code,STREAM.width/2,STREAM.height/2);}
  else{ctx.font='700 72px system-ui';ctx.fillText('Doodle Duplex',STREAM.width/2,STREAM.height/2);}
 }

 // -------------------------------------------------------------------------
 // Messages
 // -------------------------------------------------------------------------
 function receive(m:ServerMessage){
  switch(m.t){
   case 'welcome':
    me=m.you;host=m.host;video=m.video&&line.connected;check=m.check;gallery=m.gallery;
    shownTurn=m.turn;board.reset(m.shapes);
    $('feed').replaceChildren();m.feed.forEach(item=>addFeed(item));
    $<HTMLInputElement>('join-url').value=m.joinUrl;$('lobby-code').textContent=m.view.code;
    if(m.seat)$<HTMLInputElement>('seat').value=m.seat;
    $<HTMLInputElement>('mcp-url').value=new URL(m.joinUrl).origin+'/mcp';
    if(host&&line.connected)room.send({t:'video',connected:true});
    else if(host)page.askForVoice?.();
    setView(m.view);
    break;
   case 'view':setView(m.view);break;
   case 'edit':if(m.turn===shownTurn)board.edit(m.diff);break;
   case 'board':if(m.turn===shownTurn)board.reset(m.shapes);break;
   case 'cursor':movePen('human',m.x,m.y);break;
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
    if(m.result==='close')sound.play('close');else if(m.result==='wrong')sound.play('wrong');
    if(note)notice(note);
    if(m.result==='wrong'||m.result==='close'){const form=$('guess');form.classList.remove('shake');void form.offsetWidth;form.classList.add('shake');}
    break;
   }
   case 'drawing':gallery=[...gallery.filter(d=>d.turn!==m.drawing.turn),m.drawing];break;
   case 'video':video=m.connected;renderHud();renderLink();break;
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
 const nameOf=(p?:PlayerView)=>!p?'A player':p.id===me?'You':p.name;
 const drawing=()=>view?.phase==='drawing'&&view.drawerId===me;

 function setView(next:View){
  clock=next.now-Date.now();
  const before=view;view=next;
  if(next.turn!==shownTurn){
   shownTurn=next.turn;board.reset([]);
   $('shouts').replaceChildren();
  }
  const phase=next.phase+next.turn;
  if(phase!==shownPhase){
   shownPhase=phase;
   $('pen').hidden=true;
   if(next.phase==='drawing'&&before){
    if(next.turn===1){gallery=[];$('feed').replaceChildren();}
    sound.play('turn');setTool('pen');pickColor(PALETTE[0]);
    const input=$<HTMLInputElement>('guess-text');input.value='';
    // A phone would open its keyboard over the canvas.
    if(next.canGuess&&matchMedia('(pointer: fine)').matches)input.focus({preventScroll:true});
   }
   if(next.phase==='reveal'){board.finish();if(before&&!next.reveal!.gains.length)sound.play('reveal');}
   if(next.phase==='finished'&&before){sound.play('finish');effects.confetti(performance.now());}
  }
  render();
 }

 // -------------------------------------------------------------------------
 // Rendering
 // -------------------------------------------------------------------------
 function render(){
  if(!view)return;
  const v=view,ai=v.drawerId==='chatgpt',mine=drawing(),drawer=player(v.drawerId);
  document.body.dataset.phase=v.phase;
  document.body.dataset.drawer=v.phase==='drawing'?ai?'ai':'human':'';
  $('lobby').hidden=v.phase!=='lobby';$('results').hidden=v.phase!=='finished';
  $('round').textContent=v.round&&v.phase!=='finished'?`Round ${v.round} of ${v.settings.rounds}`:`Room ${v.code}`;
  board.allow(mine);
  $('tools').hidden=!mine;$('swap').hidden=!mine||!board.empty;
  $('guess').hidden=!v.canGuess;$('got-it').hidden=!(v.canGuess&&ai&&host);
  $('host-bar').hidden=!host||v.phase==='lobby'||v.phase==='finished';
  $('skip').textContent=v.phase==='reveal'?'Next turn':'Skip turn';

  const label=$('prompt-label'),mask=$('mask');
  if(v.phase==='drawing'){
   const known=v.word&&!v.mask!.every(c=>c!=='_');
   label.textContent=mine?'Draw this':v.waitingForAi?'ChatGPT picks up the pen':v.word?ai?'ChatGPT draws':'You got it':`${nameOf(drawer)} ${mine?'draw':'draws'}`;
   const letters=known?[...v.word!]:v.mask!;
   mask.setAttribute('aria-label',known?v.word!:letters.map(c=>c==='_'?'blank':c).join(' '));
   mask.classList.toggle('known',Boolean(known));
   mask.replaceChildren(...letters.map(c=>el('span',c===' '?'space':c==='_'?'blank':'',c==='_'||c===' '?'':c)));
  }else{label.textContent='';mask.replaceChildren();}

  const banner=$('banner');
  banner.hidden=v.phase!=='reveal';
  if(v.reveal){
   const {word,reason,gains}=v.reveal;
   const title=el('div','word',word);
   const why={solved:'Everybody got it',time:'Time is up',skipped:'Skipped',left:'The drawer left','no-ai':'ChatGPT did not pick up the pen'}[reason];
   banner.replaceChildren(el('small','',`${why}. The word was`),title,
    ...(gains.length?[el('div','gains',gains.map(g=>`${nameOf(player(g.playerId))} +${g.points}`).join('   '))]:[]));
  }

  $('players').replaceChildren(...[...v.players].sort((a,b)=>b.score-a.score).map(p=>{
   const row=el('li',`${p.kind}${p.connected?'':' away'}${p.solved?' solved':''}${p.id===v.drawerId&&v.phase==='drawing'?' drawing':''}`);
   row.append(el('i','dot'),el('span','name',p.name+(p.id===me?' (you)':'')),el('span','state',p.id===v.drawerId&&v.phase==='drawing'?'draws':p.solved?'got it':p.connected?'':'away'),el('b','',String(p.score)));
   if(host&&p.kind==='human'&&p.id!==me){
    const kick=el('button','kick','×');kick.setAttribute('aria-label',`Remove ${p.name}`);kick.onclick=()=>room.send({t:'kick',id:p.id});row.append(kick);
   }
   return row;
  }));
  if(v.phase==='lobby')renderLobby(v);
  if(v.phase==='finished')renderResults(v);
  renderHud();
 }

 function renderLobby(v:View){
  const name=$<HTMLInputElement>('my-name');
  if(document.activeElement!==name)name.value=player(me)?.name??'';
  $('host-settings').hidden=!host;$('link-panel').hidden=!host;$('start').hidden=!host;
  $<HTMLSelectElement>('set-rounds').value=String(v.settings.rounds);$<HTMLSelectElement>('set-seconds').value=String(v.settings.seconds);
  $<HTMLInputElement>('set-ai').checked=v.settings.aiPlays;$<HTMLInputElement>('set-hide').checked=v.settings.hideAiWord;
  $<HTMLInputElement>('set-hide').disabled=!v.settings.aiPlays;
  const enough=v.players.filter(p=>p.connected).length>1;
  $<HTMLButtonElement>('start').disabled=!enough;
  $('lobby-wait').textContent=!host?'The host starts the game.':enough?'':'You need a friend, or ChatGPT.';
  $('manual').hidden=embedded;
  renderLink();
 }
 function renderLink(){
  if(!host)return;
  const step=(id:string,done:boolean,text:string)=>{const li=$(id);li.classList.toggle('done',done);li.querySelector('span')!.textContent=text;};
  step('step-video',video,video?'The live canvas reaches ChatGPT’s page.':embedded?'Click Attach in the MCP Channels panel at the bottom right.':'Not connected.');
  const testing=check&&!check.passed;
  step('step-tools',Boolean(check?.passed)||aiCalled,check?.passed?`ChatGPT read ${check.code} in the video, and its tool call arrived.`
   :testing?'A number is in the video now. ChatGPT has to read it and call link_check.':aiCalled?'A tool call from ChatGPT arrived.':'Start Voice, then run the link test.');
  $('ask-video').hidden=video||!embedded;
  $<HTMLButtonElement>('link-check').disabled=!video;
 }
 function renderResults(v:View){
  const ranks=[...v.players].sort((a,b)=>b.score-a.score),[first,second]=ranks;
  $('winner').textContent=second&&first.score===second.score?'It is a draw!':first.id===me?'You win!':`${first.name} wins!`;
  $('podium').replaceChildren(...ranks.map((p,i)=>{const li=el('li',p.kind);li.append(el('span','place',String(i+1)),el('span','name',nameOf(p)),el('b','',String(p.score)));return li;}));
  $('gallery').replaceChildren(...gallery.map(d=>{
   const card=el('figure',d.by),picture=el('div','picture'),caption=el('figcaption');
   picture.setAttribute('role','img');picture.setAttribute('aria-label',`${d.word}, drawn by ${d.name}`);
   const image=pictures.get(d);if(image)picture.append(image);
   caption.append(el('b','',d.word),el('span','','by '+(d.name===player(me)?.name?'You':d.name)));
   card.append(picture,caption);return card;
  }));
  void hang();
  $('again').hidden=!host;$('results-wait').textContent=host?'':'The host can start another game.';
 }

 /** The board is hidden after the game, so it can draw the pictures of the gallery, one after the other. */
 async function hang(){
  if(hanging)return;
  hanging=true;
  try{
   for(let next;view?.phase==='finished'&&(next=gallery.find(d=>!pictures.has(d)));){
    const image=await board.picture(next.shapes).catch(()=>null);
    if(!image)return void setTimeout(()=>{if(view?.phase==='finished')void hang();},300);
    pictures.set(next,image);
    const at=gallery.indexOf(next);
    $('gallery').children[at]?.querySelector('.picture')?.replaceChildren(image);
   }
  }finally{hanging=false;}
 }

 function renderHud(){
  $('hud-led').className='led'+(video?' live':'');
  $('hud-video').textContent=!video?'→ Video (WebRTC): off':host&&line.connected?`→ Video (WebRTC): ${streamFps} fps canvas`:'→ Video (WebRTC): live canvas';
 }
 function logCommand(n:number,name:string,detail:string){
  const log=$('hud-log'),item=el('li');
  item.dataset.n=String(n);
  const call=name==='submit_guess'||name==='check_spoken_guess'?`${name}(${detail})`:detail?`${name} · ${detail}`:name;
  item.append(el('span','cmd',`← WS Cmd #${n}: ${call}`),el('span','ack',''));
  log.prepend(item);
  while(log.children.length>8)log.lastChild!.remove();
 }

 function addFeed(item:FeedItem,fresh=false){
  const feed=$('feed'),row=el('li',`${item.kind} ${item.by??''}`);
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
 /** Guesses also pop up over the canvas, so that a clip shows them. */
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
 // Pens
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
 board.onPen=tip=>{placePen('ai',tip.x,tip.y,'ChatGPT');pen.classList.toggle('down',tip.down);effects.pen(tip,performance.now());};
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
 board.onEdit=(diff,end)=>{room.send({t:'edit',diff,...(end?{end}:{})});$('swap').hidden=!board.empty;};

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
  if(text)room.send({t:'guess',text});
  input.value='';
 };
 $('got-it').onclick=()=>room.send({t:'got-it'});
 $('start').onclick=$('again').onclick=()=>room.send({t:'start'});
 $('skip').onclick=()=>room.send({t:'skip'});$('end').onclick=()=>room.send({t:'end'});
 $('ask-video').onclick=()=>page.askForVoice?.();$('link-check').onclick=()=>room.send({t:'link-check'});
 $<HTMLInputElement>('my-name').onchange=event=>{const name=(event.target as HTMLInputElement).value.trim();if(name){store.set('name',name);room.send({t:'name',name});}};
 const set=(settings:Partial<Settings>)=>room.send({t:'settings',settings});
 $<HTMLSelectElement>('set-rounds').onchange=e=>set({rounds:Number((e.target as HTMLSelectElement).value)});
 $<HTMLSelectElement>('set-seconds').onchange=e=>set({seconds:Number((e.target as HTMLSelectElement).value)});
 $<HTMLInputElement>('set-ai').onchange=e=>set({aiPlays:(e.target as HTMLInputElement).checked});
 $<HTMLInputElement>('set-hide').onchange=e=>set({hideAiWord:(e.target as HTMLInputElement).checked});
 for(const button of document.querySelectorAll<HTMLElement>('[data-copy]'))button.onclick=async()=>{
  const input=$<HTMLInputElement>(button.dataset.copy!);
  input.select();
  // Some embedded pages may not use the clipboard. The text is selected then.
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
 // tldraw removes its editor on a public address without a licence key. Say why the canvas is empty.
 setInterval(()=>{if(board.locked&&!problem){problem='tldraw has closed the canvas: this address needs a tldraw licence key.';notice(problem,0);}},1000);
 function frame(now:number){
  board.frame(now);effects.frame(now);
  if(!pen.hidden&&now-penAt>(pen.classList.contains('ai')?900:2500))pen.hidden=true;
  const timer=$('timer');
  timer.hidden=!(view?.phase==='drawing'&&view.endsAt);
  if(!timer.hidden){
   const left=Math.max(0,view!.endsAt!-Date.now()-clock),seconds=Math.ceil(left/1000);
   $('timer-ring').style.strokeDashoffset=String(100-100*left/(view!.endsAt!-view!.startedAt!));
   if($('timer-text').textContent!==String(seconds)){
    $('timer-text').textContent=String(seconds);timer.classList.toggle('urgent',seconds<=10);
    if(seconds<=10&&seconds>0&&seconds!==lastTick){lastTick=seconds;sound.play('tick');}
   }
  }
  requestAnimationFrame(frame);
 }
 requestAnimationFrame(frame);
 return {board};
}
