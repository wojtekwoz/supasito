import assert from "node:assert/strict";
import { buildApprovalPacket, formatAnnotationsForAgent, type Annotation } from "./annotations.ts";
import { auditAgentReadiness } from "./agentReady.ts";
import { publishChecks } from "./publishChecks.ts";

const hero: Annotation = { id: "1", siteId: "demo", route: "/", viewport: "desktop", xPct: 25.5, yPct: 40,
  selector: "main > h1", label: "Welcome", comment: "Shorten this", status: "pending", createdAt: 1 };
const pricing: Annotation = { ...hero, id: "2", route: "/pricing", viewport: "mobile", selector: undefined,
  label: undefined, comment: "Show the price", createdAt: 2 };
const done: Annotation = { ...hero, id: "3", status: "resolved", comment: "Update hours" };
const annotations = [hero, done, pricing];
const prompt = formatAnnotationsForAgent(annotations);
assert.match(prompt, /1\. \/ · desktop · 25.5% across, 40% down/);
assert.match(prompt, /main > h1/);
assert.match(prompt, /Welcome/);
assert.match(prompt, /Shorten this/);
assert.match(prompt, /2\. \/pricing · mobile/);
assert.match(prompt, /Show the price/);
assert.doesNotMatch(prompt, /Update hours|undefined/);
assert.equal(formatAnnotationsForAgent([done]), "");
const audit = auditAgentReadiness({ llms: false, sitemap: true, robots: "User-agent: *\nAllow: /", pages: [] });
const packet = buildApprovalPacket({ siteName: "Bakery", route: "/pricing", annotations, audit, changedFiles: ["src/index.html"] });
for (const text of ["Bakery", "/pricing", "2 open, 1 resolved", "[x] Update hours", "[ ] Show the price", "33/100", "llms.txt", "src/index.html"]) {
  assert.ok(packet.includes(text), text);
}
assert.doesNotMatch(packet, /sitemap\.xml|demo|undefined/);
const empty = buildApprovalPacket({ siteName: "Bakery", route: "/", annotations: [], audit: null, changedFiles: [] });
assert.match(empty, /No file changes reported/);
assert.match(empty, /Not checked/);

const dev = { siteId: "demo", port: 3000, url: "mock:", status: "ready" as const, command: "pnpm dev" };
const input = { dev, logs: ["Failed to compile"], viewed: { desktop: true }, notes: annotations, audit, route: "/" };
const gate = publishChecks(input);
assert.deepEqual(gate.rows.map((r) => r.tone), ["err", "warn", "warn"]);
assert.deepEqual(gate.review.noteIds, ["1", "2"]);
assert.equal(gate.rows[1].view, undefined, "a broken preview must not offer a review shortcut");
const nextView = (viewed: { desktop?: boolean; phone?: boolean }) =>
  publishChecks({ ...input, logs: [], viewed }).rows[1].view;
assert.equal(nextView({ desktop: true }), "phone");
assert.equal(nextView({ phone: true }), "desktop");
assert.equal(nextView({}), "phone");
assert.equal(nextView({ desktop: true, phone: true }), undefined);
assert.ok(gate.warning && gate.prompt.includes(prompt) && !gate.prompt.includes("llms.txt") && !gate.review.readiness);
const ready = publishChecks({ ...input, logs: [...input.logs, "✓ Compiled successfully"], viewed: { desktop: true, phone: true },
  notes: [done], audit: { ...audit, score: 100, status: "ready" } });
assert.equal(ready.warning, false);
assert.deepEqual(ready.rows.map((r) => r.label), ["Local preview", "Mobile and desktop", "Review notes"]);
const auditOnly = publishChecks({ ...input, logs: [], notes: [], viewed: { desktop: true, phone: true } });
assert.ok(!auditOnly.warning && !auditOnly.repairable);
assert.doesNotMatch(auditOnly.prompt, /robots|metadata|crawler|JSON-LD/);
console.log("Annotations, approval and publish checks passed");
