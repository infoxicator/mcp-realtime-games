import {createMcpHandler,isLegacyRequest,WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/server';
import {createDoodleMcp,type Gateway,type NewRoom} from './mcp';
import {hashed,networkName,turnServers,type TurnBindings} from './turn';
import type {DoodleRoom,Pointer} from './room';
export {DoodleRoom,Pointer} from './room';

export interface Env extends TurnBindings{
 ASSETS:Fetcher;
 ROOMS:DurableObjectNamespace<DoodleRoom>;
 POINTERS:DurableObjectNamespace<Pointer>;
 ROOM_CREATION:RateLimit;
 ROOM_LOOKUP:RateLimit;
 /** The public address, for a local server behind a tunnel. */
 PUBLIC_ORIGIN?:string;
}
const MCP_BODY_LIMIT=256*1024;
/** Without letters that sound or look alike, because people read the code out. */
const CODE_LETTERS='ABCDEFGHJKLMNPRSTUWXYZ';
/** The game inside ChatGPT runs on another origin. No answer here depends on cookies. */
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}});
const room=(env:Env,code:string)=>env.ROOMS.get(env.ROOMS.idFromName(code));
const pointer=(env:Env,name:string)=>env.POINTERS.get(env.POINTERS.idFromName(name));

async function createRoom(env:Env,origin:string,headers:Headers,aiPlays:boolean,session?:string):Promise<NewRoom>{
 if(!(await env.ROOM_CREATION.limit({key:headers.get('CF-Connecting-IP')??'local'})).success)throw new Error('Too many new rooms. Try again in a minute.');
 for(let tries=0;tries<8;tries++){
  const code=Array.from(crypto.getRandomValues(new Uint8Array(4)),byte=>CODE_LETTERS[byte%CODE_LETTERS.length]).join('');
  const created=await room(env,code).create({code,origin,aiPlays});
  if(!created)continue;
  if(session)await pointer(env,await hashed('session:'+session)).set(created.seat);
  return {code,...created,joinUrl:`${origin}/room/${code}`};
 }
 throw new Error('Could not open a room. Try again.');
}

export default {
 async fetch(request,env){
  const url=new URL(request.url),path=url.pathname,origin=env.PUBLIC_ORIGIN??url.origin;
  if(path==='/health')return json({ok:true,game:'Doodle Duplex'});
  if(path==='/api/rooms'&&request.method==='POST'){
   // A browser says where the page came from. Behind a tunnel, that is not this server's own address.
   const from=request.headers.get('Origin');
   if(from&&from!==origin&&from!==url.origin)return json({error:'Same origin only'},403);
   try{return json(await createRoom(env,origin,request.headers,false));}
   catch(error){return json({error:(error as Error).message},429);}
  }
  const match=path.match(/^\/api\/rooms\/([A-Za-z]{4})(\/ws)?$/);
  if(match){
   if(!(await env.ROOM_LOOKUP.limit({key:request.headers.get('CF-Connecting-IP')??'local'})).success)return json({error:'Too many tries. Wait a minute.'},429);
   const code=match[1].toUpperCase();
   if(!match[2]){
    const info=await room(env,code).info();
    return info?json(info):json({error:'No room has this code.'},404);
   }
   // The extension that asks for the canvas runs in the same browser as the host, so it finds the room by network.
   if(url.searchParams.has('host'))await pointer(env,await networkName(request.headers)).set(code);
   return room(env,code).fetch(request);
  }
  if(path==='/mcp')return mcp(request,env,origin);
  if(path.startsWith('/api/'))return json({error:'Not found'},404);
  return env.ASSETS.fetch(request);
 },
} satisfies ExportedHandler<Env>;

async function mcp(request:Request,env:Env,origin:string):Promise<Response>{
 const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, MCP-Protocol-Version, MCP-Session-Id, Mcp-Method, Mcp-Name','Access-Control-Allow-Methods':'POST, OPTIONS'};
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(request.method!=='POST')return new Response('Use POST',{status:405,headers:cors});
 const raw=await request.text();
 if(raw.length>MCP_BODY_LIMIT)return Response.json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'The request is too large.'}},{status:413,headers:cors});
 let rpc:unknown=null;
 try{rpc=JSON.parse(raw);}catch{/* The transport answers with a parse error. */}
 const hostedRoom=async()=>pointer(env,await networkName(request.headers)).get();
 const gateway:Gateway={
  origin,
  html:async()=>{
   const page=await env.ASSETS.fetch(new Request(new URL('/',request.url)));
   if(!page.ok)throw new Error('Build the game first.');
   return page.text();
  },
  createRoom:session=>createRoom(env,origin,request.headers,true,session),
  ai:async(seat,session,call)=>{
   const known=seat??(session?await pointer(env,await hashed('session:'+session)).get():null);
   const [,code,key]=known?.trim().toUpperCase().match(/^([A-Z]{4})[\s-]*([A-Z0-9]{6})$/)??[];
   if(!code)return {ok:false,text:'Pass the seat code of your room as "seat". It is in the result of open_doodle_room, and the host sees it in the game.'};
   return room(env,code).ai(key,call);
  },
  callCanvas:async(offer,seat)=>{
   const code=seat?.code??await hostedRoom();
   if(!code)return {error:'Open the game first. Its canvas is the video.'};
   const result=await room(env,code).callCanvas(seat?.key??null,offer);
   return 'error' in result?result:{answer:result.answer,connectionId:`rt_${code}_${result.id}`};
  },
  closeCanvas:async connectionId=>{
   const [,code,id]=connectionId.match(/^rt_([A-Z]{4})_([0-9a-f-]{36})$/)??[];
   return Boolean(code)&&room(env,code).closeCanvas(id);
  },
  state:async()=>{const code=await hostedRoom();return code?room(env,code).state():null;},
  // Relays cost money, so only for somebody who hosts a game.
  iceServers:async()=>env.CF_TURN_KEY_ID&&await hostedRoom()?turnServers(env):undefined,
 };
 const forward=new Request(request.url,{method:'POST',headers:request.headers,body:raw});
 let response:Response;
 if(await isLegacyRequest(forward,rpc)){
  const server=createDoodleMcp(gateway),transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
  try{await server.connect(transport);response=await transport.handleRequest(forward);}
  finally{await server.close();}
 }else response=await createMcpHandler(()=>createDoodleMcp(gateway),{legacy:'reject'}).fetch(forward);
 const headers=new Headers(response.headers);
 for(const [key,value] of Object.entries(cors))headers.set(key,value);
 headers.set('Cache-Control','no-store');
 return new Response(response.body,{status:response.status,headers});
}
