// Browser-only stand-in for the Rust side, so the UI can be developed and checked outside Tauri.
import { auditAgentReadiness } from "./agentReady";
import type { Backend, ReviewTask } from "./backend";
import type { Catalogue, CatalogueModel, DevInfo, DevProblem, EventName, SessionInfo, Settings, Site } from "./types";
import pickerSource from "../src-tauri/src/picker.js?raw";
import codexTrace from "./agent/fixtures/codex-0.149.0-write-turn.jsonl?raw";
import codexModelList from "./agent/fixtures/codex-0.154.0-model-list.json";
import { DEFAULT_HIDDEN } from "./app/ui";
import { parseRepoLink } from "./repo";

type Handler = (payload: any) => void;
const handlers = new Map<EventName, Set<Handler>>();
const emit = (name: EventName, payload: any) => handlers.get(name)?.forEach((h) => h(payload));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const site: Site = {
  id: "site-demo", path: "/Users/you/Sites/clarityops", name: "ClarityOps", dev: "node_modules/.bin/next dev -p {port}",
  publish: "vercel deploy --prod --yes", preview: "vercel deploy --yes", lastSessionId: "sess-1", isGit: true, needsInstall: false, framework: "next", packageManager: "pnpm",
};
const query = new URLSearchParams(location.search);
// `?sites=none` starts with no site, `?sites=two` with a second one, for checking site switching; `?sites=many` with
// fourteen (three starred) for the switcher.
const MANY = ["Northwind", "Acme Docs", "Blue Harbor", "Juniper", "Kestrel", "Lumen", "Marrow", "Oakline", "Pebble", "Quill", "Rivet", "Sable", "Tundra"];
const removed = new Map<string, Site>();
const mockSites: Site[] = query.get("sites") === "none" ? [] : query.get("sites") === "two"
  ? [site, { ...site, id: "site-2", path: "/Users/you/Sites/second", name: "Second", lastSessionId: null }]
  : query.get("sites") === "many"
    ? [site, ...MANY.map((name, i) => ({ ...site, id: `site-${i + 2}`, path: `/Users/you/Sites/${name.toLowerCase().replace(/\s+/g, "-")}`, name, lastSessionId: null, favorite: i === 1 || i === 6 || i === 10, lastOpened: Date.now() - (i + 1) * 86400e3 }))]
    : [site,
      { ...site, id: "northstar", path: "/Users/you/Sites/northstar-studio", name: "Northstar Studio", lastSessionId: null },
      { ...site, id: "kaszuby", path: "/Users/you/Sites/kaszuby-roasters", name: "Kaszuby Roasters", lastSessionId: null }];
const siteOf = (id: string) => mockSites.find((s) => s.id === id) ?? site;
// The third row is a conversation that moved from Claude to Codex (PLAN §8d.2): one row, the tail's id, the head's
// title, both segments replayed under a divider; `?chain=broken` makes the head's transcript unreadable.
const sessions: Record<string, SessionInfo[]> = {
  [site.id]: [
    { id: "sess-1", title: "Roll out the new elevated Card style", lastModified: Date.now() - 3600e3, messageCount: 6 },
    { id: "codex:chain-tail", title: "Rework the pricing page", lastModified: Date.now() - 5400e3, createdAt: Date.now() - 7200e3, messageCount: 5, chain: [{ id: "sess-head" }, { id: "codex:chain-tail", model: "gpt-6-astra" }] },
    { id: "sess-2", title: "Update pricing FAQ for the Enterprise tier", lastModified: Date.now() - 86400e3 * 2, messageCount: 4 },
  ],
  "site-2": [{ id: "sess-second-1", title: "Draft the About page", lastModified: Date.now() - 7200e3, messageCount: 2 }],
};
// Per-site dev servers, shaped like the Rust registry: `?devDelay=<ms>` is how long a start takes to become ready
// (a stale start never reports ready, like the real one), `?stopDelay=<ms>` how long the kill takes — while it is
// in flight the entry is gone for `devStatus` (Registry::stop removes it before killing) and `stopped` is emitted at the end.
const devs = new Map<string, DevInfo>();
const devStarts = new Map<string, number>();
const devStartCalls = new Map<string, number>(); // `devStart` invocations per site, for counting from the console
const devStopping = new Set<string>();
const devDelay = Number(query.get("devDelay")) || 0;
const stopDelay = Number(query.get("stopDelay")) || 0;
// `?dev=taken` — the first site's port is held by another program (`taken:unknown`: by something lsof can't name,
// `taken:site`: by the second site's server, with `?sites=two`); the start fails with a port problem until
// `devFreePort` clears it, like the Rust side after killing the holder.
const devTaken = query.get("dev")?.startsWith("taken") ? (query.get("dev")!.split(":")[1] ?? "known") : null;
let portBlocked = devTaken !== null;
// `?dev=none` — the first site has no dev command (a plain HTML folder); after one turn `siteRefresh` finds a Vite dev
// script, as if Claude had set it up.
const devNone = query.get("dev") === "none";
if (devNone && mockSites[0]) Object.assign(mockSites[0], { dev: null, framework: null, packageManager: null });
if (mockSites[0] && !portBlocked && !devNone) devs.set(site.id, { siteId: site.id, port: 3000, url: "mock:", status: "ready", command: site.dev! });
(window as any).__mock = { devs, devStartCalls };
const mockHolder = (): DevProblem["holder"] =>
  devTaken === "unknown" ? null
  : devTaken === "site" && mockSites[1] ? { pid: 4242, pgid: 4242, name: "node", command: "node_modules/.bin/next dev -p 3000", cwd: mockSites[1].path, siteId: mockSites[1].id }
  : { pid: 4242, pgid: 4242, name: "next-server (v16.3.3)", command: "next-server (v16.3.3)", cwd: "/Users/you/Sites/other-site" };

