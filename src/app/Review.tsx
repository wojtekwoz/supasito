import { dialogFocus } from "../ui/dialogFocus";
import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { auditPrompt } from "../agentReady";
import { buildApprovalPacket, formatAnnotationsForAgent, type Annotation } from "../annotations";
import { uid } from "../agent/transcript";
import { Bubble } from "../ui/Icons";
import { cx } from "../util";
import { useSession, useSite, useStore } from "./store";

function useEscape(active: boolean, close: () => void) {
  useEffect(() => {
    if (!active) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog.navigator[open]")) { event.preventDefault(); close(); }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [active, close]);
}

export function ReviewTools({ ready }: { ready: boolean }) {
  const annotating = useStore((s) => s.annotating);
  const setAnnotating = useStore((s) => s.setAnnotating);
  const audit = useStore((s) => s.audit);
  const error = useStore((s) => s.auditError);
  const refresh = useStore((s) => s.refreshAudit);
  const send = useStore((s) => s.send);
  const busy = useSession()?.busy;
  const [checking, setChecking] = useState(false);
  const check = () => { setChecking(true); void refresh().finally(() => setChecking(false)); };
  const [top, setTop] = useState(0);
  const open = top > 0;
  useEscape(open, () => setTop(0));
  const tone = !audit ? "" : audit.status === "ready" ? "ok" : audit.status === "needs-work" ? "warn" : "err";
  return (
    <>
      <button className={cx("btn sm ghost annotate", annotating && "on")} aria-pressed={annotating} disabled={!ready}
        onClick={() => setAnnotating(!annotating)}><Bubble />Annotate</button>
      <button id="visibility-trigger" className={cx("chip toggle visibility", tone)} aria-haspopup="dialog" aria-expanded={open} onClick={(e) => { e.currentTarget.focus(); check(); setTop(e.currentTarget.getBoundingClientRect().bottom + 8); }}>
        AI visibility <span>{audit ? audit.score + "/100" : error ? "—" : "…"}</span>
      </button>
      {open && createPortal(<div className="audit-shade" onMouseDown={(e) => { if (e.target === e.currentTarget) setTop(0); }}>
        <div ref={dialogFocus} aria-modal="true" className="audit-pop" style={{ top, maxHeight: `calc(100vh - ${top + 12}px)` }} role="dialog" aria-label="AI visibility">
          <h2>AI visibility {audit && <span>{audit.score}/100</span>}</h2>
          <p role="status">{checking ? "Checking local files…" : error ? "Couldn’t read this site’s files. Check that the folder is available." : "Based on local files. Generated pages may differ."}</p>
          {audit?.checks.map((check) => (
            <div className="review-check" key={check.id}>
              <span role="img" aria-label={check.passed ? "Passed" : "Needs attention"} className={cx("status-dot", check.passed ? "ok" : ["robots", "content"].includes(check.id) ? "err" : "warn")} />
              <div>{check.label}<small>{check.explanation}</small>{!check.passed && <small className="unconfirmed">{check.id === "robots" ? "Access is blocked or couldn’t be verified." : "Couldn’t confirm this in the local files."}</small>}</div>
            </div>
          ))}
          <div className="foot">
            <button className="btn ghost" onClick={() => setTop(0)}>Close</button>
            {error && <button className="btn primary" disabled={checking} onClick={check}>Try again</button>}
            {audit && audit.checks.some((c) => !c.passed && c.id !== "robots") && <button className="btn primary" disabled={busy || checking} onClick={() => {
              setTop(0); void send(auditPrompt(audit), { readiness: true });
            }}>{busy ? "Agent working…" : "Ask agent to fix"}</button>}
          </div>
        </div>
      </div>, document.body)}
    </>
  );
}

type Frame = RefObject<HTMLIFrameElement | null>;
const pct = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 10000) / 100;

/** Coordinates are percentages of the page, including the part scrolled out of view. */
export function Pins({ frame, notes }: { frame: Frame; notes: Annotation[] }) {
  const siteId = useStore((s) => s.currentSiteId)!;
  const route = useStore((s) => s.previewPath);
  const viewport = useStore((s) => s.device === "phone" ? "mobile" : s.device);
  const active = useStore((s) => s.annotating);
  const add = useStore((s) => s.addNote);
  const update = useStore((s) => s.updateNote);
  const [page, setPage] = useState({ height: 0, scroll: 0 });
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const shown = notes.filter((a) => a.route === route && a.viewport === viewport && (active || a.status === "pending"));
  const current = draft ?? shown.find((a) => a.id === selected);
  const close = () => { setDraft(null); setSelected(null); };
  useEscape(!!current, close);
  const tracking = active || shown.length > 0;
  useEffect(() => {
    if (!tracking) return;
    const win = frame.current?.contentWindow;
    const onMessage = (e: MessageEvent) => {
      const d = e.data;
      if (e.source !== win || d?.source !== "open-picker") return;
      if (d.type === "review-size" && Number.isFinite(d.height) && Number.isFinite(d.scroll)) setPage({ height: d.height, scroll: d.scroll });
      if (d.type === "review-target" && typeof d.selector === "string" && typeof d.label === "string") {
        setDraft((a) => a && a.id === d.id ? { ...a, selector: d.selector, label: d.label } : a);
      }
    };
    window.addEventListener("message", onMessage);
    win?.postMessage({ source: "open-host", type: "review", active: true }, "*");
    return () => {
      window.removeEventListener("message", onMessage);
      win?.postMessage({ source: "open-host", type: "review", active: false }, "*");
    };
  }, [frame, tracking]);
  const position = (a: Annotation) => ({
    left: a.xPct + "%", top: page.height ? (page.height * a.yPct / 100 - page.scroll) + "px" : a.yPct + "%",
  });
  const at = current && position(current);
  return (
    <div className={cx("pin-layer", active && "active")} onWheel={(e) => {
      if (active && !current) frame.current?.contentWindow?.postMessage({ source: "open-host", type: "review-scroll", delta: e.deltaY }, "*");
    }} onClick={(e) => {
      if (e.target !== e.currentTarget || !active) return;
      if (current) { close(); return; }
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      const id = uid("pin");
      setDraft({ id, siteId, route, viewport, xPct: pct(x / rect.width), yPct: pct((y + page.scroll) / (page.height || rect.height)),
        status: "pending", createdAt: Date.now(), comment: "" });
      frame.current?.contentWindow?.postMessage({ source: "open-host", type: "review-target", id, x, y }, "*");
    }}>
      {shown.map((a) => <button key={a.id} className={cx("pin", a.status)} style={position(a)} title={a.comment}
        onClick={() => { setDraft(null); setSelected(selected === a.id ? null : a.id); }}>{notes.indexOf(a) + 1}</button>)}
      {draft && <span className="pin" style={position(draft)}>{notes.length + 1}</span>}
      {current && at && <div className="pin-editor" style={{
        left: `clamp(6px, ${at.left} - 24px, 100% - min(272px, 100% - 6px))`,
        top: `clamp(6px, ${at.top} + 18px, 100% - ${draft ? 88 : 144}px)`,
      }}>
        {draft ? <form onSubmit={(e) => { e.preventDefault(); if (draft.comment.trim()) { add({ ...draft, comment: draft.comment.trim() }); close(); } }}>
          <input className="text-input" autoFocus aria-label="Review note" placeholder="What should change?" value={draft.comment}
            onChange={(e) => setDraft({ ...draft, comment: e.target.value })} />
          <div className="foot"><button className="btn ghost sm" type="button" onClick={close}>Cancel</button>
            <button className="btn primary sm" disabled={!draft.comment.trim()}>Save note</button></div>
        </form> : <>
          <p>{current.comment}</p>
          <div className="foot">
            <button className="btn sm ghost" onClick={() => { update(current.id, "delete"); close(); }}>Delete</button>
            <button className="btn sm" onClick={close}>Close</button>
            <button className="btn sm primary" onClick={() => { update(current.id, current.status === "resolved" ? "pending" : "resolved"); close(); }}>
              {current.status === "pending" ? "Resolved" : "Reopen"}
            </button>
          </div>
        </>}
      </div>}
    </div>
  );
}

export function ReviewFooter({ notes, ready }: { notes: Annotation[]; ready: boolean }) {
  const active = useStore((s) => s.annotating);
  const send = useStore((s) => s.send);
  const busy = useSession()?.busy;
  const [approval, setApproval] = useState(false);
  const [list, setList] = useState(false);
  const update = useStore((s) => s.updateNote);
  useEscape(list, () => setList(false));
  const pending = notes.filter((a) => a.status === "pending");
  const sendNotes = (items: Annotation[]) => {
    setList(false);
    void send(formatAnnotationsForAgent(items), { noteIds: items.map((a) => a.id) });
  };
  return (
    <div className="review-footer">
      {active && <span className="note-hint">Click anywhere on the preview to pin a note · Press Esc when done</span>}
      <button className="btn sm ghost" onClick={() => setList(true)}><Bubble />Review notes{pending.length > 0 && " · " + pending.length + " open"}</button>
      {pending.length > 0 && <button className="btn sm" disabled={busy} onClick={() => sendNotes(pending)}>Send all to agent</button>}
      <button className="btn sm ghost" onClick={() => setApproval(true)}>Copy review summary</button>
      {list && createPortal(<div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setList(false); }}>
        <div ref={dialogFocus} className={cx("modal", !notes.length && "empty-notes")} aria-modal="true" role="dialog" aria-label="Review notes">
          <h2>Review notes{!!notes.length && <span>{pending.length} open</span>}</h2>
          {!notes.length && <p>{ready ? "Pin a note to the part of the page you want to change." : "Once the preview is ready, choose Annotate to pin a note to the page."}</p>}
          {notes.map((a) => <div key={a.id} className="review-note">
            <small>{a.route} · {a.viewport} · {a.status === "resolved" ? "Resolved" : "Open"}</small>
            <p>{a.comment}</p>
            <button className="btn sm" onClick={() => {
              setList(false);
              useStore.setState({ device: a.viewport === "mobile" ? "phone" : a.viewport, navigateRequest: { path: a.route, seq: Date.now() } });
            }}>View page</button>
            {a.status === "pending" && <button className="btn sm" disabled={busy} onClick={() => sendNotes([a])}>Send to agent</button>}
            <button className="btn sm ghost" onClick={() => update(a.id, a.status === "pending" ? "resolved" : "pending")}>{a.status === "pending" ? "Resolve" : "Reopen"}</button>
          </div>)}
          <div className="foot">
            <button className="btn ghost" onClick={() => setList(false)}>Done</button>
            {ready && !notes.length && <button className="btn primary" onClick={() => { setList(false); useStore.getState().setAnnotating(true); }}>Annotate preview</button>}
          </div>
        </div>
      </div>, document.body)}
      {approval && createPortal(<ApprovalPacket notes={notes} close={() => setApproval(false)} />, document.body)}
    </div>
  );
}

