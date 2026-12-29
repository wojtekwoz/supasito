export const stages = { todo: "To do", working: "Agent working", review: "Ready for review", live: "Live" };
export type Stage = keyof typeof stages;
export type BoardSite = { id: string; name: string };
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const cadences = ["Daily", "Weekly", "Monthly", ...weekdays.map((day) => "Every " + day)];
const schedule = /\b(?:every\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|day|week|month)|daily|weekly|monthly)\b/i;

export function detectCadence(text: string): string | null {
  const match = text.match(schedule)?.[0].toLowerCase().replace(/\s+/g, " ");
  if (!match) return null;
  const period = match.replace(/^every /, "");
  const day = weekdays.find((d) => d.toLowerCase() === period);
  if (day) return "Every " + day;
  if (period === "day" || period === "daily") return "Daily";
  return period.startsWith("week") ? "Weekly" : "Monthly";
}

// Local calendar dates, including across daylight saving and short months.
export function nextRun(cadence: string, from: number): number {
  const date = new Date(from);
  const day = weekdays.indexOf(cadence.replace(/^Every /, ""));
  if (cadence === "Monthly") {
    const target = date.getDate();
    date.setMonth(date.getMonth() + 2, 0);
    date.setDate(Math.min(target, date.getDate()));
  } else {
    const days = day >= 0 ? (day - date.getDay() + 7) % 7 || 7 : cadence === "Weekly" ? 7 : 1;
    date.setDate(date.getDate() + days);
  }
  date.setHours(9, 0, 0, 0);
  return date.getTime();
}

