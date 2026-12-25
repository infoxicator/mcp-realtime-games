# Breachpoint

A multiplayer, **live-moddable 3D Counter-Strike–style FPS** on Cloudflare Durable Objects where **ChatGPT joins your squad as `AGENT-1`** — seeing its own live 3D first-person POV over **MCP Realtime (`io.modelcontextprotocol/realtime`) WebRTC video**, coordinating over **ChatGPT Voice**, and modifying the game's physics, weapons, lighting, and 3D arena **live while you play**.

- **Upgraded 3D Sunfall Arena & Classic Counter-Strike Models:** Three.js WebGL with gradient sky domes, curved stone archways, playable elevated **A & B Balconies** with stone staircases, striped Mediterranean market awnings, string lights, A-Site Bell Tower & B-Site Radar Mast landmarks, organic sand/travertine ground, realistic skinned **CT** (navy camo, PASGT-style helmet, plate carrier) and **T** (balaclava, field jacket, AK chest rig) operators with simulated cloth folds, baked textures and run / strafe / crouch / aim / reload / death animation, matching first-person sleeves and gloves, Blender-modeled `M4A1-S`, `AK-47`, `Deagle`, `AWP`, `M3`, `RPG-7` and `Plasma Katana`, each with hands fitted to its own grip, persistent bullet impact decals, sparks, layered 7-puff volumetric smoke, and spatial Web Audio SFX.
- **Composable Live Mid-Match Modification:** Type multi-clause requests in the **Live Mod Console (`M`)** (*"build a ramp here and give me a rocket launcher"*, *"add a trampoline"*, *"make everyone tiny"*, *"put stairs to the roof"*, *"bind q to grenade"*, *"remove turrets"*, *"undo"*) or ask ChatGPT out loud in Voice. Supports crosshair-relative 3D geometry placement, personal player upgrades, holographic materialization animations, smooth lighting transitions, and shared mod history with one-click Undo.
- **Zero-Cheat Human + AI Collaboration:** Friends join `/room/ABCD` on AGENT-1's co-op squad (joining mid-match never interrupts an ongoing game) with team-scoped WebRTC voice chat, radio, and 3D pings. ChatGPT watches AGENT-1's live 1280×720 15 fps 3D POV stream with zero-cheat line-of-sight & smoke occlusion (fading `?` last-seen radar markers), auto-ranging grenades, persistent teammate escort, and proactive rate-limited Voice callouts.

![Breachpoint Sunfall 3D FPS view](docs/sunfall-fps.png)

| Live Mid-Match Modification (Sunset + Crosshair Ramp + Jump Pad + Personal RPG-7) | AGENT-1's Live 3D POV Stream (MCP App → ChatGPT Voice) |
| --- | --- |
| ![Live mid-match modification](docs/sunset-mod.png) | ![AGENT-1 3D POV](docs/ai-pov.png) |

---

## Play on Your Computer

Requires Node 22 or later.

```bash
cd games/counter-strike
npm install
npm run dev
```

Open **<http://127.0.0.1:8787>**, copy the `/room/ABCD` invite link for friends, and click **Play**. Bots automatically fill empty seats so one human + AI (or a full squad of friends) can jump straight in.

### Controls

| Action | Key |
| --- | --- |
| Move / Jump / Crouch | `W A S D` · `Space` · `Shift` |
| Aim / Fire / Sniper Scope | Mouse (click to lock) · Left-Click · Right-Click |
| Reload | `R` |
| Throw Grenade (modifiable live!) / Throw Tactical Smoke | `G` (rebindable via mods) · `F` (instant Smoke) |
| Weapons (AK-47 / M4A1-S / AWP / Nova / Deagle / RPG-7 / Plasma Katana) | `B` or `1`–`7` |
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

### 3. Deploy AGENT-1, Connect Live Vision & Verify Voice Tools

1. Ask ChatGPT: **"Play Breachpoint"** (calls `play_breachpoint`, creates room `ABCD`, and opens AGENT-1's 3D POV App).
2. In the **MCP Channels** panel, click **Connect** (and optionally enable **Let ChatGPT speak first** for proactive callouts). The App readiness bar turns green on **1. Vision: Live 15fps**.
3. Start **ChatGPT Voice** in the same chat and run the quick readiness check: ask **"What landmark do you see? Ping Mid."** Confirm **2. Tool verified** lights up green in the App (if Voice cannot invoke custom MCP tools on your plan, you can still talk in Voice and type orders in chat).
4. Click **Play in a new tab** in the App to join AGENT-1's squad (the App keeps streaming 15 fps 3D video even in a background tab).
5. Optional: Click **Join Squad Voice** → **Share ChatGPT's Voice** in your game tab so squadmates hear ChatGPT too.

### Things to Say in Voice While Playing

- *"Can you see anyone on A Balcony? Mark them!"*
- *"Build us a ramp right where I'm looking and give me a rocket launcher!"*
- *"Smoke Bombsite A and follow me in!"*
- *"Add a trampoline in Mid and make everyone tiny!"*
- *"Give me a laser sword and switch to Sunset!"*
- *"Undo that last mod!"*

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
- **Live Game Modification:** `apply_live_mod` (atomic multi-part Voice mod), `modify_game_rules`, `modify_player`, `set_atmosphere`, `spawn_map_object`, `clear_map_objects`, `apply_mod_preset`, `undo_last_mod`, `reset_mods`

---

## Verification

```bash
npm run verify
```

To also verify against the real `chatgpt-channels-polyfill` Chrome extension:

```bash
POLYFILL_DIR=/path/to/extensions/chatgpt-channels-polyfill npm run test:e2e
```

## Character and weapon art

![CT and T operators in Sunfall](docs/characters.png)

`scripts/characters/build.sh` rebuilds everything in `assets/` with Blender 5.2+: it rigs the base body, simulates the clothing, models the gear, bakes a 2K color and 1K normal atlas per team, fits both hands to every weapon (the palm slides in and each finger closes until it touches the mesh), animates the rig and compresses the result. Each weapon carries a marker at the end of its barrel, which is where the game draws muzzle flashes and starts tracers. It takes about a minute. `client/soldiers.ts` loads the assets and drives the animation.

The base anatomy is the CC0 *Realistic Male Body* by Dan Ulrich from Blender Studio's [Human Base Meshes](https://www.blender.org/download/demo-files/#assets). Clothing, gear, weapons, textures and animation are original; no Valve assets are used.
