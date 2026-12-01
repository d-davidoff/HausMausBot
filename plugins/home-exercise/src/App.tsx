import { Play, Plus, RotateCcw, Timer } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Select } from "../../sdk/Select.tsx";
import { openVideo } from "../../sdk/video.ts";
import { setModalView } from "../../sdk/view.ts";
import { getMausbotBridge, openExternal } from "../../sdk/index.ts";
import { videos, type ExerciseVideo, type VideoPreview } from "./videos.ts";
import { loadVideoPreviews } from "./previews.ts";
import { Challenges } from "./Challenges.tsx";
import { Thumbnail } from "./Thumbnail.tsx";
import { AddVideo } from "./AddVideo.tsx";
import { asExerciseVideo, loadVideos, removeVideo, saveVideo, type SavedVideo } from "./library.ts";

const durations = [2, 5, 10, 15, 20];
const button = "inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-hairline px-3 text-[13px] font-medium text-ink hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50";

export function App() {
  const [selection, setSelection] = useState<{ video: ExerciseVideo; title: string; fromPlayer?: boolean; saved?: SavedVideo } | null>(null);
  const [duration, setDuration] = useState(10);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(600);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  const [failedUrl, setFailedUrl] = useState("");
  const [playerFallback, setPlayerFallback] = useState<{ video: ExerciseVideo; title: string; saved?: SavedVideo } | null>(null);
  const [previews, setPreviews] = useState<Record<string, VideoPreview>>({});
  const [previewsLoaded, setPreviewsLoaded] = useState(false);
  const [saved, setSaved] = useState<SavedVideo[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryError, setLibraryError] = useState("");
  const [adding, setAdding] = useState(false);
  const [busyUrl, setBusyUrl] = useState("");
  const [removed, setRemoved] = useState<SavedVideo | null>(null);
  const requestedPreviews = useRef(new Set<string>());

  const refreshLibrary = useCallback(async () => {
    setLibraryLoading(true); setLibraryError("");
    try { setSaved(await loadVideos()); }
    catch { setLibraryError("Couldn't load your videos. Try again."); }
    finally { setLibraryLoading(false); }
  }, []);

  useEffect(() => { void refreshLibrary(); }, [refreshLibrary]);

  useEffect(() => {
    if (libraryLoading) return;
    const urls = [...videos.map((video) => video.url), ...saved.map((video) => video.url)]
      .filter((url) => !requestedPreviews.current.has(url));
    if (urls.length === 0) { setPreviewsLoaded(true); return; }
    for (const url of urls) requestedPreviews.current.add(url);
    let active = true;
    void loadVideoPreviews(urls).then((result) => {
      if (active) setPreviews((current) => ({ ...current, ...result }));
    }).catch(() => {}).finally(() => { if (active) setPreviewsLoaded(true); });
    return () => { active = false; };
  }, [libraryLoading, saved]);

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

  const showChallenge = (value: { video: ExerciseVideo; title: string; fromPlayer?: boolean; saved?: SavedVideo }) => {
    setSelection(value);
    void setModalView(true).catch(() => {});
  };
  const closeChallenge = (back = false) => {
    const previous = selection;
    setSelection(null);
    void setModalView(false, back && !!previous?.fromPlayer).then((result) => {
      if (back && previous?.fromPlayer && result?.action) handlePlayerResult(result, previous);
    }).catch(() => {});
  };

  function handlePlayerResult(result: { action?: string; dismissed?: boolean } | void, selected: { video: ExerciseVideo; title: string; saved?: SavedVideo }) {
    if (result?.action === "challenge") showChallenge({ ...selected, fromPlayer: true });
    else if (result?.action === "remove" && selected.saved) { void setModalView(false); void remove(selected.saved); }
    else if (!result?.dismissed && !result?.action) setPlayerFallback(selected);
  }

  const play = (video: ExerciseVideo, details?: { title: string; saved?: SavedVideo }) => {
    setError(""); setFailedUrl(""); setPlayerFallback(null);
    const selected = { video, title: details?.title ?? video.title, ...(details?.saved ? { saved: details.saved } : {}) };
    const player = getMausbotBridge().videoEmbed?.open;
    if (!player) {
      setPlayerFallback(selected);
      void openExternal(video.url).catch(() => setError("Couldn't open the video. Try again."));
      return;
    }
    const actions = [{ id: "challenge", label: "Create challenge" }, ...(details?.saved ? [{ id: "remove", label: "Remove video" }] : [])];
    void openVideo(video, actions).then((result) => handlePlayerResult(result, selected)).catch(() => { setFailedUrl(video.url); setError("Couldn't open the video player. Try again or open the video on its platform."); });
  };

  const remove = async (video: SavedVideo) => {
    setBusyUrl(video.url); setLibraryError("");
    try { await removeVideo(video.url); setSaved((current) => current.filter((entry) => entry.url !== video.url)); setRemoved(video); }
    catch { setLibraryError("Couldn't remove the video. Try again."); }
    finally { setBusyUrl(""); }
  };

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-semibold leading-[26px] text-ink">Home Exercise</h1>
        </div>
      </header>

      <section aria-label="Session timer" className="flex flex-wrap items-center gap-3 rounded-xl border border-hairline p-4">
        <Timer size={16} aria-hidden="true" className="text-ink-secondary" />
        <span className="text-[13px] font-medium">Session</span>
        {endsAt === null && !complete && <Select aria-label="Session duration" value={duration} onChange={(event) => {
          const minutes = Number(event.target.value);
          setDuration(minutes); setSecondsLeft(minutes * 60); setComplete(false);
        }}>
          {!durations.includes(duration) && <option value={duration}>{duration} min</option>}
          {durations.map((minutes) => <option key={minutes} value={minutes}>{minutes} min</option>)}
        </Select>}
        {endsAt === null && !complete ? <button type="button" className={button}
          aria-label="Start session timer" onClick={() => {
            setComplete(false);
            setSecondsLeft(duration * 60);
            setEndsAt(Date.now() + duration * 60_000);
          }}><Play size={16} aria-hidden="true" /> Start</button> : <span role="timer" aria-label="Time remaining" className="font-mono text-[20px] tabular-nums">{time}</span>}
        {(endsAt !== null || complete) && <button type="button" className={button} onClick={() => {
          setEndsAt(null);
          setSecondsLeft(duration * 60);
          setComplete(false);
        }}><RotateCcw size={16} aria-hidden="true" /> Reset</button>}
        {complete && <span role="status" className="text-[13px] text-success">Session complete</span>}
        {!adding && <button type="button" className={`${button} ms-auto !min-w-9 !px-2`} aria-label="Add video" title="Add video" disabled={libraryLoading || !!libraryError} onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /></button>}
      </section>

      {error && <div role="alert" className="flex flex-wrap items-center gap-3 text-[13px] text-danger">
        <span>{error}</span>
        {failedUrl && <button type="button" className={button} onClick={() => void openExternal(failedUrl).catch(() => setError("Couldn't open the video. Try again."))}>Open video on its platform</button>}
      </div>}
      {playerFallback && <div role="status" className="flex flex-wrap items-center gap-2 text-[13px] text-ink-secondary">
        <span>Update HausMaus to show video actions in the player.</span>
        <button type="button" className={button} onClick={() => { showChallenge({ video: playerFallback.video, title: playerFallback.title }); setPlayerFallback(null); }}>Create challenge</button>
        {playerFallback.saved && <button type="button" className={button} onClick={() => { void remove(playerFallback.saved!); setPlayerFallback(null); }}>Remove video</button>}
      </div>}
      <Challenges selection={selection} previews={previews} previewsLoaded={previewsLoaded} saved={saved} onCancel={() => closeChallenge(true)} onCreated={() => closeChallenge()} onPlay={play} onStart={(video, minutes, details) => { setDuration(minutes); setSecondsLeft(minutes * 60); setComplete(false); setEndsAt(Date.now() + minutes * 60_000); play(video, details); }} />
      <section aria-label="My videos" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold">My videos</h2>
        </div>
        {libraryLoading && <p role="status" className="text-[13px] text-ink-secondary">Loading your videos…</p>}
        {libraryError && <div role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-danger"><span>{libraryError}</span><button type="button" className={button} onClick={() => void refreshLibrary()}>Try again</button></div>}
        {adding && <AddVideo existing={saved} onCancel={() => setAdding(false)} onSave={async (video) => {
          await saveVideo(video); setSaved((current) => [video, ...current]); setAdding(false); setRemoved(null);
        }} />}
        {!libraryLoading && !libraryError && saved.length === 0 && !adding && <p className="text-[13px] text-ink-secondary">Add an Instagram or Facebook video to keep it here.</p>}
        {removed && <div role="status" className="flex items-center gap-2 text-[13px] text-ink-secondary">Video removed.
          <button type="button" disabled={!!busyUrl} className={button} onClick={() => {
            setBusyUrl(removed.url);
            void saveVideo(removed).then(() => { setSaved((current) => [removed, ...current]); setRemoved(null); }).catch(() => setLibraryError("Couldn't restore the video. Try again.")).finally(() => setBusyUrl(""));
          }}>Undo</button>
        </div>}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {saved.map((video) => <li key={video.url}>
            <VideoTile video={asExerciseVideo(video)} title={video.title} thumbnail={previews[video.url]?.thumbnail || video.thumbnail} onPlay={(selected) => play(selected, { title: video.title, saved: video })} />
          </li>)}
        </ul>
      </section>

      <section aria-label="Exercise videos">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">Starter videos</h2>
        </div>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {videos.map((video) => <li key={video.url}><VideoTile video={video} title={previews[video.url]?.title || video.title} thumbnail={previews[video.url]?.thumbnail} onPlay={(selected) => play(selected, { title: previews[video.url]?.title || video.title })} /></li>)}
        </ul>
      </section>
    </main>
  );
}

function VideoTile({ video, title, thumbnail, onPlay }: { video: ExerciseVideo; title: string; thumbnail?: string; onPlay(video: ExerciseVideo): void }) {
  return <button type="button" className="flex w-full cursor-pointer flex-col overflow-hidden rounded-xl border border-hairline text-start hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-focus" aria-label={`${title} · ${video.platform}`} onClick={() => onPlay(video)}>
    <Thumbnail src={thumbnail} />
  </button>;
}
