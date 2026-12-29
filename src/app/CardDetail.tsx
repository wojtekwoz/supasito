import { useEffect, useRef, useState } from "react";
import { backend, isTauri } from "../backend";
import type { Audit } from "../agentReady";
import { buildApprovalPacket } from "../annotations";
import { stages, type Change } from "../board";
import { previewHtml } from "../boardPreview";
import { publishChecks } from "../publishChecks";
import { Desktop, External, Phone, Send } from "../ui/Icons";
import { copyText, cx } from "../util";
import { BoardModal, Schedule, SiteLabel, When } from "./BoardParts";
import { dispatch } from "./boardStore";
import type { BoardItem } from "./DecisionLog";
import { Preflight } from "./Dialogs";
import { ApprovalSummary } from "./Review";
import { useStore } from "./store";

function Thread({ card }: { card: Change }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [card.messages.length]);
  return <section className="change-thread">
    <h2>Conversation</h2>
    <div ref={ref} className="thread-messages" role="log">
      {card.messages.map((message, i) => <div key={i}>
        <div className="board-row"><strong>{message.author}</strong><When at={message.at} /></div>
        <p>{message.text}</p>
      </div>)}
    </div>
    <form className="board-row" onSubmit={(e) => {
      e.preventDefault();
      if (text.trim()) { dispatch(card.id, { type: "message", text }); setText(""); }
    }}>
      <input className="text-input" aria-label="Follow-up" placeholder={`Message ${card.agent}…`} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn primary" aria-label="Send message" disabled={!text.trim()}><Send /></button>
    </form>
  </section>;
}

function ClientReview({ card }: { card: Change }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const submit = (type: "approve" | "tweak") => {
    dispatch(card.id, { type, text, name });
    setText("");
  };
  return <section className="client-review">
    <h2>{card.approved ? "Client approved" : card.tweak ? "Tweak requested" : card.stage === "review" ? "Awaiting approval" : stages[card.stage]}</h2>
    {card.stage === "review" && <>
      <input className="text-input" placeholder="Your name (optional)" aria-label="Your name" value={name} onChange={(e) => setName(e.target.value)} />
      <textarea className="text-input" placeholder="Comment or tweak (optional for approval)" aria-label="Client comment" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="board-row">
        <button className="btn ghost" disabled={!text.trim()} onClick={() => submit("tweak")}>Request tweak</button>
        <button className="btn primary" disabled={card.approved} onClick={() => submit("approve")}>Approve change</button>
      </div>
    </>}
  </section>;
}

type Device = "desktop" | "phone";
function Comparison({ card, site, viewed }: BoardItem & { viewed: (device: Device) => void }) {
  const [mode, setMode] = useState("Split");
  const [device, setDevice] = useState<Device>("desktop");
  return <section className="comparison">
    <div className="board-row">
      <div className="tabs">{["Before", "After", "Split"].map((label) =>
        <button key={label} aria-pressed={mode === label} className={cx(mode === label && "on")} onClick={() => setMode(label)}>{label}</button>)}</div>
      <div className="tabs push">
        {(["desktop", "phone"] as const).map((d) => <button key={d} title={d === "desktop" ? "Desktop" : "Mobile"} aria-pressed={device === d}
          className={cx(device === d && "on")} onClick={() => { setDevice(d); setMode("After"); }}>{d === "desktop" ? <Desktop /> : <Phone />}</button>)}
      </div>
    </div>
    <div className={cx("frames", device)}>
      {["Before", "After"].filter((label) => mode === "Split" || mode === label).map((label) =>
        <figure key={label}>
          <figcaption>{label}</figcaption>
          <iframe key={device + mode + card.revision} title={label} sandbox="" srcDoc={previewHtml(card, site, label === "After")}
            onLoad={() => { if (label === "After" && card.revision && mode !== "Split") viewed(device); }} />
        </figure>)}
    </div>
  </section>;
}

