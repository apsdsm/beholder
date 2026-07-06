import { connect } from "./stream.ts";
import { AppState } from "./state.ts";
import { createEventList } from "./views/eventlist.ts";
import { createSwimlanes } from "./views/swimlane/view.ts";
import { createTrailGraph } from "./views/trail/graph.ts";

type ViewName = "events" | "lanes" | "trail";
interface View {
  render: () => void;
  destroy: () => void;
}

const state = new AppState();
const main = document.getElementById("main")!;
const picker = document.getElementById("session-picker") as HTMLSelectElement;
const conn = document.getElementById("conn")!;
const viewSwitch = document.getElementById("view-switch")!;

// View registry — lanes (M2) and trail (M3) slot in here.
const factories: Partial<Record<ViewName, (root: HTMLElement, s: AppState) => View>> = {
  events: createEventList,
  lanes: createSwimlanes,
  trail: createTrailGraph,
};

let currentName: ViewName = "lanes";
let currentView: View = factories.lanes!(main, state);

function switchView(name: ViewName): void {
  const factory = factories[name];
  if (!factory || name === currentName) return;
  currentView.destroy();
  currentName = name;
  currentView = factory(main, state);
  for (const btn of viewSwitch.querySelectorAll("button")) {
    btn.classList.toggle("active", btn.dataset.view === name);
  }
}

viewSwitch.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest("button");
  if (btn?.dataset.view) switchView(btn.dataset.view as ViewName);
});

function renderPicker(): void {
  const options = [...state.sessions.values()]
    .sort((a, b) => b.info.lastEventAt - a.info.lastEventAt)
    .map((s) => {
      const name = s.info.cwd ? (s.info.cwd.split("/").pop() ?? s.info.cwd) : s.info.sessionId.slice(0, 8);
      const started = new Date(s.info.startedAt).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
      const status = s.info.ended ? "○ ended" : "● live";
      const selected = s.info.sessionId === state.selectedId ? " selected" : "";
      return `<option value="${s.info.sessionId}"${selected}>${name} · ${started} · ${s.info.eventCount} ev · ${status}</option>`;
    });
  picker.innerHTML = options.join("") || `<option>no sessions</option>`;
}

picker.addEventListener("change", () => state.select(picker.value));

state.subscribe(() => {
  renderPicker();
  conn.textContent = state.connected ? "● live" : "○ reconnecting…";
  conn.classList.toggle("live", state.connected);
  currentView.render();
});

connect({
  onEvent: (ev) => state.addEvent(ev),
  onSessions: (snap) => state.applySnapshot(snap.sessions),
  onStatus: (ok) => state.setConnected(ok),
});
