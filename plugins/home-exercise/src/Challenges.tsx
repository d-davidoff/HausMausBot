import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Play, X } from "lucide-react";
import { listChallenges, createChallenge, completeChallenge, removeChallenge, restoreChallenge } from "./challenge-store.ts";
import { addDays, dayInZone, type Challenge } from "./challenges.ts";
import { exerciseVideo } from "./links.ts";
import { loadVideoPreviews } from "./previews.ts";
import { Thumbnail } from "./Thumbnail.tsx";
import type { SavedVideo } from "./library.ts";
import type { ExerciseVideo, VideoPreview } from "./videos.ts";

const button = "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-lg border border-hairline px-3 text-[13px] font-medium text-ink hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50";
const input = "min-h-9 rounded-lg border border-hairline bg-inset px-3 text-[13px] text-ink focus-visible:outline-2 focus-visible:outline-focus";
const presets = [3, 5, 7, 21, 30];
type Selection = { video: ExerciseVideo; title: string };


export function Challenges({ selection, previews, previewsLoaded, saved, onCancel, onCreated, onPlay, onStart }: { selection: Selection | null; previews: Record<string, VideoPreview>; previewsLoaded: boolean; saved: SavedVideo[]; onCancel(): void; onCreated(): void; onPlay(video: ExerciseVideo, details?: { title: string; saved?: SavedVideo }): void; onStart(video: ExerciseVideo, minutes: number, details?: { title: string; saved?: SavedVideo }): void }) {
  const formHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (selection) formHeading.current?.focus(); }, [selection]);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [removed, setRemoved] = useState<Challenge | null>(null);
  useEffect(() => {
    if (!removed || busy) return;
    const timeout = window.setTimeout(() => setRemoved(null), 8_000);
    return () => window.clearTimeout(timeout);
  }, [removed, busy]);
  const [clock, setClock] = useState(() => Date.now());
  const [extraPreviews, setExtraPreviews] = useState<Record<string, string>>({});
  const previewRequests = useRef(new Set<string>());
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
    if (!previewsLoaded) return;
    const missing = challenges
      .map((challenge) => challenge.videoUrl)
      .filter((url) => !previews[url]?.thumbnail && !saved.some((video) => video.url === url && video.thumbnail) && !previewRequests.current.has(url));
    if (missing.length === 0) return;
    for (const url of missing) previewRequests.current.add(url);
    let active = true;
    void loadVideoPreviews(missing).then((loaded) => {
      if (!active) return;
      const updates: Record<string, string> = {};
      for (const [url, preview] of Object.entries(loaded)) {
        if (preview.thumbnail) updates[url] = preview.thumbnail;
      }
      if (Object.keys(updates).length > 0) setExtraPreviews((current) => ({ ...current, ...updates }));
    }).catch(() => {});
    return () => { active = false; };
  }, [challenges, previews, previewsLoaded, saved]);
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
    } catch { await refresh(); setError("Couldn't update the challenge. Try again."); }
    finally { setBusy(""); setClock(Date.now()); }
  };
  const remove = async (challenge: Challenge) => {
    setBusy(challenge.id); setError("");
    try {
      await removeChallenge(challenge);
      setChallenges((current) => current.filter((item) => item.id !== challenge.id));
      setRemoved(challenge);
    } catch { await refresh(); setError("Couldn't remove the challenge. Try again."); }
    finally { setBusy(""); }
  };
  const undoRemove = async (challenge: Challenge) => {
    setBusy(challenge.id); setError("");
    try {
      await restoreChallenge(challenge);
      setChallenges((current) => [challenge, ...current]);
      setRemoved(null);
    } catch { await refresh(); setError("Couldn't restore the challenge. Try again."); }
    finally { setBusy(""); }
  };
  if (!selection && !removed && !loading && !error && challenges.length === 0) return null;
  return <section aria-label="Challenges" className="flex flex-col gap-3">
    {selection && <div role="dialog" aria-modal="true" aria-label="Create challenge" className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-app p-4" onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); return; }
      if (event.key !== "Tab") return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled])'));
      if (!controls.length) { event.preventDefault(); return; }
      const first = controls[0]!, last = controls[controls.length - 1]!;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === formHeading.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }}>
      <div className="w-full max-w-3xl"><ChallengeForm key={selection.video.url} headingRef={formHeading} selection={selection} onCancel={onCancel} onCreated={(challenge) => { setChallenges((current) => [challenge, ...current.filter((item) => item.id !== challenge.id)]); onCreated(); }} /></div>
    </div>}
    {removed && <div role="status" className="flex items-center gap-2 text-[13px] text-ink-secondary">Challenge removed.<button type="button" className={button} disabled={!!busy} onClick={() => void undoRemove(removed)}>Undo</button></div>}
    {loading && <p role="status" className="text-[13px] text-ink-secondary">Loading challenges…</p>}
    {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-danger">{error}<button type="button" className={button} onClick={() => void refresh(true)}>Try again</button></div>}
    <ul className="flex flex-col gap-3">{challenges.map((challenge) => {
      const today = dayInZone(challenge.timeZone, new Date(clock));
      const active = today >= challenge.startDate && today < addDays(challenge.startDate, challenge.days);
      const video = exerciseVideo(challenge.videoUrl, challenge.videoTitle);
      const savedVideo = saved.find((item) => item.url === challenge.videoUrl);
      const playDetails = { title: challenge.videoTitle, ...(savedVideo ? { saved: savedVideo } : {}) };
      const thumbnail = previews[challenge.videoUrl]?.thumbnail || savedVideo?.thumbnail || extraPreviews[challenge.videoUrl];
      return <li key={challenge.id} className="relative flex min-h-36 items-center gap-3 rounded-xl border border-hairline p-3 sm:gap-4 sm:p-4">
        {video ? <button type="button" aria-label={`Play video: ${challenge.videoTitle}`} className="w-20 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-hairline focus-visible:outline-2 focus-visible:outline-focus sm:w-28" onClick={() => onPlay(video, playDetails)}><Thumbnail src={thumbnail} /></button> : <div className="w-20 shrink-0 overflow-hidden rounded-lg sm:w-28"><Thumbnail src={thumbnail} /></div>}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <h3 className="line-clamp-2 pe-9 text-[14px] font-semibold" title={challenge.videoTitle}>{challenge.videoTitle}</h3>
          <div className="flex min-w-0 items-center gap-3">
            <ol aria-label={`Day-by-day progress for ${challenge.videoTitle}`} className="flex min-w-0 flex-1 items-center gap-3 overflow-x-auto py-1">{Array.from({ length: challenge.days }, (_, index) => {
              const date = addDays(challenge.startDate, index);
              const done = challenge.completedDates.includes(date);
              const future = date > today;
              const isToday = date === today;
              const label = `Day ${index + 1} · ${date}${isToday ? " · Today" : ""} · ${future ? "Upcoming" : done ? "Complete" : "Incomplete"}`;
              const style = future
                ? "cursor-default border border-hairline bg-inset text-ink-secondary"
                : done
                  ? `cursor-pointer ${isToday ? "border-2 border-success" : "border border-success/50"} bg-success/15 text-success`
                  : isToday
                    ? "cursor-pointer border-2 border-accent bg-accent/10 font-semibold text-accent-text hover:bg-accent/20"
                    : "cursor-pointer border border-danger/50 bg-danger/15 text-danger";
              return <li key={date} className="shrink-0"><button type="button" aria-label={label} aria-pressed={future ? undefined : done} title={label} disabled={future || !!busy} onClick={() => void complete(challenge, date, !done)} className={`grid size-9 place-items-center rounded-full text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-focus ${!future && busy ? "opacity-50" : ""} ${style}`}>
                {!future && done ? <Check size={16} aria-hidden="true" /> : index + 1}
              </button></li>;
            })}</ol>
          {video && <button
            type="button"
            aria-label={active ? `Start session · ${challenge.sessionMinutes} min` : `Play video: ${challenge.videoTitle}`}
            title={active ? `Start session · ${challenge.sessionMinutes} min` : "Play video"}
            onClick={() => active ? onStart(video, challenge.sessionMinutes, playDetails) : onPlay(video, playDetails)}
            className={active
              ? "grid size-12 shrink-0 cursor-pointer place-items-center rounded-full border-2 border-accent/50 bg-accent/15 text-accent-text transition hover:bg-accent/25 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none sm:size-14"
              : "grid size-12 shrink-0 cursor-pointer place-items-center rounded-full border border-hairline bg-raised text-ink transition hover:bg-ink/[0.06] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none sm:size-14"}
          >
            <Play size={22} aria-hidden="true" fill={active ? "currentColor" : "none"} className="ms-0.5" />
          </button>}
          </div>
        </div>
        <button type="button" aria-label={`Remove challenge: ${challenge.videoTitle}`} title="Remove challenge" disabled={!!busy} onClick={() => void remove(challenge)} className="absolute end-2 top-2 grid size-9 cursor-pointer place-items-center rounded-lg text-ink-secondary hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50"><X size={16} aria-hidden="true" /></button>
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
  return <form className="flex flex-col items-start gap-3" onSubmit={(event) => {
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
