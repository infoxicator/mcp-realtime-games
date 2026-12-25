import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { AppBridge, PostMessageTransport, getToolUiResourceUri } from '@modelcontextprotocol/ext-apps/app-bridge';

const frame = document.querySelector('iframe')!, { mcp, sandbox } = await (await fetch('/config')).json() as { mcp: string; sandbox: string };
const seen: unknown[] = [];
window.addEventListener('message', ({ data }) => { if (data?.__mcpRealtime) seen.push(data); });

const client = new Client({ name: 'test host', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL(mcp)));
const tool = (await client.listTools()).tools.find(({ name }) => name === 'open_race')!;
const [content] = (await client.readResource({ uri: getToolUiResourceUri(tool)! })).contents;
const { csp } = (content._meta as { ui: { csp: { connectDomains: string[]; resourceDomains: string[] } } }).ui, own = csp.resourceDomains.join(' ');
await fetch('/resource', { method: 'POST', body: JSON.stringify({
  html: (content as { text: string }).text,
  csp: `default-src 'none'; script-src ${own}; style-src 'unsafe-inline' ${own}; font-src ${own}; img-src data: blob: ${own}; media-src blob:; connect-src ${csp.connectDomains.join(' ')}`,
}) });

const bridge = new AppBridge(client, { name: 'test host', version: '1.0.0' }, {}, { hostContext: { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'], theme: 'dark' } });
bridge.onrequestdisplaymode = async ({ mode }) => { document.body.dataset.mode = mode; bridge.sendHostContextChange({ displayMode: mode }); return { mode }; };
const ready = new Promise<void>(resolve => { bridge.oninitialized = () => resolve(); });
await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!));
// Only now, so that the app's first message is heard.
frame.src = sandbox;
await ready;
const args = { track: 'island', laps: 2 };
await bridge.sendToolInput({ arguments: args });
const result = await client.callTool({ name: 'open_race', arguments: args });
await bridge.sendToolResult(result as never);
Object.assign(window, { host: { seen, result, client } });
