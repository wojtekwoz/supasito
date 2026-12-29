import { useEffect } from "react";
import { useStore } from "./store";
import { Board } from "./Board";
import { FEATURE_BOARD } from "../features";
import { Rail } from "./Rail";
import { SessionPane } from "./Session";
import { Preview } from "./Preview";
import { AddSiteDialog, DiffDialog, EnvDialog, PublishDialog, RemoveSiteDialog, RulesDialog, SettingsDialog } from "./Dialogs";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { cx } from "../util";
import { parseRepoLink } from "../repo";

export default function App() {
  const init = useStore((s) => s.init);
  const ready = useStore((s) => s.ready);
  const fatal = useStore((s) => s.fatal);
  const toast = useStore((s) => s.toast);
  const board = useStore((s) => FEATURE_BOARD && s.boardOpen);
  const full = useStore((s) => s.previewFull && !!s.currentSiteId);
  // The floating conversation reacts to these: it fades while picking, moves above the dev log, hides for a capture.
  const picking = useStore((s) => s.picking || s.annotating);
  const devLogOpen = useStore((s) => s.devLogOpen);
  const capturing = useStore((s) => s.capturing);
  useEffect(() => { void init(); }, [init]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (e.key !== "Escape" && document.querySelector(".backdrop")) return;
      // ⌘⇧E toggles the element picker from anywhere.
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "e") {
        const st = useStore.getState();
        const dev = st.currentSiteId ? st.dev[st.currentSiteId] : null;
        if (!st.boardOpen && dev?.status === "ready") { e.preventDefault(); st.setPicking(!st.picking); }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "o") {
        const st = useStore.getState();
        e.preventDefault(); st.setSiteMenuOpen(!st.siteMenuOpen);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "n") {
        const st = useStore.getState();
        // A new session is for talking: a minimised panel comes back for it.
        if (!st.boardOpen && st.currentSiteId) { e.preventDefault(); st.setPanelMin(false); st.newSession(); }
        return;
      }
      // ⌘\ shows the preview at full width, and back. Matched by key position (the US backslash key, unshifted
      // so ⌘| stays free) or by the character, whatever modifiers produced it: on German and French layouts no
      // key at that position produces `\` (it is `#` or a backtick) and the real backslash is ⌥⇧7, which sets
      // shiftKey, so the shift guard applies to the position match only.
      if ((e.metaKey || e.ctrlKey) && ((e.code === "Backslash" && !e.shiftKey) || e.key === "\\")) {
        const st = useStore.getState();
        if (!st.boardOpen && st.currentSiteId) { e.preventDefault(); st.setPreviewFull(!st.previewFull); }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ",") { e.preventDefault(); useStore.getState().setSettingsOpen(true); return; }
      if (e.key === "Escape") {
        // The composer handles its own Escape (closing the slash-command list) and marks the event handled.
        if (e.defaultPrevented) return;
        const st = useStore.getState();
        if (st.diff.open) { st.closeDiff(); return; }
        if (st.rules.open || st.publish.running || st.env.saving || st.addSite.running) return;
        if (st.publish.open && !st.publish.running) { st.setPublishOpen(false); return; }
        if (st.env.open && !st.env.saving) { void st.openEnv(null); return; }
        if (st.addSite.open && !st.addSite.running) { st.openAddSite(false); return; }
        if (st.removing) { st.askRemoveSite(null); return; }
        if (st.siteMenuOpen) { st.setSiteMenuOpen(false); return; }
        if (st.settingsOpen) { st.setSettingsOpen(false); return; }
        if (st.picking) { st.setPicking(false); return; }
        if (st.annotating) { st.setAnnotating(false); return; }
        if (st.boardOpen) return;
        // Nothing else to dismiss: Escape leaves full-width mode, like the arrows in the panel and ⌘\.
        if (st.previewFull && st.currentSiteId) st.setPreviewFull(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ⌘V with a repository link anywhere outside a text field opens Add a site with it (PLAN §8e). The paste event carries
  // what the user just pasted, so no clipboard permission is involved. WebKit may not dispatch `paste` when nothing
  // editable has focus, so a ⌘V that produced no paste event reads the clipboard itself (macOS may show its Paste button).
  useEffect(() => {
    let fallback: ReturnType<typeof setTimeout> | null = null;
    const editable = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable='false'])");
    const offer = (text: string) => {
      const st = useStore.getState();
      if (!parseRepoLink(text) || st.addSite.running || document.querySelector(".backdrop, dialog[open]")) return false;
      st.openAddSite(true, text.trim());
      return true;
    };
    const onPaste = (e: ClipboardEvent) => {
      if (fallback) { clearTimeout(fallback); fallback = null; }
      if (editable(e.target) || editable(document.activeElement)) return;
      if (offer(e.clipboardData?.getData("text/plain") ?? "")) e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "v" || editable(e.target)) return;
      if (fallback) clearTimeout(fallback);
      fallback = setTimeout(() => { fallback = null; void navigator.clipboard?.readText().then(offer).catch(() => {}); }, 80);
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("paste", onPaste); window.removeEventListener("keydown", onKey); if (fallback) clearTimeout(fallback); };
  }, []);

  // Dropping a file anywhere outside the composer must not navigate the window.
  useEffect(() => {
    const block = (e: DragEvent) => { if (!(e.target as HTMLElement | null)?.closest?.(".composer")) { e.preventDefault(); } };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => { window.removeEventListener("dragover", block); window.removeEventListener("drop", block); };
  }, []);

  if (!ready) return <div className="boot">Starting Supasito…</div>;
  if (fatal) return <div className="boot"><div><h2>Supasito couldn’t open your workspace</h2><p>Try opening it again. Your website files are still on your Mac.</p><details><summary>Details</summary>{fatal}</details><button className="btn" onClick={() => location.reload()}>Try again</button></div></div>;
  return (
    <div className={cx("app", board && "on-board", !board && full && "full", picking && "picking", !board && devLogOpen && "devlog", capturing && "capturing")}>
      <ErrorBoundary label="rail"><Rail /></ErrorBoundary>
      {FEATURE_BOARD && board && <ErrorBoundary label="board"><Board /></ErrorBoundary>}
      <ErrorBoundary label="session"><SessionPane /></ErrorBoundary>
      <ErrorBoundary label="preview"><Preview /></ErrorBoundary>
      <AddSiteDialog />
      <EnvDialog />
      <RemoveSiteDialog />
      <PublishDialog />
      <DiffDialog />
      <RulesDialog />
      <SettingsDialog />
      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}
    </div>
  );
}
