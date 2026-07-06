import type { BeholderEvent, SessionsSnapshot } from "../shared/events.ts";

export interface StreamHandlers {
  onEvent: (ev: BeholderEvent) => void;
  onSessions: (snapshot: SessionsSnapshot) => void;
  onStatus: (connected: boolean) => void;
}

/** EventSource wrapper. Auto-reconnect and Last-Event-ID resume come free. */
export function connect(handlers: StreamHandlers): EventSource {
  const es = new EventSource("/api/stream");

  es.addEventListener("sessions", (msg) => {
    handlers.onSessions(JSON.parse(msg.data) as SessionsSnapshot);
  });
  es.addEventListener("ev", (msg) => {
    handlers.onEvent(JSON.parse(msg.data) as BeholderEvent);
  });
  es.onopen = () => handlers.onStatus(true);
  es.onerror = () => handlers.onStatus(false);

  return es;
}
