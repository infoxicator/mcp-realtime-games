# Tandem Turbo

One kart, two seats. **You drive. ChatGPT rides in the back seat, watches the race live, and works the items.**

It is an MCP App on Cloudflare Workers and Durable Objects. It shows that ChatGPT can see a fast 3D game (WebRTC video) and act in it (MCP tools → Durable Object → WebSocket) while you talk to it.

| Seat | Who | What they do |
| --- | --- | --- |
| **P1, amber** | You | Steer, drift, take ramps, collect item boxes, find the shortcut |
| **P2, cyan** | ChatGPT | Fire, defend, boost, swap and bash. In the app only ChatGPT has these |

Two courses on one island: **Comet Cove** by day, and **Sundown Run**, the other way round at dusk.

## Play it here first

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

Open the address that Wrangler prints (usually http://localhost:8787) and choose **Start race**. Without ChatGPT, the number keys work the back seat.

| Driver | Keys | Gamepad |
| --- | --- | --- |
| Steer | `←` `→` or `A` `D` | Left stick |
| Gas, brake | `↑` `↓` or `W` `S` | RT or A, LT or B |
| Drift: hold in a corner, release for a boost | `Space` or `Shift` | LB or RB |

| Back seat, for practice | Key |
| --- | --- |
| Fire forward, fire backward | `1` `2` |
| Defend, boost, swap | `3` `4` `5` |
| Bash left, bash right | `Q` `E` |

| Item | What it does |
| --- | --- |
| **Comet** | Hunts the nearest rival |
| **Bouncer** | Flies straight |
| **Slick** | A trap on the road, and the best shield |
| **Boost** | Speed. The cyan ring by the road is a shortcut that opens only for a boosting kart |

## Play it with ChatGPT

You need Chrome, a ChatGPT plan or workspace that allows custom MCP servers, and an `https` address for this server.

1. **Get an https address.** Either run `npm run dev` and point a tunnel at its port (for example `ngrok http 8787`), or deploy with `npm run build && npx wrangler deploy`. A tunnel or a deployment is public: anyone with the address can open a race.
2. **Install the browser extension.** The [`chatgpt-channels-polyfill`](https://github.com/infoxicator/mcp-ext-realtime/tree/main/extensions/chatgpt-channels-polyfill) gives the race's video to ChatGPT Voice. In `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, select its folder, and refresh chatgpt.com.
3. **Add the server.** In ChatGPT, turn on developer mode in the settings if your plan asks for it, then add a custom MCP server with the address `https://<your address>/mcp` and no authentication.
4. **Open a race.** In a new chat, say: *"Open a Tandem Turbo race on the island."*
5. **Start Voice** in the same chat.
6. **Connect the video.** In the **MCP Channels** panel at the bottom right, choose **Connect**. Tick **Let ChatGPT speak first** if you want the game to remind ChatGPT to look at the road every 10 seconds. The game's display then shows `VIDEO OUT 15 FPS`.
7. **Do the check below**, and then choose **Start race**.

You can also drive in a full browser window: open the server's address, and tell ChatGPT the race code on the screen.

### Check that Voice can use the tools (20 seconds)

Do this during the call, before the race:

1. Say: *"Use check_link."* All six cyan buttons light up, and the display shows `check_link` with an `ACK` time. **Voice can act in the game.**
2. Ask: *"What color is the rail on the left?"* The answer is amber and white. **Voice can see the game.**

If nothing lights up, Voice did not call the tool:

- Type `use check_link` in the same chat. If that works, the server is fine, and your version of Voice does not call custom tools.
- You can then play with typed commands. The game, the video and the display work the same way.

> **Not settled:** OpenAI does not say whether Voice can call custom MCP tools, and [people have reported that it does not](https://community.openai.com/t/chatgpt-support-of-mcp-in-voice-mode-on-web-and-android/1382072). It depends on your plan and your version. This game was tested with the real extension on a stand-in for chatgpt.com, and **not yet in a real ChatGPT Voice call**.

## How it works

```text
 You ── keys ──► the race in your browser (Three.js, 60 fps)
                   │ canvas, 960×540 at 15 fps, WebRTC          ▲ WebSocket: command + ID
                   ▼                                            │ ACK ▼
              extension ──► ChatGPT Voice ── MCP tool ──► Worker ──► Durable Object
```

- **ChatGPT gets only pictures.** No tool and no message says where a rival is, what is coming, or what to do. Everything it needs is large in the picture: item slots, a mirror, a red bar with a clock, and arrows for rivals beside the kart.
- **Time to react.** A comet from behind shows its warning for 5.5 seconds. ChatGPT sees one or two pictures a second and needs up to two seconds to act.
- **A command never acts twice.** Each one has an ID, which the Durable Object and the page both remember, also after a reconnect. A command that finds no page fails, and does not act later.
- **The display shows proof:** each tool name, its ID and the time until the page confirmed it.
- **A slow computer** gives up soft shadows first, and then sharpness, to keep its speed.

| Tool | |
| --- | --- |
| `open_race`, `join_race` | Open a race in the chat, or join one by its code |
| `fire_item({direction})` | `forward` or `backward` |
| `drop_defense()`, `use_boost()`, `swap_items()` | |
| `slide_attack({side})` | `left` or `right`. Can steal a rival's item |
| `check_link()` | Lights up the controller, and changes nothing in the race |

For players whose networks block direct WebRTC, set the optional secrets `CF_TURN_KEY_ID` and `CF_TURN_API_TOKEN` of a Cloudflare TURN key.

## Tests

```bash
npx playwright install chromium   # once
npm run verify                    # types, build, rules, and the browser tests
```

| | What it proves |
| --- | --- |
| `test/unit` | Race rules, items, both courses, and that ChatGPT's instructions hold no race data |
| `test/e2e/commands` | Tool → Durable Object → WebSocket → lit button and ACK. No double fire, no late fire |
| `test/e2e/video` | A real WebRTC peer receives the moving race, and no data about it |
| `test/e2e/widget` | The app runs in an MCP Apps host with a strict content policy |
| `test/e2e/speed` | 60 frames a second, a full race and a rematch |

`?autopilot=1` lets the computer drive, and `?course=sunset&laps=1` picks a race.

The characters, items, courses and music are original. Credits for the 3D models are in [NOTICE.md](NOTICE.md).
