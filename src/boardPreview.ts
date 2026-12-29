import type { BoardSite, Change } from "./board.ts";

// Even in a scriptless sandbox, keep requests out of markup and resource URLs.
function escape(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function previewHtml(card: Change, site: BoardSite, after: boolean): string {
  const studio = site.id === "northstar";
  const coffee = site.id === "kaszuby";
  const accent = studio ? "#34214a" : coffee ? "#254334" : "#182c46";
  const bg = studio ? "#e9e3f7" : coffee ? "#f5ebd7" : "#eef3fa";
  const pick = (before: string, updated: string) => escape(after ? updated : before);
  let body: string;
  if (card.id === "pricing") {
    body = `<section><b>Team plan</b><h1>$24 <small>/ seat</small></h1>
      <p>Shared decisions and unlimited projects</p>
      <strong style="background:${after ? accent : "#b7c4d2"}">Start free trial →</strong>
      ${after ? "<em>Save 20% with annual billing</em>" : ""}</section>`;
  } else if (card.id === "hero") {
    body = `<div class="star">✳</div><article><h1>${pick("Design with purpose", "Brand identities for independent minds.")}</h1>
      <p>Design studio · Gdańsk, PL</p><strong>${pick("Our work", "Book a call ↗")}</strong></article>`;
  } else if (card.cadence) {
    body = `<section><b>Site health</b><h1>${escape(card.title)}</h1><p>${pick("Awaiting the next check", card.result ?? "Check requested")}</p></section>`;
  } else {
    const changes: Record<string, [string, string, string]> = {
      shipping: ["Freshly roasted coffee", "Ships on weekdays", "Order by noon for same-day shipping"],
      origin: ["Rwanda · Nyamasheke", "Light roast", "Light roast · Plum and black tea"],
      work: ["Selected work", "Studio Archive", "Fieldwork · Visual identity"],
      faq: ["Enterprise billing", "Contact sales", "Pay by invoice within 30 days"],
    };
    const [heading, before, updated] = changes[card.id] ?? [site.name, "Welcome", card.summary];
    body = `<article><h1>${escape(heading)}</h1><p>${pick(before, updated)}</p><strong>${coffee ? "Shop coffee" : "Learn more"} →</strong></article>`;
  }
  return `<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;color:${accent};background:${bg};font:14px/1.35 system-ui;overflow-wrap:anywhere}
    header{padding:14px 6%;font-size:12px;font-weight:700;display:flex;justify-content:space-between}
    main{position:relative;display:grid;place-items:center;min-height:calc(100vh - 52px);padding:10px 6% 22px;overflow:hidden}
    article{width:100%;position:relative;max-width:500px}section{border-radius:16px;background:white;padding:18px 22px;width:100%;max-width:340px}
    h1{font:${studio ? "normal" : "600"} clamp(22px,7vw,39px)/1.06 ${studio ? "Georgia" : "system-ui"};letter-spacing:-.04em;margin:8px 0;max-width:15ch}
    small{font:13px system-ui;letter-spacing:0}p{margin:8px 0 16px}strong,em{display:block;width:fit-content;font:bold 12px system-ui}
    strong{padding:${after && card.revision > 1 ? "12px 20px" : "9px 16px"};background:${accent};color:white;border-radius:${studio ? "40px" : "7px"}}
    em{margin-top:10px;color:#186045;font-size:11px}.star{position:absolute;font-size:50vw;right:-5%;color:#cdb9ef;line-height:1}
  </style><header>${escape(site.name)} <span>☰</span></header><main>${body}</main>`;
}
