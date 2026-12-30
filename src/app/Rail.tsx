import { useState } from "react";
import { DRAFT, useSessionsOfCurrentSite, useStore, usesCodex } from "./store";
import { useBoard } from "./boardStore";
import { FEATURE_BOARD } from "../features";
import { ago, cx } from "../util";
import { Columns, Gear, Plus, Sparkle } from "../ui/Icons";
import { newConversation } from "./ui";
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
  const running = useStore((s) => s.running);
  const transcripts = useStore((s) => s.transcripts);
  const claude = useStore((s) => s.claude);
  const codex = useStore((s) => s.tools?.codex ?? null);
  // a new chat starts on Codex when the default model is a GPT one, or when Claude Code is not installed
  const codexActive = useStore(usesCodex);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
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
              <span>Conversations</span>
              <span className="actions">
                <button className="icon-btn" title="New conversation (⌘N)" aria-label="New conversation" onClick={newConversation}><Plus /></button>
              </span>
            </div>
            <div className="list">
              {currentSessionId === DRAFT && !draftContinues && (
                <button className="row on" aria-current="true" onClick={newConversation}><Sparkle className="glyph" /><span className="t">New conversation</span></button>
              )}
              {!currentSessionId && <div className="empty" role="status">Loading conversations…</div>}
              {(showAll ? sessions : sessions.slice(0, SESSION_CAP)).map((s) => {
                const busy = transcripts[s.id]?.busy;
                const live = !!running[s.id];
                return (
                  <button key={s.id} aria-current={s.id === currentSessionId || s.id === draftContinues || undefined} className={cx("row", (s.id === currentSessionId || s.id === draftContinues) && "on")} onClick={() => void openSession(s.id)} title={s.title}>
                    <span className={cx("status-dot", busy && "busy", !busy && live && "live")} title={busy ? "Assistant working" : live ? "Assistant connected" : undefined} />
                    <span className="t">{s.title}</span>
                    {s.id.startsWith("codex:") && <span className="backend" title="This conversation runs on Codex">GPT</span>}
                    <span className="meta">{ago(s.lastModified)}</span>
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
      <div className="rail-foot">
        {/* the CLI behind the conversation on screen: Codex for a codex: session, Claude Code otherwise */}
        {codexActive ? (
          <>
            <span className={cx("status-dot", codex?.ok ? "live" : "")} />
            <span className="t">{codex?.ok ? `Codex ${codex.version ?? ""}` : "Codex not found"}</span>
          </>
        ) : (
          <>
            <span className={cx("status-dot", claude?.ok ? "live" : "")} />
            <span className="t">{claude?.ok ? `Claude Code ${claude.version ?? ""}` : "Claude Code not found"}</span>
          </>
        )}
        <button className="icon-btn" title="Settings (⌘,)" aria-label="Settings" onClick={() => setSettingsOpen(true)}><Gear /></button>
      </div>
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
