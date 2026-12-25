# Doodle Duplex (MCP Realtime Five-Mode Party Edition)

An original, Cranium-inspired five-mode multiplayer party game built on **Cloudflare Workers + Durable Objects + tldraw + `io.modelcontextprotocol/realtime`** where two or more humans and **GPT Live 1.2** play together as equal seats on one shared scoreboard.

Invited friends join from any laptop or phone via a normal browser invite link (`/room/ABCD`) or its QR code, with no MCP client required. The host can connect **GPT Live 1.2** either through the reference [`examples/realtime-host`](https://github.com/infoxicator/mcp-ext-realtime/tree/main/examples/realtime-host) MCP Realtime host OR directly via the Worker's server-side GPT Live 1.2 WebRTC bridge (plus a zero-key deterministic **Mock Stand-in** for local development and testing).

## The Five Modes

One room, one scoreboard, one live-editable timer (`15–180s`, editable mid-turn). The host can queue the next round mode at any time (honored on both automatic reveal advance and manual skip) or choose **Mix all five**. Performers rotate across all connected seats so every player (humans and GPT Live 1.2) gets balanced creative turns from Round 1 with no consecutive repeats. All cards and stage art are original — no general-knowledge trivia.

| Mode | How it plays |
| --- | --- |
| **Draw** | Humans draw on a shared tldraw board; GPT Live 1.2 uses the same 14-color palette and 320-mark ink limit via drawing tools (`draw_many`, `draw_stroke`, `draw_shape`, `fill_region`, `undo`, `clear_canvas`). Equal public evidence: no human-only letter hints or shortcuts — guessers see only the rendered drawing and shared guess feed. |
| **Cameo** | **Camera meets avatar.** On a human's turn (host or remote guest), the clock pauses during an equal 45-second prep window while only the active performer sees an explicit pre-consent disclosure and chooses **Share camera** (video-only, never audio, never recorded, torn down immediately on stop/turn end/disconnect/revocation) or **Switch to Draw (no camera)**. On GPT Live 1.2's turn, no human camera is requested; the model privately claims its prompt and choreographs 2–8 bounded full-body poses (`perform_pose_sequence`) on a stage avatar. It can say where a hand goes (`leftHandAt`, `rightHandAt`), and the server works out the shoulder and elbow. The avatar has independent wrist twist, foreground two-handed contact, weight shifts, torso twist, head tilt, gaze, facial expressions (`neutral`, `focused`, `effort`, `strain`, `surprised`, `happy`), and hand grips (`open`, `grip`, `point`, `flat`). **See the AI act** in the lobby plays a rehearsal offline. The AI's performances play again in the gallery at the end; a person's camera is never kept. |
| **Sculpt** | Humans build real 3D clay (WebGL 2, with a flat fallback) on a turntable with up to 18 `ball`, `block`, and `roll` pieces (click-to-select, drag, resize, stretch, depth, color, angle, undo, and preview spin). GPT Live 1.2 gets the exact same pieces via `shape_clay`, and the reply names any piece that hangs in the air. Renderer, workbench and server share one geometry (`src/shared/clay.ts`). Guessers and the stage video see the shared rotating turntable view. |
| **Detective** | Plays an ~8-second illustrated visual mini-mystery (a cat in a bakery, a paper plane over a desk, boats in a harbor, an animal parade, three cups and a ball, or a toy shelf in a power cut), then switches to a shared view of **BEFORE**, **AFTER** and three moments in between when the answering timer begins. Questions test object identity and direction (accessible to color-blind players) with zero scene metadata sent to the model. Each seat locks one private answer (`lock_answer`), revealed together on a full-stage scoreboard (`+300`, no speed bonus). |
| **Wordplay** | 59 original unscramble, fill-in-the-blank and word-twist cards. Each seat locks one private answer (`lock_answer`), revealed and scored together on a full-stage celebratory reveal (`+300`, no speed bonus or early correctness feedback). |

## MCP Realtime Architecture

- **Protocol (`io.modelcontextprotocol/realtime`):** Implements `realtime/list`, `realtime/open`, and `realtime/close` for source `doodle-stage` (`profiles: ["webrtc"]`, `media: [{ kind: "video", direction: "server-to-host" }]`, `data: ["app"]`, `stateResource: "doodle://game/state"`).
- **Tool handoff `_meta`:** `open_doodle_room` returns `_meta["io.modelcontextprotocol/realtime"]` (`{ sourceId: "doodle-stage", params: { room, key } }`) via `withRealtimeReference` plus `_meta.ui.resourceUri` for the MCP App. Verified end-to-end inside `examples/realtime-host` (which forwards `_meta` to `SourceController.follow()` and mounts the sandboxed MCP App with `camera`/`microphone`/`clipboardWrite` permissions).
- **Stage-only host-owned WebRTC:** Captures only the rendered 1280×720 stage canvas — never surrounding browser UI, controls, private prompts, or guessing input. Camera frames from remote Cameo performers are relayed ephemerally in RAM only (never stored in Durable Object storage, room history, MCP Events, or tool payloads).
- **Voice discipline:** When connected directly to GPT Live 1.2, host mic and AI speaker stay open for banter between rounds and automatically mute during active scored rounds so there are no AI-only mic hints during play.
- **Authoritative server rules:** Both human WebSocket actions and scoped AI tools (`get_game_state`, `get_my_prompt`, `submit_guess`, `draw_*`, `perform_pose_sequence`, `shape_clay`, `lock_answer`, `set_timer`) go through the same `DoodleRoom` Durable Object validator with seat, role, turn, bounds, deadline, idempotent `callId` retry protection, and snapshot reconnects.
- **Explicit GPT Live 1.2 + Zero-Key Mock Stand-in:** Server-side bridge targets `gpt-live-1.2` (`gpt-6.3-astra` tool delegation) explicitly without silent model substitution. Keys stay server-side (`OPENAI_API_KEY` or `DOODLE_OPENAI_API_KEY`). Without a key, **Join Mock Stand-in** adds a scripted player, labeled as one. It is dealt only cards that it has a script for, has no picture of the stage, and never reads a person's secret prompt. In Detective it reads the scene that the host's browser draws. Its actions pass the same server validator.

## Development & Verification

```bash
npm install
npm run typecheck
npm test              # Vitest unit tests (all 5 modes, clay geometry, avatar hands, solvable cards, bounds, secret isolation, GPT Live guard)
npm run build         # Production single-file Vite bundle
npm run test:e2e      # Multi-browser Playwright E2E suite (Draw, Cameo, Sculpt, Detective, Wordplay, WebRTC, Mock Stand-in)
npm run worker:check  # Wrangler dry-run deploy check
```

### Run inside `examples/realtime-host` (from `infoxicator/mcp-ext-realtime`)

```bash
# Terminal 1: run Doodle Duplex locally
npm run dev

# Terminal 2: point realtime-host at http://localhost:8787/mcp
SERVERS='["http://localhost:8787/mcp"]' pnpm --filter @mcp-realtime/realtime-host start

# Automated Playwright verification against a built realtime-host:
REALTIME_HOST_DIR=/path/to/mcp-ext-realtime/examples/realtime-host npx playwright test e2e/realtime-host.spec.ts
```

### Opt-in Real GPT Live 1.2 Smoke Test (Billable OpenAI Live API)

Requires an OpenAI API key with `gpt-live-1.2` and `gpt-6.3-astra` access (never echoed or stored in Git):

```bash
LIVE_SMOKE=1 OPENAI_API_KEY=sk-... npm run smoke:live
# or from a chmod-600 key file:
LIVE_SMOKE=1 OPENAI_KEY_FILE=/path/to/openai-key npm run smoke:live
```

### tldraw Licence Note

Draw mode uses the tldraw SDK. Local development (`localhost`) works without a key; a production build on a public HTTPS domain requires `VITE_TLDRAW_LICENSE_KEY` (otherwise tldraw closes the Draw board after 5 seconds and Doodle Duplex displays an explanation).
