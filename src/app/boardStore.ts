import { create } from "zustand";
import { isTauri } from "../backend";
import { restoreBoard, transition, type BoardData, type DispatchChange } from "../board";
import { demoBoard } from "../boardDemo";

const key = isTauri ? "changes-board:local:v1" : "changes-board:demo:v1";
function loadBoard(): BoardData {
  const fallback = isTauri ? { cards: [], log: [] } : demoBoard(Date.now());
  try { return restoreBoard(sessionStorage.getItem(key), fallback); }
  catch { return fallback; }
}

export const useBoard = create<BoardData>(() => loadBoard());
export const dispatch: DispatchChange = (id, action) =>
  useBoard.setState((data) => transition(data, id, action, Date.now()));

// One timer for the next completion, independent of which pane is visible.
let timer: ReturnType<typeof setTimeout>;
function schedule(data: BoardData) {
  try { sessionStorage.setItem(key, JSON.stringify(data)); }
  catch { /* Continue in memory if this tab cannot write storage. */ }
  clearTimeout(timer);
  const next = data.cards.filter((card) => card.stage === "working" && card.finishAt).sort((a, b) => a.finishAt! - b.finishAt!)[0];
  if (next) timer = setTimeout(() => dispatch(next.id, { type: "finish" }), Math.max(0, next.finishAt! - Date.now()));
}
schedule(useBoard.getState());
const unsubscribe = useBoard.subscribe(schedule);
if (import.meta.hot) import.meta.hot.dispose(() => { unsubscribe(); clearTimeout(timer); });
