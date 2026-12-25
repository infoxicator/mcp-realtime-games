import type { ClientMessage, ServerMessage, Trace } from "../shared/protocol";

export interface Link {
  send: (msg: ClientMessage) => void;
  close: () => void;
}

export function connectRoom(
  wsUrl: string,
  options: {
    onOpen: () => void;
    onMessage: (msg: ServerMessage) => void;
    onClose?: () => void;
  },
): Link {
  let socket: WebSocket | null = null;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function open() {
    if (closed) return;
    socket = new WebSocket(wsUrl);
    socket.onopen = () => options.onOpen();
    socket.onmessage = (ev) => {
      try {
        options.onMessage(JSON.parse(String(ev.data)) as ServerMessage);
      } catch {
        // ignore malformed packet
      }
    };
    socket.onclose = () => {
      options.onClose?.();
      if (!closed) timer = setTimeout(open, 1200);
    };
  }

  open();

  return {
    send(msg) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
    },
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      socket?.close();
    },
  };
}

export class TraceLog {
  private entries: Trace[] = [];

  add(trace: Trace) {
    this.entries.push(trace);
    if (this.entries.length > 24) this.entries.shift();
  }

  render(list: HTMLElement) {
    list.innerHTML = "";
    for (const item of [...this.entries].reverse()) {
      const li = document.createElement("li");
      li.className = item.status === "refused" ? "refused" : "ok";
      const left = document.createElement("b");
      left.textContent = `AGENT-1 · ${item.tool}`;
      const mid = document.createElement("span");
      mid.textContent = item.summary;
      const right = document.createElement("em");
      right.textContent = `${item.latencyMs}ms`;
      li.append(left, mid, right);
      list.append(li);
    }
  }
}
