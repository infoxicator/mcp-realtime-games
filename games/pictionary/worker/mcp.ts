import {McpServer,ProtocolError,ProtocolErrorCode,type ServerExtension} from '@modelcontextprotocol/server';
import {registerAppResource,registerAppTool,RESOURCE_MIME_TYPE} from '@modelcontextprotocol/ext-apps/server';
import {REALTIME_EXTENSION_ID,REALTIME_METHODS,RealtimeCloseParamsSchema,RealtimeCloseResultSchema,RealtimeListParamsSchema,RealtimeListResultSchema,
 RealtimeOpenParamsSchema,RealtimeOpenResultSchema,withRealtimeReference,type IceServer,type RealtimeSource} from '@mcp-realtime/ext-realtime/protocol';
import {z} from 'zod';
import {SHAPES} from './drawing';
import {HOW_TO_PLAY} from './prompts';
import type {AiCall,AiReply,DrawItem} from './room';

/** Raise this when the widget changes, because ChatGPT keeps a copy of each version. */
const WIDGET_VERSION=2;
export const WIDGET_URI=`ui://doodle-duplex/room-v${WIDGET_VERSION}.html`;
/** Phase, turn, time and scores. Like get_game_state, it says nothing about the drawing or its word. */
const STATE_URI='doodle://game/state';
export const CANVAS_SOURCE:RealtimeSource={
 id:'doodle-canvas',title:'Doodle Duplex canvas',
 description:'The drawing canvas, live. It shows only what is drawn.',
 profiles:['webrtc'],media:[{kind:'video',direction:'server-to-host'}],data:['app'],
 // Not as observations too: the extension for ChatGPT writes those into the video, next to a smaller canvas.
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

/** `realtime/*`. The game's page is the other end, so no media passes through this server. */
function canvasExtension(gateway:Gateway):ServerExtension{
 return {id:REALTIME_EXTENSION_ID,setup(context){
  context.setRequestHandler(REALTIME_METHODS.LIST,{params:RealtimeListParamsSchema,result:RealtimeListResultSchema},async()=>{
   const iceServers=await gateway.iceServers();
   return {sources:[{...CANVAS_SOURCE,...(iceServers?{iceServers}:{})}]};
  });
  context.setRequestHandler(REALTIME_METHODS.OPEN,{params:RealtimeOpenParamsSchema,result:RealtimeOpenResultSchema},async request=>{
   if(request.sourceId!==CANVAS_SOURCE.id||request.profile!=='webrtc')throw new ProtocolError(ProtocolErrorCode.InvalidParams,'Unknown source, or no access to it.');
   const result=await gateway.callCanvas(request.offer,parseCanvasSeat(request.params));
   if('error' in result)throw new ProtocolError(ProtocolErrorCode.InvalidParams,result.error);
   return {connectionId:result.connectionId,profile:'webrtc' as const,answer:result.answer};
  });
  context.setRequestHandler(REALTIME_METHODS.CLOSE,{params:RealtimeCloseParamsSchema,result:RealtimeCloseResultSchema},async({connectionId})=>{
   if(!await gateway.closeCanvas(connectionId))throw new ProtocolError(ProtocolErrorCode.InvalidParams,'Unknown connection, or no access to it.');
   return {};
  });
 }};
}

const seat=z.string().max(20).optional().describe('Your seat code from open_doodle_room, such as KMPT-7Q3X9B.');
const across=z.number().min(-380).max(1380).describe('0 is left, 1000 is right');
const down=z.number().min(0).max(1000).describe('0 is top, 1000 is bottom');
const color=z.string().max(20).describe('A basic colour name such as red, or hex such as #e5383b');
const point=z.object({x:across,y:down});
const width=z.number().min(2).max(80);
const shape=z.object({
 kind:z.enum(SHAPES),
 x:across.optional().describe('Centre of a circle, ellipse or arc. Left edge of a rect.'),y:down.optional().describe('Centre of a circle, ellipse or arc. Top edge of a rect.'),
 r:z.number().min(1).max(1000).optional().describe('Radius of a circle or arc'),
 rx:z.number().min(1).max(1000).optional(),ry:z.number().min(1).max(1000).optional(),
 w:z.number().min(1).max(1800).optional(),h:z.number().min(1).max(1000).optional(),
 x1:across.optional().describe('Corners of a line (2) or triangle (3)'),y1:down.optional(),x2:across.optional(),y2:down.optional(),x3:across.optional(),y3:down.optional(),
 start:z.number().min(-720).max(720).optional().describe('Arc start in degrees: 0 is right, 90 is down, 180 is left, 270 is up'),
 end:z.number().min(-720).max(720).optional().describe('Arc end in degrees. A smile goes from 20 to 160.'),
 rotation:z.number().min(-360).max(360).optional().describe('Degrees clockwise, for a rect or ellipse'),
});
const strokeFields={points:z.array(point).min(2).max(200).describe('The pen goes through these. Gentle turns become a smooth curve, sharp ones stay corners.'),color:color.default('black'),width:width.default(10)};
const shapeFields={...shape.shape,color:color.default('black').describe('Outline colour'),strokeWidth:width.default(10),fill:color.optional().describe('Colour inside a closed shape. Leave it out for none.')};
const fillFields={x:across,y:down,color};

const write={readOnlyHint:false,destructiveHint:false,openWorldHint:false};
const shapeDetail=(input:z.infer<typeof shape>)=>input.kind;

export function createDoodleMcp(gateway:Gateway){
 const server=new McpServer({name:'Doodle Duplex',version:'0.1.0'},{
  extensions:[canvasExtension(gateway)],
  instructions:HOW_TO_PLAY+'\nUse open_doodle_room to open a game when the user wants to play.',
 });
 type Extra={mcpReq?:{_meta?:Record<string,unknown>}};
 // ChatGPT names the conversation in each call, so a call without a seat code still finds its room.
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
  description:'Open a new live drawing and guessing game (like Pictionary) that the user and their friends play with you. Call it once to start.',
  inputSchema:z.object({}),
  _meta:{ui:{resourceUri:WIDGET_URI},'openai/outputTemplate':WIDGET_URI,'openai/toolInvocation/invoking':'Sharpening pencils…','openai/toolInvocation/invoked':'The canvas is ready'},
  annotations:write,
 },async(_input,extra)=>{
  const room=await gateway.createRoom(session(extra)).catch((error:Error)=>error);
  if(room instanceof Error)return {isError:true,content:[{type:'text' as const,text:room.message}]};
  return withRealtimeReference({
   content:[{type:'text' as const,text:`The room is open. Your seat code is ${room.seat}: pass it as "seat" in every call. Friends join at ${room.joinUrl}. The user presses Start in the game.\n\n${HOW_TO_PLAY}`}],
   structuredContent:{room:room.code,seat:room.seat,join_url:room.joinUrl},
   // Only the widget gets this. The host key opens the canvas and the host's controls.
   _meta:{doodle:{origin:gateway.origin,code:room.code,hostKey:room.hostKey}},
  },{sourceId:CANVAS_SOURCE.id,params:{room:room.code,key:room.hostKey}});
 });

 server.registerTool('get_game_state',{title:'Check the game',description:'Whose turn it is, the time left and the scores. While a person draws, it says nothing about the drawing: only your live video shows that.',
  inputSchema:z.object({seat}),annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
 },({seat},extra)=>act(seat,extra,{tool:'state'}));

 server.registerTool('submit_guess',{title:'Guess the drawing',description:'Lock in your guess while a person draws. Call it every time you say a guess out loud. Guess from the live video only.',
  inputSchema:z.object({word:z.string().min(1).max(60).describe('One word or short name, such as bicycle'),seat}),annotations:write,
 },({word,seat},extra)=>act(seat,extra,{tool:'submit_guess',word}));

 server.registerTool('start_drawing',{title:'Take the pen',description:'Call this when it is your turn to draw. It gives you your secret word and starts the clock. Never say, write or hint at the word.',
  inputSchema:z.object({seat}),annotations:write,
 },({seat},extra)=>act(seat,extra,{tool:'start_drawing'}));

 const draw=(name:string,detail:string,items:DrawItem[],seatCode:string|undefined,extra:unknown)=>act(seatCode,extra,{tool:'draw',name,detail,items});
 server.registerTool('draw_stroke',{title:'Draw a stroke',description:'Draw one line or curve on the shared canvas. Everybody sees your pen move along it. The canvas is 1000 by 1000 with 0,0 at the top left.',
  inputSchema:z.object({...strokeFields,seat}),annotations:write,
 },({points,color,width,seat},extra)=>draw('draw_stroke',`${points.length} points`,[{type:'stroke',points,color,width}],seat,extra));

 server.registerTool('draw_shape',{title:'Draw a shape',description:'Draw a circle (x, y, r), ellipse (x, y, rx, ry), rect (x, y, w, h), line (x1, y1, x2, y2), triangle (three corners) or arc (x, y, r, start, end) on the 1000 by 1000 canvas.',
  inputSchema:z.object({...shapeFields,seat}),annotations:write,
 },({seat,color,strokeWidth,fill,...rest},extra)=>draw('draw_shape',shapeDetail(rest),[{type:'shape',shape:rest,color,width:strokeWidth,fill}],seat,extra));

 server.registerTool('draw_many',{title:'Draw several things',description:'The fastest way to draw: up to 30 strokes, shapes and fills in one call. The pen draws them one after the other. Later items cover earlier ones.',
  inputSchema:z.object({items:z.array(z.discriminatedUnion('type',[
   z.object({type:z.literal('stroke'),...strokeFields}),
   z.object({type:z.literal('shape'),...shapeFields}),
   z.object({type:z.literal('fill'),...fillFields}),
  ])).min(1).max(30),seat}),annotations:write,
 },({items,seat},extra)=>draw('draw_many','item',items.map((item):DrawItem=>{
  if(item.type!=='shape')return item;
  const {type,color,strokeWidth,fill,...rest}=item;
  return {type,shape:rest,color,width:strokeWidth,fill};
 }),seat,extra));

 server.registerTool('fill_region',{title:'Fill an area',description:'Paint the inside of the closed shape around a point. It has to be one shape, or one stroke that ends where it starts: an area between several lines does not count.',
  inputSchema:z.object({...fillFields,seat}),annotations:write,
 },({x,y,color,seat},extra)=>draw('fill_region',color,[{type:'fill',x,y,color}],seat,extra));

 server.registerTool('undo',{title:'Undo',description:'Remove the last mark or fill that you made.',inputSchema:z.object({seat}),annotations:write},({seat},extra)=>act(seat,extra,{tool:'undo'}));
 server.registerTool('clear_canvas',{title:'Clear the canvas',description:'Remove everything that you drew in this round, to start again.',inputSchema:z.object({seat}),annotations:write},({seat},extra)=>act(seat,extra,{tool:'clear_canvas'}));

 server.registerTool('check_spoken_guess',{title:'Check a spoken guess',description:'While you draw: check a guess that somebody said to you out loud. If it is right, they get the points.',
  inputSchema:z.object({guess:z.string().min(1).max(60).describe('What they said, exactly, also when it is wrong'),player:z.string().max(40).optional().describe('Who said it. Leave it out for the user who talks to you.'),seat}),annotations:write,
 },({guess,player,seat},extra)=>act(seat,extra,{tool:'check_spoken_guess',guess,player}));

 server.registerTool('link_check',{title:'Answer the link test',description:'When the game asks for a link test: read the big number in your live video, and pass it here.',
  inputSchema:z.object({code:z.string().min(1).max(12),seat}),annotations:write,
 },({code,seat},extra)=>act(seat,extra,{tool:'link_check',code}));

 server.registerResource('Game state',STATE_URI,{description:'Whose turn it is, the time left and the scores of the game that somebody hosts on this network.',mimeType:'application/json'},async()=>{
  const state=await gateway.state();
  return {contents:[{uri:STATE_URI,mimeType:'application/json',text:JSON.stringify(state?{summary:state.text,...state.data}:{summary:'No game is open.'})}]};
 });

 registerAppResource(server,'Doodle Duplex room',WIDGET_URI,{mimeType:RESOURCE_MIME_TYPE},async()=>{
  const connectDomains=[gateway.origin,gateway.origin.replace(/^http/,'ws')];
  return {contents:[{uri:WIDGET_URI,mimeType:RESOURCE_MIME_TYPE,text:(await gateway.html()).replace(/<html\b/i,'<html data-mcp-app'),_meta:{
   ui:{domain:gateway.origin,prefersBorder:false,csp:{connectDomains,resourceDomains:[]}},
   'openai/widgetDescription':'A live drawing and guessing game. The user can see the canvas, the scores and the guesses.',
   'openai/ui':{availableDisplayModes:['inline','fullscreen']},
   'openai/widgetCSP':{connect_domains:connectDomains,resource_domains:[]},
  }}]};
 });
 return server;
}
