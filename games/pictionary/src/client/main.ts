import '@fontsource/lilita-one/latin-400.css';
import '@fontsource-variable/figtree/index.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import './styles.css';
import {store} from './room';
import {mountGame} from './game-view';

const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const embedded=document.documentElement.hasAttribute('data-mcp-app');

function home(problem?:string){
 $('home').hidden=false;$('game').hidden=true;
 const name=$<HTMLInputElement>('home-name'),code=$<HTMLInputElement>('home-code'),alert=$('home-problem');
 name.value=store.get('name')??'';
 const show=(text:string)=>{alert.textContent=text;alert.hidden=!text;};
 show(problem??'');
 const named=()=>{if(!name.reportValidity())return false;store.set('name',name.value.trim());return true;};
 $('home-form').onsubmit=async event=>{
  event.preventDefault();
  if(code.value.trim())return join();
  if(!named())return;
  const create=$<HTMLButtonElement>('home-create');create.disabled=true;
  try{
   const response=await fetch('/api/rooms',{method:'POST'}),room=await response.json() as {code:string;hostKey:string;error?:string};
   if(!response.ok)throw new Error(room.error);
   store.set('host:'+room.code,room.hostKey);
   enter(room.code,room.hostKey);
  }catch(error){show((error as Error).message||'Could not open a room. Try again.');}
  finally{create.disabled=false;}
 };
 async function join(){
  if(!named())return;
  const wanted=code.value.trim().toUpperCase();
  if(!/^[A-Z]{4}$/.test(wanted))return show('A room code has four letters.');
  const response=await fetch('/api/rooms/'+wanted).catch(()=>null);
  if(!response?.ok)return show(response?.status===404?'No room has this code. Check it with the host.':'Could not reach the room. Try again.');
  enter(wanted);
 }
 $('home-join').onclick=()=>void join();
}
function enter(code:string,hostKey=store.get('host:'+code)){
 history.replaceState(null,'','/room/'+code);
 $('home').hidden=true;
 mountGame({origin:location.origin,code,hostKey,name:store.get('name')??''});
}

if(embedded){
 const {openInHost}=await import('./mcp-app');
 $('game').hidden=false;
 await openInHost(mountGame);
}else{
 const code=location.pathname.match(/^\/room\/([A-Za-z]{4})\/?$/)?.[1].toUpperCase();
 if(!code)home();
 else if(store.get('name')||store.get('host:'+code))enter(code);
 else{home();$<HTMLInputElement>('home-code').value=code;$('home-create').hidden=true;$('home').classList.add('invited');$<HTMLInputElement>('home-name').focus();}
}
