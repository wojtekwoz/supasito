import { nextRun, type BoardData, type Change } from "./board.ts";

type Example = Pick<Change, "id" | "siteId" | "agent" | "title" | "stage" | "route" | "files"> & {
  minutes: number; why: string; action: string; cadence?: string; approved?: boolean;
};

const examples: Example[] = [
  { id: "shipping", siteId: "kaszuby", stage: "todo", agent: "Claude", minutes: 16,
    title: "Clarify the shipping cutoff", route: "/shop", files: [],
    why: "Customers want to know when their coffee ships.", action: "Show the noon cutoff at checkout." },
  { id: "readiness", siteId: "site-demo", stage: "todo", agent: "Codex", minutes: 120, cadence: "Every Monday",
    title: "Check agent-readiness", route: "/", files: [],
    why: "Catch crawler restrictions before the weekly product launch.", action: "Check robots.txt and llms.txt." },
  { id: "origin", siteId: "kaszuby", stage: "working", agent: "Codex", minutes: 3,
    title: "Add tasting notes for Rwanda", route: "/shop/rwanda", files: ["app/shop/rwanda/page.tsx"],
    why: "Help customers choose a roast without opening the brewing guide.", action: "Adding plum and black tea notes." },
  { id: "links", siteId: "kaszuby", stage: "working", agent: "Claude", minutes: 8, cadence: "Every Friday",
    title: "Audit links and sitemap", route: "/", files: [],
    why: "Sold-out coffees left broken links in the shop.", action: "Checking sold-out coffee links." },
  { id: "pricing", siteId: "site-demo", stage: "review", agent: "Claude", minutes: 12,
    title: "Increase pricing CTA contrast", route: "/pricing", files: ["app/pricing/page.tsx", "components/PlanCard.tsx"],
    why: "The pricing button was hard to see and the annual discount was buried in the FAQ.",
    action: "Darker button and 20% annual savings." },
  { id: "hero", siteId: "northstar", stage: "review", agent: "Codex", minutes: 45, approved: true,
    title: "Refresh the studio introduction", route: "/", files: ["components/Hero.tsx"],
    why: "Visitors couldn’t tell what the studio does or how to book a call.",
    action: "New headline and booking button." },
  { id: "work", siteId: "northstar", stage: "live", agent: "Claude", minutes: 230,
    title: "Feature the Fieldwork project", route: "/work", files: ["app/work/page.tsx"],
    why: "Lead the portfolio with the latest brand launch.", action: "Moved Fieldwork to the top." },
  { id: "faq", siteId: "site-demo", stage: "live", agent: "Codex", minutes: 1560,
    title: "Explain enterprise billing", route: "/pricing/faq", files: ["components/BillingFAQ.tsx"],
    why: "Procurement teams asked about payment terms.", action: "Added 30-day invoice terms." },
];

export function demoBoard(now: number): BoardData {
  const cards = examples.map(({ why, action, minutes, ...card }): Change => {
    const updated = now - minutes * 60000;
    return {
      ...card, summary: action, details: [action], cadence: card.cadence ?? null, updated,
      revision: card.stage === "review" || card.stage === "live" ? 1 : 0,
      next: card.cadence ? nextRun(card.cadence, now) : undefined,
      finishAt: card.stage === "working" ? now + minutes * 60000 : undefined,
      messages: [
        { author: "You", text: why, at: updated - 600000 },
        { author: card.agent, text: action, at: updated - (card.approved ? 60000 : 0) },
        ...(card.approved ? [{ author: "Marta", text: "Approved the change · The call link is much easier to find.", at: updated }] : []),
      ],
    };
  });
  const log = examples.map(({ id, action, why, stage }, i) => ({ changeId: id, why, at: cards[i].updated,
    action: stage === "todo" ? "Planned a change. " + action : action })).sort((a, b) => b.at - a.at);
  return { cards, log };
}
