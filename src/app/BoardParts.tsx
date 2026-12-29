import { useEffect, useRef, type ReactNode } from "react";
import type { BoardSite, Change } from "../board";
import { ago } from "../util";
import { Reload } from "../ui/Icons";
import { dispatch } from "./boardStore";

export function SiteLabel({ site }: { site: BoardSite }) {
  return <span className="board-site"><i data-site={site.id} />{site.name}</span>;
}

export function When({ at }: { at: number }) {
  return <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>{ago(at)}</time>;
}

export function Schedule({ card }: { card: Change }) {
  if (!card.cadence) return null;
  return <div className="schedule">
    <span className="chip"><Reload />Preview schedule · {card.cadence} · Manual only</span>
    <span>{card.paused ? "Paused" : card.next && "Next " + new Date(card.next).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
    <div className="board-row">
      <button className="btn sm" disabled={card.stage === "working"} onClick={() => dispatch(card.id, { type: "run" })}>Run now</button>
      <button className="btn sm ghost" onClick={() => dispatch(card.id, { type: "pause" })}>{card.paused ? "Resume" : "Pause"}</button>
    </div>
  </div>;
}

export function BoardModal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="modal board-modal" aria-label={title} onCancel={close}
    onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div><h2>{title}</h2>{children}</div>
  </dialog>;
}
