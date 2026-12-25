import {McpServer,ProtocolError,ProtocolErrorCode,type ServerExtension} from '@modelcontextprotocol/server';
import {registerAppResource,registerAppTool,RESOURCE_MIME_TYPE} from '@modelcontextprotocol/ext-apps/server';
import {REALTIME_EXTENSION_ID,REALTIME_METHODS,RealtimeCloseParamsSchema,RealtimeCloseResultSchema,RealtimeListParamsSchema,RealtimeListResultSchema,
 RealtimeOpenParamsSchema,RealtimeOpenResultSchema,withRealtimeReference,type IceServer,type RealtimeSource} from '@mcp-realtime/ext-realtime/protocol';
import {z} from 'zod';
import {MAX_TIMER_SECONDS,MIN_TIMER_SECONDS} from '../src/shared/protocol';
import {CLAY_GUIDE,CLAY_LIMIT,CLAY_SHAPES,FACE_EXPRESSIONS,HAND_BOUNDS,HAND_POSES,MAX_ACT_FRAMES,MAX_FRAME_MS,MIN_ACT_FRAMES,MIN_FRAME_MS,POSE_GUIDE} from '../src/shared/stage';
import {SHAPES} from './drawing';
import {HOW_TO_PLAY} from './prompts';
import type {AiCall,AiReply,DrawItem} from './room';

const WIDGET_VERSION=4;
export const WIDGET_URI=`ui://doodle-duplex/room-v${WIDGET_VERSION}.html`;
/** Phase, mode, turn, timer, public clue (when open) and scores. Zero secrets, zero stroke vectors, zero scene metadata. */
const STATE_URI='doodle://game/state';
export const STAGE_SOURCE_ID='doodle-stage';
export const STAGE_SOURCE:RealtimeSource={
 id:STAGE_SOURCE_ID,
 title:'Doodle Duplex stage',
 description:'The shared live game stage (Draw, Cameo, Sculpt, Detective, Wordplay). Stage pixels only — no controls, prompts, or answers.',
 profiles:['webrtc'],
 media:[{kind:'video',direction:'server-to-host'}],
 data:['app'],
 stateResource:STATE_URI,
};

export interface NewRoom{code:string;hostKey:string;seat:string;joinUrl:string}
export interface Gateway{
 origin:string;
 html:()=>Promise<string>;
 createRoom:(session?:string)=>Promise<NewRoom>;
 ai:(seat:string|undefined,session:string|undefined,call:AiCall)=>Promise<AiReply>;
 callCanvas:(offer:string,room?:{code:string;key:string})=>Promise<{answer:string;connectionId:string}|{error:string}>;
 closeCanvas:(connectionId:string)=>Promise<boolean>;
 state:()=>Promise<{text:string;data:Record<string,unknown>}|null>;
 iceServers:()=>Promise<IceServer[]|undefined>;
}

export function parseCanvasSeat(params:Record<string,unknown>|undefined){
 if(params?.room===undefined)return undefined;
 const {room,key}=params;
 if(typeof room!=='string'||!/^[A-Z]{4}$/.test(room)||typeof key!=='string'||!/^[A-Z0-9]{8,64}$/.test(key))
  throw new ProtocolError(ProtocolErrorCode.InvalidParams,'Invalid room.');
 return {code:room,key};
}

/** `io.modelcontextprotocol/realtime` extension handlers (`realtime/list`, `realtime/open`, `realtime/close`). */
function stageExtension(gateway:Gateway):ServerExtension{
 return {id:REALTIME_EXTENSION_ID,setup(context){
  context.setRequestHandler(REALTIME_METHODS.LIST,{params:RealtimeListParamsSchema,result:RealtimeListResultSchema},async()=>{
   const iceServers=await gateway.iceServers();
   return {sources:[{...STAGE_SOURCE,...(iceServers?{iceServers}:{})}]};
  });
  context.setRequestHandler(REALTIME_METHODS.OPEN,{params:RealtimeOpenParamsSchema,result:RealtimeOpenResultSchema},async request=>{
   if(request.sourceId!==STAGE_SOURCE.id||request.profile!=='webrtc')
    throw new ProtocolError(ProtocolErrorCode.InvalidParams,'Unknown source, or no access to it.');
   const result=await gateway.callCanvas(request.offer,parseCanvasSeat(request.params));
   if('error' in result)throw new ProtocolError(ProtocolErrorCode.InvalidParams,result.error);
   return {connectionId:result.connectionId,profile:'webrtc' as const,answer:result.answer};
  });
  context.setRequestHandler(REALTIME_METHODS.CLOSE,{params:RealtimeCloseParamsSchema,result:RealtimeCloseResultSchema},async({connectionId})=>{
   if(!await gateway.closeCanvas(connectionId))
    throw new ProtocolError(ProtocolErrorCode.InvalidParams,'Unknown connection, or no access to it.');
   return {};
  });
 }};
}

