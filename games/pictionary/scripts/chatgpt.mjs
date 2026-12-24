/** Runs the game on this computer for ChatGPT: `npm run chatgpt`. It opens a public tunnel to it, until you stop it. */
import {spawn,spawnSync} from 'node:child_process';

const port=Number(process.env.PORT??8787),children=[];
const has=command=>spawnSync(command,['--version'],{stdio:'ignore'}).status===0;
const stop=code=>{for(const child of children)child.kill('SIGTERM');process.exit(code);};
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>stop(0));

const [command,args,address]=has('cloudflared')
 ?['cloudflared',['tunnel','--no-autoupdate','--url',`http://localhost:${port}`],/https:\/\/[a-z0-9-]+\.trycloudflare\.com/]
 :has('ngrok')?['ngrok',['http',String(port),'--log','stdout'],/url=(https:\/\/\S+)/]:[];
if(!command){console.error('Install cloudflared first: brew install cloudflared');process.exit(1);}

const origin=await new Promise((resolve,reject)=>{
 const tunnel=spawn(command,args,{stdio:['ignore','pipe','pipe']});children.push(tunnel);
 let output='';
 const read=chunk=>{output+=chunk;const found=output.match(address);if(found)resolve(found[1]??found[0]);};
 tunnel.stdout.on('data',read);tunnel.stderr.on('data',read);
 tunnel.on('exit',()=>reject(new Error(`${command} stopped:\n${output.slice(-600)}`)));
 setTimeout(()=>reject(new Error(`${command} gave no address:\n${output.slice(-600)}`)),30_000);
}).catch(error=>{console.error(error.message);stop(1);});

const server=spawn('npx',['wrangler','dev','--port',String(port),'--var',`PUBLIC_ORIGIN:${origin}`,'--show-interactive-dev-session=false'],{stdio:['ignore','ignore','inherit']});
children.push(server);server.on('exit',code=>stop(code??1));
console.log(`
Doodle Duplex is public at ${origin} until you press Ctrl+C.

  1. In ChatGPT, turn on developer mode, and add this MCP server without authentication:
       ${origin}/mcp
  2. Say "Open Doodle Duplex". In MCP Channels at the bottom right, click Attach.
  3. Tick "Let ChatGPT speak first", start Voice, and run the link test in the game.
${command==='ngrok'?'\nOn ngrok\'s free plan, friends see a warning page first. cloudflared has none.\n':''}`);
