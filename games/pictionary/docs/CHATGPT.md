# Play with ChatGPT Voice

You need Chrome on a computer, and a ChatGPT plan with Voice and developer mode for MCP servers.

## Set up once

1. **The extension.** ChatGPT has no `realtime` support, so a Chrome extension adds it. Get [mcp-ext-realtime](https://github.com/infoxicator/mcp-ext-realtime) on the branch `feat/chatgpt-proactive-voice`: it has "Let ChatGPT speak first", which this game needs. In `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select `extensions/chatgpt-channels-polyfill`. Refresh chatgpt.com.
2. **A public address.** Run `npm run chatgpt`. It uses `cloudflared`, or else `ngrok`, and prints the address. It uses a development build, because tldraw needs a [licence key](../README.md#the-tldraw-licence) for anything else. That is for your own tests. Get a key before other people play.
3. **The MCP server.** In ChatGPT's settings, turn on developer mode, and add `https://<address>/mcp` without authentication.

The address of a tunnel changes each time, so the server in ChatGPT has to change with it.

## Start a game

1. In a new chat, say: **"Open Doodle Duplex."**
2. **MCP Channels** at the bottom right shows that the game asks for a connection. Click **Attach**. The game then shows **Sees the canvas** in green.
3. In the same panel, tick **Let ChatGPT speak first**. Voice only answers, so the game has to send it short messages, such as "The drawing has changed. Look at your video again". You see them in the chat, and each one counts as a message on your plan.
4. Start **Voice**.
5. Click **Run link test** (next section), then **Start game**. Friends open the link from the lobby.

If ChatGPT asks before it uses a tool, allow it for the whole chat. A question in the middle of a round costs time.

Keep the game visible. Chrome slows down hidden pages, and the video stops.

## Does Voice really use the tools in a call?

OpenAI does not say whether Voice on the web can call custom MCP servers in every plan. **Run link test** answers it in ten seconds:

1. The game puts a random three-digit number into the video, and asks ChatGPT for it. No message or tool names the number.
2. ChatGPT has to read it from the video and call `link_check` during the call.
3. **Plays with tools** turns green when the right number arrives. That proves both directions at once.

| What happens | What it means |
| --- | --- |
| Green | Both directions work |
| ChatGPT says the right number, and nothing turns green | It sees the video, but Voice cannot call the tool. Check that the server is on in this chat, and look for a question to allow it |
| ChatGPT says a wrong number, or that it sees nothing | The video does not arrive. The panel shows how many frames it sent. Attach again during the call |
| ChatGPT says nothing | **Let ChatGPT speak first** is off, or there is text in the message box |

If Voice cannot call tools, ChatGPT can still see and guess out loud, but nothing it says gets into the game.

## Check it with the real ChatGPT

- [ ] The link test turns green.
- [ ] You draw. ChatGPT guesses out loud, and `← WS Cmd: submit_guess(…)` appears with an ACK.
- [ ] It never knows the word before you have drawn something.
- [ ] On its turn, it calls `start_drawing` without saying the word, and its cyan pen draws.
- [ ] You say the answer. It calls `check_spoken_guess`, and you get the points.
- [ ] A friend on a phone sees the same strokes and can guess.

## A clip without sound

One round of 45 seconds is enough. Choose **1** round, draw something simple, and record the canvas with the panel below it. Amber is you, and cyan is ChatGPT.

## Good to know

- **The canvas goes away after five seconds:** tldraw needs a licence key for this address.
- **Do not share the tab with ChatGPT.** Some versions of the extension have **Show the App to Voice**. That would show it your word.
- **Do not open the `start_drawing` call in the chat** when you want to guess: its result has the word.
- Sound effects are off inside ChatGPT, because your microphone would pick them up.
- After you change the game, raise `WIDGET_VERSION` in `worker/mcp.ts` and refresh the server in ChatGPT, which keeps a copy of the page.
- **Game in another tab:** create a room on the web page, and open **Connect from another tab** in the lobby. The extension finds the newest room that somebody hosts from your network. On a shared network, that can be somebody else's.
