import assert from "node:assert/strict";
import { detectCadence, matchesSearch, nextRun, parseRamble, restoreBoard, stages, transition, type BoardData } from "./board.ts";
import { demoBoard } from "./boardDemo.ts";
import { publishChecks } from "./publishChecks.ts";
import { previewHtml } from "./boardPreview.ts";

const clarity = { id: "site-demo", name: "ClarityOps" };
const studio = { id: "northstar", name: "Northstar Studio" };
const coffee = { id: "kaszuby", name: "Kaszuby Roasters" };
const sites = [clarity, studio, coffee];
const raw = "hey on ClarityOps the pricing CTA feels too faint, make it higher contrast and mention annual billing saves 20%";
const request = parseRamble(raw, sites, studio.id);
assert.deepEqual(request, {
  siteId: clarity.id, title: "Improve pricing CTA contrast", cadence: null,
  details: ["The pricing CTA feels too faint", "Make it higher contrast", "Mention annual billing saves 20%"],
});
const weekly = "audit broken links every Friday on Kaszuby Roasters";
const recurring = parseRamble(weekly, sites);
assert.deepEqual(recurring, { siteId: coffee.id, title: "Audit broken links", details: ["Audit broken links"], cadence: "Every Friday" });
assert.deepEqual(parseRamble("check agent-readiness every MONDAY on northstar studio", sites), {
  siteId: studio.id, title: "Check agent-readiness", details: ["Check agent-readiness"], cadence: "Every Monday",
});
assert.equal(parseRamble("check agent-readiness every Monday", sites, coffee.id).siteId, coffee.id);
assert.equal(parseRamble("Check the footer", sites).siteId, "");
assert.equal(parseRamble("please review ClarityOpsPlus", sites, studio.id).siteId, studio.id);
assert.equal(parseRamble("on northstar studio please check links", [{ name: "Northstar", id: "short" }, studio]).siteId, studio.id);
assert.equal(parseRamble("for A+B, fix nav", [...sites, { name: "A+B", id: "ab" }]).siteId, "ab");
assert.deepEqual(parseRamble("  ", []), { siteId: "", title: "", details: [], cadence: null });
assert.deepEqual(parseRamble("Fix navigation.\nRemove contact form; add hours", sites).details, ["Fix navigation", "Remove contact form", "Add hours"]);
assert.ok(parseRamble("add more content ".repeat(20), sites).title.length <= 64);

for (const [phrase, result] of [
  ["daily", "Daily"], ["Every  day", "Daily"], ["Weekly", "Weekly"], ["every week", "Weekly"],
  ["EVERY MONTH", "Monthly"], ["monthly", "Monthly"], ["every Sunday", "Every Sunday"],
  ["biweekly", null], ["everyday", null], ["next Monday", null], ["every Mondayish", null],
]) assert.equal(detectCadence(`Run it ${phrase}.`), result, phrase!);
const local = (month: number, day: number) => new Date(2026, month - 1, day, 9).getTime();
const now = local(12, 29);
assert.equal(nextRun("Every Monday", now), local(13, 4));
assert.equal(nextRun("Every Tuesday", now), local(13, 5));
assert.equal(nextRun("Every Friday", now), local(13, 1));
assert.equal(nextRun("Weekly", now), local(13, 5));
assert.equal(nextRun("Daily", local(3, 28)), local(3, 29));
assert.equal(nextRun("Monthly", local(1, 31)), local(2, 28));

const data = demoBoard(now);
assert.equal(data.cards.length, 8);
assert.equal(data.log.length, 8);
for (const stage of Object.keys(stages)) assert.equal(data.cards.filter((card) => card.stage === stage).length, 2);
for (const site of sites) assert.ok(data.cards.some((c) => c.siteId === site.id));
const pricing = data.cards.find((c) => c.id === "pricing")!;
const hero = data.cards.find((c) => c.id === "hero")!;
assert.ok(hero.approved);
for (const entry of data.log) assert.ok(data.cards.some((card) => entry.changeId === card.id));
const find = (query: string) => data.log.filter((entry) => {
  const change = data.cards.find((card) => card.id === entry.changeId)!;
  return matchesSearch(query, sites.find((site) => site.id === change.siteId)!, change, entry);
}).map((entry) => entry.changeId);
assert.deepEqual(find("pricing CONTRAST clarityops"), ["pricing"]);
assert.deepEqual(find("robots llms"), ["readiness"]);
assert.deepEqual(find("   llms.txt,   robots   "), ["readiness"]);
assert.deepEqual(find("codex visitors Northstar"), ["hero"]);
assert.deepEqual(find("codex visitors clarityops"), []);
assert.deepEqual(find("pricing contrast nonexistent"), []);
assert.equal(find(" ").length, data.log.length);
assert.ok(matchesSearch("client approved", studio, hero));
assert.ok(matchesSearch("ready review pricing", clarity, pricing));
assert.ok(matchesSearch("every Monday", clarity, data.cards.find((c) => c.id === "readiness")!));

