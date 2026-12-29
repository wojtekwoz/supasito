import { useEffect, useState } from "react";
import { matchesSearch, stages, type Stage } from "../board";
import { isTauri } from "../backend";
import { Check, Plus, Search } from "../ui/Icons";
import { cx } from "../util";
import { useStore } from "./store";
import { dispatch, useBoard } from "./boardStore";
import { Schedule, SiteLabel, When } from "./BoardParts";
import { CardDetail } from "./CardDetail";
import { DecisionLog, type BoardItem } from "./DecisionLog";
import { RambleCapture } from "./RambleCapture";
import { previewHtml } from "../boardPreview";

function Tile({ item: { card, site }, open }: { item: BoardItem; open: () => void }) {
  return <article className="change-tile">
    <button className="tile-body" onClick={open} aria-label={`${site.name} · ${card.title} · ${stages[card.stage]}`}>
      <span className="tile-meta"><SiteLabel site={site} /><When at={card.updated} /></span>
      <strong>{card.title}</strong>
      <span className="tile-summary" title={card.summary}>{card.summary}</span>
      {card.stage === "review" && ["pricing", "hero"].includes(card.id) &&
        <span className="tile-sample"><iframe sandbox="" tabIndex={-1} aria-hidden="true" title={card.title} srcDoc={previewHtml(card, site, true)} /></span>}
      <span className="tile-meta">
        <span className="board-agent">{card.agent}</span>
        {card.approved ? <span className="approved"><Check />Client approved</span> :
          card.stage === "review" ? <span className="preview-ready">Preview ready</span> :
            <span>{stages[card.stage]}</span>}
      </span>
    </button>
    {card.cadence ? <Schedule card={card} /> : card.stage === "todo" &&
      <button className="btn sm" onClick={() => dispatch(card.id, { type: "start" })}>Start agent</button>}
  </article>;
}

export function Board() {
  const sites = useStore((s) => s.sites);
  const cards = useBoard((s) => s.cards);
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [log, setLog] = useState(false);
  const [composing, setComposing] = useState(false);
  const selected = useStore((s) => s.boardCardId);
  const setSelected = useStore((s) => s.openBoard);
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const byId = new Map(sites.map((s) => [s.id, s]));
  const siteId = byId.has(filter) ? filter : "";
  const items = cards.flatMap((card) => {
    const site = byId.get(card.siteId);
    return site && (!siteId || siteId === site.id) ? [{ card, site }] : [];
  });
  const detail = items.find(({ card }) => card.id === selected);
  const shown = items.filter(({ card, site }) => matchesSearch(query, site, card));
  return <main className="pane board">
    <div className="titlebar drag" data-tauri-drag-region />
    {detail ? <CardDetail key={selected} {...detail} close={() => setSelected("")} /> : <>
      <header className="board-header">
        <div className="board-row">
          <h1>Changes Board</h1>
          <div className="tabs">
            <button aria-pressed={!log} className={cx(!log && "on")} onClick={() => setLog(false)}>Board</button>
            <button aria-pressed={log} className={cx(log && "on")} onClick={() => setLog(true)}>Decision log</button>
          </div>
          <button className="btn primary push" disabled={!sites.length} onClick={() => setComposing(true)}><Plus />New change</button>
        </div>
        {isTauri && <p>Local demo · Agent runs, previews and publishing are simulated. Open a site to edit its files.</p>}
        <div className="board-tools">
          <div className="site-filters">
            <button aria-pressed={!siteId} onClick={() => setFilter("")}>All sites</button>
            {sites.map((site) => <button key={site.id} aria-pressed={siteId === site.id} onClick={() => setFilter(site.id)}><SiteLabel site={site} /></button>)}
          </div>
          <label className="board-search"><Search /><input type="search" aria-label="Search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder={log ? "Search decisions" : "Search changes"} /></label>
        </div>
      </header>
      <div className="board-scroll" key={log ? "log" : "board"}>
        {!sites.length ? <div className="welcome"><button className="btn" onClick={() => useStore.getState().openAddSite(true)}>Add your first site</button></div>
          : log ? <DecisionLog items={items} query={query} open={setSelected} />
          : <div className="lanes">
            {(Object.keys(stages) as Stage[]).map((stage) => {
              const lane = shown.filter(({ card }) => card.stage === stage);
              return <section key={stage} className="lane" data-stage={stage}>
                <h2><i />{stages[stage]}<span>{lane.length}</span></h2>
                {lane.map((item) => <Tile key={item.card.id} item={item} open={() => setSelected(item.card.id)} />)}
                {!lane.length && <div className="lane-empty">{query ? "No matches" : "No changes"}</div>}
              </section>;
            })}
          </div>}
      </div>
      {composing && <RambleCapture sites={sites} fallback={siteId} close={() => setComposing(false)}
        added={(id) => { setComposing(false); setLog(false); setQuery(""); if (siteId) setFilter(id); }} />}
    </>}
  </main>;
}
