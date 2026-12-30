import { type Audit } from "./agentReady.ts";
import { formatAnnotationsForAgent, type Annotation } from "./annotations.ts";
import type { DevInfo } from "./types";

type Inputs = {
  dev: DevInfo | null;
  logs: string[];
  viewed: { desktop?: boolean; phone?: boolean };
  notes: Annotation[];
  clientNote?: string;
  audit: Audit | null;
  route: string;
};

export function publishChecks({ dev, logs, viewed, notes, clientNote, audit, route }: Inputs) {
  // A subsequent successful compile clears a previous fatal build error.
  let failed = false;
  for (const line of logs) {
    if (/failed to compile|build failed|fatal error|internal server error|module not found|compilation failed/i.test(line)) failed = true;
    else if (/compiled successfully|✓ (compiled|ready)|build succeeded/i.test(line)) failed = false;
  }
  const healthy = dev?.status === "ready" && !failed;
  const both = healthy && viewed.desktop && viewed.phone;
  const view: keyof Inputs["viewed"] | undefined = !healthy || both ? undefined : viewed.phone ? "desktop" : "phone";
  const pending = notes.filter((a) => a.status === "pending");
  const openNotes = pending.length + (clientNote ? 1 : 0);
  const rows = [
    { label: "Local preview", tone: healthy ? "ok" : "err", detail: failed ? "Preview error" : healthy ? "Preview running" : "Preview unavailable" },
    { label: "Production build", tone: "unknown", detail: "Not checked locally" },
    { label: "Mobile and desktop", view, tone: both ? "ok" : "warn", detail: both ? "Both viewed" : !healthy ? "Not checked" : viewed.desktop ? "Check mobile" : viewed.phone ? "Check desktop" : "Check both views" },
    { label: "Review notes", tone: openNotes ? "warn" : "ok", detail: openNotes ? `${openNotes} pending` : "None open" },
    { label: "AI visibility · optional", tone: audit?.status === "ready" ? "ok" : audit?.status === "not-ready" ? "err" : "warn", detail: audit ? audit.score + "/100" : "Not checked" },
  ];

  const prompt = [
    "Prepare this site for review. Do not commit, push or publish.",
    !healthy && "Diagnose and fix the local preview or build failure. Check the project's build script and verify the fix.",
    !both && `Check ${route} at phone and desktop widths and fix any clipping or overflow.`,
    formatAnnotationsForAgent(pending),
    clientNote && `Client feedback on ${route} · ${clientNote}`,
    "Tell me what changed and what I still need to check in the preview.",
  ].filter(Boolean).join("\n\n");
  return { rows, warning: rows.some((row) => row.tone === "err" || row.tone === "warn"), repairable: !healthy || !both || openNotes > 0, prompt, review: { readiness: false, checkViews: !both, noteIds: pending.map((a) => a.id) } };
}
