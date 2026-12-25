import type {PenTip} from './board';

const COLORS=['#ffb020','#22e0ff','#ff6fb5','#4be38a','#ffffff'];
interface Bit{x:number;y:number;vx:number;vy:number;spin:number;angle:number;color:string;size:number;born:number}

/** The glow behind ChatGPT's pen, and confetti. It is a layer above the canvas, so ChatGPT's video never shows it. */
export function createEffects(canvas:HTMLCanvasElement){
 const ctx=canvas.getContext('2d')!,calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
 let trail:{x:number;y:number;at:number;down:boolean}[]=[],bits:Bit[]=[],last=0,clean=true;
 return {
  pen(tip:PenTip,now:number){if(tip.by==='ai')trail.push({x:tip.x,y:tip.y,at:now,down:tip.down});},
  confetti(now:number){
   if(calm)return;
   for(let i=0;i<130;i++){
    const side=i%2;
    bits.push({x:side?canvas.width+10:-10,y:canvas.height*.7,vx:(side?-1:1)*(300+Math.random()*750),vy:-450-Math.random()*750,
     spin:Math.random()*12-6,angle:Math.random()*6,color:COLORS[i%COLORS.length],size:10+Math.random()*12,born:now});
   }
  },
  frame(now:number){
   const dt=Math.min(.05,(now-last)/1000);last=now;
   trail=trail.filter(p=>now-p.at<420);bits=bits.filter(b=>now-b.born<2600&&b.y<canvas.height+40);
   if(!trail.length&&!bits.length&&clean)return;
   ctx.clearRect(0,0,canvas.width,canvas.height);clean=!trail.length&&!bits.length;
   ctx.lineCap='round';
   for(let i=1;i<trail.length;i++){
    const a=trail[i-1],b=trail[i],life=1-(now-b.at)/420;
    if(!b.down||life<=0)continue;
    ctx.strokeStyle=`rgba(34,224,255,${life*.55})`;ctx.lineWidth=8+life*16;
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
   }
   for(const b of bits){
    b.vy+=1300*dt;b.vx*=1-dt*.6;b.x+=b.vx*dt;b.y+=b.vy*dt;b.angle+=b.spin*dt;
    ctx.save();ctx.translate(b.x,b.y);ctx.rotate(b.angle);ctx.globalAlpha=Math.min(1,(2600-(now-b.born))/500);
    ctx.fillStyle=b.color;ctx.fillRect(-b.size/2,-b.size/3,b.size,b.size*.66);ctx.restore();
   }
  },
 };
}
