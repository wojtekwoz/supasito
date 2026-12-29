import { useEffect, useRef, useState } from "react";
import { cadences, parseRamble, type BoardSite } from "../board";
import { uid } from "../agent/transcript";
import { dispatch } from "./boardStore";
import { BoardModal } from "./BoardParts";

interface Recognition {
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: () => void;
  onend: () => void;
}
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

function Voice({ append }: { append: (value: string) => void }) {
  const speech = window as SpeechWindow;
  const Engine = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
  const active = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => () => { active.current?.abort(); }, []);
  const toggle = () => {
    if (!Engine) return;
    if (active.current) { active.current.stop(); return; }
    setError(false);
    try {
      const session = new Engine();
      active.current = session;
      session.onresult = (e) => append(Array.from(e.results, (r) => r[0].transcript).join(" "));
      session.onend = () => { active.current = null; setListening(false); };
      session.onerror = () => setError(true);
      setListening(true);
      session.start();
    } catch { setListening(false); setError(true); active.current = null; }
  };
  return <div className="board-row">
    <span title={Engine ? "Dictate a change" : "Voice input is unavailable in this browser"}>
      <button className="btn sm ghost" disabled={!Engine} onClick={toggle}>
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
          <rect x="6" y="1" width="4" height="9" rx="2" /><path d="M3 7a5 5 0 0 0 10 0M8 12v3" />
        </svg>{listening ? "Stop listening" : "Voice"}
      </button>
    </span>
    {error && <span role="alert">Couldn’t hear you. Check microphone access or type below.</span>}
  </div>;
}

type Props = { sites: BoardSite[]; fallback: string; close: () => void; added: (siteId: string) => void };
export function RambleCapture({ sites, fallback, close, added }: Props) {
  const [raw, setRaw] = useState("");
  const [site, setSite] = useState("");
  const [repeat, setRepeat] = useState<string>();
  const [title, setTitle] = useState<string>();
  const [details, setDetails] = useState<string>();
  const parsed = parseRamble(raw, sites, fallback);
  const siteId = site || parsed.siteId;
  const cadence = repeat ?? parsed.cadence ?? "";
  const bullets = details ?? parsed.details.join("\n");
  const request = { siteId, title: (title ?? parsed.title).trim(), cadence: cadence || null,
    details: bullets.split("\n").map((s) => s.trim().replace(/^[-•]\s*/, "")).filter(Boolean) };
  const valid = !!(raw.trim() && request.title && request.details.length && siteId);
  const add = (start: boolean) => {
    if (!valid) return;
    dispatch(uid("change"), { type: "create", raw: raw.trim(), request, start });
    added(siteId);
  };
  return <BoardModal title="New change" close={close}>
    <div className="board-row"><label htmlFor="ramble">What should change?</label>
      <Voice append={(value) => setRaw((text) => [text, value].filter(Boolean).join(" "))} /></div>
    <textarea autoFocus id="ramble" className="text-input" rows={3} value={raw} onChange={(e) => setRaw(e.target.value)}
      placeholder="Ramble here, or try “Check broken links every Friday on Kaszuby Roasters”" />
    <div className="ramble-fields">
      <label>Site<select className="text-input" value={siteId} onChange={(e) => setSite(e.target.value)}>
        <option value="">Choose a website</option>
        {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>
      <label>Preview schedule<select className="text-input" value={cadence} onChange={(e) => setRepeat(e.target.value)}>
        <option value="">Once</option>{cadences.map((c) => <option key={c}>{c}</option>)}
      </select></label>
    </div>
    {!!raw.trim() && <>
      <label>Title<input className="text-input" value={title ?? parsed.title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Details · one per line<textarea className="text-input" rows={3}
        value={details ?? parsed.details.map((line) => "• " + line).join("\n")} onChange={(e) => setDetails(e.target.value)} /></label>
    </>}
    <div className="foot">
      <button className="btn ghost" onClick={close}>Cancel</button>
      <button className="btn" disabled={!valid} onClick={() => add(false)}>Add to To do</button>
      <button className="btn primary" disabled={!valid} onClick={() => add(true)}>Add &amp; simulate</button>
    </div>
  </BoardModal>;
}
