import {CAMERA,PLATTER_R,PLATTER_Y,solid} from '../shared/clay';
import {CLAY_COLORS,CLAY_LIMIT,type ClayPiece} from '../shared/stage';

/** Real 3D clay with WebGL: soft light, shadows and dark seams where pieces meet, from the exact geometry in shared/clay. */
const COMMON=`#version 300 es
precision highp float;
precision highp int;
uniform vec4 uCam;   // cos and sin of the turn, cos and sin of the pitch
uniform vec4 uLens;  // unit * zoom, distance, base x, base y
vec3 turned(vec3 p){return vec3(p.x*uCam.x+p.z*uCam.y,p.y,p.z*uCam.x-p.x*uCam.y);}
vec4 place(vec3 p){
 vec3 q=turned(p);vec3 v=vec3(q.x,q.y*uCam.z-q.z*uCam.w,q.y*uCam.w+q.z*uCam.z);
 float w=(uLens.y-v.z)/uLens.y;
 vec2 px=vec2(uLens.z,uLens.w)*w+vec2(v.x,-v.y)*uLens.x;
 return vec4(px.x/640.-w,w-px.y/360.,-v.z/400.*w,w);
}`;
const VERTEX=COMMON+`
in vec3 aCube;
uniform vec3 uAt,uHalf;uniform vec2 uTurn;uniform float uRound;uniform int uKind; // 0 clay, 1 ball, 2 platter
out vec3 vPos,vNormal,vLocal;
void main(){
 vec3 p,n;
 if(uKind==1){vec3 d=normalize(aCube);p=d*uHalf;n=normalize(d/uHalf);}
 else if(uKind==2){
  // The cube's sides become the rim of a round slab.
  float m=max(abs(aCube.x),abs(aCube.z));vec2 d=length(aCube.xz)>0.?normalize(aCube.xz)*m:vec2(0.);
  p=vec3(d.x*uHalf.x,aCube.y*uHalf.y,d.y*uHalf.x);
  n=abs(aCube.y)>.999&&m<.999?vec3(0.,sign(aCube.y),0.):normalize(vec3(d.x,aCube.y>.999?1.:0.,d.y));
 }else{
  vec3 q=aCube*uHalf,inner=clamp(q,-(uHalf-uRound),uHalf-uRound);
  n=normalize(q-inner);p=inner+n*uRound;
 }
 vLocal=p;
 // Angles turn clockwise on screen, and y goes up here.
 mat2 r=mat2(uTurn.x,-uTurn.y,uTurn.y,uTurn.x);
 p.xy=r*p.xy;n.xy=r*n.xy;
 vPos=p+uAt;vNormal=n;gl_Position=place(vPos);
}`;
const FRAGMENT=COMMON+`
in vec3 vPos,vNormal,vLocal;out vec4 outColor;
uniform vec3 uColor;uniform int uKind,uCount,uMe;uniform float uPicked;
uniform vec4 uC[${CLAY_LIMIT}];   // middle, and 1 for a ball
uniform vec4 uH[${CLAY_LIMIT}];   // half size, rounding
uniform vec2 uR[${CLAY_LIMIT}];
float one(int i,vec3 p){
 vec3 d=p-uC[i].xyz;d.xy=vec2(d.x*uR[i].x-d.y*uR[i].y,d.y*uR[i].x+d.x*uR[i].y);
 vec3 h=uH[i].xyz;
 if(uC[i].w>.5){float a=length(d/h),b=length(d/(h*h));return a*(a-1.)/max(b,1e-4);}
 vec3 q=abs(d)-h+uH[i].w;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-uH[i].w;
}
float others(vec3 p){float d=1e3;for(int i=0;i<uCount;i++)if(i!=uMe)d=min(d,one(i,p));return d;}
float nearest(vec3 p){float d=1e3;for(int i=0;i<uCount;i++)d=min(d,one(i,p));return d;}
float hash(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
  mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float dents(vec3 p){return noise(p*.33)*1.1+noise(p*1.1)*.34;}
void main(){
 vec3 n=normalize(vNormal),c=uColor;
 if(uKind==2){
  float r=length(vPos.xz);
  float grain=noise(vec3(vPos.x*.12,vPos.z*1.1,3.))*.6+noise(vec3(vPos.x*.4,vPos.z*3.2,9.))*.25;
  c=mix(vec3(.80,.60,.40),vec3(.60,.40,.24),grain*.75);
  float a=atan(vPos.z,vPos.x);
  // Rings, and a painted mark on the rim, so that the turning is easy to see.
  c*=1.-.22*(smoothstep(.55,.0,abs(r-46.))+smoothstep(.45,.0,abs(r-24.)));
  c=mix(c,vec3(.96,.86,.68),smoothstep(1.7,1.2,length(vec2(mod(a+.2618,.5236)-.2618,0.)*r+vec2(0.,r-51.))));
 }else{
  // Finger marks in the surface.
  float e=.35,b=dents(vLocal+uC[uMe].xyz*3.);
  vec3 g=vec3(dents(vLocal+uC[uMe].xyz*3.+vec3(e,0,0))-b,dents(vLocal+uC[uMe].xyz*3.+vec3(0,e,0))-b,dents(vLocal+uC[uMe].xyz*3.+vec3(0,0,e))-b)/e;
  n=normalize(n-g*.34);
  c*=.95+.1*noise(vLocal*2.6+7.);
 }
 // The light stays with the viewer while the platter turns.
 vec3 l=normalize(vec3(-.48,.80,.58)),fill=normalize(vec3(.7,.25,.6));
 l=vec3(l.x*uCam.x-l.z*uCam.y,l.y,l.z*uCam.x+l.x*uCam.y);fill=vec3(fill.x*uCam.x-fill.z*uCam.y,fill.y,fill.z*uCam.x+fill.x*uCam.y);
 vec3 at=vPos+vNormal*.25;
 float shade=1.,t=.9;
 for(int i=0;i<18;i++){float d=uKind==2?nearest(at+l*t):others(at+l*t);shade=min(shade,.5+.5*d/(.16*t+.5));t+=clamp(d,.8,7.);if(shade<.02||t>95.)break;}
 shade=smoothstep(0.,1.,clamp(shade,0.,1.));
 float ao=1.;
 for(int i=1;i<4;i++){float h=float(i)*2.3;float d=uKind==2?nearest(at+vNormal*h):min(others(at+vNormal*h),at.y+vNormal.y*h);ao-=max(0.,h-d)/h*.21;}
 float wrap=(dot(n,l)+.28)/1.28;
 vec3 light=vec3(1.05,.98,.88)*max(wrap,0.)*mix(.16,1.,shade)*1.02+vec3(.42,.45,.56)*(.62+.38*n.y)*ao+vec3(.30,.20,.13)*max(dot(n,fill),0.)*ao;
 vec3 lit=c*light*mix(.72,1.,ao);
 vec3 eye=normalize(vec3(0.,.25,1.));eye=vec3(eye.x*uCam.x-eye.z*uCam.y,eye.y,eye.z*uCam.x+eye.x*uCam.y);
 float rim=pow(1.-max(dot(normalize(vNormal),eye),0.),3.);
 if(uKind!=2)lit+=vec3(1.,.95,.86)*(pow(max(dot(n,normalize(l+eye)),0.),22.)*.10*shade+rim*.06);
 lit=mix(lit,vec3(1.,.69,.13),uPicked*(smoothstep(.28,.75,1.-max(dot(normalize(vNormal),eye),0.))*.9+.06));
 outColor=vec4(pow(clamp(lit,0.,1.),vec3(1./2.2)),1.);
}`;

