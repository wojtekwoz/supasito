// Exercise the real Zustand store with a controllable backend, without starting Tauri or a web server.
import assert from "node:assert/strict";
import { build } from "vite";

const bundle = await build({
  configFile: false, logLevel: "error", define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{
    name: "test-backend",
    load(id) {
      if (id.endsWith("/src/backend.ts")) return "export const isTauri = false, confirmAction = async () => false, backend = async () => globalThis.testBackend";
    },
  }],
  build: { write: false, minify: false, lib: { entry: "src/app/store.ts", formats: ["es"] } },
});
const code = bundle[0].output[0].code;
const { useStore, composer, composerKey } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const get = useStore.getState;
const sites = ["a", "b"].map((id) => ({ id, name: id, path: "/" + id, isGit: true, preview: "vercel deploy --yes", publish: "vercel deploy --prod --yes" }));
const calls: string[] = [];
const start = Promise.withResolvers<string>();
let sync = "current";
let revision = "first";
let fail = false;
const noop = async () => {};
const listeners = {};
const api = {
  on: async (name, fn) => { listeners[name] = fn; }, agentStop: noop, siteOpened: noop, siteSetLastSession: noop, devStop: noop, setBadge: noop, siteRemove: noop, saveReviewNotes: noop,
  settingsGet: async () => ({}), sitesList: async () => sites, agentRunning: async () => [],
  reviewNotes: async () => [{ siteId: "a", id: "note" }], modelsList: async () => ({ codexAt: Date.now(), codex: [], claude: [] }),
  appVersion: async () => "1", toolchainCheck: async () => ({ claude: { ok: true } }),
  sessionsList: async () => [], devStatus: async () => null, siteReadText: async () => "# Technical setup",
  auditAgentReadiness: async () => ({ status: "ready", checks: [] }),
  siteGitStatus: async () => ({ revision, files: ["one"], changed: 1, remote: "origin", isGit: true }),
  siteSync: async () => ({ state: sync }), siteRefresh: async (id) => sites.find((s) => s.id === id),
  agentStart: async (id) => id === "a" ? start.promise : "session-b",
  agentSend: async (site, _token, session, text, selection, images) => {
    calls.push([site, session, text, selection?.text, images.length].join("/"));
    if (fail) throw "offline";
  },
  siteGitPush: async () => { calls.push("push"); },
  publishRun: async (_id, target) => { calls.push(target); return { ok: !fail, url: "https://host.example/help" }; },
};
globalThis.testBackend = api;
globalThis.document = { hasFocus: () => true };
await get().init();
assert.equal(get().fatal, null);
assert.equal(get().memoryActive, false);
useStore.setState({ showToast: noop });
get().setDraftText("A");
get().setSelection({ text: "heading" });
globalThis.FileReader = class {
  result = "data:image/png;base64,abc";
  readAsDataURL() { this.onload(); }
};
await get().addAttachments([{ name: "a.png", size: 12, type: "image/png" }]);
const originalScope = composerKey(get());
const pending = get().send("A");
assert.ok(composer(get()).sending);
await get().selectSite("b");
assert.equal(composer(get()).attachments.length, 0);
assert.equal(composer(get()).selection, null);
assert.equal(composer(get()).text, "");
get().setDraftText("B");
await get().send("A", undefined, originalScope);
assert.equal(calls.length, 0, "a stale submit handler cannot send into a different draft");
const originalStart = api.agentStart;
useStore.setState({ tools: { claude: { ok: true, loggedIn: false }, codex: { ok: true } } });
api.agentStart = async () => { throw "not logged in"; };
await get().send("B");
assert.match(get().transcripts.draft.items.at(-1).text, /codex login/);
assert.equal(composer(get()).text, "B");
api.agentStart = originalStart;
useStore.setState({ tools: { claude: { ok: true } } });
start.resolve("session-a");
await pending;
assert.equal(get().currentSessionId, "draft");
assert.equal(composer(get()).text, "B");
fail = true;
await get().send("B");
assert.deepEqual(calls, ["a/session-a/A/heading/1", "b/session-b/B//0"]);
assert.equal(composer(get()).text, "B");
assert.equal(composer(get()).sending, false);
assert.equal(get().transcripts["session-b"].busy, false);
const retry = Promise.withResolvers<void>();
api.agentSend = async () => retry.promise;
const sending = get().send("B");
get().setDraftText("Next edit");
await get().send("Next edit");
retry.resolve();
await sending;
assert.equal(composer(get()).text, "Next edit");
get().openPublish();
assert.equal(get().publish.open, false, "busy assistant blocks publishing");
listeners["agent://permission"]({ sessionId: "session-b", requestId: "allow", request: { tool_name: "Edit" } });
const status = () => get().transcripts["session-b"].items.at(-1).status;
api.agentRespond = async () => { throw "offline"; };
await get().respondPermission("session-b", "allow", {}, "allowed");
assert.equal(status(), "pending", "a failed response can be retried");
const ack = Promise.withResolvers<void>();
api.agentRespond = () => ack.promise;
const response = get().respondPermission("session-b", "allow", {}, "allowed");
assert.equal(status(), "pending");
ack.resolve();
await response;
assert.equal(status(), "allowed");
await get().selectSite("a");
await get().openSession("session-b");
assert.notEqual(get().currentSessionId, "session-b");
await get().removeSite("a");
assert.equal(get().annotations[0].id, "note");
useStore.setState({ transcripts: {}, sessions: { b: [] } });
calls.length = 0;
const opts = { commit: false, message: "", push: true };
get().openPublish();
await get().runPublish("preview", opts);
assert.deepEqual(calls, ["preview"], "even a stale push option never pushes the current branch");
assert.ok(get().publish.error && !get().publish.done && !get().publish.url);
fail = false;
for (sync of ["updated", "failed", "behind"]) {
  get().recordView("desktop");
  get().openPublish();
  await get().runPublish("production", opts);
  assert.ok(get().publish.error);
  if (sync === "updated") assert.deepEqual(get().viewed, {});
}
sync = "current";
get().openPublish();
await Promise.resolve();
revision = "edited again";
await get().runPublish("production", opts);
assert.deepEqual(calls, ["preview"], "changed revisions and sync problems stop before any push");
assert.ok(get().publish.error);
get().openPublish();
await Promise.resolve();
const syncing = Promise.withResolvers<{ state: string }>();
api.siteSync = () => syncing.promise;
const publishing = get().runPublish("production", opts);
await get().cancelPublish();
syncing.resolve({ state: "current" });
await publishing;
assert.ok(get().publish.cancelled && !get().publish.running && !get().publish.done);
assert.deepEqual(calls, ["preview"]);
console.log("Site isolation, retry, removal and publish safety checks passed");
