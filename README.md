# MCP Realtime Games

Playable co-op and multiplayer browser games built as **MCP Apps** on Cloudflare Workers + Durable Objects to demonstrate **real-time Vision + Live Voice + Bidirectional WebSockets** with `io.modelcontextprotocol/realtime`.

Unlike one-way voice companions that only watch and give advice, ChatGPT both **sees the live game canvas** (WebRTC video, zero cheat telemetry) and **takes real-time actions inside the game over WebSockets** while collaborating with humans over Voice.

## Games

| Folder | Game | Core Loop |
|---|---|---|
| [`games/double-dash`](games/double-dash) | **Double Dash Co-op** | 2 players, 1 kart — Human steers & drifts (P1); ChatGPT rides backseat firing shells, dropping bananas, popping boosts, and swapping items (P2) over WebSocket. |
| [`games/pictionary`](games/pictionary) | **Realtime Voice + Vision Pictionary** | Humans draw while ChatGPT watches live and guesses in voice + WebSocket; on ChatGPT's turn, it streams strokes live onto the shared canvas over WebSocket while humans guess. |
| [`games/among-us`](games/among-us) | **Among Us–Style Social Deduction** | ChatGPT joins the lobby as an independent player with its own private POV camera (Crewmate or Impostor) while friends join via a normal web URL + bot crewmates fill empty seats. |
| [`games/counter-strike`](games/counter-strike) | **Breachpoint (Live-Moddable Tactical FPS)** | Human + AI co-op 3D Counter-Strike on Sunfall — ChatGPT joins your squad as `AGENT-1` with live 3D POV video over WebRTC + Voice callouts, and both humans and ChatGPT can modify physics, weapons, lighting, and 3D map objects live mid-match. |

## Architecture

- **Vision & Voice:** Live game `<canvas>` streamed at ~15 fps over WebRTC (`io.modelcontextprotocol/realtime`) into ChatGPT Voice.
- **Bidirectional Control:** Cloudflare Workers + Durable Objects relay ChatGPT's MCP tool actions over WebSockets to all connected browser clients with live visual ownership indicators and round-trip ACKs.
