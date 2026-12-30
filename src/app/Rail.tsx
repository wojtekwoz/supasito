import { useState } from "react";
import { DRAFT, useSessionsOfCurrentSite, useStore } from "./store";
import { useBoard } from "./boardStore";
import { FEATURE_BOARD } from "../features";
import { cx } from "../util";
import { Columns, Gear, Plus } from "../ui/Icons";
import { newConversation } from "./ui";
import { agentBlocked } from "./Checklist";
import { Navigation } from "./Navigation";

const SESSION_CAP = 12;
export function Rail() {
  const sites = useStore((s) => s.sites);
  const currentSiteId = useStore((s) => (FEATURE_BOARD && s.boardOpen) ? null : s.currentSiteId);
  const board = useStore((s) => FEATURE_BOARD && s.boardOpen);
  const openBoard = useStore((s) => s.openBoard);
  const reviews = useBoard((s) => FEATURE_BOARD ? s.cards.filter((c) => c.stage === "review" && sites.some((site) => site.id === c.siteId)).length : 0);
  const [showAll, setShowAll] = useState(false);
  const sessions = useSessionsOfCurrentSite();
  // a draft continuing a conversation on the other agent keeps that conversation's row lit, and adds no "New conversation" row
  const draftContinues = useStore((s) => (s.currentSessionId === DRAFT ? s.transcripts[DRAFT]?.overrides.continues ?? null : null));
  const currentSessionId = useStore((s) => s.currentSessionId);
  const openSession = useStore((s) => s.openSession);
  const transcripts = useStore((s) => s.transcripts);
  const disconnected = useStore((s) => agentBlocked(s.tools));
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  // Keep the command palette and site shortcuts available on the full-window welcome screen.
  if (!sites.length && !board) return <Navigation shortcutsOnly />;
  return (
    <aside className="pane rail">
      <div className="titlebar drag" data-tauri-drag-region />
      <Navigation />
      <div className="rail-body">
        {FEATURE_BOARD && <button className={cx("row", "board-link", board && "on")} aria-pressed={board} onClick={() => openBoard()}>
          <Columns className="glyph" />
          <span className="t">Changes Board</span>
          {reviews > 0 && <span className="review-count" title="Ready for review">{reviews}</span>}
        </button>}
        {currentSiteId && (
          <div>
            <div className="section-h">
              <span>Chats</span>
              <button className="new-chat" title="New chat (⌘N)" aria-label="New chat" onClick={newConversation}><Plus />New</button>
            </div>
            <div className="list">
              {currentSessionId === DRAFT && !draftContinues && (
                <button className="row on" aria-current="true" onClick={newConversation}><span className="t">New chat</span></button>
              )}
              {!currentSessionId && <div className="empty" role="status">Loading chats…</div>}
              {(showAll ? sessions : sessions.slice(0, SESSION_CAP)).map((s) => {
                const busy = transcripts[s.id]?.busy;
                return (
                  <button key={s.id} aria-current={s.id === currentSessionId || s.id === draftContinues || undefined} className={cx("row", (s.id === currentSessionId || s.id === draftContinues) && "on")} onClick={() => void openSession(s.id)} title={s.title}>
                    <span className="t">{s.title}</span>
                    {busy && <span className="status-dot busy" role="img" aria-label="Assistant working" />}
                  </button>
                );
              })}
              {sessions.length > SESSION_CAP && (
                <button className="row" onClick={() => setShowAll(!showAll)}><span className="t" style={{ color: "var(--ink-3)" }}>{showAll ? "Show fewer" : `Show ${sessions.length - SESSION_CAP} older`}</span></button>
              )}
            </div>
          </div>
        )}
      </div>
      <UpdateRow />
      <button className="rail-foot" title="Settings (⌘,)" onClick={() => setSettingsOpen(true)}>
        <Gear />Settings
        {disconnected && <span className="status-dot" role="img" aria-label="No assistant connected" title="No assistant connected" />}
      </button>
    </aside>
  );
}

/** One line above the rail's foot when a newer Supasito exists, and only then: what the version is, one button to
 *  take it, one to say not now. The check that finds it is in src-tauri/src/updates.rs; Settings → Updates turns it off. */
function UpdateRow() {
  const update = useStore((s) => s.update);
  const busy = useStore((s) => s.updateBusy);
  const progress = useStore((s) => s.updateProgress);
  const install = useStore((s) => s.installUpdate);
  const dismiss = useStore((s) => s.dismissUpdate);
  if (!update) return null;
  const installing = busy === "installing";
  return (
    <div className="rail-update">
      <span className="t" title={update.notes ?? undefined}>Supasito {update.version} is out</span>
      {installing ? (
        <span className="p">{progress === null ? "Downloading…" : `Downloading ${Math.round(progress * 100)}%`}</span>
      ) : (
        <span className="acts">
          <button className="btn sm primary" onClick={() => void install()}>Update and restart</button>
          <button className="later" title="Ask again when a later version appears" onClick={() => void dismiss()}>Not now</button>
        </span>
      )}
    </div>
  );
}