const linear=(hex:string)=>[1,3,5].map(i=>(parseInt(hex.slice(i,i+2),16)/255)**2.2);

function cube(n:number){
 const points:number[]=[],index:number[]=[],spread=(i:number)=>Math.sin((i/n-.5)*Math.PI);
 for(let axis=0;axis<3;axis++)for(const side of [-1,1]){
  const first=points.length/3;
  for(let i=0;i<=n;i++)for(let j=0;j<=n;j++){const p=[0,0,0];p[axis]=side;p[(axis+1)%3]=spread(i);p[(axis+2)%3]=spread(j);points.push(...p);}
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){const a=first+i*(n+1)+j,b=a+n+1;index.push(a,b,a+1,a+1,b,b+1);}
 }
 return {points:new Float32Array(points),index:new Uint16Array(index)};
}

export interface ClayView{turn:number;zoom:number;picked:number}
type Draw=(pieces:ClayPiece[],view:ClayView)=>HTMLCanvasElement|null;
let shared:Draw|null|undefined;

/** Draws clay and platter on a see-through canvas. Null when this browser has no WebGL 2. */
export function clayPicture(pieces:ClayPiece[],view:ClayView):HTMLCanvasElement|null{
 if(shared===undefined){
  try{shared=create();}catch(error){console.warn('No 3D clay here:',error);shared=null;}
 }
 return shared?.(pieces,view)??null;
}

