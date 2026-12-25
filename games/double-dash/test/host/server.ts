/** A small MCP Apps host for local tests: `node test/host/server.ts`, then open http://127.0.0.1:8843. */
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const PORT = 8843, origin = process.env.MCP_ORIGIN ?? 'http://127.0.0.1:8841';
const bundle = await build({ entryPoints: [fileURLToPath(new URL('host.ts', import.meta.url))], bundle: true, format: 'esm', write: false, target: 'es2022' });
const page = `<!doctype html><title>Test host</title><style>body{margin:0;background:#222}iframe{width:100vw;height:56.25vw;border:0;display:block}</style><iframe id="app" allow="fullscreen; autoplay"></iframe><script type="module" src="/host.js"></script>`;
let resource = { html: '', csp: '' };

createServer((request, response) => {
  const path = new URL(request.url!, 'http://localhost').pathname;
  const send = (type: string, body: string | Uint8Array, headers = {}) => { response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers }); response.end(body); };
  if (path === '/host.js') return send('text/javascript', bundle.outputFiles[0].contents);
  if (path === '/config') return send('application/json', JSON.stringify({ mcp: `${origin}/mcp`, sandbox: `http://localhost:${PORT + 1}/app` }));
  if (path === '/resource' && request.method === 'POST') {
    let body = '';
    request.on('data', chunk => { body += chunk; }).on('end', () => { resource = JSON.parse(body); send('text/plain', 'ok'); });
    return;
  }
  send('text/html', page);
}).listen(PORT, '127.0.0.1');
// The app has an origin of its own, and only the network access that it asked for, as in ChatGPT.
createServer((_, response) => { response.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': resource.csp }); response.end(resource.html); }).listen(PORT + 1);