function ApprovalPacket({ notes, close }: { notes: Annotation[]; close: () => void }) {
  const site = useSite()!;
  const route = useStore((s) => s.previewPath);
  const audit = useStore((s) => s.audit);
  const git = useStore((s) => s.git[site.id]);
  useEffect(() => {
    void useStore.getState().refreshGit(site.id);
    void useStore.getState().refreshAudit();
  }, [site.id]);
  const packet = buildApprovalPacket({ siteName: site.name, route, annotations: notes, audit, changedFiles: git?.files ?? [] });
  return <ApprovalSummary packet={packet} close={close} />;
}

export function ApprovalSummary({ packet, close }: { packet: string; close: () => void }) {
  const [copied, setCopied] = useState(false);
  const summary = useRef<HTMLTextAreaElement>(null);
  useEscape(true, close);
  const copy = async () => {
    try { await navigator.clipboard.writeText(packet); setCopied(true); }
    catch {
      summary.current?.select();
      if (document.execCommand("copy")) setCopied(true);
      else useStore.getState().showToast("Summary selected. Press ⌘C to copy.");
    }
  };
  return <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div ref={dialogFocus} className="modal" aria-modal="true" role="dialog" aria-label="Copy review summary">
      <h2>Copy review summary</h2>
      <p>Copy this message and include a preview link or screenshots when you share it. Nothing is sent automatically.</p>
      <textarea className="rules" aria-label="Approval summary" readOnly value={packet} ref={summary} />
      <div className="foot">
        <button className="btn ghost" onClick={close}>Close</button>
        <button className="btn primary" data-initial onClick={() => void copy()}>{copied ? "Copied" : "Copy review summary"}</button>
      </div>
    </div>
  </div>;
}
