import type { ClientMessage, ServerMessage, Trace } from "../shared/protocol";

export interface Link { send: (message: ClientMessage) => void; close: () => void; readonly open: boolean }

/** A socket to a room. It connects again by itself, until the server says that there is no point. */
export function connect(url: string, options: { hello: () => ClientMessage; onMessage: (message: ServerMessage) => void; onState: (open: boolean) => void }): Link {
  let socket: WebSocket | undefined, ended = false, tries = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const acked = new Set<number>();
  function begin() {
    const current = socket = new WebSocket(url);
    current.onopen = () => { tries = 0; current.send(JSON.stringify(options.hello())); options.onState(true); };
    current.onmessage = ({ data }) => {
      const message = JSON.parse(data as string) as ServerMessage;
      if (message.type === "error" && message.fatal) ended = true;
      // Proves that ChatGPT's action has reached this page.
      if (message.type === "trace" && !message.trace.acks && !acked.has(message.trace.id)) {
        acked.add(message.trace.id);
        current.send(JSON.stringify({ type: "ack", id: message.trace.id } satisfies ClientMessage));
      }
      options.onMessage(message);
    };
    current.onclose = () => {
      if (current !== socket) return;
      options.onState(false);
      if (!ended) timer = setTimeout(begin, Math.min(5000, 400 * 2 ** tries++));
    };
  }
  begin();
  return {
    send(message) { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); },
    close() { ended = true; clearTimeout(timer); socket?.close(1000); },
    get open() { return socket?.readyState === WebSocket.OPEN; },
  };
}

export class TraceLog {
  readonly items = new Map<number, Trace>();
  add(trace: Trace) {
    this.items.set(trace.id, trace);
    for (const id of this.items.keys()) if (this.items.size > 30) this.items.delete(id); else break;
  }
  clear() { this.items.clear(); }

  /** `cover`: this page is on a screen that the people in the room can see. */
  render(box: HTMLElement, cover = false) {
    const rows = [...this.items.values()].slice(-7).reverse().map((trace) => {
      const row = document.createElement("li");
      const isHidden = trace.hidden || cover && !["vote", "send_chat"].includes(trace.tool);
      row.className = isHidden ? "is-hidden" : trace.status;
      const what = Object.assign(document.createElement("b"), { textContent: isHidden ? "ChatGPT · ••••••" : `ChatGPT · ${trace.detail || trace.tool.toUpperCase().replace("_", " ")}` });
      const how = Object.assign(document.createElement("span"), {
        textContent: `MCP → room ${trace.toRoomMs} ms → ${trace.clients} screens · ${trace.acks}/${trace.clients} ACK${trace.ackMs === null ? "" : ` · ${trace.ackMs} ms`}`,
      });
      row.append(what, how);
      return row;
    });
    if (!rows.length) rows.push(Object.assign(document.createElement("li"), { textContent: "Waiting for ChatGPT's first order…" }));
    box.replaceChildren(...rows);
  }
}