function create():Draw|null{
 const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
 const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true});
 if(!gl)return null;
 const program=gl.createProgram()!;
 for(const [type,source] of [[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,FRAGMENT]] as const){
  const shader=gl.createShader(type)!;gl.shaderSource(shader,source);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader)??'shader');
  gl.attachShader(program,shader);
 }
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)??'link');
 gl.useProgram(program);
 const mesh=cube(22),at=gl.getAttribLocation(program,'aCube');
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,mesh.points,gl.STATIC_DRAW);
 gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.index,gl.STATIC_DRAW);
 gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,3,gl.FLOAT,false,0,0);
 gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,0);
 const u=(name:string)=>gl.getUniformLocation(program,name);
 const U={cam:u('uCam'),lens:u('uLens'),at:u('uAt'),half:u('uHalf'),turn:u('uTurn'),round:u('uRound'),kind:u('uKind'),color:u('uColor'),count:u('uCount'),me:u('uMe'),picked:u('uPicked'),C:u('uC'),H:u('uH'),R:u('uR')};
 let lost=false;
 canvas.addEventListener('webglcontextlost',()=>{lost=true;shared=undefined;});
 return (pieces,{turn,zoom,picked})=>{
  if(lost||gl.isContextLost())return null;
  const solids=pieces.slice(0,CLAY_LIMIT).map(solid),angle=turn*Math.PI/180;
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  gl.uniform4f(U.cam,Math.cos(angle),Math.sin(angle),Math.cos(CAMERA.pitch),Math.sin(CAMERA.pitch));
  gl.uniform4f(U.lens,CAMERA.unit*zoom,CAMERA.distance,CAMERA.baseX,CAMERA.baseY);
  const middle=(p:readonly number[])=>[p[0]-50,PLATTER_Y-p[1],p[2]];
  if(solids.length){
   gl.uniform4fv(U.C,solids.flatMap(s=>[...middle(s.at),s.ball?1:0]));
   gl.uniform4fv(U.H,solids.flatMap(s=>[...s.half,s.r]));
   gl.uniform2fv(U.R,solids.flatMap(s=>[s.cos,s.sin]));
  }
  gl.uniform1i(U.count,solids.length);
  const draw=(kind:number,where:number[],half:readonly number[],round:number,cos:number,sin:number,color:number[],me:number,pick:number)=>{
   gl.uniform1i(U.kind,kind);gl.uniform3fv(U.at,where);gl.uniform3fv(U.half,half);gl.uniform1f(U.round,round);gl.uniform2f(U.turn,cos,sin);
   gl.uniform3fv(U.color,color);gl.uniform1i(U.me,me);gl.uniform1f(U.picked,pick);
   gl.drawElements(gl.TRIANGLES,mesh.index.length,gl.UNSIGNED_SHORT,0);
  };
  draw(2,[0,-2.4,0],[PLATTER_R,2.4,PLATTER_R],0,1,0,[1,1,1],-1,0);
  solids.forEach((s,i)=>draw(s.ball?1:0,middle(s.at),s.half,s.r,s.cos,s.sin,linear(CLAY_COLORS[pieces[i].color]??CLAY_COLORS[0]),i,i===picked?1:0));
  return canvas;
 };
}
