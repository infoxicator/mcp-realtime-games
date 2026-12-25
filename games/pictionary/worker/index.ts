import {createMcpHandler,isLegacyRequest,WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/server';
import {createDoodleMcp,type Gateway,type NewRoom} from './mcp';
import {DELEGATION_MODEL,LIVE_MODEL,negotiateGptLiveOffer,resolveLiveApiKey,type LiveBindings} from './live-provider';
import {hashed,networkName,turnServers,type TurnBindings} from './turn';
import type {AiCall,DoodleRoom,DrawItem,Pointer} from './room';
export {DoodleRoom,Pointer} from './room';

export interface Env extends TurnBindings,LiveBindings{
 ASSETS:Fetcher;
 ROOMS:DurableObjectNamespace<DoodleRoom>;
 POINTERS:DurableObjectNamespace<Pointer>;
 ROOM_CREATION:RateLimit;
 ROOM_LOOKUP:RateLimit;
 /** The public address, for a local server behind a tunnel. */
 PUBLIC_ORIGIN?:string;
}
const MCP_BODY_LIMIT=256*1024;
const CODE_LETTERS='ABCDEFGHJKLMNPRSTUWXYZ';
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

function parseDelegatedTool(name:string,args:Record<string,unknown>,callId?:string):AiCall|null{
 const turn=typeof args.turn==='number'&&Number.isInteger(args.turn)?args.turn:undefined;
 switch(name){
  case 'get_game_state':return {tool:'state',callId};
  case 'get_my_prompt':return {tool:'get_my_prompt',turn,callId};
  case 'submit_guess':
   return typeof args.word==='string'&&args.word.trim()
    ?{tool:'submit_guess',word:args.word.trim(),turn,callId}:null;
  case 'lock_answer':
   return typeof args.text==='string'&&args.text.trim()
    ?{tool:'lock_answer',text:args.text.trim(),turn,callId}:null;
  case 'perform_pose_sequence':
   return {tool:'perform_pose_sequence',frames:args.frames,turn,callId};
  case 'shape_clay':
   return {tool:'shape_clay',pieces:args.pieces,turn,callId};
  case 'undo':return {tool:'undo',turn,callId};
  case 'clear_canvas':return {tool:'clear_canvas',turn,callId};
  case 'set_timer':
   return typeof args.seconds==='number'&&Number.isInteger(args.seconds)
    ?{tool:'set_timer',seconds:args.seconds,callId}:null;
  case 'draw_many':{
   if(!Array.isArray(args.items)||!args.items.length||args.items.length>30)return null;
   const items:DrawItem[]=[];
   for(const raw of args.items){
    if(!raw||typeof raw!=='object')return null;
    const item=raw as Record<string,unknown>;
    if(item.type==='stroke'&&Array.isArray(item.points)){
     items.push({type:'stroke',points:item.points as {x:number;y:number}[],color:typeof item.color==='string'?item.color:undefined,width:typeof item.width==='number'?item.width:undefined});
    }else if(item.type==='shape'&&typeof item.kind==='string'){
     const {type:_,color,strokeWidth,width,fill,...shape}=item;
     items.push({type:'shape',shape:shape as unknown as Extract<DrawItem,{type:'shape'}>['shape'],color:typeof color==='string'?color:undefined,width:typeof strokeWidth==='number'?strokeWidth:typeof width==='number'?width:undefined,fill:typeof fill==='string'?fill:undefined});
    }else if(item.type==='fill'&&typeof item.x==='number'&&typeof item.y==='number'&&typeof item.color==='string'){
     items.push({type:'fill',x:item.x,y:item.y,color:item.color});
    }else return null;
   }
   return {tool:'draw',name:'draw_many',detail:'item',items,turn,callId};
  }
  case 'draw_stroke':
   if(!Array.isArray(args.points))return null;
   return {tool:'draw',name:'draw_stroke',detail:`${args.points.length} points`,items:[{type:'stroke',points:args.points as {x:number;y:number}[],color:typeof args.color==='string'?args.color:undefined,width:typeof args.width==='number'?args.width:undefined}],turn,callId};
  case 'draw_shape':{
   if(typeof args.kind!=='string')return null;
   const {turn:_t,seat:_s,callId:_c,color,strokeWidth,width,fill,...shape}=args;
   return {tool:'draw',name:'draw_shape',detail:args.kind,items:[{type:'shape',shape:shape as unknown as Extract<DrawItem,{type:'shape'}>['shape'],color:typeof color==='string'?color:undefined,width:typeof strokeWidth==='number'?strokeWidth:typeof width==='number'?width:undefined,fill:typeof fill==='string'?fill:undefined}],turn,callId};
  }
  case 'fill_region':
   if(typeof args.x!=='number'||typeof args.y!=='number'||typeof args.color!=='string')return null;
   return {tool:'draw',name:'fill_region',detail:args.color,items:[{type:'fill',x:args.x,y:args.y,color:args.color}],turn,callId};
  default:return null;
 }
}

export default {
 async fetch(request,env){
  const url=new URL(request.url),path=url.pathname,origin=env.PUBLIC_ORIGIN??url.origin;
  if(path==='/health')return json({ok:true,game:'Doodle Duplex',modes:['draw','act','sculpt','detective','wordplay']});
  if(path==='/api/live/status'&&request.method==='GET'){
   return json({
    realAvailable:Boolean(resolveLiveApiKey(env)),
    model:LIVE_MODEL,
    delegationModel:DELEGATION_MODEL,
    mockAvailable:true,
   });
  }
  if(path==='/api/rooms'&&request.method==='POST'){
   const from=request.headers.get('Origin');
   if(from&&from!==origin&&from!==url.origin)return json({error:'Same origin only'},403);
   try{return json(await createRoom(env,origin,request.headers,false));}
   catch(error){return json({error:(error as Error).message},429);}
  }

  // Server-side GPT Live 1.2 WebRTC offer proxy (credentials stay strictly server-side).
  const liveOfferMatch=path.match(/^\/api\/rooms\/([A-Za-z]{4})\/live\/offer$/);
  if(liveOfferMatch&&request.method==='POST'){
   const code=liveOfferMatch[1].toUpperCase();
   const body=(await request.json().catch(()=>null)) as {hostKey?:unknown;sdp?:unknown}|null;
   if(!body||typeof body.hostKey!=='string'||typeof body.sdp!=='string')return json({error:'Missing hostKey or sdp.'},400);
   if(!await room(env,code).verifyHost(body.hostKey))return json({error:'Invalid room or host authorization.'},403);
   try{
    const negotiated=await negotiateGptLiveOffer(env,body.sdp);
    return json({provider:'gpt-live-1.2',...negotiated});
   }catch(error){
    return json({error:(error as Error).message},502);
   }
  }

  // Delegated tool execution endpoint for the host's GPT Live 1.2 call or zero-key stand-in.
  // Routes through the exact same DoodleRoom.ai validator as MCP tools.
  const liveToolMatch=path.match(/^\/api\/rooms\/([A-Za-z]{4})\/live\/tool$/);
  if(liveToolMatch&&request.method==='POST'){
   const code=liveToolMatch[1].toUpperCase();
   const body=(await request.json().catch(()=>null)) as {hostKey?:unknown;name?:unknown;arguments?:unknown;callId?:unknown;provider?:unknown}|null;
   if(!body||typeof body.hostKey!=='string'||typeof body.name!=='string')return json({error:'Missing hostKey or tool name.'},400);
   const aiKey=await room(env,code).aiKeyForHost(body.hostKey);
   if(!aiKey)return json({error:'Invalid room or host authorization.'},403);
   const rawArgs=typeof body.arguments==='string'
    ?(()=>{try{return JSON.parse(body.arguments);}catch{return null;}})()
    :(body.arguments??{});
   if(!rawArgs||typeof rawArgs!=='object'||Array.isArray(rawArgs))return json({ok:false,text:'Invalid tool arguments.'});
   const callId=typeof body.callId==='string'&&body.callId.length<=128?body.callId:undefined;
   const provider=body.provider==='mock-stand-in'?'mock-stand-in':body.provider==='gpt-live-1.2'?'gpt-live-1.2':undefined;
   const parsed=parseDelegatedTool(body.name,rawArgs as Record<string,unknown>,callId);
   if(!parsed)return json({ok:false,text:`Unsupported or invalid arguments for tool "${body.name}".`});
   return json(await room(env,code).ai(aiKey,parsed,provider));
  }

  const match=path.match(/^\/api\/rooms\/([A-Za-z]{4})(\/ws)?$/);
  if(match){
   if(!(await env.ROOM_LOOKUP.limit({key:request.headers.get('CF-Connecting-IP')??'local'})).success)return json({error:'Too many tries. Wait a minute.'},429);
   const code=match[1].toUpperCase();
   if(!match[2]){
    const info=await room(env,code).info();
    return info?json(info):json({error:'No room has this code.'},404);
   }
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
 try{rpc=JSON.parse(raw);}catch{/* transport replies with parse error */}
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
   if(!code)return {ok:false,text:'Pass the seat code of your room as "seat". It is in the result of open_doodle_room, and shown in the host lobby.'};
   return room(env,code).ai(key,call);
  },
  callCanvas:async(offer,seat)=>{
   const code=seat?.code??await hostedRoom();
   if(!code)return {error:'Open the game first. Its stage canvas is the video source.'};
   const result=await room(env,code).callCanvas(seat?.key??null,offer);
   return 'error' in result?result:{answer:result.answer,connectionId:`rt_${code}_${result.id}`};
  },
  closeCanvas:async connectionId=>{
   const [,code,id]=connectionId.match(/^rt_([A-Z]{4})_([0-9a-f-]{36})$/)??[];
   return Boolean(code)&&room(env,code).closeCanvas(id);
  },
  state:async()=>{const code=await hostedRoom();return code?room(env,code).state():null;},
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
