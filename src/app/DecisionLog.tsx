import { matchesSearch, type BoardSite, type Change } from "../board";
import { SiteLabel, When } from "./BoardParts";
import { useBoard } from "./boardStore";

export type BoardItem = { card: Change; site: BoardSite };
export function DecisionLog({ items, query, open }: { items: BoardItem[]; query: string; open: (id: string) => void }) {
  const log = useBoard((s) => s.log);
  const related = new Map(items.map((item) => [item.card.id, item]));
  const rows = log.flatMap((entry, i) => {
    const item = related.get(entry.changeId);
    if (!item || !matchesSearch(query, item.site, item.card, entry)) return [];
    const { card, site } = item;
    return <article key={i} className="decision">
      <div className="board-row"><SiteLabel site={site} /><span>{card.agent}</span><When at={entry.at} /></div>
      <strong>{entry.action}</strong>
      <p>Why · {entry.why}</p>
      <button onClick={() => open(card.id)}>{card.title} ↗</button>
    </article>;
  });
  return <div className="decision-list">{rows.length ? rows : <p>No decisions match this view.</p>}</div>;
}