const created = transition(data, "new", { type: "create", raw, request, start: false }, now);
assert.equal(created.cards[0].stage, "todo");
assert.equal(created.cards[0].messages[0].text, raw);
assert.equal(created.log[0].why, raw);
assert.equal(data.cards.length, 8);
assert.equal(transition(created, "new", { type: "publish", override: true }, now), created);
assert.equal(transition(created, "new", { type: "approve", name: "", text: "" }, now), created);
assert.equal(transition(created, "new", { type: "pause" }, now), created);
const working = transition(created, "new", { type: "start" }, now);
assert.equal(working.cards[0].stage, "working");
const end = working.cards[0].finishAt!;
assert.equal(transition(working, "new", { type: "start" }, now), working);
assert.equal(transition(working, "new", { type: "finish" }, end - 1), working);
const empty: BoardData = { cards: [], log: [] };
const restored = restoreBoard(JSON.stringify(working), empty);
const ready = transition(restored, "new", { type: "finish" }, end);
assert.equal(ready.cards[0].stage, "review");
assert.equal(ready.cards[0].revision, 1);
assert.equal(transition(ready, "new", { type: "finish" }, end), ready);
assert.equal(transition(ready, "new", { type: "message", text: " " }, end), ready);
const reply = transition(ready, "new", { type: "message", text: "Check mobile" }, end);
assert.equal(reply.cards[0].messages.length, ready.cards[0].messages.length + 2);
assert.equal(reply.log[0].why, "Check mobile");
assert.equal(reply.cards[0].messages.at(-1)?.author, "Claude");
assert.equal(reply.cards.find((c) => c.id === "hero"), restored.cards.find((c) => c.id === "hero"));

const approval = { type: "approve", name: "Jo", text: "Fits the brand" } as const;
const approved = transition(reply, "new", approval, end);
assert.equal(approved.cards[0].approved, true);
assert.equal(approved.cards[0].messages.at(-1)?.author, "Jo");
assert.equal(approved.log[0].why, "Fits the brand");
assert.equal(transition(approved, "new", approval, end), approved);
assert.equal(transition(approved, "new", { type: "tweak", text: " ", name: "" }, end), approved);
const tweak = transition(approved, "new", { type: "tweak", text: "Increase padding", name: "" }, end);
assert.equal(tweak.cards[0].approved, false);
assert.equal(restoreBoard(JSON.stringify(tweak), empty).cards[0].tweak, "Increase padding");
assert.equal(tweak.cards[0].messages.at(-1)?.author, "Client");
const preflight = publishChecks({ dev: null, logs: [], viewed: {}, notes: [], clientNote: tweak.cards[0].tweak, audit: null, route: "/pricing" });
assert.equal(preflight.rows.find((row) => row.label === "Review notes")?.detail, "1 pending");
assert.match(preflight.prompt, /Increase padding/);
const fixing = transition(tweak, "new", { type: "fix" }, end);
assert.equal(fixing.cards[0].stage, "working");
assert.match(fixing.log[0].why, /Increase padding/);
assert.equal(transition(approved, "new", { type: "fix" }, end).cards[0].approved, false);
const fixed = transition(fixing, "new", { type: "finish" }, end + 5000);
assert.equal(fixed.cards[0].revision, 2);
assert.equal(fixed.cards[0].tweak, undefined);
assert.equal(fixed.cards[0].stage, "review");
for (const override of [true, false]) {
  const published = transition(fixed, "new", { type: "publish", override }, end + 6000);
  assert.equal(published.cards[0].stage, "live");
  assert.match(published.log[0].why, override ? /anyway/ : /passed/);
  assert.match(published.cards[0].messages.at(-1)!.text, /live/);
  assert.equal(transition(published, "new", { type: "publish", override }, end), published);
}

const running = transition(data, "weekly", { type: "create", request: recurring, raw: weekly, start: true }, now);
assert.equal(running.cards[0].stage, "working");
assert.equal(running.log.length, data.log.length + 2);
const paused = transition(running, "weekly", { type: "pause" }, now);
assert.equal(paused.cards[0].next, undefined);
const completed = transition(paused, "weekly", { type: "finish" }, now + 3000);
assert.equal(completed.cards[0].paused, true);
assert.equal(completed.cards[0].next, undefined);
assert.match(completed.log[0].action, /sitemap/);
const resumed = transition(completed, "weekly", { type: "pause" }, now + 4000);
assert.equal(resumed.cards[0].next, local(13, 1));
const rerun = transition(resumed, "weekly", { type: "run" }, now + 5000);
assert.equal(rerun.cards[0].stage, "working");
assert.equal(rerun.cards.length, running.cards.length);
assert.equal(transition(rerun, "weekly", { type: "run" }, now + 5000), rerun);

for (const raw of [null, "", "{", "null", "{}", '{"cards":[{}],"log":[]}', JSON.stringify({ cards: [{ ...hero, updated: null }], log: [] })]) {
  assert.equal(restoreBoard(raw, data), data);
}
assert.deepEqual(restoreBoard(JSON.stringify(empty), data), empty);
assert.doesNotMatch(previewHtml(pricing, clarity, false), /Save 20%/);
assert.match(previewHtml(pricing, clarity, true), /Save 20%/);
assert.doesNotMatch(previewHtml(hero, studio, false), /Book a call/);
assert.match(previewHtml(hero, studio, true), /Book a call/);
const injection = "<img src='https://invalid.example'><script>bad()</script>";
const safe = previewHtml({ ...ready.cards[0], summary: injection }, { ...studio, name: injection }, true);
assert.doesNotMatch(safe, /<img|<script/);
assert.match(safe, /&lt;img/);
console.log("Changes board, capture, scheduling, search, preview and review transitions passed");
