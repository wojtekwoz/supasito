import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { auditAgentReadiness, auditPrompt, type ReadinessSources } from "./agentReady.ts";

const head = `<head><title>Bakery</title><meta content="Bread" name="description">
  <meta property='og:title' content='Bakery'></head>`;
const body = "<body><main>Fresh bread delivered locally.</main></body>";
const schema = '<script type="application/ld+json">{"@type":"Bakery"}</script>';
const good: ReadinessSources = { llms: true, robots: "User-agent: *\nAllow: /", sitemap: true, pages: [head + schema + body] };
const check = (id: string, patch: Partial<ReadinessSources>) =>
  auditAgentReadiness({ ...good, ...patch }).checks.find((c) => c.id === id)!.passed;

const full = auditAgentReadiness(good);
assert.equal(full.score, 100);
assert.equal(full.status, "ready");
assert.equal(full.checks.length, 6);
assert.ok(full.checks.every((c) => c.passed && !c.fix));
const blank = { llms: false, robots: null, sitemap: false, pages: [] };
const empty = auditAgentReadiness(blank);
assert.equal(empty.score, 0);
assert.equal(empty.status, "not-ready");
assert.ok(empty.checks.every((c) => !c.passed && c.fix.length > 10 && !c.fix.includes("\n")));
assert.equal(auditAgentReadiness({ ...good, sitemap: false }).status, "ready");
assert.equal(auditAgentReadiness({ ...good, ...blank, pages: good.pages }).status, "needs-work");
assert.equal(auditAgentReadiness({ ...blank, llms: true, sitemap: true }).status, "not-ready");
const demo = auditAgentReadiness({ ...good, llms: false, pages: [head + body] });
assert.equal(demo.score, 67);
assert.deepEqual(demo.checks.filter((c) => !c.passed).map((c) => c.id), ["llms", "schema"]);
assert.match(auditPrompt(demo), /llms\.txt.*\n.*JSON-LD/);
assert.doesNotMatch(auditPrompt(demo), /sitemap/);

const allowed = (robots: string) => check("robots", { robots });
assert.ok(allowed("User-agent: *\nDisallow: /admin/\n# Disallow: /"));
assert.ok(!allowed("User-agent: *\r\nDisallow: /* # all"));
for (const bot of ["GPTBot", "ClaudeBot", "PerplexityBot"]) {
  assert.ok(!allowed(`User-agent: *\nAllow: /\nUser-agent: ${bot}\nDISALLOW: /`));
}
assert.ok(allowed("User-agent: *\nDisallow: /\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nUser-agent: perplexitybot\nAllow: /"));
assert.ok(!allowed("User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /"));
assert.ok(!check("content", { pages: [head + '<body><div id="root"></div><script>start()</script></body>'] }));
assert.ok(!check("content", { pages: ['<title>Demo</title><div id="app"></div><script src="main.js"></script>'] }));
assert.ok(!check("content", { pages: ["<main>Loading…</main><!-- <p>Text</p> -->"] }));
assert.ok(check("content", { pages: ["<noscript>Our hours are 9 to 5.</noscript>"] }));
assert.ok(!check("metadata", { pages: ["<title>Title</title>"] }));
assert.ok(check("metadata", { pages: ['export const metadata: Metadata = { title: "Bakery", description: "Bread", openGraph: { type: "website" } };'] }));
assert.ok(check("metadata", { pages: ['export const metadata = { title: { default: "Tea" }, description: "Green tea", openGraph: { type: "website" } };'] }));
assert.ok(!check("schema", { pages: [`<!-- ${schema} -->`] }));
assert.ok(check("schema", { pages: ['<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />'] }));
assert.notEqual(auditAgentReadiness({ ...good, robots: "User-agent: *\nDisallow: /" }).status, "ready");
assert.ok(check("robots", { robots: null, robotsRoute: 'export default function robots() { return { rules: { userAgent: "*", allow: "/" } } }' }));
assert.ok(!check("robots", { robots: null, robotsRoute: 'rules: { userAgent: "*", disallow: ["/"] }' }));
assert.ok(!check("robots", { robots: null, robotsRoute: 'rules: { userAgent: "*", disallow: blockedPaths }' }));
assert.ok(!check("robots", { robots: "User-agent: *\nDisallow: /", robotsRoute: 'rules: { userAgent: "*", allow: "/" }' }));
assert.ok(!allowed("User-agent: *\nAllow: /\nDisallow: /"));
const starter = (file: string) => readFileSync(new URL("../starters/next/app/" + file, import.meta.url), "utf8");
assert.ok(check("robots", { robots: null, robotsRoute: starter("robots.ts") }));
assert.ok(check("metadata", { pages: [starter("layout.tsx")] }));
assert.match(full.checks[0].explanation, /ChatGPT/);
console.log("AI visibility checks passed");
