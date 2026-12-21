import { useRef, useState, type PointerEvent } from "react";
import { t } from "@/lib/i18n";
import { draftKey, eraseAt, EXERCISE_FONT, layoutExercise, PAGE_HEIGHT, PAGE_WIDTH, pagePoint, parseDraft, renderPage, type Point, type Stroke } from "./drawing";

type NotebookProps = {
  memberId: string;
  exerciseId: string;
  title: string;
  exercise: string;
  onExport?: (image: Blob, snapshot: string) => void | Promise<void>;
  pending?: boolean;
  onRetry?: () => void;
  sending?: boolean;
  acceptedSnapshot?: string | null;
};

export function NotebookCanvas(props: NotebookProps) {
  return <NotebookPage key={draftKey(props.memberId, props.exerciseId)} {...props} />;
}

function NotebookPage({ memberId, exerciseId, title, exercise, onExport, pending, onRetry, sending, acceptedSnapshot }: NotebookProps) {
  const key = draftKey(memberId, exerciseId);
  const [initial] = useState(() => {
    try { return { strokes: parseDraft(localStorage.getItem(key)), error: "" }; }
    catch { return { strokes: [] as Stroke[], error: "Could not open this saved page. It has not been changed." }; }
  });
  const [strokes, setStrokes] = useState<Stroke[]>(initial.strokes);
  const [history, setHistory] = useState<Stroke[][]>([]);
  const [unreadable, setUnreadable] = useState(Boolean(initial.error));
  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [error, setError] = useState(initial.error);
  const [working, setWorking] = useState(false);
  const current = useRef<Stroke[]>(initial.strokes);
  const gesture = useRef<{ id: number; before: Stroke[]; strokes: Stroke[] } | null>(null);
  const exporting = useRef(false);

  function save(next: Stroke[]) {
    current.current = next;
    setStrokes(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setError("");
    } catch { setError("Could not save this page on this device. Keep it open and try again."); }
  }

  function point(event: PointerEvent<SVGSVGElement>): Point {
    return pagePoint(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
  }

  function begin(event: PointerEvent<SVGSVGElement>) {
    if (event.pointerType === "touch" || event.button !== 0 || gesture.current || unreadable) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const before = current.current;
    const next = tool === "pen" ? [...before, [point(event)]] : eraseAt(before, point(event));
    gesture.current = { id: event.pointerId, before, strokes: next };
    setStrokes(next);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    const nextPoint = point(event);
    active.strokes = tool === "pen"
      ? [...active.strokes.slice(0, -1), [...active.strokes[active.strokes.length - 1]!, nextPoint]]
      : eraseAt(active.strokes, nextPoint);
    setStrokes(active.strokes);
  }

  function finish(event: PointerEvent<SVGSVGElement>) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    gesture.current = null;
    if (active.strokes !== active.before) {
      setHistory((previous) => [...previous, active.before]);
      save(active.strokes);
    }
  }

  async function exportImage() {
    if (!current.current.length || !onExport || exporting.current || pending || sending) return;
    exporting.current = true;
    setWorking(true);
    try {
      const snapshot = current.current;
      const canvas = document.createElement("canvas");
      canvas.width = PAGE_WIDTH;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      context.font = EXERCISE_FONT;
      const layout = layoutExercise(exercise, (text) => context.measureText(text).width);
      canvas.height = PAGE_HEIGHT + layout.height;
      renderPage(context, snapshot, layout);
      const image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!image) throw new Error("PNG export failed");
      await onExport(image, JSON.stringify(snapshot));
    } catch { setError("Could not prepare this page. Your writing is still here."); }
    finally { exporting.current = false; setWorking(false); }
  }

  const button = "min-h-11 rounded-lg px-4 text-sm text-ink hover:bg-raised aria-pressed:bg-raised focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40";
  return <section className="mx-auto flex h-dvh max-w-3xl flex-col bg-app text-ink" aria-label="Notebook">
    <header className="border-b border-hairline px-4 py-3"><h1 className="text-base font-semibold">{title}</h1></header>
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <div className="mx-auto overflow-hidden rounded-lg border border-hairline bg-card text-ink">
      {exercise && <p dir="auto" className="whitespace-pre-wrap break-words px-5 pt-5 pb-3 text-base">{exercise}</p>}
      <svg viewBox={`0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`} className="block w-full touch-none" aria-label="Writing page. Use a stylus to write." role="img"
        onPointerDown={begin} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
        {strokes.map((stroke, index) => stroke.length === 1
          ? <circle key={index} cx={stroke[0]!.x} cy={stroke[0]!.y} r={2} fill="currentColor" />
          : <polyline key={index} points={stroke.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />)}
      </svg>
      </div>
    </div>
    {error && <p role="alert" className="px-4 py-2 text-sm text-danger">{error}</p>}
    {unreadable && <button type="button" className={button} onClick={() => {
      try { localStorage.removeItem(key); setUnreadable(false); setError(""); }
      catch { setError("Could not remove the saved page on this device."); }
    }}>Discard unreadable page</button>}
    <div role="toolbar" aria-label="Writing tools" className="flex flex-wrap items-center gap-1 border-t border-hairline p-2">
      <button type="button" className={button} aria-pressed={tool === "pen"} onClick={() => setTool("pen")}>Pen</button>
      <button type="button" className={button} aria-pressed={tool === "eraser"} onClick={() => setTool("eraser")}>Eraser</button>
      <button type="button" className={button} disabled={!history.length} onClick={() => { const previous = history[history.length - 1]; if (previous) { setHistory(history.slice(0, -1)); save(previous); } }}>Undo</button>
      <button type="button" className={button} disabled={!strokes.length} onClick={() => { setHistory((previous) => [...previous, current.current]); save([]); }}>Clear page</button>
      <button type="button" className="ui-button ui-button-primary ms-auto min-h-11 px-4" disabled={working || sending || (!pending && (!strokes.length || !onExport || JSON.stringify(strokes) === acceptedSnapshot))} onClick={() => pending ? onRetry?.() : void exportImage()}>{pending ? t("notebook.retrySending") : t("notebook.checkWork")}</button>
    </div>
  </section>;
}
