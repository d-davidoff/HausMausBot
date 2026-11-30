import { ExternalLink, Play, RotateCcw, Timer } from "lucide-react";
import { useEffect, useState } from "react";
import { openExternal } from "../../sdk/index.ts";
import { videos } from "./videos.ts";

const durations = [2, 5, 10, 15, 20];
const button = "inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-hairline px-3 text-[13px] font-medium text-ink hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50";

export function App() {
  const [duration, setDuration] = useState(10);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(600);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (endsAt === null) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        setEndsAt(null);
        setComplete(true);
      }
    };
    tick();
    const interval = window.setInterval(tick, 250);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [endsAt]);

  const time = [Math.floor(secondsLeft / 60), secondsLeft % 60]
    .map((part) => String(part).padStart(2, "0")).join(":");

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-semibold leading-[26px] text-ink">Home Exercise</h1>
          <p className="mt-1 text-[13px] text-ink-secondary">Choose a video and make time to move.</p>
        </div>
      </header>

      <section aria-label="Session timer" className="flex flex-wrap items-center gap-3 rounded-xl border border-hairline p-4">
        <Timer size={16} aria-hidden="true" className="text-ink-secondary" />
        <span className="text-[13px] font-medium">Session</span>
        <div role="group" aria-label="Session duration" className="flex flex-wrap gap-1">
          {durations.map((minutes) => (
            <button key={minutes} type="button" disabled={endsAt !== null} aria-pressed={duration === minutes}
              onClick={() => { setDuration(minutes); setSecondsLeft(minutes * 60); setComplete(false); }}
              className={`${button} ${duration === minutes ? "bg-ink/[0.10]" : ""}`}>
              {minutes} min
            </button>
          ))}
        </div>
        {endsAt === null ? (
          <button type="button" className={button} onClick={() => {
            setComplete(false);
            setSecondsLeft(duration * 60);
            setEndsAt(Date.now() + duration * 60_000);
          }}>Start</button>
        ) : (
          <button type="button" className={button} onClick={() => {
            setEndsAt(null);
            setSecondsLeft(duration * 60);
          }}><RotateCcw size={16} aria-hidden="true" /> Reset</button>
        )}
        <span role="timer" aria-label="Time remaining" className="font-mono text-[20px] tabular-nums">{time}</span>
        {complete && <span role="status" className="text-[13px] text-success">Session complete</span>}
      </section>

      <section aria-label="Exercise videos">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">Exercise videos</h2>
          <p className="text-[12px] text-ink-secondary">Videos open in Instagram or Facebook.</p>
        </div>
        {error && <p role="alert" className="mb-3 text-[13px] text-danger">{error}</p>}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {videos.map((video) => (
            <li key={video.url}>
              <button type="button" className="flex min-h-28 w-full cursor-pointer flex-col items-start justify-between gap-4 rounded-xl border border-hairline p-4 text-start hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-focus"
                onClick={() => {
                  setError("");
                  void openExternal(video.url).catch(() => setError("Couldn't open the video. Try again."));
                }}>
                <Play size={16} aria-hidden="true" className="text-ink-secondary" />
                <span className="flex w-full items-end justify-between gap-2">
                  <span><span className="block text-[13px] font-medium">{video.title}</span><span className="text-[12px] text-ink-secondary">{video.platform}</span></span>
                  <ExternalLink size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
