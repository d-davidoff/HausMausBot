import { useCallback, useEffect, useRef, useState } from "react";
import { listChallenges, createChallenge, completeChallenge } from "./challenge-store.ts";
import { addDays, dayInZone, type Challenge } from "./challenges.ts";
import { exerciseVideo } from "./links.ts";
import type { ExerciseVideo } from "./videos.ts";

const button = "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-lg border border-hairline px-3 text-[13px] font-medium text-ink hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50";
const input = "min-h-9 rounded-lg border border-hairline bg-inset px-3 text-[13px] text-ink focus-visible:outline-2 focus-visible:outline-focus";
const presets = [3, 5, 7, 21, 30];
type Selection = { video: ExerciseVideo; title: string };


export function Challenges({ selection, onClose, onPlay, onStart }: { selection: Selection | null; onClose(): void; onPlay(video: ExerciseVideo): void; onStart(video: ExerciseVideo, minutes: number): void }) {
  const formHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (selection) formHeading.current?.focus(); }, [selection]);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [clock, setClock] = useState(() => Date.now());
  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true);
    try {
      const result = await listChallenges();
      setChallenges(result); setError("");
    } catch { setError("Couldn't load challenges. Try again."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(true); }, [refresh]);
  useEffect(() => {
    const tick = () => setClock(Date.now());
    const resume = () => { tick(); if (document.visibilityState === "visible") void refresh(); };
    const timer = window.setInterval(tick, 30_000);
    window.addEventListener("focus", resume); document.addEventListener("visibilitychange", resume);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", resume); document.removeEventListener("visibilitychange", resume); };
  }, [refresh]);
  const complete = async (challenge: Challenge, date: string, completed: boolean) => {
    setBusy(challenge.id); setError("");
    try {
      const result = await completeChallenge(challenge, date, completed);
      setChallenges((current) => current.map((item) => item.id === challenge.id ? result : item));
    } catch { await refresh(); setError("Couldn't update today's session. Check the date and try again."); }
    finally { setBusy(""); setClock(Date.now()); }
  };
  return <section aria-label="Challenges" className="flex flex-col gap-3">
    <h2 className="text-[15px] font-semibold">Challenges</h2>
    {selection && <ChallengeForm key={selection.video.url} headingRef={formHeading} selection={selection} onCancel={onClose} onCreated={(challenge) => { setChallenges((current) => [challenge, ...current.filter((item) => item.id !== challenge.id)]); onClose(); }} />}
    {loading && <p role="status" className="text-[13px] text-ink-secondary">Loading challenges…</p>}
    {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-danger">{error}<button type="button" className={button} onClick={() => void refresh(true)}>Try again</button></div>}
    {!loading && !error && challenges.length === 0 && <p className="text-[13px] text-ink-secondary">Choose a video below to start a challenge.</p>}
    <ul className="flex flex-col gap-3">{challenges.map((challenge) => {
      const today = dayInZone(challenge.timeZone, new Date(clock));
      const active = today >= challenge.startDate && today < addDays(challenge.startDate, challenge.days);
      const done = challenge.completedDates.includes(today);
      const video = exerciseVideo(challenge.videoUrl, challenge.videoTitle);
      return <li key={challenge.id} className="flex flex-col gap-3 rounded-xl border border-hairline p-4">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-[14px] font-semibold">{challenge.videoTitle}</h3><p className="text-[13px] text-ink-secondary">{challenge.completedDates.length} of {challenge.days} days complete · {challenge.sessionMinutes} min · {challenge.timeZone}</p></div>
          {video && <button type="button" className={button} onClick={() => active ? onStart(video, challenge.sessionMinutes) : onPlay(video)}>{active ? "Start session" : "Play video"}</button>}</div>
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span>{active ? (done ? "Today's session complete" : "Today's session") : today < challenge.startDate ? `Starts ${challenge.startDate}` : "Challenge finished"}</span>
          {active && <button type="button" className={button} disabled={!!busy} onClick={() => void complete(challenge, today, !done)}>{done ? "Undo completion" : "Mark today complete"}</button>}
        </div>
        <details><summary className="cursor-pointer text-[13px] font-medium">Day-by-day progress</summary>
          <ol className="mt-2 grid grid-cols-1 gap-1 text-[13px] sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: challenge.days }, (_, index) => {
            const date = addDays(challenge.startDate, index);
            const status = challenge.completedDates.includes(date) ? "Complete" : date < today ? "Missed" : date === today ? "Today" : "Upcoming";
            return <li key={date} className="flex justify-between gap-3 text-ink-secondary"><span>Day {index + 1} · {date}</span><span>{status}</span></li>;
          })}</ol>
        </details>
      </li>;
    })}</ul>
  </section>;
}

function ChallengeForm({ selection, onCancel, onCreated, headingRef }: { headingRef: React.RefObject<HTMLHeadingElement | null>; selection: Selection; onCancel(): void; onCreated(challenge: Challenge): void }) {
  const [timeZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const [startDate, setStartDate] = useState(() => dayInZone(timeZone));
  const [days, setDays] = useState("7");
  const [minutes, setMinutes] = useState("10");
  const [id] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <form className="flex flex-col items-start gap-3 rounded-xl border border-hairline p-4" onSubmit={(event) => {
    event.preventDefault(); setBusy(true); setError("");
    const challenge = { id, videoUrl: selection.video.url, videoTitle: selection.title.trim().slice(0, 120), startDate, days: Number(days), sessionMinutes: Number(minutes), timeZone };
    void createChallenge({ ...challenge, completedDates: [] }).then(onCreated).catch(() => setError("Couldn't save the challenge. Check the details and try again.")).finally(() => setBusy(false));
  }}>
    <h3 ref={headingRef} tabIndex={-1} className="text-[14px] font-semibold">Create challenge</h3>
    <p className="text-[13px] text-ink-secondary">{selection.title}</p>
    <label className="flex flex-col gap-1 text-[13px]">Start date<input className={input} type="date" min={dayInZone(timeZone)} required value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
    <fieldset><legend className="mb-1 text-[13px]">Number of days</legend><div className="flex flex-wrap gap-1">{presets.map((value) => <button key={value} type="button" aria-pressed={days === String(value)} className={`${button} ${days === String(value) ? "bg-ink/[0.10]" : ""}`} onClick={() => setDays(String(value))}>{value}</button>)}<label className="flex items-center gap-2 text-[13px]">Custom <input aria-label="Custom number of days" className={`${input} w-20`} type="number" min="1" max="365" required value={days} onChange={(event) => setDays(event.target.value)} /></label></div></fieldset>
    <label className="flex flex-col gap-1 text-[13px]">Session length (minutes)<input className={`${input} w-24`} type="number" min="1" max="180" required value={minutes} onChange={(event) => setMinutes(event.target.value)} /></label>
    <p className="text-[12px] text-ink-secondary">Days follow {timeZone}. Challenges are shared with your household.</p>
    {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
    <div className="flex gap-2"><button className={button} type="submit" disabled={busy}>{busy ? "Saving…" : "Create challenge"}</button><button className={button} type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </form>;
}
