# Breachpoint

A multiplayer, **live-moddable 3D Counter-Strike–style FPS** on Cloudflare Durable Objects where **ChatGPT joins your squad as `AGENT-1`** — seeing its own live 3D first-person POV over **MCP Realtime (`io.modelcontextprotocol/realtime`) WebRTC video**, coordinating over **ChatGPT Voice**, and modifying the game's physics, weapons, lighting, and 3D arena **live while you play**.

- **Upgraded 3D Sunfall Arena:** Three.js WebGL with procedural PBR sandstone masonry, weathered bombsite `A` / `B` decals, wooden pergola shadows, cargo crates, corrugated shipping containers, articulated tactical soldiers, 3D weapon viewmodels, bullet tracers, volumetric grenades, and synthesized Web Audio SFX.
- **Modify the Game Live While Playing:** Either type natural-language mods in the in-game **Live Mod Console (`M`)** (e.g. *"make it so g throws cluster grenades"*, *"low gravity"*, *"night mode"*, *"spawn jump pad mid"*, *"snipers only"*) or ask ChatGPT out loud in Voice — every connected player's 3D world transforms instantaneously with zero reload.
- **Human + AI Squad Collaboration:** Friends join `/room/ABCD` in any browser (zero install) with optional squad WebRTC voice chat. ChatGPT plays as `AGENT-1 [AI]` on your team, watches its own 1280×720 15 fps 3D POV stream, calls out enemies, follows you, holds angles, throws grenades, drops 3D tactical pings, and deploys cover/turrets/jump pads on command.

![Breachpoint Sunfall 3D FPS view](docs/sunfall-fps.png)

| Live Mid-Match Modification (`cyber_neon` + Jump Pad + Big Heads) | AGENT-1's Live 3D POV Stream (MCP App → ChatGPT Voice) |
| --- | --- |
| ![Cyber Neon live mod](docs/cyber-neon-mod.png) | ![AGENT-1 3D POV](docs/ai-pov.png) |

---

## Play on Your Computer

Requires Node 22 or later.

```bash
cd games/counter-strike
npm install
npm run dev
```

Open **<http://127.0.0.1:8787>**, copy the `/room/ABCD` invite link for friends, and click **Deploy & Play**. Bots automatically fill empty seats so one human + AI (or a full squad of friends) can jump straight in.

### Controls

| Action | Key |
| --- | --- |
| Move / Jump / Crouch | `W A S D` · `Space` · `Shift` |
| Aim / Fire / Sniper Scope | Mouse (click to lock) · Left-Click · Right-Click |
| Reload | `R` |
| Throw Grenade (modifiable live!) | `G` (default — rebindable live via mods) |
| Tactical Loadout (AK-47 / M4A1-S / AWP / Nova / Deagle) | `B` or `1`–`5` |
| **Live Game Modifier Console** | `M` |
| Tactical 3D Ping | `V` |
| Plant / Defuse Charge (Breach mode) | `E` |
| Scoreboard / Menu | `Tab` / `Esc` |

---

## Play with ChatGPT (Voice + Live 3D Vision)

ChatGPT uses the `chatgpt-channels-polyfill` Chrome extension from [`mcp-realtime-channels-poc`](https://github.com/infoxicator/mcp-ext-realtime) to bridge `io.modelcontextprotocol/realtime` WebRTC video straight into ChatGPT Voice.

### 1. Expose a Public HTTPS Address

- **Quick local tunnel:** Keep `npm run dev` running and in a second terminal run `cloudflared tunnel --url http://127.0.0.1:8787` (or `ngrok http 8787`).
- **Cloudflare deploy:** `npx wrangler deploy`.

### 2. Load the Extension & Add the MCP Server

1. In `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `extensions/chatgpt-channels-polyfill`. Refresh `chatgpt.com`.
2. In ChatGPT Settings → **Developer mode**, add a custom MCP server pointing to `https://<your-address>/mcp` (no auth).
3. Start a new chat with the Breachpoint server enabled.

### 3. Deploy AGENT-1 & Connect Live 3D Vision

1. Ask ChatGPT: **"Play Breachpoint"** (calls `play_breachpoint`, creates room `ABCD`, and opens AGENT-1's 3D POV App).
2. In the **MCP Channels** panel, click **Connect** so the App displays **ChatGPT sees AGENT-1's 3D POV**.
3. Start **ChatGPT Voice** in the same chat.
4. Click **Play in a new tab** in the App to join the room on AGENT-1's squad (the App keeps streaming 15 fps 3D video even while running in a background tab!).
5. Optional: Click **Join Squad Voice** → **Share ChatGPT's Voice** in your game tab so friends on other devices hear ChatGPT's tactical callouts too.

### Things to Say in Voice While Playing

- *"What zone are you in? Push Mid and watch Long A!"*
- *"Follow me and throw a smoke on A site!"*
- *"Drop a ping where you see enemies!"*
- *"Make it low gravity and switch to Night Ops mode!"*
- *"Make G throw cluster grenades with a 2-second cooldown!"*
- *"Spawn a jump pad in Mid and a defense turret on A site!"*
- *"Switch to Cyber Instagib!"*
- *"Reset the mods back to classic Sunfall!"*

---

## Architecture

```text
ChatGPT Voice ── MCP tools (tactics + live mods) ──► Worker /mcp ──► Durable Object (Arena, 20 Hz)
     ▲                                                                       ▲   ▲
     │ WebRTC 1280×720 15fps 3D POV                               WebSocket  │   │ WebSocket
     └──── extension ◄──── MCP App (Three.js POV + Vision HUD) ──────────────┘   └──► Human Browsers (/room/ABCD)
                                                                                      (3D FPS + Mod Console + Squad Voice)
```

| Folder | Contents |
| --- | --- |
| `shared/` | Sunfall 3D map geometry & A* navgrid, weapon/grenade specs, live mod engine + NL parser, 20 Hz server-authoritative FPS simulation |
| `worker/` | Cloudflare Worker HTTP/MCP router, `Arena` Durable Object, `io.modelcontextprotocol/realtime` extension, MCP tool suite |
| `client/` | Upgraded Three.js renderer (`textures.ts`, `renderer.ts`), Web Audio tactical SFX, minimap & AI Vision HUD, WebRTC stream & squad voice |
| `test/`, `e2e/` | Vitest unit tests + Playwright multiplayer, MCP, WebRTC stream, and real `chatgpt-channels-polyfill` extension tests |

### MCP Tools

- **Session:** `play_breachpoint`, `start_match`
- **Tactical Co-op:** `move_to_zone`, `follow_teammate`, `hold_angle`, `engage_combat`, `throw_grenade`, `select_weapon`, `ping_callout`, `send_radio`, `set_camera_mode` (`first_person` / `tactical_drone`)
- **Live Game Modification:** `modify_game_rules`, `set_atmosphere`, `spawn_map_object`, `clear_map_objects`, `apply_mod_preset`, `reset_mods`

---

## Verification

```bash
npm run verify
```

To also verify against the real `chatgpt-channels-polyfill` Chrome extension:

```bash
POLYFILL_DIR=/path/to/extensions/chatgpt-channels-polyfill npm run test:e2e
```