export const demoHtml = `<!doctype html><html><head><meta charset="utf-8"><title>ClarityOps</title>
<style>body{margin:0;font:16px/1.5 Georgia,serif;color:#141414;background:#f7f6f2}header{display:flex;justify-content:space-between;padding:20px 32px;font:600 13px/1 -apple-system,system-ui}nav a{margin-left:18px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#333;text-decoration:none}.hero{text-align:center;padding:72px 24px 40px}.hero .kicker{font:600 10px/1 -apple-system;letter-spacing:.2em;text-transform:uppercase;color:#666}h1{font-size:64px;line-height:1;margin:14px 0 18px;font-weight:400}.hero p{max-width:520px;margin:0 auto 24px;font-size:18px;color:#333}.btn{display:inline-block;padding:10px 16px;background:#141414;color:#fff;font:600 11px/1 -apple-system;letter-spacing:.08em;text-transform:uppercase;text-decoration:none;margin:0 4px}.btn.ghost{background:transparent;color:#141414;border:1px solid #141414}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;padding:24px 32px 64px}.card{background:#fff;border:1px solid #e3e1da;padding:22px;min-height:160px}.card h3{margin:0 0 8px;font-weight:500}.card p{margin:0;color:#555;font-size:15px}.card.dark{background:#141414;color:#fff}.card.dark p{color:#bbb}</style></head>
<body><header><div>ClarityOps</div><nav><a href="#">Product</a><a href="#">Customers</a><a href="#">Pricing</a><a href="#">Blog</a></nav></header>
<main><section class="hero"><div class="kicker">Decision intelligence</div><h1>Decisions, made durable</h1><p>ClarityOps gives leadership teams one durable operating record for the context, commitments, owners, and risks behind every strategic decision.</p><a class="btn" href="#">See pricing</a><a class="btn ghost" href="#">How it works</a></section>
<section class="grid"><div class="card"><h3>Context intake</h3><p>Capture the why before the what.</p></div><div class="card"><h3>Ownership map</h3><p>Every decision has a name on it.</p></div><div class="card dark"><h3>Pricing expansion approved for EMEA.</h3><p>Owner: Revenue Operations · Friday 09:00</p></div></section></main>
<script>${pickerSource}</script></body></html>`;

// session id → site id, like the Rust side's running map
const running = new Map<string, string>();
let mockPublishCancelled = false;
// Each demo tab keeps its own changes across reloads.
const mockFiles = (id: string): string[] => JSON.parse(sessionStorage.getItem("changes:" + id) ?? "null")
  ?? ["components/hero.tsx", "app/page.tsx", "app/globals.css", "components/card.tsx", "components/pricing.tsx"];
const markChanged = (id: string, ...paths: string[]) =>
  sessionStorage.setItem("changes:" + id, JSON.stringify([...new Set([...mockFiles(id), ...paths])]));
// Context grows by a fixed amount per turn (`?context=full` starts near the top) and compacts past 170k; cost is cumulative like the CLI's.
let mockCtx = new URLSearchParams(location.search).get("context") === "full" ? 140_000 : 24_000;
let mockTurns = 0;
const mockUsage = () => ({ input_tokens: 10, cache_creation_input_tokens: 2400, cache_read_input_tokens: mockCtx, output_tokens: 80 });
const demoRules = "# ClarityOps\n\n## Business & Offer\nWe help leadership teams keep a record of strategic decisions.\n\n## Brand Voice & Tone\nPlain and confident. Use short sentences.\n";
const reviews = new Map<string, ReviewTask>();

function mockAudit(siteId: string) {
  const ready = siteId === "site-2" || siteId === "northstar" || !!sessionStorage.getItem("ready:" + siteId);
  return auditAgentReadiness({
    llms: ready, sitemap: true, robots: "User-agent: *\nAllow: /",
    pages: [`<title>ClarityOps</title><meta name="description" content="Decision intelligence">
      <meta property="og:title" content="ClarityOps"><main>Decisions, made durable</main>
      ${ready ? '<script type="application/ld+json">{"@type":"Organization"}</script>' : ""}`],
  });
}

// A review needs no shell approval. Finish through the same reducer events as an ordinary turn.
async function fakeReview(sessionId: string, review: ReviewTask) {
  const siteId = running.get(sessionId);
  if (!siteId) return;
  reviews.set(sessionId, review);
  const codex = isCodexId(sessionId);
  await wait(900);
  if (reviews.get(sessionId) !== review) return;
  reviews.delete(sessionId);
  if (review.readiness) {
    sessionStorage.setItem("ready:" + siteId, "yes");
    markChanged(siteId, "public/llms.txt", "app/layout.tsx");
  }
  if (review.noteIds?.length) markChanged(siteId, "app/page.tsx");
  const text = [
    review.noteIds?.length && "I applied the pinned changes. Please check the preview.",
    review.readiness && "I added llms.txt and JSON-LD to the site.",
    review.checkViews && "Please open the phone and desktop views in the toolbar to confirm the layout.",
    "Nothing has been published.",
  ].filter(Boolean).join(" ");
  const id = crypto.randomUUID();
  const message = codex
    ? { method: "item/completed", params: { item: { type: "agentMessage", id, text } } }
    : { type: "assistant", message: { id, role: "assistant", content: [{ type: "text", text }] } };
  emit("agent://message", { sessionId, message });
  const result = codex
    ? { method: "turn/completed", params: { turn: { status: "completed", durationMs: 900 } } }
    : { type: "result", subtype: "success", is_error: false, duration_ms: 900, num_turns: 1, result: text };
  emit("agent://message", { sessionId, message: result, resolvedNotes: review.noteIds });
}
// `?fast=on` starts on Opus with fast mode on; the session-header knobs and Settings change these like the real backend would.
let mockFast = new URLSearchParams(location.search).get("fast") === "on";
let mockModel = mockFast ? "claude-opus-5" : "claude-sonnet-5";
const mockSettings: Settings = { claudePath: null, model: null, permissionMode: "acceptEdits", effort: null, fastMode: mockFast, hidden: [...DEFAULT_HIDDEN], updatesEnabled: true };
// `?update=found` announces 0.2.0 a moment after load, like the daily check would; `?update=error` makes the
// check fail the way an offline Mac does. Without it this build is the newest, which is the usual case.
const mockUpdate = query.get("update");
const MOCK_VERSION = "0.1.0";
const MOCK_NEWER = { version: "0.2.0", current: MOCK_VERSION, notes: "Undo now restores files Claude created.\nThe dev server survives a laptop sleeping.", date: new Date().toISOString() };
const THINKING = "The user wants a different headline. The hero lives in components/hero.tsx; I'll read it, replace the h1 text and keep the classes as they are.";
const mockPages: Record<string, string> = {
  northstar: demoHtml.replace(/ClarityOps/g, "Northstar Studio")
    .replace("Decision intelligence", "Independent design studio").replace("Decisions, made durable", "Design with purpose")
    .replace(/<p>Northstar Studio.*?<\/p>/, "<p>Identity, art direction and digital design from Gdańsk.</p>")
    .replace("See pricing", "Our work").replace(/<section class="grid">.*?<\/section>/, ""),
  kaszuby: demoHtml.replace(/ClarityOps/g, "Kaszuby Roasters")
    .replace("Decision intelligence", "Small batch coffee").replace("Decisions, made durable", "From our roastery to your cup")
    .replace(/<p>Kaszuby Roasters.*?<\/p>/, "<p>Seasonal coffees roasted in Kashubia and shipped across Poland.</p>")
    .replace("See pricing", "Shop coffee").replace(/<section class="grid">.*?<\/section>/, ""),
};
(window as any).__openMockDoc = (id: string) => mockPages[id] ?? demoHtml;

