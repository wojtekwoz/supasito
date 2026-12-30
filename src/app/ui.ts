import { DRAFT, useStore } from "./store";

// Match the native default for the mock. The preview log was the previous developer opt-in.
// Keep its key as the single persisted switch, including the old “Show everything” value [].
export const DEFAULT_HIDDEN = ["knobs", "composerPick", "hint", "devLog", "devStatus"];

export function useDeveloperMode(): boolean {
  return useStore((s) => !(s.settings.hidden ?? DEFAULT_HIDDEN).includes("devLog"));
}

export function setDeveloperMode(enabled: boolean) {
  const { settings, setHidden } = useStore.getState();
  const hidden = (settings.hidden ?? DEFAULT_HIDDEN).filter((key) => key !== "devLog");
  return setHidden(enabled ? hidden : [...hidden, "devLog"]);
}

/** Only an explicit New conversation command moves focus. Switching to a site with a draft leaves focus in the rail. */
export function newConversation() {
  const st = useStore.getState();
  if (st.boardOpen || !st.currentSiteId) return;
  st.setPanelMin(false);
  st.newSession();
  queueMicrotask(() => {
    const next = useStore.getState();
    if (next.currentSiteId === st.currentSiteId && next.currentSessionId === DRAFT && !document.querySelector(".backdrop, dialog[open]")) {
      document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus();
    }
  });
}
