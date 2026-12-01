import { useState, type FormEvent } from "react";
import { inspectVideo } from "./previews.ts";
import { canonicalVideoUrl, sameVideoUrl, shareVideoUrl } from "./links.ts";
import { type SavedVideo } from "./library.ts";
import { videos } from "./videos.ts";

const control = "min-h-10 rounded-lg border border-hairline bg-inset px-3 text-[13px] text-ink focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50";
const button = "min-h-10 cursor-pointer rounded-lg border border-hairline px-3 text-[13px] font-medium hover:bg-ink/[0.06] focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50";

export function AddVideo({ existing, onSave, onCancel }: { existing: SavedVideo[]; onSave(video: SavedVideo): Promise<void>; onCancel(): void }) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [candidate, setCandidate] = useState<SavedVideo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function inspect(event: FormEvent) {
    event.preventDefault();
    const direct = canonicalVideoUrl(url);
    if (!direct && !shareVideoUrl(url)) { setError("Enter a supported Instagram or Facebook video link."); return; }
    setBusy(true); setError("");
    try {
      let result: { url: string; title?: string; thumbnail?: string };
      try {
        const inspected = await inspectVideo(url);
        if (!inspected) throw new Error("unavailable");
        result = inspected;
      } catch {
        if (!direct) { setError("Couldn't open that share link. Try the original video link."); return; }
        result = { url: direct };
      }
      const canonical = canonicalVideoUrl(result.url);
      if (!canonical) { setError("Couldn't recognize that video link."); return; }
      if (existing.some((entry) => sameVideoUrl(entry.url, canonical)) || videos.some((entry) => sameVideoUrl(entry.url, canonical))) {
        setError("This video is already in your library or starter videos."); return;
      }
      setCandidate({ url: canonical, title: result.title || "", ...(result.thumbnail ? { thumbnail: result.thumbnail } : {}) });
      setTitle(result.title ?? "");
    } finally { setBusy(false); }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!candidate || !title.trim()) return;
    setBusy(true); setError("");
    try { await onSave({ ...candidate, title: title.trim().slice(0, 120) }); }
    catch { setError("Couldn't save the video. Try again."); }
    finally { setBusy(false); }
  }

  return <form onSubmit={(event) => void (candidate ? save(event) : inspect(event))} className="flex flex-col gap-3 rounded-xl border border-hairline p-4">
    <h3 className="text-[15px] font-semibold">Add video</h3>
    <label className="flex flex-col gap-1 text-[13px] text-ink-secondary">Instagram or Facebook video link
      <input type="url" autoFocus required value={url} disabled={busy || candidate !== null} onChange={(event) => setUrl(event.target.value)} className={control} />
    </label>
    {candidate && <>
      {candidate.thumbnail && <img src={candidate.thumbnail} alt="" referrerPolicy="no-referrer" className="aspect-square w-32 rounded-lg object-cover" />}
      <label className="flex flex-col gap-1 text-[13px] text-ink-secondary">Video title
        <input required maxLength={120} value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} className={control} />
      </label>
    </>}
    {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={busy} className={button}>{busy ? (candidate ? "Saving…" : "Checking…") : candidate ? "Save video" : "Check link"}</button>
      {candidate && <button type="button" disabled={busy} className={button} onClick={() => { setCandidate(null); setError(""); }}>Change link</button>}
      <button type="button" disabled={busy} className={button} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