const seat=z.string().max(20).optional().describe('Your seat code from open_doodle_room, such as KMPT-7Q3X9B.');
const turn=z.number().int().min(1).optional().describe('Active turn number from get_game_state.');
const callId=z.string().max(128).optional().describe('Optional idempotency key for safe retries.');
const across=z.number().min(-380).max(1380).describe('0 is left, 1000 is right');
const down=z.number().min(0).max(1000).describe('0 is top, 1000 is bottom');
const color=z.string().max(20).describe('A shared palette color name (red, blue, black, etc.) or hex code');
const point=z.object({x:across,y:down});
const width=z.number().min(2).max(80);
const shape=z.object({
 kind:z.enum(SHAPES),
 x:across.optional(),y:down.optional(),
 r:z.number().min(1).max(1000).optional(),
 rx:z.number().min(1).max(1000).optional(),ry:z.number().min(1).max(1000).optional(),
 w:z.number().min(1).max(1800).optional(),h:z.number().min(1).max(1000).optional(),
 x1:across.optional(),y1:down.optional(),x2:across.optional(),y2:down.optional(),x3:across.optional(),y3:down.optional(),
 start:z.number().min(-720).max(720).optional(),end:z.number().min(-720).max(720).optional(),
 rotation:z.number().min(-360).max(360).optional(),
});
const strokeFields={points:z.array(point).min(2).max(200),color:color.default('black'),width:width.default(10)};
const shapeFields={...shape.shape,color:color.default('black'),strokeWidth:width.default(10),fill:color.optional()};
const fillFields={x:across,y:down,color};

const handPlace=z.object({x:z.number().min(HAND_BOUNDS.x[0]).max(HAND_BOUNDS.x[1]),y:z.number().min(HAND_BOUNDS.y[0]).max(HAND_BOUNDS.y[1])});
const poseSchema=z.object({
 leftHandAt:handPlace.optional(),
 rightHandAt:handPlace.optional(),
 lift:z.number().min(0).max(40).optional(),
 x:z.number().min(20).max(80).optional(),
 crouch:z.number().min(0).max(75).optional(),
 lean:z.number().min(-35).max(35).optional(),
 twist:z.number().min(-45).max(45).optional(),
 look:z.number().min(-50).max(50).optional(),
 headTilt:z.number().min(-30).max(30).optional(),
 expression:z.enum(FACE_EXPRESSIONS).optional(),
 leftArm:z.number().min(-170).max(170).optional(),
 rightArm:z.number().min(-170).max(170).optional(),
 leftElbow:z.number().min(-165).max(165).optional(),
 rightElbow:z.number().min(-165).max(165).optional(),
 leftWrist:z.number().min(-90).max(90).optional(),
 rightWrist:z.number().min(-90).max(90).optional(),
 leftHand:z.enum(HAND_POSES).optional(),
 rightHand:z.enum(HAND_POSES).optional(),
 leftLeg:z.number().min(-50).max(60).optional(),
 rightLeg:z.number().min(-50).max(60).optional(),
});
const clayPieceSchema=z.object({
 shape:z.enum([...CLAY_SHAPES,'brick']),
 color:z.number().int().min(0).max(5),
 x:z.number().min(6).max(94),
 y:z.number().min(6).max(94),
 z:z.number().min(-35).max(35).default(0),
 size:z.number().min(3).max(30),
 stretch:z.number().min(50).max(200).default(100),
 angle:z.number().min(-180).max(180).default(0),
});

const write={readOnlyHint:false,destructiveHint:false,openWorldHint:false};
const shapeDetail=(input:z.infer<typeof shape>)=>input.kind;

