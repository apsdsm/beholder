import type { AppState } from "../state.ts";

function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("en-GB", { hour12: false });
}

/**
 * M1 view: raw scrolling event table for the selected session.
 * Renders incrementally — only appends rows for unseen events.
 */
export function createEventList(root: HTMLElement, state: AppState): { render: () => void; destroy: () => void } {
  root.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "view";
  const table = document.createElement("table");
  const tbody = document.createElement("tbody");
  table.appendChild(tbody);
  wrap.appendChild(table);
  root.appendChild(wrap);

  let renderedFor: string | null = null;
  let renderedCount = 0;

  function render(): void {
    const session = state.selected;
    if (!session) {
      renderedFor = null;
      renderedCount = 0;
      wrap.innerHTML = `<div class="empty"><div>◉</div><div>waiting for a Claude Code session…</div></div>`;
      return;
    }
    if (renderedFor !== session.info.sessionId) {
      renderedFor = session.info.sessionId;
      renderedCount = 0;
      tbody.innerHTML = "";
      if (!wrap.contains(table)) {
        wrap.innerHTML = "";
        wrap.appendChild(table);
      }
    }
    const stickToBottom = wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 40;
    const events = session.events;
    for (; renderedCount < events.length; renderedCount++) {
      const ev = events[renderedCount]!;
      const tr = document.createElement("tr");
      if (!ev.ok) tr.classList.add("fail");
      if (ev.kind === "prompt") tr.classList.add("prompt-row");
      const label = ev.kind === "other" ? ev.tool : ev.kind;
      tr.innerHTML = `
        <td class="time">${fmtTime(ev.ts)}</td>
        <td class="kind k-${ev.kind}">${escapeHtml(label)}</td>
        <td class="path">${escapeHtml(ev.path ?? "")}</td>
        <td class="detail">${escapeHtml(ev.detail ?? "")}</td>`;
      tbody.appendChild(tr);
    }
    if (stickToBottom) wrap.scrollTop = wrap.scrollHeight;
  }

  function destroy(): void {
    root.innerHTML = "";
  }

  render();
  return { render, destroy };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
