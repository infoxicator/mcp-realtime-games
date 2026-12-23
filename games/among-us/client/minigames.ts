import type { TaskKind } from "../shared/map";

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const shuffle = <T,>(items: T[]) => items.map((item) => ({ item, rank: Math.random() })).sort((a, b) => a.rank - b.rank).map(({ item }) => item);

type MiniGame = (box: HTMLElement, done: () => void) => void | (() => void);

const wires: MiniGame = (box, done) => {
  const paints = [["Red", "#ff4d5e"], ["Blue", "#4f7dff"], ["Yellow", "#ffd23f"], ["Green", "#3ecf6b"]];
  let chosen: HTMLButtonElement | null = null, joined = 0;
  const column = (side: string) => make("div", { className: "wires" }, ...shuffle(paints).map(([name, paint]) => {
    const button = make("button", { type: "button", textContent: name });
    button.dataset.name = name; button.dataset.side = side; button.style.setProperty("--wire", paint);
    return button;
  }));
  box.append(make("p", { textContent: "Connect the wires: choose one on the left, then the same colour on the right." }), make("div", { className: "pair" }, column("left"), column("right")));
  box.onclick = ({ target }) => {
    const button = (target as HTMLElement).closest("button");
    if (!button?.dataset.side || button.disabled) return;
    if (button.dataset.side === "left") { chosen?.classList.remove("on"); chosen = button; button.classList.add("on"); return; }
    if (chosen?.dataset.name !== button.dataset.name) return;
    chosen!.disabled = button.disabled = true; chosen!.classList.remove("on"); chosen = null;
    if (++joined === paints.length) done();
  };
};

const keypad: MiniGame = (box, done) => {
  const code = String(1000 + Math.floor(Math.random() * 9000));
  let typed = "";
  const screen = make("output", { textContent: "····" });
  const press = (digit: string) => {
    typed = code.startsWith(typed + digit) ? typed + digit : "";
    screen.textContent = typed.padEnd(4, "·");
    screen.classList.toggle("bad", !typed);
    if (typed === code) done();
  };
  box.append(make("p", {}, "Enter the code ", make("b", { textContent: code })), screen,
    make("div", { className: "keys" }, ...[..."1234567890"].map((digit) => make("button", { type: "button", textContent: digit, onclick: () => press(digit) }))));
  const onKey = ({ key }: KeyboardEvent) => { if (/^\d$/.test(key)) press(key); };
  addEventListener("keydown", onKey);
  return () => removeEventListener("keydown", onKey);
};

const align: MiniGame = (box, done) => {
  const goal = 15 + Math.random() * 70;
  const slider = make("input", { type: "range", min: "0", max: "100", value: goal > 50 ? "0" : "100" });
  slider.setAttribute("aria-label", "Position");
  const track = make("div", { className: "goal" }); track.style.setProperty("--goal", `${goal}%`);
  box.append(make("p", { textContent: "Move the slider onto the mark, and let go." }), track, slider);
  slider.onchange = () => { if (Math.abs(Number(slider.value) - goal) < 5) { slider.disabled = true; done(); } };
};

const hold: MiniGame = (box, done) => {
  let since = 0, timer = 0;
  const bar = make("progress", { max: 1, value: 0 }), button = make("button", { type: "button", className: "hold", textContent: "HOLD" });
  const stop = () => { clearInterval(timer); since = 0; bar.value = 0; };
  const start = () => {
    if (since) return;
    since = performance.now();
    timer = window.setInterval(() => { bar.value = (performance.now() - since) / 1800; if (bar.value >= 1) { clearInterval(timer); button.disabled = true; done(); } }, 40);
  };
  button.onpointerdown = (event) => { button.setPointerCapture(event.pointerId); start(); };
  button.onpointerup = button.onpointercancel = stop;
  button.onkeydown = ({ key, repeat }) => { if (!repeat && (key === " " || key === "Enter")) start(); };
  button.onkeyup = stop;
  box.append(make("p", { textContent: "Hold the lever until the bar is full." }), bar, button);
  return () => clearInterval(timer);
};

const targets: MiniGame = (box, done) => {
  let left = 6;
  const field = make("div", { className: "field" }, ...Array.from({ length: left }, (_, index) => {
    const button = make("button", { type: "button", textContent: "✕" });
    button.setAttribute("aria-label", `Target ${index + 1}`);
    button.style.left = `${8 + (index % 3) * 30 + Math.random() * 14}%`; button.style.top = `${8 + Math.floor(index / 3) * 46 + Math.random() * 18}%`;
    button.onclick = () => { button.disabled = true; if (!--left) done(); };
    return button;
  }));
  box.append(make("p", { textContent: "Hit all six targets." }), field);
};

const GAMES: Record<TaskKind, MiniGame> = { wires, keypad, align, hold, targets };

export function playTask(dialog: HTMLDialogElement, title: string, kind: TaskKind, onEnd: (done: boolean) => void) {
  const box = make("div", { className: "game" });
  let finished = false;
  const cleanUp = GAMES[kind](box, () => { finished = true; box.classList.add("won"); setTimeout(() => dialog.close(), 420); });
  dialog.replaceChildren(make("header", {}, make("h2", { textContent: title }), make("button", { type: "button", textContent: "Close", onclick: () => dialog.close() })), box);
  dialog.onclose = () => { cleanUp?.(); onEnd(finished); };
  dialog.showModal();
}
