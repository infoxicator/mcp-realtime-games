export type XY=[number,number];
type C=CanvasRenderingContext2D;
export function oval(c:C,x:number,y:number,a:number,b:number,fill:string|CanvasGradient,turn=0){
 c.beginPath();c.ellipse(x,y,Math.max(.5,a),Math.max(.5,b),turn,0,2*Math.PI);c.fillStyle=fill;c.fill();
}
export function poly(c:C,points:number[][],fill:string|CanvasGradient){
 c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=fill;c.fill();
}
export function bone(c:C,points:number[][],width:number,color:string){
 c.strokeStyle=color;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';
 c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.stroke();
}
