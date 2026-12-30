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

export function publishChecks({ dev, logs, viewed, notes, clientNote, route }: Inputs) {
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
  const previewError = failed || dev?.status === "error";
  const viewDetail = both ? "Both views checked"
    : !healthy ? "Check both views when the preview is running"
    : viewed.desktop ? "You haven't checked the mobile view yet"
    : viewed.phone ? "You haven't checked the desktop view yet"
    : "You haven't checked either view yet";
  const rows = [
    { label: "Local preview", tone: healthy ? "ok" : "err", detail: previewError ? "Preview error" : healthy ? "Preview is running" : "Preview unavailable" },
    { label: "Mobile and desktop", view, tone: both ? "ok" : "warn", detail: viewDetail },
    { label: "Review notes", tone: openNotes ? "warn" : "ok", detail: openNotes ? `${openNotes} pending` : "No open review notes",
      message: `${openNotes} open review note${openNotes === 1 ? "" : "s"}` },
  ];
  const issues = rows.filter((row) => row.tone === "err" || row.tone === "warn");
  const summary = healthy && !openNotes
    ? "Preview is running · Everything else looks ready"
    : rows.filter((row) => row.tone === "ok").map((row) => row.detail).join(" · ");

  const prompt = [
    "Prepare this site for review. Do not commit, push or publish.",
    !healthy && "Diagnose and fix the local preview or build failure. Check the project's build script and verify the fix.",
    !both && `Check ${route} at phone and desktop widths and fix any clipping or overflow.`,
    formatAnnotationsForAgent(pending),
    clientNote && `Client feedback on ${route} · ${clientNote}`,
    "Tell me what changed and what I still need to check in the preview.",
  ].filter(Boolean).join("\n\n");
  return {
    rows, issues, summary, warning: issues.length > 0,
    repairable: previewError || openNotes > 0, prompt,
    review: { readiness: false, checkViews: !both, noteIds: pending.map((a) => a.id) },
  };
}
