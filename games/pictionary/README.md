# Doodle Duplex

Pictionary with ChatGPT as a real player. You draw, and ChatGPT Voice guesses from **live video of the canvas**. Then it takes the pen, and its strokes appear **live on every screen over WebSockets** while people guess. Friends join by a normal web link.

![ChatGPT draws a bicycle, with its glowing pen on the canvas and its commands below](docs/chatgpt-draws.png)

The canvas is the [tldraw SDK](https://tldraw.dev). It is an MCP App on Cloudflare Workers and Durable Objects, with the experimental [`io.modelcontextprotocol/realtime`](https://github.com/infoxicator/mcp-ext-realtime) extension.

## Play it on your computer

```bash
npm install
npm run dev        # http://localhost:8787
```

Create a room, and open its link in a second window. ChatGPT is not needed for that.

To play with ChatGPT, follow [docs/CHATGPT.md](docs/CHATGPT.md). ChatGPT needs a public address, so `npm run chatgpt` opens a tunnel.

### The tldraw licence

tldraw is free for development, and **needs a licence key anywhere else**. Without one, a production build on a public HTTPS address closes its canvas after five seconds, inside ChatGPT too. The game then says so. tldraw has a free 100-day trial at [tldraw.dev/pricing](https://tldraw.dev/pricing).

Put the key in `.env.local` before you build. It has to cover each address where the page runs: your own domain, and the address of the App's frame inside ChatGPT.

```bash
VITE_TLDRAW_LICENSE_KEY=tldraw-…
```

## How it works

```text
 ChatGPT Voice                                Cloudflare                       Friends
┌──────────────────────┐   MCP tools   ┌────────────────────────┐
│ guesses and strokes  │──────────────►│ Worker /mcp            │
│                      │               │   │                    │  WebSocket  ┌─────────────┐
│ sees video ◄───┐     │               │   ▼                    │◄───────────►│ web page    │
│                │     │   WebSocket   │ Durable Object         │             │ /room/ABCD  │
│ host's App ────┘     │◄─────────────►│ (rules, words, timers) │             └─────────────┘
│   WebRTC, in the     │               └────────────────────────┘
│   same browser       │
└──────────────────────┘
```

- **Eyes:** the host's page streams the canvas over WebRTC at 1280×720 and about 15 fps. The Worker only passes on the offer and the answer.
- **Hands:** each MCP tool call goes to the Durable Object, which checks it and sends it to every browser as a numbered command. The browser answers with an ACK, and the panel under the canvas shows the time between the two.
- **One tldraw document:** each mark is a native tldraw `draw` or `geo` shape. The person who draws uses tldraw's own tools. The Durable Object keeps the shapes, checks each change with tldraw's validators and the rules of the game, and passes it on. A growing stroke sends only its new points, about 95 bytes at a time.
- **The video is an export:** tldraw draws in the page, and a video needs pixels. So the host's page exports the shapes to a canvas of its own, which takes about 6 ms. The cursor and the word are not part of it.
- **Same page twice:** one HTML file is the MCP App and also the public web page.

| Tool | |
| --- | --- |
| `open_doodle_room` | Opens a game in the chat |
| `submit_guess` | Locks in a guess while a person draws |
| `start_drawing` | Gives ChatGPT its secret word, and starts its clock |
| `draw_stroke`, `draw_shape`, `fill_region`, `draw_many` | Draws. `draw_many` takes up to 30 marks in one call, which is much faster in a voice call |
| `undo`, `clear_canvas` | |
| `check_spoken_guess` | Somebody said a guess out loud. The server compares it, and not the model |
| `get_game_state`, `link_check` | |

`fill_region` paints the inside of one closed shape. tldraw has shapes and not pixels, so an area between several lines cannot be filled.

**Coordinates.** ChatGPT draws on a square from 0 to 1000 in the middle of the 16:9 board. One unit is as long across as it is down, so circles are round. It can also use the sides, from x = -380 to 1380.

## Built on the realtime proposal

| Part of the [prototype contract](https://github.com/infoxicator/mcp-ext-realtime) | Here |
| --- | --- |
| `realtime/list`, `open`, `close` and the errors | Yes. `close` ends the video |
| The tool result refers to the source in `_meta` | Yes, from `open_doodle_room` |
| `webrtc` for media, `mcp-realtime` data channel, `app` and `ended` messages | Yes |
| `stateResource`, and a tool that returns the state | `doodle://game/state` and `get_game_state`, from the same text. The server is stateless, so a host has to read the resource again and cannot subscribe |
| `observations` | No. The Chrome extension writes them into the video, which makes the canvas smaller |
| The model acts through tools | Yes. A result says what took effect |
| Access belongs to an authorized caller, and `authorizedUntil` | No. There is no sign-in. A secret room key opens the canvas, or without a key, being on the host's network |

The socket between the web pages and a room belongs to the game. It is not the proposal's `websocket` profile, which is for a host.

### Why ChatGPT's moves are tool calls

They are tool calls for one step only: from the model to the server. After that, everything travels over WebSockets.

```text
model ──tool call──► Durable Object ──WebSocket──► every screen ──ACK──► Durable Object
```

- **The model has no other way out.** ChatGPT Voice gives speech and tool calls. The page and the extension can write to the realtime connection, but the model cannot, and nothing passes its output there.
- **The proposal asks for it.** Its contract lets the model act only through tools, because an early prototype acted over the connection and the model was told that rejected edits had worked. For light actions, such as a pointer, the question is [still open](https://github.com/infoxicator/mcp-ext-realtime) (question 5).
- **It costs little here.** `draw_many` sends 30 marks in one call, and the pen draws them while ChatGPT talks.

A host that connects its model to the realtime connection could stream the pen while the model draws. Guesses and turns should stay tools then, because they need an answer.

## Who knows the word

The word leaves the server in only one place, [`Game.view`](worker/game.ts), which asks `knowsWord` first.

- **A person draws:** no tool result, message or error tells ChatGPT the word, its length, the letters shown as hints, or any coordinates. "Close" is left out too. The video shows the drawing and nothing else.
- **ChatGPT draws:** no browser gets the word before the round is over. A host who turns off **Hide ChatGPT's secret word** sees it, and cannot guess then. ChatGPT itself can show it: if you open the `start_drawing` call in the chat, you see the result.
- A correct guess is masked for the players who still have to guess.
- To act as ChatGPT you need the seat code (`ABCD-` and six characters), not only the room code. Friends do not get it.

## Rules

Everybody draws once in each round, people first. A faster guess gives more points, from 100 to 550, and the drawer gets a share. The host's **Got it!** button takes the host's word for it.

## Tests

```bash
npm run verify
```

- `test/`: rules, scores, timers, guesses, shapes, what a browser may put on the board, and where the word may be.
- `e2e/`: Chromium against the real Worker. Several screens with the same strokes, ChatGPT's pen while it moves, a full game, the secret word in everything that each browser receives, and the video as a host receives it.
- `e2e/extension.spec.ts` runs the real Chrome extension with a stand-in for chatgpt.com, and checks what happens there without a tldraw licence key. It needs the folder: `POLYFILL_DIR=/path/to/chatgpt-channels-polyfill npm run test:e2e`. Without it, these tests are skipped.

No test uses the real ChatGPT. [The checklist](docs/CHATGPT.md#check-it-with-the-real-chatgpt) is for that.

## Deploy

You need a [tldraw licence key](#the-tldraw-licence) for this.

```bash
npm run build && npx wrangler deploy
```

If a browser cannot reach the other one directly, set a [Cloudflare TURN key](https://developers.cloudflare.com/realtime/turn/): `npx wrangler secret put CF_TURN_KEY_ID` and `npx wrangler secret put CF_TURN_API_TOKEN`.

Anybody with a room code can join, and codes have four letters. The host can remove a player. `public/tldraw-LICENSE.md` has to stay with the game. `vendor/` has the `realtime` library, which is not on npm.