// `?models=fresh` answers `modelsList` with the list recorded from codex-cli 0.154.0 (Astra default, `ultra` efforts, no
// Fast on Spark), shaped like models.rs shapes it; `?models=fail` makes the refresh throw; the default (`stale`) is a cache
// that was never filled, so the picker shows the built-in list.
const mockModels = query.get("models");
const mockCatalogue = (): Catalogue => {
  if (mockModels !== "fresh") return { codex: [], codexAt: 0, served: [], servedAt: 0 };
  const codex: CatalogueModel[] = (codexModelList as { data: any[] }).data.map((m) => ({
    id: m.id, label: String(m.displayName ?? m.id).replace(/^(GPT-[\d.]+)-(.*)$/, (_: string, f: string, r: string) => `${f} ${r.replace(/-/g, " ")}`), hint: m.description ?? "", backend: "codex", isDefault: !!m.isDefault,
    efforts: (m.supportedReasoningEfforts ?? []).map((e: any) => e.reasoningEffort), defaultEffort: m.defaultReasoningEffort ?? null,
    fast: (m.serviceTiers ?? []).some((t: any) => t.id === "priority"), hidden: !!m.hidden,
  }));
  return { codex, codexAt: Date.now(), served: [], servedAt: 0 };
};

// `?agent=codex`: sessions run on the recorded Codex turn (src/agent/fixtures) instead of the Claude fake.
// The two approval requests in the trace pause the replay until agentRespond, like the real app-server does.
const mockAgent = query.get("agent");
const isCodexId = (id: string) => id.startsWith("codex:");
let codexResume: (() => void) | null = null;
async function fakeCodexTurn(sessionId: string, text: string) {
  const path = siteOf(running.get(sessionId) ?? site.id).path;
  const lines = codexTrace.split("\n").filter(Boolean).map((l) => JSON.parse(l.split("/Users/me/site").join(path)));
  emit("agent://message", { sessionId, message: { method: "supasito/session", params: { model: mockModel, mode: "acceptEdits" } } });
  await wait(300);
  for (const m of lines) {
    if (typeof m.method !== "string") continue; // responses to the probe's own requests
    if (m.method.endsWith("requestApproval")) {
      const fc = m.method.includes("fileChange");
      const request = fc
        ? { subtype: "can_use_tool", tool_name: "Write", input: { file_path: path + "/probe.txt", files: [path + "/probe.txt"], diff: "ok\n", itemId: m.params.itemId } }
        : { subtype: "can_use_tool", tool_name: "Bash", input: { command: m.params.command, cwd: path, itemId: m.params.itemId } };
      emit("agent://permission", { sessionId, requestId: String(m.id), request });
      await new Promise<void>((resolve) => { codexResume = resolve; });
      continue;
    }
    if (m.method === "item/started" && m.params?.item?.type === "userMessage") { m.params.item.content = [{ type: "text", text }]; }
    if (m.method === "item/completed" && m.params?.item?.type === "userMessage") { m.params.item.content = [{ type: "text", text }]; }
    emit("agent://message", { sessionId, message: m });
    if (m.method === "item/agentMessage/delta") await wait(20);
    else if (m.method === "item/completed") await wait(250);
  }
}