export type Request = { siteId: string; title: string; details: string[]; cadence: string | null };
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export function parseRamble(text: string, sites: BoardSite[], fallback?: string): Request {
  const input = text.trim().replace(/[^\S\n]+/g, " ");
  let body = input;
  // Prefer the longest name and match whole words, even for names like “A+B”.
  for (const site of [...sites].sort((a, b) => b.name.length - a.name.length)) {
    const name = site.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])(?:(?:on|for|at) )?${name}(?![\\p{L}\\p{N}])`, "iu");
    if (pattern.test(input)) {
      fallback = site.id;
      body = input.replace(pattern, "$1 ");
      break;
    }
  }
  const cadence = detectCadence(body);
  const clean = body.replace(schedule, " ").replace(/[ \t]+/g, " ")
    .replace(/^(?:(?:hey|hi|please|can you|could you|i want to|let’s|let's)\b|[\s,:!—-])+/i, "").trim();
  const details = clean.split(/(?:[,;\n]+|[.!?]\s+|\s+and\s+(?=add|mention|update|make|check|show|remove|fix|include|change|replace))/i)
    .map((s) => capitalize(s.trim().replace(/^[-•]\s*|[.!?]+$/g, ""))).filter(Boolean);
  if (!details.length && input) details.push(capitalize(input));
  let title = details[0] ?? "";
  if (/pricing/i.test(clean) && /contrast|faint/i.test(clean)) title = "Improve pricing CTA contrast";
  if (title.length > 64) title = title.slice(0, 63).replace(/\s+\S*$/, "") + "…";
  return { siteId: fallback || sites[0]?.id || "", title, details, cadence };
}

export type Message = { author: string; text: string; at: number };
export type Change = Request & {
  id: string;
  agent: "Claude" | "Codex";
  stage: Stage;
  summary: string;
  route: string;
  files: string[];
  updated: number;
  messages: Message[];
  approved?: boolean;
  feedback?: string;
  tweak?: string;
  result?: string;
  paused?: boolean;
  next?: number;
  finishAt?: number;
  revision: number;
};
export type Decision = { changeId: string; action: string; why: string; at: number };
export type BoardData = { cards: Change[]; log: Decision[] };

export function matchesSearch(query: string, site: BoardSite, change: Change, entry?: Decision) {
  const haystack = [site.name, change.agent, change.title, change.cadence, change.route,
    ...change.files, ...(entry ? [entry.action, entry.why] : [stages[change.stage], change.summary, ...change.details,
      change.approved && "Client approved", change.stage === "review" && "Preview ready"])].join(" ").toLowerCase();
  return (query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).every((word) => haystack.includes(word));
}

export type BoardAction =
  | { type: "create"; request: Request; raw: string; start: boolean }
  | { type: "start" | "fix" | "run" | "pause" | "finish" }
  | { type: "publish"; override: boolean }
  | { type: "message"; text: string }
  | { type: "approve" | "tweak"; name: string; text: string };
function completionNote(card: Change) {
  if (!card.cadence) return card.revision ? "Updated the preview and adjusted spacing for narrow screens." : `Prepared a preview for “${card.title}”.`;
  if (/link|sitemap/i.test(card.title)) return "Checked the sitemap and internal links. No broken links found.";
  if (/readiness/i.test(card.title)) return "Checked robots.txt, llms.txt and page metadata. Review the readiness score before publishing.";
  return `Finished the scheduled check for “${card.title}”.`;
}

export type DispatchChange = (id: string, action: BoardAction) => void;

// Each transition updates the thread and decision history together. finishAt belongs
// to the run, so leaving the board or reloading a tab can't strand a working card.
export function transition(data: BoardData, id: string, action: BoardAction, at: number): BoardData {
  const current = data.cards.find((c) => c.id === id);
  const record = (card: Change, what: string, why: string, ...messages: Message[]): BoardData => {
    const updated = { ...card, updated: at, messages: [...card.messages, ...messages] };
    return {
      cards: [updated, ...data.cards.filter((c) => c.id !== id)],
      log: [{ changeId: id, action: what, why, at }, ...data.log],
    };
  };
  const msg = (author: string, text: string) => ({ author, text, at });
  if (action.type === "create") {
    const r = action.request;
    if (current || !r.siteId || !r.title.trim() || !r.details.length) return data;
    const route = /pricing/i.test(r.title) ? "/pricing" : "/";
    const card: Change = { ...r, id, stage: "todo", agent: "Claude", summary: r.details.join(" · "),
      route, files: [], revision: 0, messages: [], updated: at, next: r.cadence ? nextRun(r.cadence, at) : undefined };
    const created = record(card, r.cadence ? `Scheduled maintenance · ${r.cadence}` : "Added a change to To do", action.raw, msg("You", action.raw));
    return action.start ? transition(created, id, { type: "start" }, at) : created;
  }
  if (!current) return data;
  const c = current;
  const agent = (text: string) => msg(c.agent, text);
  switch (action.type) {
    case "pause": {
      if (!c.cadence) return data;
      const what = c.paused ? "Resumed maintenance" : "Paused maintenance";
      return record({ ...c, paused: !c.paused, next: c.paused ? nextRun(c.cadence, at) : undefined },
        what, `You changed the schedule for “${c.title}” · ${c.cadence}`, msg("You", what));
    }
    case "start":
    case "fix":
    case "run": {
      if (c.stage === "working" || (action.type === "run" && !c.cadence) ||
          (action.type === "start" && c.stage !== "todo") || (action.type === "fix" && c.stage !== "review")) return data;
      const fix = action.type === "fix";
      const what = fix ? "Started a fix pass" : c.cadence ? "Started a maintenance check" : "Started work on the preview";
      const why = fix ? [c.tweak, c.feedback].filter(Boolean).join(" · ") || "Check the latest request and correct any layout issues before publishing." : c.summary;
      return record({ ...c, stage: "working", approved: false, finishAt: at + 2400 }, what, why,
        ...(fix ? [msg("You", "Please revise the preview. " + why)] : []),
        agent(c.cadence ? `I’m running “${c.title}” and will flag anything that needs attention.` :
          `I’m reviewing ${c.route} at desktop and phone widths before I send it back.`));
    }
    case "finish": {
      if (c.stage !== "working" || !c.finishAt || c.finishAt > at) return data;
      const note = completionNote(c);
      const files = c.files.length || c.cadence ? c.files : [c.route === "/pricing" ? "app/pricing/page.tsx" : "app/page.tsx"];
      return record({ ...c, stage: "review", finishAt: undefined, feedback: undefined, tweak: undefined, result: note, files, revision: c.revision + 1,
        next: c.cadence && !c.paused ? nextRun(c.cadence, at) : undefined }, note, c.tweak || c.feedback || c.summary, agent(note));
    }
    case "message": {
      const text = action.text.trim();
      if (!text) return data;
      const reply = /phone|mobile|narrow/i.test(text) ? "I’ll check the narrow layout for wrapping and clipped buttons." :
        /copy|text|word/i.test(text) ? "I’ll keep the wording concise and leave the layout alone." :
        `I’ve added that to the review notes for “${c.title}”.`;
      return record({ ...c, feedback: text }, "Recorded a follow-up for review", text, msg("You", text), agent(reply));
    }
    case "approve":
    case "tweak": {
      const approve = action.type === "approve";
      const text = action.text.trim();
      if (c.stage !== "review" || (approve ? c.approved : !text)) return data;
      const name = action.name.trim() || "Client";
      const what = approve ? "Approved the change" : "Requested a tweak";
      return record({ ...c, approved: approve, tweak: approve ? undefined : text },
        `${name} · ${what}`, text || "The client signed off on this preview.", msg(name, [what, text].filter(Boolean).join(" · ")));
    }
    case "publish": {
      if (c.stage !== "review") return data;
      return record({ ...c, stage: "live" }, `Published “${c.title}”`,
        action.override ? "You chose Publish anyway after reviewing the open checks." : "All four pre-publish checks passed.",
        agent(`Published ${c.route}. This change is now live on the demo board.`));
    }
  }
}

export function restoreBoard(raw: string | null, fallback: BoardData): BoardData {
  if (!raw) return fallback;
  try {
    const data: BoardData = JSON.parse(raw);
    const timestamp = (value: number) => Number.isFinite(value) && Math.abs(value) <= 8.64e15;
    const strings = (list: string[]) => Array.isArray(list) && list.every((s) => typeof s === "string");
    if (Array.isArray(data.cards) && Array.isArray(data.log) &&
        data.cards.every((c) => Object.prototype.hasOwnProperty.call(stages, c.stage) && timestamp(c.updated) &&
          strings([c.id, c.siteId, c.title, c.agent, c.summary, c.route]) && strings(c.details) && strings(c.files) &&
          (c.cadence === null || cadences.includes(c.cadence)) && Number.isInteger(c.revision) &&
          (c.stage !== "working" || (c.finishAt && timestamp(c.finishAt))) &&
          Array.isArray(c.messages) && c.messages.every((m) => timestamp(m.at) && strings([m.author, m.text]))) &&
        data.log.every((d) => timestamp(d.at) && strings([d.changeId, d.action, d.why]))) return data;
  } catch { /* Missing or interrupted session writes start a fresh board. */ }
  return fallback;
}
