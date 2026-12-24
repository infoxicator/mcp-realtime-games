/** Small synthesised sounds, so that the page needs no files. */
export function createSound(on:boolean){
 let context:AudioContext|undefined;
 const tone=(frequency:number,at:number,length:number,{type='triangle' as OscillatorType,volume=.12,to=frequency}={})=>{
  const start=context!.currentTime+at,osc=context!.createOscillator(),gain=context!.createGain();
  osc.type=type;osc.frequency.setValueAtTime(frequency,start);osc.frequency.exponentialRampToValueAtTime(to,start+length);
  gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(volume,start+.01);gain.gain.exponentialRampToValueAtTime(.0001,start+length);
  osc.connect(gain).connect(context!.destination);osc.start(start);osc.stop(start+length+.02);
 };
 const sounds={
  correct:()=>[523,659,784,1047].forEach((f,i)=>tone(f,i*.07,.22)),
  wrong:()=>tone(220,0,.12,{type:'sine',to:170,volume:.08}),
  close:()=>{tone(440,0,.1);tone(494,.09,.14);},
  turn:()=>{tone(392,0,.12);tone(587,.11,.2);},
  tick:()=>tone(1200,0,.04,{type:'square',volume:.03}),
  mark:()=>tone(900+Math.random()*300,0,.03,{type:'sine',volume:.03}),
  reveal:()=>{tone(494,0,.14);tone(392,.12,.26);},
  finish:()=>[392,523,659,784,1047].forEach((f,i)=>tone(f,i*.11,.35,{volume:.1})),
 };
 return {
  get on(){return on;},
  set on(value:boolean){on=value;},
  play(name:keyof typeof sounds){
   if(!on)return;
   try{context??=new AudioContext();if(context.state==='suspended')void context.resume();sounds[name]();}catch{/* No sound here. */}
  },
 };
}
