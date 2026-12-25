import type {ClientMessage,ServerMessage} from '../shared/protocol';

export interface RoomAccess{origin:string;code:string;hostKey?:string;name:string}
/** Private windows and some embedded pages refuse storage. The game works without it. */
export const store={
 get(key:string){try{return localStorage.getItem('doodle:'+key)??undefined;}catch{return undefined;}},
 set(key:string,value:string){try{localStorage.setItem('doodle:'+key,value);}catch{/* Only a convenience */}},
};

/** The socket to one room. It comes back by itself after a break. */
export function connectRoom(access:RoomAccess,on:{message:(message:ServerMessage)=>void;status:(status:'open'|'waiting'|'ended',why?:string)=>void}){
 let ws:WebSocket|undefined,tries=0,closed=false,timer:ReturnType<typeof setTimeout>|undefined,token=store.get('token:'+access.code);
 function open(){
  clearTimeout(timer);
  const url=`${access.origin.replace(/^http/,'ws')}/api/rooms/${access.code}/ws${access.hostKey?'?host':''}`;
  const socket=ws=new WebSocket(url);
  let welcomed=false;
  socket.onopen=()=>socket.send(JSON.stringify({t:'hello',name:access.name,...(token?{token}:{}),...(access.hostKey?{hostKey:access.hostKey}:{})} satisfies ClientMessage));
  socket.onmessage=({data})=>{
   if(socket!==ws)return;
   const message=JSON.parse(data) as ServerMessage;
   if(message.t==='welcome'){welcomed=true;tries=0;token=message.token;store.set('token:'+access.code,token);on.status('open');}
   on.message(message);
  };
  socket.onclose=({code,reason})=>{
   if(closed||socket!==ws)return;
   if([4403,4404,4409,4429].includes(code)){on.status('ended',reason);return;}
   // The first attempt says nothing about why it failed, so ask.
   if(!welcomed&&tries>=2){
    void fetch(`${access.origin}/api/rooms/${access.code}`).then(response=>{
     if(response.status===404){closed=true;clearTimeout(timer);on.status('ended','This room does not exist, or it has closed.');}
    },()=>{});
   }
   on.status('waiting');
   timer=setTimeout(open,Math.min(8000,300*2**tries++));
  };
 }
 open();
 return {
  send(message:ClientMessage){if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify(message));},
  retry(){tries=0;open();},
  close(){closed=true;clearTimeout(timer);ws?.close();},
 };
}
export type RoomConnection=ReturnType<typeof connectRoom>;
