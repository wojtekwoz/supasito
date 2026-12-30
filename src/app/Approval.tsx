import { useState } from "react";
import { useStore } from "./store";
import type { Item } from "../agent/transcript";
import { Question, Shield } from "../ui/Icons";
import { cx, relPath } from "../util";

type PermItem = Extract<Item, { kind: "permission" }>;

function actionLabel({ tool_name, input }: PermItem["request"]) {
  if (Array.isArray(input?.files) && input.files.length > 1) return `Change ${input.files.length} files`;
  switch (tool_name) {
    case "Bash": {
      // Only describe the whole command when it matches. A compound command may do more.
      const command = String(input?.command ?? "").trim();
      if (/^(?:(?:pnpm|npm) exec |npx )?tsc --noEmit$/.test(command)) return "Check the site’s code for errors";
      if (/^(?:pnpm|npm|yarn) (?:run )?build$/.test(command)) return "Build the website";
      if (/^(?:pnpm|npm|yarn) (?:run )?test$/.test(command)) return "Run the site’s tests";
      return "Run a command on your Mac";
    }
    case "Write": return "Create or replace a file";
    case "Edit": case "MultiEdit": case "NotebookEdit": return "Edit a file";
    case "Read": return "Read a file";
    case "LS": return "List the contents of a folder";
    case "Glob": return "Find files by name";
    case "Grep": return "Search inside files";
    case "WebFetch": return "Read a web page";
    case "WebSearch": return "Search the web";
    default: return "Use a tool";
  }
}

export function PermissionCard({ item, sessionId }: { item: PermItem; sessionId: string }) {
  const respond = useStore((s) => s.respondPermission);
  const root = useStore((s) => s.sites.find((x) => x.id === s.currentSiteId)?.path ?? "");
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState("");
  const r = item.request;
  const i = r.input || {};
  const [waiting, setWaiting] = useState(false);
  const file = relPath(String(i.file_path ?? ""), root);
  const intent = actionLabel(r);
  const decide = async (allow: boolean) => {
    if (waiting) return;
    setWaiting(true);
    try {
      await respond(sessionId, item.id, allow ? { behavior: "allow", updatedInput: i }
        : { behavior: "deny", message: reason.trim() || "The user declined this action." }, allow ? "allowed" : "denied");
    } finally { setWaiting(false); }
  };
  return (
    <div className="card permission">
      <div className="h"><Shield className="glyph" />{intent}</div>
      <div className="desc">{sessionId.startsWith("codex:") ? "Codex" : "Claude"} is asking for permission{file ? " · " + file : ""}.</div>
      {r.description && r.description !== i.command && <div className="desc">{r.description}</div>}
      <details><summary>Details</summary><div className="cmd">{r.tool_name}{"\n"}{JSON.stringify(i, null, 2)}</div></details>
      {item.status === "pending" ? (
        denying ? (
          <div className="actions" style={{ flexDirection: "column", alignItems: "stretch" }}>
            <input className="text-input" autoFocus placeholder="Tell your assistant why, or what to do instead (optional)" value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void decide(false); }} />
            <div className="actions"><button className="btn sm primary" disabled={waiting} onClick={() => void decide(false)}>Decline</button><button className="btn sm ghost" onClick={() => setDenying(false)}>Back</button></div>
          </div>
        ) : (
          <div className="actions">
            <button className="btn sm primary" disabled={waiting} onClick={() => void decide(true)}>{waiting ? "Sending…" : "Allow once"}</button>
            <button className="btn sm ghost" disabled={waiting} onClick={() => setDenying(true)}>Decline…</button>
          </div>
        )
      ) : (
        <div className="settled">{item.status === "allowed" ? "Allowed" : item.status === "denied" ? "Denied" : "No longer needed (the turn ended)"}</div>
      )}
    </div>
  );
}

type Q = { question: string; header?: string; options: { label: string; description?: string }[]; multiSelect?: boolean };

export function QuestionCard({ item, sessionId }: { item: PermItem; sessionId: string }) {
  const respond = useStore((s) => s.respondPermission);
  const questions = ((item.request.input?.questions as Q[] | undefined) ?? []);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const [waiting, setWaiting] = useState(false);

  const toggle = (q: Q, label: string) => {
    setAnswers((a) => {
      const cur = a[q.question] ?? [];
      if (q.multiSelect) return { ...a, [q.question]: cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label] };
      return { ...a, [q.question]: [label] };
    });
  };
  const complete = questions.every((q) => (answers[q.question]?.length ?? 0) > 0 || (other[q.question] ?? "").trim());
  const submit = async () => {
    if (waiting) return;
    setWaiting(true);
    const out: Record<string, string> = {};
    for (const q of questions) {
      const free = (other[q.question] ?? "").trim();
      const picked = answers[q.question] ?? [];
      out[q.question] = free ? (picked.length ? [...picked, free].join(", ") : free) : picked.join(", ");
    }
    try { await respond(sessionId, item.id, { behavior: "allow", updatedInput: { questions, answers: out } }, "allowed"); }
    finally { setWaiting(false); }
  };

  return (
    <div className="card question">
      <div className="h"><Question className="glyph" />{sessionId.startsWith("codex:") ? "Codex" : "Claude"} has a question</div>
      {questions.map((q) => (
        <div className="q" key={q.question}>
          {q.header && <div className="qh">{q.header}</div>}
          <div>{q.question}</div>
          {q.options.map((o) => (
            <button key={o.label} className={cx("opt", (answers[q.question] ?? []).includes(o.label) && "on")} disabled={waiting || item.status !== "pending"} onClick={() => toggle(q, o.label)}>
              <span><span className="l">{o.label}</span>{o.description && <div className="d">{o.description}</div>}</span>
            </button>
          ))}
          {item.status === "pending" && <input disabled={waiting} className="text-input" placeholder="Or type your own answer" value={other[q.question] ?? ""} onChange={(e) => setOther({ ...other, [q.question]: e.target.value })} />}
        </div>
      ))}
      {item.status === "pending"
        ? <div className="actions"><button className="btn sm primary" disabled={!complete || waiting} onClick={submit}>{waiting ? "Sending…" : "Send answers"}</button></div>
        : <div className="settled">{item.status === "expired" ? "No longer needed (the turn ended)" : "Answered"}</div>}
    </div>
  );
}
