# Crewline

A social deduction game on a spaceship, in the style of Among Us, with its own name and art. ChatGPT is one of the crew. It has its own secret role and its own screen, and it plays with MCP tools while it talks in ChatGPT Voice.

- **You and your friends** open `/room/ABCD` in any browser. There is nothing to install.
- **ChatGPT** is always CYAN. It sees only CYAN's screen, as live video.
- **Bots** take the empty seats, so one person and ChatGPT are enough.

It is an [MCP App](https://github.com/modelcontextprotocol/ext-apps) on Cloudflare Workers and Durable Objects.

## Play on your computer

You need Node 22 or later.

```bash
cd games/among-us
npm install
npm run dev
```

Open <http://127.0.0.1:8787> and board the ship. Until ChatGPT joins, a bot plays CYAN.

| | Keyboard | Phone |
| --- | --- | --- |
| Move | WASD or arrow keys | Touch stick |
| Use, repair | E | Use |
| Report | R | Report |
| Map | M | Map |
| Eliminate, vent (impostor) | Q, V | Kill, Vent |

The crew wins when all tasks are done or the impostor is ejected. The impostor wins when only one other player is left, or when nobody repairs the reactor or the oxygen in time.

## Play with ChatGPT

ChatGPT does not support the MCP `realtime` extension by itself. The Chrome extension `chatgpt-channels-polyfill` from [mcp-ext-realtime](https://github.com/infoxicator/mcp-ext-realtime) adds it, and gives CYAN's screen to Voice.

### 1. Get a public HTTPS address

ChatGPT calls the tools from its own servers, and Chrome does not let chatgpt.com reach `localhost`. Use one of these:

- **A tunnel**, for a test. Keep `npm run dev` running, and in a second terminal run `cloudflared tunnel --url http://127.0.0.1:8787` or `ngrok http 8787`.
- **Your Cloudflare account**: `npx wrangler deploy`. This makes the game public.

Anybody who has the address can open rooms, so close the tunnel after the game.

### 2. Load the extension

In `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select `extensions/chatgpt-channels-polyfill`. Then refresh chatgpt.com.

### 3. Add the server to ChatGPT

1. In ChatGPT's settings, turn on developer mode. Your plan or workspace has to allow it.
2. Add a custom MCP server with the address `https://<your address>/mcp` and no authentication.
3. Start a new chat with this server on.

### 4. Allow the tools before you talk

A question on the screen can block a tool call during a Voice call. So do this first, in the text chat:

1. Ask: "Play Crewline". The App opens, and shows the link for your friends.
2. Ask: "Walk to Storage, then stand still". If ChatGPT asks for permission, allow it, and let it remember the choice.

### 5. Connect the screen

1. In the extension's panel, choose the button that connects or attaches CYAN's screen. The App then says **ChatGPT sees this screen**.
2. Collapse the panel. It shows the same video, and so it shows ChatGPT's role.
3. Start Voice **in the same chat**.
4. Choose **Play in a new tab** in the App, and take your own seat. The App can stay in the background: the video keeps running.

### 6. Check that Voice can use the tools

OpenAI does not say whether Voice can call tools of a custom MCP server. It may depend on your plan, the Voice mode and the day. Check it before you invite friends:

| Step | Good result | If not |
| --- | --- | --- |
| Start the match. Ask: "Which room are you in, and which colours do you see?" | It names what is on CYAN's screen | Voice has no video. Attach the screen again, and start Voice again |
| Turn on **ChatGPT's live actions** in your game tab. Say: "Walk to Medbay" | A new line appears there, with a time in milliseconds, and CYAN walks away | See below |
| Ask: "Where are you now?" | "Medbay" | It used the tool but does not look at the video |

Only the new line proves a tool call. Voice may say "I'm on my way" without calling anything.

If no line appears:

1. Look at the chat for a question about permission, and allow it.
2. End Voice, and ask for the same in the text chat. If a line appears now, the server is fine, and this Voice session cannot use the tools.
3. Try again with Voice inside the chat and not in a separate window.

If Voice cannot use the tools, you can still play: talk in Voice, and type the orders in the same chat. CYAN also does its tasks by itself between orders.

### Make ChatGPT speak first

The game invites ChatGPT to speak when something public happens, such as a meeting. Some versions of the extension have the option **Let ChatGPT speak first** for this. With other versions, turn on **Invite ChatGPT to speak through the chat** in the App. It then sends the invitation as a message in your chat, and that counts as a message on your plan.

## Keep the role secret

You sit at the computer that shows ChatGPT's screen, so the game helps you not to look:

- The App covers CYAN's screen at first. The video for ChatGPT is never covered.
- Tool results never contain a role, a position or the reason for a refusal. ChatGPT has to look at its screen.
- The logs show `••••••` for secret actions, until you choose **Demo: show everybody ChatGPT's secret actions**.

Some things the game cannot hide: the panel of the extension shows the video, and the chat can show the name of a tool, such as `kill`. Play in the other tab, and do not look at the chat during a match.

## Voice between friends

**Join voice** connects the browsers directly. Players who are far away are quiet, and everybody hears everybody in a meeting.

ChatGPT's voice comes out of your computer only. To let friends hear it, choose **Share ChatGPT's voice** and share the ChatGPT tab with its sound. Bots cannot hear. They read only the meeting chat, and ChatGPT writes there with `send_chat`.

Some networks block direct connections. For those, make a [Cloudflare TURN key](https://developers.cloudflare.com/realtime/turn/), and set the secrets `CF_TURN_KEY_ID` and `CF_TURN_API_TOKEN`: in `.dev.vars` on your computer, or with `npx wrangler secret put`.

## How it works

```text
ChatGPT ── MCP tool ──► Worker /mcp ──► Durable Object (one per room) ◄──► WebSocket ◄──► players
   ▲                                          │ CYAN's view only
   └── WebRTC video ◄── extension ◄── MCP App: canvas, 1280×720, 15 fps
```

- The Durable Object runs the game 15 times a second. It sends each player only what that player can see, so a modified browser learns nothing more.
- A tool gives an order, such as "walk to Medbay", and returns at once. The server finds the path with A*, and CYAN goes on until the order is done.
- The offer for the video goes through the room to the App. The video itself goes from browser to browser.

| Folder | What is in it |
| --- | --- |
| `shared/` | The map, the rules, the bots and the messages. It has no network code |
| `worker/` | The Worker, the room, the MCP tools and the `realtime` methods |
| `client/` | The web game, the MCP App, the drawing, the video and the voice |
| `test/`, `e2e/` | Unit tests, and tests in Chromium |

Tools: `play_crewline`, `start_match`, `walk_to`, `follow`, `do_task`, `repair`, `sabotage`, `kill`, `vent_to`, `report_body`, `call_meeting`, `vote`, `send_chat`, `stop`, `set_patrol`.

## Tests

```bash
npx playwright install chromium   # once
npm run verify                    # types, unit tests, browser tests, and a dry run of the deployment
```

The browser tests start their own server. They cover several people in one room, secret roles, a match with bots, meetings and votes, voice, and the video that ChatGPT gets, also while the App is covered or in a hidden tab.

One test uses the real Chrome extension with a stand-in for chatgpt.com, and is skipped without this:

```bash
npm run build
POLYFILL_DIR=/path/to/extensions/chatgpt-channels-polyfill npx playwright test extension
```

No test uses the real ChatGPT. Use the steps above for that.