async function fakeTurn(sessionId: string, text: string) {
  const msgId = "msg_" + Math.random().toString(36).slice(2);
  const say = async (s: string, thinking?: string) => {
    emit("agent://message", { sessionId, message: { type: "stream_event", event: { type: "message_start", message: { id: msgId, role: "assistant", model: mockModel, content: [] } }, parent_tool_use_id: null } });
    if (thinking) {
      // the shape recorded from 2.1.257 with showThinkingSummaries: a thinking block, then the assistant message for it, then the text block
      emit("agent://message", { sessionId, message: { type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }, parent_tool_use_id: null } });
      for (const word of thinking.split(" ")) {
        emit("agent://message", { sessionId, message: { type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: word + " " } }, parent_tool_use_id: null } });
        await wait(40);
      }
      emit("agent://message", { sessionId, message: { type: "assistant", message: { id: msgId, model: mockModel, role: "assistant", content: [{ type: "thinking", thinking, signature: "x" }], stop_reason: null, usage: mockUsage() }, parent_tool_use_id: null } });
      await wait(300);
    }
    emit("agent://message", { sessionId, message: { type: "stream_event", event: { type: "content_block_start", index: thinking ? 1 : 0, content_block: { type: "text", text: "" } }, parent_tool_use_id: null } });
    for (const word of s.split(" ")) {
      emit("agent://message", { sessionId, message: { type: "stream_event", event: { type: "content_block_delta", index: thinking ? 1 : 0, delta: { type: "text_delta", text: word + " " } }, parent_tool_use_id: null } });
      await wait(25);
    }
    emit("agent://message", { sessionId, message: { type: "assistant", message: { id: msgId, model: mockModel, role: "assistant", content: [{ type: "text", text: s }], usage: mockUsage() }, parent_tool_use_id: null } });
  };
  await wait(300);
  const path = siteOf(running.get(sessionId) ?? site.id).path;
  mockTurns++;
  mockCtx += 22_000;
  if (mockCtx > 170_000) {
    emit("agent://message", { sessionId, message: { type: "system", subtype: "compact_boundary", uuid: "cb" + mockTurns, compact_metadata: { trigger: "auto", pre_tokens: mockCtx, post_tokens: 12_000 } } });
    mockCtx = 12_000;
  }
  const fastOn = mockFast && /opus/.test(mockModel);
  emit("agent://message", { sessionId, message: { type: "system", subtype: "init", model: mockModel, cwd: path, session_id: sessionId, tools: [], permissionMode: "acceptEdits", slash_commands: ["compact", "cost", "review", "impeccable", "web-typography", "cro-methodology"], fast_mode_state: fastOn ? "on" : "off", ...(fastOn ? {} : { fast_mode_disabled_reason: mockFast ? "model_not_supported" : "sdk_opt_in_required" }) } });
  await say("Checking the hero section first — the headline lives in components/hero.tsx.", THINKING);
  const t1 = "toolu_1" + Math.random().toString(36).slice(2);
  emit("agent://message", { sessionId, message: { type: "assistant", message: { id: "m2", role: "assistant", content: [{ type: "tool_use", id: t1, name: "Read", input: { file_path: path + "/components/hero.tsx" } }] }, parent_tool_use_id: null } });
  await wait(500);
  emit("agent://message", { sessionId, message: { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: t1, content: "export function Hero() { … }" }] }, parent_tool_use_id: null } });
  const t2 = "toolu_2" + Math.random().toString(36).slice(2);
  emit("agent://message", { sessionId, message: { type: "assistant", message: { id: "m3", role: "assistant", content: [{ type: "tool_use", id: t2, name: "Edit", input: { file_path: path + "/components/hero.tsx", old_string: "Decisions, made durable", new_string: text.slice(0, 40) } }] }, parent_tool_use_id: null } });
  await wait(600);
  emit("agent://message", { sessionId, message: { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: t2, content: "The file has been updated." }] }, parent_tool_use_id: null } });
  emit("agent://message", { sessionId, message: { type: "rate_limit_event", rate_limit_info: { status: "allowed", unifiedWindows: { five_hour: { utilization: 0.82, resetsAt: Math.floor(Date.now() / 1000) + 5400 }, seven_day: { utilization: 0.31, resetsAt: Math.floor(Date.now() / 1000) + 86400 } } } } });
  if (/pricing/i.test(text)) {
    const t2b = "toolu_2b" + Math.random().toString(36).slice(2);
    emit("agent://message", { sessionId, message: { type: "assistant", message: { id: "m3b", role: "assistant", content: [{ type: "tool_use", id: t2b, name: "Edit", input: { file_path: path + "/app/pricing/page.tsx", old_string: "Plans", new_string: "Pricing" } }] }, parent_tool_use_id: null } });
    await wait(400);
    emit("agent://message", { sessionId, message: { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: t2b, content: "The file has been updated." }] }, parent_tool_use_id: null } });
  }
  const reqId = "req_" + Math.random().toString(36).slice(2);
  emit("agent://permission", { sessionId, requestId: reqId, request: { subtype: "can_use_tool", tool_name: "Bash", display_name: "Bash", input: { command: "pnpm exec tsc --noEmit", description: "Type-check the project" }, description: "Type-check the project", permission_suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "pnpm exec tsc:*" }], behavior: "allow", destination: "localSettings" }], tool_use_id: "toolu_3" } });
}

// A pasted GitHub link (PLAN §8e). `?clone=private|missing|offline|ssh|install|slow` makes the clone fail that way
// (private until Sign in to GitHub succeeds; offline on the first try only; install = the packages step fails and the
// site arrives needing it; slow = a ten-second download). `?clone=exists` or the link github.com/you/clarityops finds the
// first site already in the rail. `?sitesFolder=unset` is the first run, when the dialog asks where sites live;
// `?signin=off` is a build without a GitHub client id.
const cloneSim = query.get("clone");
const MOCK_REPOS: Record<string, { description: string; sizeKb: number; language: string }> = {
  "mara-okafor/bakery-site": { description: "Website for Sourdough & Co., a neighbourhood bakery", sizeKb: 38112, language: "TypeScript" },
  "fieldnotes/monorepo": { description: "Fieldnotes: the app, the docs and the marketing site", sizeKb: 112400, language: "Astro" },
  "you/clarityops": { description: "ClarityOps marketing site", sizeKb: 54210, language: "TypeScript" },
};
let mockSignedIn = false, mockOfflineOnce = cloneSim === "offline", mockCloneCancelled = false, mockSignInCancelled = false;
const mockCloneFail = (kind: string, detail: string | null = null) => ({ kind, detail, signIn: query.get("signin") !== "off" });
// Continuing a site that lives on GitHub (PLAN §8e.11). `?sync=updated|behind|failed` is what opening the first site finds
// (updated once, then current; behind until a Claude turn has run); `?env=missing` gives the first site an .env.example with
// keys this Mac lacks; `?copy=elsewhere` makes a pasted link match a folder in ~/code that has conversations.
const syncSim = query.get("sync");
let mockSyncServed = false;
const MOCK_ENV_KEYS = [
  { name: "STRIPE_SECRET_KEY", hint: "Secret key from dashboard.stripe.com, Developers, API keys", value: null },
  { name: "DATABASE_URL", hint: "Where the database lives", value: null },
  { name: "NEXT_PUBLIC_SITE_URL", hint: null, value: "http://localhost:3000" },
];
if (query.get("env") === "missing" && mockSites[0]) mockSites[0].envMissing = MOCK_ENV_KEYS.map((k) => k.name);
// `?trust=ask`: the first site brought hooks and an MCP server and waits for Use them (PLAN §8e.10 D-e1); `?clone=hooks` makes a
// pasted repository arrive that way.
if (query.get("trust") === "ask" && mockSites[0]) Object.assign(mockSites[0], { claudeTrust: "ask", claudeExtras: { commands: 2, mcpServers: 1 } });
const mockSlug = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || (name.trim() ? "new-site" : "");

