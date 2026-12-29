import type { Audit } from "./agentReady";

export type Annotation = {
  id: string;
  siteId: string;
  route: string;
  viewport: "desktop" | "mobile" | "tablet";
  xPct: number;
  yPct: number;
  selector?: string;
  label?: string;
  comment: string;
  status: "pending" | "resolved";
  createdAt: number;
};

export function formatAnnotationsForAgent(annotations: Annotation[]): string {
  const pending = annotations.filter((a) => a.status === "pending");
  if (!pending.length) return "";
  return ["Apply these visual review notes (AFS v1.1). Check each change in the specified view and do not publish.",
    ...pending.map((a, i) => [
      `${i + 1}. ${a.route} · ${a.viewport} · ${a.xPct}% across, ${a.yPct}% down`,
      a.selector && `   Selector: ${a.selector}`,
      a.label && `   Element: ${a.label}`,
      `   Request: ${a.comment}`,
    ].filter(Boolean).join("\n")),
  ].join("\n\n");
}

type Review = { siteName: string; route: string; annotations: Annotation[]; audit: Audit | null; changedFiles: string[] };

export function buildApprovalPacket({ siteName, route, annotations, audit, changedFiles }: Review): string {
  const pending = annotations.filter((a) => a.status === "pending").length;
  const fixes = audit?.checks.filter((c) => !c.passed).map((c) => "- " + c.label) ?? [];
  const files = changedFiles.length ? changedFiles.map((f) => `- \`${f}\``) : ["No file changes reported."];
  return [
    `# ${siteName} · Review for approval`,
    `Before I publish, please check the desktop and mobile layouts for \`${route}\`. Reply “Approved” or send me the page and any changes you’d like.`,
    [`## Review notes · ${pending} open, ${annotations.length - pending} resolved`,
      ...annotations.map((a) => `- [${a.status === "resolved" ? "x" : " "}] ${a.comment} (${a.route} · ${a.viewport})`)].join("\n"),
    [`## AI visibility · optional · ${audit ? audit.score + "/100" : "Not checked"}`, ...fixes].join("\n"),
    ["## Changed files", ...files].join("\n"),
  ].join("\n\n");
}