export function createDoodleMcp(gateway:Gateway){
 const server=new McpServer({name:'Doodle Duplex',version:'0.2.0'},{
  extensions:[stageExtension(gateway)],
  instructions:HOW_TO_PLAY+'\nCall open_doodle_room to open a five-mode party room.',
 });
 type Extra={mcpReq?:{_meta?:Record<string,unknown>}};
 const session=(extra:unknown)=>{
  const id=(extra as Extra)?.mcpReq?._meta?.['openai/session'];
  return typeof id==='string'&&id.length<=200?id:undefined;
 };
 const act=async(seatCode:string|undefined,extra:unknown,call:AiCall)=>{
  const {ok,text,data}=await gateway.ai(seatCode,session(extra),call);
  return {content:[{type:'text' as const,text}],...(data?{structuredContent:data}:{}),...(ok?{}:{isError:true})};
 };

 registerAppTool(server,'open_doodle_room',{
  title:'Open Doodle Duplex',
  description:'Open a new five-mode Doodle Duplex party room (Draw, Cameo, Sculpt, Detective, Wordplay) that humans and GPT Live 1.2 play together.',
  inputSchema:z.object({}),
  _meta:{
   ui:{resourceUri:WIDGET_URI},
   'openai/outputTemplate':WIDGET_URI,
   'openai/toolInvocation/invoking':'Setting up the Doodle Duplex stage…',
   'openai/toolInvocation/invoked':'The Doodle Duplex room is ready',
  },
  annotations:write,
 },async(_input,extra)=>{
  const room=await gateway.createRoom(session(extra)).catch((error:Error)=>error);
  if(room instanceof Error)return {isError:true,content:[{type:'text' as const,text:room.message}]};
  return withRealtimeReference({
   content:[{type:'text' as const,text:`The Doodle Duplex room is open. Your seat code is ${room.seat}: pass it as "seat" in every call. Friends join in any browser at ${room.joinUrl}.\n\n${HOW_TO_PLAY}`}],
   structuredContent:{room:room.code,seat:room.seat,join_url:room.joinUrl},
   // Widget-only metadata: hostKey opens the host seat and stage feed; never exposed in structuredContent or text.
   _meta:{doodle:{origin:gateway.origin,code:room.code,hostKey:room.hostKey}},
  },{sourceId:STAGE_SOURCE.id,params:{room:room.code,key:room.hostKey}});
 });

 server.registerTool('get_game_state',{
  title:'Check the game',
  description:'Phase, mode, turn number, timer, public clue (when open), and scores. Never reveals secret prompts, stroke coordinates, or Detective scene metadata.',
  inputSchema:z.object({seat}),
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
 },({seat},extra)=>act(seat,extra,{tool:'state'}));

 server.registerTool('get_my_prompt',{
  title:'Get my performance prompt',
  description:'Privately get your secret prompt when you are the performer in Draw, Cameo, or Sculpt. Starts the turn clock. Never say, spell, or write it.',
  inputSchema:z.object({turn,seat,callId}),
  annotations:write,
 },({turn,seat,callId},extra)=>act(seat,extra,{tool:'get_my_prompt',turn,callId}));

 server.registerTool('submit_guess',{
  title:'Submit a guess',
  description:'Submit one guess while a human performs in Draw, Cameo, or Sculpt. Guess strictly from the live stage video.',
  inputSchema:z.object({word:z.string().min(1).max(60),turn,seat,callId}),
  annotations:write,
 },({word,turn,seat,callId},extra)=>act(seat,extra,{tool:'submit_guess',word,turn,callId}));

 server.registerTool('lock_answer',{
  title:'Lock private answer',
  description:'Lock your one private answer in Detective (after the question opens) or Wordplay. Scored together at reveal with no speed bonus.',
  inputSchema:z.object({text:z.string().min(1).max(100),turn,seat,callId}),
  annotations:write,
 },({text,turn,seat,callId},extra)=>act(seat,extra,{tool:'lock_answer',text,turn,callId}));

 server.registerTool('perform_pose_sequence',{
  title:'Perform Cameo pose sequence',
  description:`Choreograph ${MIN_ACT_FRAMES}–${MAX_ACT_FRAMES} bounded full-body poses for your Cameo avatar (total <= 8500 ms). ${POSE_GUIDE} No words or captions.`,
  inputSchema:z.object({
   frames:z.array(z.object({ms:z.number().int().min(MIN_FRAME_MS).max(MAX_FRAME_MS),pose:poseSchema})).min(MIN_ACT_FRAMES).max(MAX_ACT_FRAMES),
   turn,seat,callId,
  }),
  annotations:write,
 },({frames,turn,seat,callId},extra)=>act(seat,extra,{tool:'perform_pose_sequence',frames,turn,callId}));

 server.registerTool('shape_clay',{
  title:'Shape clay on turntable',
  description:`Place, stretch, color, and turn up to ${CLAY_LIMIT} clay balls, blocks, and rolls on the shared Sculpt turntable. ${CLAY_GUIDE}`,
  inputSchema:z.object({pieces:z.array(clayPieceSchema).max(CLAY_LIMIT),turn,seat,callId}),
  annotations:write,
 },({pieces,turn,seat,callId},extra)=>act(seat,extra,{tool:'shape_clay',pieces,turn,callId}));

 const draw=(name:string,detail:string,items:DrawItem[],turnNo:number|undefined,seatCode:string|undefined,id:string|undefined,extra:unknown)=>
  act(seatCode,extra,{tool:'draw',name,detail,items,turn:turnNo,callId:id});

 server.registerTool('draw_stroke',{
  title:'Draw a stroke',
  description:'Draw one smooth polyline on the 0..1000 Draw canvas using the shared palette.',
  inputSchema:z.object({...strokeFields,turn,seat,callId}),
  annotations:write,
 },({points,color,width,turn,seat,callId},extra)=>draw('draw_stroke',`${points.length} points`,[{type:'stroke',points,color,width}],turn,seat,callId,extra));

 server.registerTool('draw_shape',{
  title:'Draw a shape',
  description:'Draw a circle, ellipse, rect, line, triangle, or arc on the 0..1000 Draw canvas.',
  inputSchema:z.object({...shapeFields,turn,seat,callId}),
  annotations:write,
 },({turn,seat,callId,color,strokeWidth,fill,...rest},extra)=>draw('draw_shape',shapeDetail(rest),[{type:'shape',shape:rest,color,width:strokeWidth,fill}],turn,seat,callId,extra));

 server.registerTool('draw_many',{
  title:'Draw several marks',
  description:'Draw up to 30 strokes, shapes, and fills in one call on your Draw turn. Same palette and ink limit as humans.',
  inputSchema:z.object({
   items:z.array(z.discriminatedUnion('type',[
    z.object({type:z.literal('stroke'),...strokeFields}),
    z.object({type:z.literal('shape'),...shapeFields}),
    z.object({type:z.literal('fill'),...fillFields}),
   ])).min(1).max(30),
   turn,seat,callId,
  }),
  annotations:write,
 },({items,turn,seat,callId},extra)=>draw('draw_many','item',items.map((item):DrawItem=>{
  if(item.type!=='shape')return item;
  const {type,color,strokeWidth,fill,...rest}=item;
  return {type,shape:rest,color,width:strokeWidth,fill};
 }),turn,seat,callId,extra));

 server.registerTool('fill_region',{
  title:'Fill a closed shape',
  description:'Paint the inside of a closed shape around (x, y) on your Draw turn.',
  inputSchema:z.object({...fillFields,turn,seat,callId}),
  annotations:write,
 },({x,y,color,turn,seat,callId},extra)=>draw('fill_region',color,[{type:'fill',x,y,color}],turn,seat,callId,extra));

 server.registerTool('undo',{
  title:'Undo last mark',
  description:'Remove your last drawn mark or fill on your Draw turn.',
  inputSchema:z.object({turn,seat,callId}),
  annotations:write,
 },({turn,seat,callId},extra)=>act(seat,extra,{tool:'undo',turn,callId}));

 server.registerTool('clear_canvas',{
  title:'Clear Draw canvas',
  description:'Clear your marks on your Draw turn.',
  inputSchema:z.object({turn,seat,callId}),
  annotations:write,
 },({turn,seat,callId},extra)=>act(seat,extra,{tool:'clear_canvas',turn,callId}));

 server.registerTool('set_timer',{
  title:'Set turn timer',
  description:`Change the live room turn timer (${MIN_TIMER_SECONDS}–${MAX_TIMER_SECONDS} seconds). Takes effect immediately even mid-turn.`,
  inputSchema:z.object({seconds:z.number().int().min(MIN_TIMER_SECONDS).max(MAX_TIMER_SECONDS),seat,callId}),
  annotations:write,
 },({seconds,seat,callId},extra)=>act(seat,extra,{tool:'set_timer',seconds,callId}));

 server.registerTool('link_check',{
  title:'Answer the link test',
  description:'Read the big number in your live stage video during a lobby link test and pass it here.',
  inputSchema:z.object({code:z.string().min(1).max(12),seat,callId}),
  annotations:write,
 },({code,seat,callId},extra)=>act(seat,extra,{tool:'link_check',code,callId}));

 server.registerResource('Game state',STATE_URI,{
  description:'Current phase, mode, turn, timer, public clue (when open), and scores. Contains no secret prompts or scene metadata.',
  mimeType:'application/json',
 },async()=>{
  const state=await gateway.state();
  return {contents:[{uri:STATE_URI,mimeType:'application/json',text:JSON.stringify(state?{summary:state.text,...state.data}:{summary:'No game is open.'})}]};
 });

 registerAppResource(server,'Doodle Duplex room',WIDGET_URI,{mimeType:RESOURCE_MIME_TYPE},async()=>{
  const connectDomains=[gateway.origin,gateway.origin.replace(/^http/,'ws')];
  return {
   contents:[{
    uri:WIDGET_URI,
    mimeType:RESOURCE_MIME_TYPE,
    text:(await gateway.html()).replace(/<html\b/i,'<html data-mcp-app'),
    _meta:{
     ui:{
      domain:gateway.origin,
      prefersBorder:false,
      csp:{connectDomains,resourceDomains:[]},
      permissions:{camera:{},microphone:{},clipboardWrite:{}},
     },
     'openai/widgetDescription':'Doodle Duplex five-mode live party game stage, scoreboard, and controls.',
     'openai/ui':{availableDisplayModes:['inline','fullscreen']},
     'openai/widgetCSP':{connect_domains:connectDomains,resource_domains:[]},
    },
   }],
  };
 });
 return server;
}