export function mockBackend(): Backend {
  if (mockUpdate === "found") setTimeout(() => emit("update://available", { ...MOCK_NEWER }), 2500);
  return {
    settingsGet: async () => ({ defaultSitesFolder: "/Users/you/Sites", sitesFolder: query.get("sitesFolder") === "unset" ? null : "/Users/you/Sites", ...mockSettings }),
    settingsSet: async (patch) => { Object.assign(mockSettings, patch); },
    // `?tools=missing|nologin|nonode|oldnode|nogit|nogitpath|nogitid|nopnpm|nopath` simulates a Mac that lacks
    // something, for checking the checklist; `&brew=no` drops Homebrew, which hides the `brew install` lines.
    // `?tools=nopath` is the 0.2.3 report: node under a version manager, so the PATH we read has
    // Homebrew and the system and nothing else — three red dots on a Mac that has all three.
    toolchainCheck: async () => {
      const q = new URLSearchParams(location.search);
      const sim = q.get("tools");
      // `?tools=noclaude` is the Codex-only Mac: everything must still work through the GPT models
      const noPath = sim === "nopath";
      const claude = sim === "missing" || sim === "noclaude" || noPath ? { ok: false } : { ok: true, path: "/opt/homebrew/bin/claude", version: "2.1.257", loggedIn: sim !== "nologin", authMethod: sim === "nologin" ? "none" : "claude.ai", defaults: { model: "claude-fable-5-1[1m]", effort: "high" } };
      const node = sim === "missing" || sim === "nonode" || noPath ? { ok: false } : { ok: true, path: "/opt/homebrew/bin/node", version: sim === "oldnode" ? "18.20.4" : "24.4.0" };
      const git = sim === "missing" || sim === "nogit" ? { ok: false, path: "/usr/bin/git" } : noPath ? { ok: true, path: "/opt/homebrew/bin/git", version: "2.50.1" } : sim === "nogitpath" ? { ok: false } : { ok: true, path: "/opt/homebrew/bin/git", version: "2.51.0" };
      const packageManager = node.ok || noPath ? (sim === "nonode" ? null : { ok: true, name: sim === "nopnpm" ? "npm" : "pnpm", path: "/opt/homebrew/bin/pnpm", version: "10.33.0" }) : null;
      // `?tools=nocodex` hides the optional second agent; `?tools=codexlogin` has it installed but signed out
      const codex = sim === "missing" || sim === "nocodex" || noPath ? { ok: false } : { ok: true, path: "/opt/homebrew/bin/codex", version: mockModels === "fresh" ? "0.154.0" : "0.149.0", loggedIn: sim !== "codexlogin" };
      // The folders the check walked. `nopath` is the short list that caused the report; otherwise a
      // healthy Mac's, so "Where Supasito looked" can be read in both states.
      const searched = noPath
        ? ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
        : ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin", "/Users/you/Library/pnpm", "/Users/you/.nvm/versions/node/v22.14.0/bin", "/Users/you/.local/bin", "/Users/you/.claude/local"];
      return { claude, codex, node, git, packageManager, hasBrew: q.get("brew") !== "no", gitIdentity: git.ok && sim !== "nogitid", searched };
    },
    modelsList: async (_siteId, refresh) => {
      if (refresh) { await wait(400); if (mockModels === "fail") throw new Error("codex did not answer model/list in time"); }
      return mockCatalogue();
    },
    sitesList: async () => [...mockSites],
    sitePickFolder: async (title) => (title ? "/Users/you/Documents/Websites" : "/Users/you/Sites/another"),
    siteRepoLookup: async (input, parent) => {
      const repo = parseRepoLink(input);
      if (!repo) return null;
      await wait(30); // file reads in the backend
      const key = `${repo.owner}/${repo.repo}`.toLowerCase();
      const existing = cloneSim === "exists" || key === "you/clarityops" ? mockSites[0]?.id ?? null : null;
      return { repo, existingSiteId: existing, existingPath: !existing && query.get("copy") === "elsewhere" ? `/Users/you/code/${repo.repo}` : null, existingConversations: existing ? 6 : query.get("copy") === "elsewhere" ? 12 : 0, dest: parent ? `${parent}/${repo.repo}` : null };
    },
    siteRepoInfo: async (input) => {
      const repo = parseRepoLink(input);
      await wait(Number(query.get("infoDelay")) || 450); // GitHub's API; `?infoDelay=<ms>` for a slow network
      const card = repo ? MOCK_REPOS[`${repo.owner}/${repo.repo}`.toLowerCase()] : undefined;
      return card && cloneSim !== "private" ? { ...card, private: false, defaultBranch: "main" } : null;
    },
    siteClone: async (input, parent, fresh) => {
      const repo = parseRepoLink(input);
      if (!repo) throw mockCloneFail("link");
      mockCloneCancelled = false;
      const progress = (p: object) => emit("clone://progress", p);
      progress({ phase: "check" });
      await wait(600);
      if (mockCloneCancelled) throw mockCloneFail("cancelled");
      if (cloneSim === "private" && !mockSignedIn) throw mockCloneFail("private", "fatal: could not read Username for 'https://github.com': terminal prompts disabled");
      if (cloneSim === "missing") throw mockCloneFail("missing", "remote: Repository not found.");
      if (cloneSim === "ssh" && repo.ssh) throw mockCloneFail("ssh", "git@github.com: Permission denied (publickey).");
      const card = MOCK_REPOS[`${repo.owner}/${repo.repo}`.toLowerCase()];
      const mib = (card?.sizeKb ?? 20000) / 1024;
      progress({ phase: "download", percent: 0, line: `$ git clone --progress ${repo.cloneUrl} ${parent}/${repo.repo}` });
      const total = cloneSim === "slow" ? 10000 : 2600;
      for (let pct = 0; pct <= 100; pct += 2) {
        if (mockCloneCancelled) throw mockCloneFail("cancelled");
        if (mockOfflineOnce && pct >= 8) { mockOfflineOnce = false; throw mockCloneFail("offline", "fatal: unable to access 'https://github.com/': Could not resolve host: github.com"); }
        progress({ phase: "download", percent: (pct / 100) * 0.85, amount: `${((mib * pct) / 100).toFixed(2)} MiB` });
        if (pct % 20 === 0) progress({ phase: "download", line: `Receiving objects: ${pct}% (${Math.round(18.04 * pct)}/1804)` });
        await wait(total / 50);
      }
      progress({ phase: "download", percent: 1, line: "Resolving deltas: 100% (903/903), done." });
      progress({ phase: "install" });
      for (const line of ["$ pnpm install", "Packages: +312", cloneSim === "install" ? "ERR_PNPM_FETCH_404 GET https://registry.npmjs.org/@acme%2fprivate-ui: Not Found" : "Done in 4.1s"]) {
        if (mockCloneCancelled) throw mockCloneFail("cancelled");
        progress({ phase: "install", line });
        await wait(500);
      }
      const sub = repo.treePath?.split("/").slice(1).join("/") ?? "";
      const s: Site = { ...site, id: "site-" + Math.random().toString(36).slice(2), path: `${parent}/${repo.repo}${fresh ? "-2" : ""}${sub ? "/" + sub : ""}`, name: sub ? sub.split("/").pop()! : repo.repo, lastSessionId: null, favorite: false, needsInstall: cloneSim === "install", clonedFrom: repo.cloneUrl, defaultBranch: "main", publish: "git push origin HEAD:main", preview: "git push origin HEAD:supasito-preview", envMissing: [], ...(cloneSim === "hooks" ? { claudeTrust: "ask" as const, claudeExtras: { commands: 1, mcpServers: 0 } } : {}) };
      mockSites.push(s);
      return { ...s };
    },
    siteCloneCancel: async () => { mockCloneCancelled = true; },
    siteNewDest: async (parent, name) => {
      const slug = mockSlug(name);
      if (!slug) return null;
      const taken = new Set(mockSites.map((x) => x.path));
      let dest = `${parent}/${slug}`;
      for (let n = 2; taken.has(dest); n++) dest = `${parent}/${slug}-${n}`;
      return dest;
    },
    siteClaudeTrust: async (siteId, accept) => { const s = siteOf(siteId); s.claudeTrust = accept ? null : "declined"; return { ...s }; },
    siteSync: async (siteId, apply) => {
      await wait(500);
      const base = { ahead: 0, behind: 0, branch: "main", files: [] as string[], depsChanged: false, detail: null };
      if (siteId !== mockSites[0]?.id || !syncSim) return { ...base, state: "current" as const };
      if (syncSim === "failed") return { ...base, state: "failed" as const, detail: "offline" };
      if (syncSim === "behind") return mockTurns > 0 ? { ...base, state: "current" as const } : { ...base, state: "behind" as const, ahead: 1, behind: 3 };
      if (syncSim === "updated" && apply && !mockSyncServed) { mockSyncServed = true; return { ...base, state: "updated" as const, behind: 2, files: ["app/page.tsx", "package.json"], depsChanged: true }; }
      return { ...base, state: "current" as const };
    },
    siteEnvNeeds: async (siteId) => {
      const missing = siteOf(siteId).envMissing ?? [];
      return missing.length ? { example: ".env.example", file: ".env.local", keys: MOCK_ENV_KEYS.filter((k) => missing.includes(k.name)) } : null;
    },
    siteEnvSave: async (siteId, _file, values) => {
      await wait(300);
      const s = siteOf(siteId);
      const saved = new Set(values.filter(([, v]) => v.trim()).map(([k]) => k));
      s.envMissing = (s.envMissing ?? []).filter((k) => !saved.has(k));
      console.debug("[env save]", values.map(([k]) => k));
      return { ...s };
    },
    githubSignInStart: async () => {
      await wait(400);
      if (query.get("signin") === "off") throw "GitHub sign-in isn't available in this build.";
      mockSignInCancelled = false;
      return { userCode: "WDJB-MJHT", verificationUri: "https://github.com/login/device", interval: 5, expiresIn: 900 };
    },
    githubSignInWait: async () => {
      for (let i = 0; i < 30; i++) { if (mockSignInCancelled) throw "cancelled"; await wait(100); }
      mockSignedIn = true;
      return "you";
    },
    githubSignInCancel: async () => { mockSignInCancelled = true; },
    siteAdd: async (path) => { const s = removed.get(path) ?? { ...site, id: "site-" + Math.random().toString(36).slice(2), path, name: path.split("/").pop() || "site", lastSessionId: null }; mockSites.push(s); return s; },
    siteRemove: async (id) => { const s = siteOf(id); removed.set(s.path, s); mockSites.splice(mockSites.indexOf(s), 1); },
    siteRefresh: async (siteId) => {
      const s = siteOf(siteId);
      if (devNone && s === mockSites[0] && !s.dev && mockTurns > 0) Object.assign(s, { dev: "node_modules/.bin/vite --port {port}", framework: "vite", packageManager: "npm" });
      return { ...s };
    },
    siteInstall: async (siteId) => siteOf(siteId),
    siteGitStatus: async (siteId) => ({ revision: JSON.stringify(mockFiles(siteId)), isGit: true, changed: mockFiles(siteId).length, files: mockFiles(siteId), branch: "main", remote: "git@github.com:you/clarityops.git" }),
    siteGitCommit: async (siteId, message) => { await wait(400); console.debug("[commit]", message); sessionStorage.setItem("changes:" + siteId, "[]"); return { revision: "[]", isGit: true, changed: 0, files: [], branch: "main", remote: "git@github.com:you/clarityops.git" }; },
    siteGitPush: async () => { await wait(600); return "To github.com:you/clarityops.git\n   1a2b3c4..5d6e7f8  main -> main"; },
    siteGitDiff: async (_siteId, files) => files.map((f) => `diff --git a/${f} b/${f}\n--- a/${f}\n+++ b/${f}\n@@ -12,7 +12,7 @@ export function Hero() {\n       <p className="text-[11px] font-semibold uppercase">Decision intelligence</p>\n-      <h1 className="mx-auto mt-4 max-w-3xl font-display text-6xl">Decisions, made durable</h1>\n+      <h1 className="mx-auto mt-4 max-w-3xl font-display text-6xl">Decisions, made durable, together</h1>\n       <p className="mx-auto mt-6 max-w-xl text-lg">ClarityOps gives leadership teams one durable operating record.</p>`).join("\n"),
    setBadge: async (count) => { console.debug("[badge]", count); },
    previewCapture: async (rect) => {
      const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(rect.w)); c.height = Math.max(1, Math.round(rect.h));
      const g = c.getContext("2d")!; g.fillStyle = "#f7f6f2"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = "#141414"; g.font = "48px Georgia"; g.fillText("Decisions, made durable", 40, 120);
      const data = c.toDataURL("image/png").split(",")[1];
      return { mediaType: "image/png", data, bytes: data.length };
    },
    siteOpenEditor: async () => "code",
    reviewNotes: async () => JSON.parse(sessionStorage.getItem("reviewNotes") ?? "[]"),
    saveReviewNotes: async (notes) => sessionStorage.setItem("reviewNotes", JSON.stringify(notes)),
    auditAgentReadiness: async (siteId) => mockAudit(siteId),
    siteReadText: async (siteId, rel) => (rel === "CLAUDE.md" ? sessionStorage.getItem("rules:" + siteId) ?? (siteId === site.id ? demoRules : "") : ""),
    siteWriteText: async (siteId, rel, content) => { if (rel === "CLAUDE.md") { sessionStorage.setItem("rules:" + siteId, content); markChanged(siteId, rel); } },
    siteRename: async (siteId, name) => { const s = siteOf(siteId); s.name = name; return { ...s }; },
    agentSetMode: async (_sessionId, mode) => { console.debug("[mode]", mode); },
    agentSetModel: async (_sessionId, model) => { console.debug("[set_model]", model); mockModel = model; return "req-model"; },
    agentApplySettings: async (_sessionId, settings) => { console.debug("[apply_flag_settings]", settings); if (typeof settings.fastMode === "boolean") mockFast = settings.fastMode; return "req-settings"; },
    requestAttention: async () => { console.debug("[attention]"); },
    siteGitInit: async () => {},
    siteFinishTurn: async () => {},
    siteUndoFiles: async (siteId) => ({ restored: mockFiles(siteId), deleted: [], skipped: [] }),
    previewEvent: async (kind, detail) => { console.debug("[preview]", kind, detail); },
    siteSetLastSession: async () => {},
    siteFavorite: async (siteId, on) => { const s = siteOf(siteId); s.favorite = on; return { ...s }; },
    siteOpened: async () => {},
    siteNew: async (parent, name) => { const s = { ...site, id: "site-new", path: parent + "/" + name, name, lastSessionId: null }; mockSites.push(s); return s; },
    devStart: async (siteId) => {
      devStartCalls.set(siteId, (devStartCalls.get(siteId) ?? 0) + 1);
      const cur = devs.get(siteId);
      if (cur && !devStopping.has(siteId) && (cur.status === "ready" || cur.status === "starting")) return cur;
      const token = (devStarts.get(siteId) ?? 0) + 1;
      devStarts.set(siteId, token);
      // one port per site, reused on restart like `last_port`
      const info: DevInfo = { siteId, port: 3000 + Math.max(0, mockSites.findIndex((s) => s.id === siteId)), url: "mock:", status: "starting", command: siteOf(siteId).dev ?? "" };
      devs.set(siteId, info);
      emit("dev://status", info);
      void wait(devDelay).then(() => {
        if (devStarts.get(siteId) !== token || devs.get(siteId) !== info) return;
        if (portBlocked && siteId === mockSites[0]?.id) {
          emit("dev://log", { siteId, line: "⨯ Failed to start server" });
          emit("dev://log", { siteId, line: `Error: listen EADDRINUSE: address already in use :::${info.port}` });
          emit("dev://log", { siteId, line: `Port ${info.port} is taken by ${mockHolder()?.name ?? "something"}, and this dev command uses that port.` });
          const failed: DevInfo = { ...info, status: "error", problem: { kind: "port", port: info.port, holder: mockHolder() } };
          devs.set(siteId, failed);
          emit("dev://status", failed);
          return;
        }
        const ready = { ...info, status: "ready" as const };
        devs.set(siteId, ready);
        emit("dev://status", ready);
      });
      return info;
    },
    devFreePort: async (siteId) => {
      const cur = devs.get(siteId);
      if (cur?.problem?.kind !== "port") throw new Error("Nothing is blocking this site's port.");
      await wait(300);
      portBlocked = false;
      const h = cur.problem.holder;
      if (h?.siteId) { const other = devs.get(h.siteId); if (other) { const stopped = { ...other, status: "stopped" as const }; devs.set(h.siteId, stopped); emit("dev://status", stopped); } return "Stopped the other site's dev server."; }
      return h ? `Stopped ${h.name} (pid ${h.pid}).` : `Port ${cur.problem.port} is free now.`;
    },
    devStop: async (siteId) => {
      const cur = devs.get(siteId);
      if (!cur || cur.status === "stopped" || devStopping.has(siteId)) return;
      devStopping.add(siteId);
      devStarts.set(siteId, (devStarts.get(siteId) ?? 0) + 1); // a start in flight never reports ready
      await wait(stopDelay);
      devStopping.delete(siteId);
      const stopped = { ...cur, status: "stopped" as const };
      if (devs.get(siteId) === cur) devs.set(siteId, stopped);
      emit("dev://status", stopped); // the old server's event fires even when a newer start replaced it, like the Rust side
    },
    devStatus: async (siteId) => (devStopping.has(siteId) ? null : devs.get(siteId) ?? null),
    devLog: async () => ["▲ Next.js 16.3.4", "- Local: http://localhost:3000", "✓ Ready in 1.2s"],
    publishRun: async (siteId, target) => {
      mockPublishCancelled = false;
      const url = target === "preview" ? "https://your-site-git-main-you.vercel.app" : "https://your-site.vercel.app";
      for (const l of ["Vercel CLI 59", "Uploading [====] 1.2MB", "Building…", `${target === "preview" ? "Preview" : "Production"}: ${url}`]) { await wait(900); if (mockPublishCancelled) return { ok: false, code: null, url: null, log: [] }; emit("publish://log", { siteId, line: l }); }
      return { ok: true, code: 0, url, log: [] };
    },
    publishCancel: async () => { mockPublishCancelled = true; },
    agentStart: async (siteId, resume, overrides) => {
      // like the Rust side: the session's own choice, else the saved default; an OpenAI id (or ?agent=codex) means a Codex thread
      mockModel = overrides?.model || mockSettings.model || (mockAgent === "codex" ? "gpt-5.6-luna" : mockModel);
      const codex = resume ? isCodexId(resume) : /^gpt-|^o[34]|codex/i.test(mockModel);
      const id = resume ?? (codex ? "codex:" : "sess-") + Math.random().toString(36).slice(2);
      running.set(id, siteId);
      // like the Rust side: the continued session's idle process is stopped once the new one is up
      if (overrides?.continues && running.has(overrides.continues)) { const from = overrides.continues; running.delete(from); setTimeout(() => emit("agent://exit", { sessionId: from, code: 0 }), 50); }
      mockFast = overrides?.fastMode ?? !!mockSettings.fastMode;
      return id;
    },
    agentSend: async (owner, _token, sessionId, text, _selection, _images, review) => {
      if (running.get(sessionId) !== owner) throw Error("Wrong website");
      if (review && Object.keys(review).length) void fakeReview(sessionId, review);
      else void (isCodexId(sessionId) ? fakeCodexTurn(sessionId, text) : fakeTurn(sessionId, text));
    },
    siteSetPublish: async (siteId, command, key) => ({ ...siteOf(siteId), [key]: command || null }),
    agentRespond: async (sessionId, _requestId, response: any) => {
      if (isCodexId(sessionId)) { const r = codexResume; codexResume = null; r?.(); return; }
      await wait(200);
      const denied = response?.behavior === "deny";
      emit("agent://message", { sessionId, message: { type: "assistant", message: { id: "m4", role: "assistant", content: [{ type: "tool_use", id: "toolu_3", name: "Bash", input: { command: "pnpm exec tsc --noEmit", description: "Type-check the project" } }] }, parent_tool_use_id: null } });
      emit("agent://message", { sessionId, message: { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_3", content: denied ? "User denied this action" : "", is_error: denied }] }, parent_tool_use_id: null } });
      await wait(200);
      emit("agent://message", { sessionId, message: { type: "assistant", message: { id: "m5", role: "assistant", content: [{ type: "text", text: "Done. The headline in `components/hero.tsx` now reads as you asked; the preview has reloaded." }], usage: mockUsage() }, parent_tool_use_id: null } });
      const total = +(0.031 * mockTurns).toFixed(4);
      const fastOn = mockFast && /opus/.test(mockModel);
      emit("agent://message", { sessionId, message: { type: "result", subtype: "success", is_error: false, duration_ms: 6120, num_turns: 3, total_cost_usd: total, modelUsage: { [mockModel]: { costUSD: total, contextWindow: 200000 } }, usage: { speed: fastOn ? "fast" : "standard" }, fast_mode_state: fastOn ? "on" : "off", session_id: sessionId, result: "Done." } });
    },
    agentInterrupt: async (sessionId) => {
      if (reviews.delete(sessionId)) emit("agent://message", { sessionId, message: isCodexId(sessionId)
        ? { method: "turn/completed", params: { turn: { status: "interrupted" } } }
        : { type: "result", is_error: true, subtype: "error_during_execution", result: "Interrupted" } });
    },
    agentStop: async (sessionId) => { reviews.delete(sessionId); running.delete(sessionId); emit("agent://exit", { sessionId, code: 0 }); },
    agentRunning: async () => [...running].map(([sessionId, siteId]) => ({ sessionId, siteId })),
    sessionsList: async (siteId) => sessions[siteId] ?? [],
    sessionTranscript: async (siteId, sessionId) => sessionId === "sess-head" ? (query.get("chain") === "broken" ? Promise.reject(new Error("cannot read session: No such file or directory")) : [
      { type: "user", message: { role: "user", content: "Rework the pricing page" } },
      { type: "assistant", message: { id: "h1", model: "claude-sonnet-5", role: "assistant", content: [{ type: "text", text: "The three tiers now share the Card base; Enterprise gets the dark variant." }], usage: { input_tokens: 12, cache_creation_input_tokens: 1200, cache_read_input_tokens: 41000, output_tokens: 60 } } },
    ]) : sessionId === "codex:chain-tail" ? [
      { method: "item/started", params: { item: { type: "userMessage", id: "u1", content: [{ type: "text", text: "Make the Enterprise tier stand out more" }] } } },
      { method: "item/completed", params: { item: { type: "agentMessage", id: "a1", text: "Done: the Enterprise card is elevated and its call to action is the accent button." } } },
      { method: "turn/completed", params: { turn: { id: "t1", status: "completed", items: [] } } },
    ] : [
      { type: "user", message: { role: "user", content: (sessions[siteId] ?? []).find((s) => s.id === sessionId)?.title ?? "Hello" } },
      { type: "assistant", message: { id: "old1", role: "assistant", content: [{ type: "text", text: "Home is done. Pricing next — its plan tiers extend the same Card base, so they inherit the new style." }], usage: { input_tokens: 12, cache_creation_input_tokens: 1200, cache_read_input_tokens: 61000, output_tokens: 60 } } },
    ],
    updateCheck: async () => {
      await wait(500);
      if (mockUpdate === "error") throw new Error("Could not reach supasito.com.");
      return mockUpdate === "found" ? { ...MOCK_NEWER } : null;
    },
    updateInstall: async () => {
      const total = 24_000_000;
      for (let got = 0; got < total; got += total / 12) { emit("update://progress", { got, total }); await wait(180); }
      emit("update://progress", { got: total, total });
      await wait(400);
      console.debug("[update] the real backend restarts into the new version here");
    },
    updateDismiss: async (version) => { console.debug("[update] dismissed", version); },
    appVersion: async () => MOCK_VERSION,
    openExternal: async (url) => { window.open(url, "_blank"); },
    revealPath: async (path) => { console.debug("[reveal]", path); },
    on: async (event, handler) => {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event)!.add(handler);
      return () => handlers.get(event)?.delete(handler);
    },
  };
}