export function CardDetail({ card, site, close }: BoardItem & { close: () => void }) {
  const [client, setClient] = useState(false);
  const [modal, setModal] = useState<"publish" | "approval" | null>(null);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [viewed, setViewed] = useState<Partial<Record<Device, boolean>>>({});
  const annotations = useStore((s) => s.annotations);
  const dev = useStore((s) => s.dev[site.id]);
  const logs = useStore((s) => s.devLogs[site.id]);
  const notes = annotations.filter((a) => a.siteId === site.id);
  const showToast = useStore((s) => s.showToast);
  const review = card.stage === "review";
  useEffect(() => {
    let active = true;
    void backend().then((api) => api.auditAgentReadiness(site.id)).then((result) => {
      if (active) setAudit(result);
    }).catch(() => { if (active) setAudit(null); });
    return () => { active = false; };
  }, [site.id, card.revision]);
  useEffect(() => { setViewed({}); }, [card.revision]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open], .backdrop, .site-menu")) return;
      if (client) setClient(false); else close();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [client, close]);

  const gate = publishChecks({
    dev: isTauri || dev?.status === "error" ? dev ?? null :
      { siteId: site.id, status: "ready", command: "", port: 0, url: "mock:" },
    logs: logs ?? [], viewed, notes, clientNote: card.tweak, audit, route: card.route,
  });
  const fix = () => { setModal(null); dispatch(card.id, { type: "fix" }); };
  return <div className="detail-scroll">
    <div className="detail-body">
      <div className="board-row detail-nav">
        <button className="btn ghost" onClick={close}>← Back</button>
        <button className="btn push" aria-pressed={client} onClick={() => setClient(!client)}>{client ? "Exit client view" : "Client view"}</button>
        {!client && <button className="btn ghost" onClick={() => void useStore.getState().selectSite(site.id)}>Open site <External /></button>}
      </div>
      {client && <div className="board-row client-note">Preview of a no-login approval link · Local demo
        <button className="btn sm" onClick={async () => {
          const copied = await copyText(`https://preview.example.invalid/change/${encodeURIComponent(card.id)}`);
          showToast(copied ? "Stub link copied. Only this local preview works." : "Couldn’t copy the link.");
        }}>Copy share link (stub)</button>
      </div>}
      <div className="board-row">
        <SiteLabel site={site} />
        {!client && <>
          <span className="chip">{stages[card.stage]}</span><span className="board-agent">{card.agent}</span><When at={card.updated} />
        </>}
        {card.approved && <span className="chip ok">Client approved</span>}
      </div>
      <h1>{card.title}</h1>
      <p className="detail-summary">{card.summary}</p>
      {!client && card.tweak && <p className="client-feedback">Client requested a tweak · {card.tweak}</p>}
      {!client && <div className="board-row detail-actions">
        <Schedule card={card} />
        {card.stage === "todo" && !card.cadence && <button className="btn primary" onClick={() => dispatch(card.id, { type: "start" })}>Start agent</button>}
        {review && <>
          <button className="btn ghost" onClick={fix}>Fix with agent</button>
          <button className="btn" onClick={() => setModal("approval")}>Send for approval</button>
          <button className="btn primary" onClick={() => setModal("publish")}>Publish</button>
        </>}
      </div>}
      <div className="detail-grid">
        <div>
          <Comparison card={card} site={site} viewed={(device) => setViewed((v) => ({ ...v, [device]: true }))} />
          {!client && <div className="file-note">
            {card.revision ? `Preview ${card.revision}` : "Proposed change"} · {card.route}
            {card.files.map((file) => <code key={file}>{file}</code>)}
          </div>}
        </div>
        {client ? <ClientReview card={card} /> : <Thread card={card} />}
      </div>
    </div>
    {modal === "approval" && <ApprovalSummary close={() => setModal(null)}
      packet={[card.title, card.summary, card.tweak && `Open client request · ${card.tweak}`,
        buildApprovalPacket({ siteName: site.name, route: card.route, audit, annotations: notes, changedFiles: card.files })].filter(Boolean).join("\n\n")} />}
    {modal === "publish" && <BoardModal title={`Publish ${site.name}`} close={() => setModal(null)}>
      <Preflight gate={gate} />
      <p>Demo only. This marks the change live on your board without deploying the site.</p>
      <div className="foot">
        <button className="btn ghost" onClick={() => setModal(null)}>Cancel</button>
        {gate.warning && <button className="btn" onClick={fix}>Fix with agent</button>}
        <button className="btn primary" onClick={() => {
          dispatch(card.id, { type: "publish", override: gate.warning }); setModal(null);
        }}>{gate.warning ? "Publish anyway" : "Publish"}</button>
      </div>
    </BoardModal>}
  </div>;
}
