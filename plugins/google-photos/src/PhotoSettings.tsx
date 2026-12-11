import { useEffect, useState } from "react";
import { ChevronRight, CircleCheck, Image } from "lucide-react";
import { getMausbotBridge, openExternal } from "../../sdk/index.ts";
import type { PhotoAlbum, PhotoFrameStatus, PhotoImport } from "../../../shared/dashboard-photos.ts";

type Link = { id: string; url: string; pollMs?: number };
const button = "cursor-pointer disabled:cursor-not-allowed rounded-full border border-hairline px-3 py-1.5 text-sm font-medium hover:bg-inset focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50";
const primaryButton = `${button} photo-primary`;
const field = "min-w-0 rounded-lg border border-hairline bg-card px-2 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-focus";

async function request<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  const frame = getMausbotBridge().photoFrame;
  if (!frame) throw new Error("Open the photo frame settings to configure Google Photos.");
  return await frame.request({ action, ...params }) as T;
}

export function PhotoSettings() {
  const [status, setStatus] = useState<PhotoFrameStatus>();
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [albumsState, setAlbumsState] = useState<"idle" | "loading" | "loaded" | "error">("idle");
  const [album, setAlbum] = useState("");
  const [title, setTitle] = useState("HausMaus");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [managing, setManaging] = useState(false);
  const [creating, setCreating] = useState(false);
  const [previewCount, setPreviewCount] = useState<number>();
  const [auth, setAuth] = useState<Link>();
  const [picker, setPicker] = useState<Link>();
  const [polling, setPolling] = useState(false);
  const [selection, setSelection] = useState<PhotoImport>();
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loadingConfiguration, setLoadingConfiguration] = useState(true);
  const [configurationFailed, setConfigurationFailed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const albumTitle = albums.find((item) => item.id === album)?.title;
  const running = selection?.stage === "importing";
  const failed = selection?.photos.filter((photo) => photo.status === "failed").length ?? 0;
  const reconnectRequired = Boolean(status?.connected && status.reconnectRequired);
  const usableConnection = Boolean(status?.connected && !status.reconnectRequired);
  const alertMessage = error || (reconnectRequired && !auth ? "Reconnect Google Photos to continue." : "");

  async function loadAlbums(saved?: string | null) {
    setAlbumsState("loading");
    try {
      const result = await request<{ albums: PhotoAlbum[] }>("albums");
      setAlbums(result.albums);
      setAlbumsState("loaded");
      if (saved && result.albums.some(({ id }) => id === saved)) setAlbum(saved);
      return true;
    } catch (value) {
      setAlbums([]);
      setAlbumsState("error");
      showError(value);
      return false;
    }
  }

  async function load(continueSetup = false) {
    const next = await request<PhotoFrameStatus>("status");
    setStatus(next);
    if (!next.canConfigure || !next.available) {
      setManaging(false);
      return;
    }
    let effective = next;
    if (next.connected && !next.reconnectRequired) {
      const loaded = await loadAlbums(next.albumId);
      if (!loaded) {
        const refreshed = await request<PhotoFrameStatus>("status").catch(() => next);
        effective = refreshed;
        setStatus(refreshed);
        if (refreshed.reconnectRequired) setAlbumsState("idle");
        else setConfigurationFailed(true);
      }
    } else {
      setAlbums([]);
      setAlbumsState("idle");
    }
    const usable = effective.connected && !effective.reconnectRequired;
    setStep(usable ? effective.albumId ? 3 : 2 : 1);
    setManaging(continueSetup);
    let pending: { auth?: Link; picker?: Link; albumId?: string; selection?: PhotoImport };
    try {
      pending = await request<typeof pending>("resume");
    } catch (value) {
      if (value instanceof Error && value.message === "Invalid photo frame request.") {
        throw new Error("The photo frame server may be out of date. Restart the server and reload this page.");
      }
      throw value;
    }
    if (pending.auth) {
      setManaging(true);
      setStep(1);
      setAuth(pending.auth);
      setPolling(true);
    } else if (usable && pending.picker && pending.albumId) {
      setManaging(true);
      setStep(3);
      setAlbum(pending.albumId);
      setPicker(pending.picker);
      setSelection(pending.selection);
      setPolling(pending.selection?.stage === "picking" || pending.selection?.stage === "importing" || (pending.selection?.stage === "ready" && pending.selection.photos.length > 0));
      if (pending.selection?.stage === "complete") {
        const preview = await request<{ photos: string[] }>("preview", { albumId: pending.albumId });
        setPreviewCount(preview.photos.length);
      }
    }
  }

  function showError(value: unknown) {
    const message = value instanceof Error ? value.message : String(value);
    setError(message);
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (value) {
      showError(value);
      if (status?.connected) {
        const refreshed = await request<PhotoFrameStatus>("status").catch(() => undefined);
        if (refreshed?.reconnectRequired) {
          setStatus(refreshed);
          setAlbums([]);
          setAlbumsState("idle");
          setStep(1);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function loadConfiguration() {
    setLoadingConfiguration(true);
    setConfigurationFailed(false);
    await run(async () => {
      try {
        await load();
      } catch (value) {
        setConfigurationFailed(true);
        throw value;
      } finally {
        setLoadingConfiguration(false);
      }
    });
  }

  useEffect(() => {
    void loadConfiguration();
  }, []);

  const selectionId = selection?.id;
  const photoCount = selection?.photos.length ?? 0;
  useEffect(() => {
    setThumbnails({});
    if (!selectionId || !photoCount) return;
    let stopped = false;
    void request<{ photos: Array<{ id: string; url: string | null }> }>("thumbnails", { id: selectionId }).then((result) => {
      if (!stopped) setThumbnails(Object.fromEntries(result.photos.filter((photo): photo is { id: string; url: string } => Boolean(photo.url)).map(({ id, url }) => [id, url])));
    }).catch(() => {});
    return () => { stopped = true; };
  }, [selectionId, photoCount]);

  useEffect(() => {
    if (!auth || !polling) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await request<{ connected: boolean }>("finish", { id: auth.id });
        if (stopped) return;
        if (!result.connected) {
          timer = setTimeout(poll, 3000);
          return;
        }
        setAuth(undefined);
        setPolling(false);
        setAlbum("");
        await run(() => load(true));
      } catch (value) {
        if (stopped) return;
        setAuth(undefined);
        setPolling(false);
        showError(value);
      }
    };
    timer = setTimeout(poll, 2500);
    return () => { stopped = true; clearTimeout(timer); };
  }, [auth, polling]);

  useEffect(() => {
    if (!picker || !polling) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        let next = await request<PhotoImport>("selection", { id: picker.id });
        if (stopped) return;
        if (next.stage === "ready" && next.photos.length > 0) {
          setSelection(next);
          setBusy(true);
          try {
            next = await request<PhotoImport>("import", { id: picker.id });
          } finally {
            if (!stopped) setBusy(false);
          }
          if (stopped) return;
        }
        setSelection(next);
        if (next.stage === "picking" || next.stage === "importing") {
          timer = setTimeout(poll, next.pollMs ?? 3000);
          return;
        }
        setPolling(false);
        if (next.stage === "complete") {
          const added = next.photos.filter(({ status }) => status === "added").length;
          if (added) {
            const preview = await request<{ photos: string[] }>("preview", { albumId: album });
            setPreviewCount(preview.photos.length);
          }
        }
      } catch (value) {
        if (stopped) return;
        setPolling(false);
        showError(value);
      }
    };
    timer = setTimeout(poll, running ? 3000 : picker.pollMs ?? 4000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [album, picker, polling, running]);

  const cancel = () => {
    const id = auth?.id ?? picker?.id;
    if (id && !running) void request("cancel", { id }).catch(() => {});
    setPolling(false);
    setAuth(undefined);
    setPicker(undefined);
    setSelection(undefined);
  };
  const changeAlbum = (id: string) => {
    cancel();
    setAlbum(id);
    setPreviewCount(undefined);
    void request("clear-preview").catch(() => {});
    setNotice("");
    setError("");
  };
  const connect = () => run(async () => {
    cancel();
    const link = await request<Link>("connect");
    setAuth(link);
    await openExternal(link.url);
    setPolling(true);
  });
  const create = () => run(async () => {
    const created = await request<PhotoAlbum>("create", { title });
    setAlbums((previous) => [...previous, created]);
    changeAlbum(created.id);
    setTitle("HausMaus");
    setCreating(false);
    setNotice(`Album “${created.title}” created. Pick photos to add to it.`);
  });
  const pick = () => run(async () => {
    cancel();
    const link = await request<Link>("pick", { albumId: album });
    setPicker(link);
    await openExternal(link.url);
    setPolling(true);
  });
  const openLink = (link: Link) => run(async () => {
    await openExternal(link.url);
    setPolling(true);
  });
  const add = () => run(async () => {
    if (!picker) return;
    setSelection(await request<PhotoImport>("import", { id: picker.id }));
    setPolling(true);
  });
  const save = (id: string | null) => run(async () => {
    await request("save", { albumId: id });
    setStatus((previous) => previous && { ...previous, albumId: id });
    setNotice(id ? "Photo frame enabled." : "Photo frame disabled.");
    cancel();
    setManaging(!id);
    if (!id) setStep(2);
    else await request("show-frame");
  });

  const showAlbum = () => run(async () => {
    setStep(3);
    const preview = await request<{ photos: string[] }>("preview", { albumId: album });
    setPreviewCount(preview.photos.length);
  });
  const reconnect = () => {
    setManaging(true);
    setStep(1);
    void connect();
  };
  const openSetup = (next: 1 | 2 | 3) => {
    setManaging(true);
    if (!usableConnection) {
      setStep(1);
      return;
    }
    setStep(next);
    if (next === 3 && album) void showAlbum();
    else if (next === 2 && albumsState === "idle") void run(async () => { await loadAlbums(status?.albumId); });
  };
  const closeSetup = () => {
    cancel();
    void request("clear-preview").catch(() => {});
    setManaging(false);
  };
  const finishSetup = () => {
    closeSetup();
    void request("show-frame").catch(showError);
  };
  const added = selection?.photos.filter((photo) => photo.status === "added").length ?? 0;
  const canActivate = Boolean(previewCount || added);
  const active = Boolean(status?.albumId);

  return <section aria-label="Photo Frame" className="space-y-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center"><Image size={24} aria-hidden="true" /></span>
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-ink">Google Photos</p>
          {usableConnection && <p className="flex items-center gap-1 text-xs text-success"><CircleCheck size={14} aria-hidden="true" />Connected</p>}
          {status && !status.connected && <p className="text-xs text-ink-secondary">Not connected</p>}
        </div>
      </div>
      {status?.available && status.canConfigure && !managing && !reconnectRequired && <button type="button" className="photo-manage" disabled={busy || loadingConfiguration} onClick={() => openSetup(usableConnection ? 2 : 1)}>
        {usableConnection ? "Manage connection" : "Connect"}<ChevronRight size={16} aria-hidden="true" className="rtl:-scale-x-100" />
      </button>}
    </div>
    {alertMessage && <p role="alert" className="text-danger">{alertMessage}</p>}
    {notice && <p role="status" className="text-ink-secondary">{notice}</p>}
    {loadingConfiguration && <p role="status" className="flex items-center gap-2 text-ink-secondary"><span className="photo-spinner" aria-hidden="true" />Connecting to Google Photos…</p>}
    {!status && !loadingConfiguration && <button type="button" className={primaryButton} disabled={busy} onClick={() => void loadConfiguration()}>Try again</button>}
    {status && !status.available && <p className="text-ink-secondary">The photo frame uses a separate Google connection from Connected Apps. Ask your server admin to set up Google sign-in for the photo frame.</p>}
    {status?.available && !status.canConfigure && <p className="text-ink-secondary">A bot editor can configure the photo frame.</p>}
    {status?.available && status.canConfigure && !managing && <div className="space-y-3">
      {reconnectRequired ? <>
        {active && <p role="status">Photo Frame · Reconnect needed</p>}
        <p className="text-ink-secondary">
          {active ? "Reconnect your Google account to resume your photo frame." : "Reconnect your Google account to view your existing albums or choose a new one."}
        </p>
        <button type="button" className={button} disabled={busy} onClick={reconnect}>Reconnect Google Photos</button>
      </> : active ? <>
        <p className="text-ink-secondary">Album: {albums.find((item) => item.id === status.albumId)?.title ?? "Selected album"}</p>
        {configurationFailed && !loadingConfiguration ? <div className="space-y-2">
          <p>Couldn’t load Google Photos. Check your connection and try again.</p>
          <button type="button" className={primaryButton} disabled={busy} onClick={() => void loadConfiguration()}>Try again</button>
        </div> : <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={busy || loadingConfiguration} onClick={() => openSetup(3)}>Add photos</button>
        </div>}
      </> : <>
        <p className="text-ink-secondary">Show your favorite Google Photos on this screen.</p>
      </>}
    </div>}
    {status?.available && status.canConfigure && managing && <div className="space-y-4">
      <h3 className="font-semibold">Set up photo frame</h3>
      <ol aria-label="Setup progress" className="space-y-3">
        <li className="space-y-2">
          <button type="button" className="cursor-pointer text-left font-medium disabled:cursor-not-allowed" aria-current={step === 1 ? "step" : undefined} disabled={busy || running || (!usableConnection && step !== 1)} onClick={() => setStep(1)}>
            1. Connect Google Photos {usableConnection && !auth ? "· Connected" : reconnectRequired && !auth ? "· Reconnect required" : ""}
          </button>
          {step === 1 && <div className="space-y-2 pl-4">
            {usableConnection && !auth ? <>
              <p role="status" className="text-ink-secondary">Google Photos connected.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} disabled={busy} onClick={() => setStep(2)}>Continue</button>
                <button type="button" className={button} disabled={busy} onClick={() => void connect()}>Change account</button>
              </div>
            </> : reconnectRequired && !auth ? <>
              <p className="text-ink-secondary">Your Google Photos connection expired. Reconnect the same account to keep using your existing albums.</p>
              <button type="button" className={button} disabled={busy} onClick={() => void connect()}>Reconnect Google Photos</button>
            </> : <>
              <p className="text-ink-secondary">Choose the Google account that contains the photos you want to display.</p>
              {!auth && <button type="button" className={button} disabled={busy} onClick={() => void connect()}>Connect Google Photos</button>}
              {auth && <div className="space-y-2">
                <p role="status" className="text-ink-secondary">Finish signing in with Google, then return here.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={button} disabled={busy} onClick={() => void openLink(auth)}>Continue to Google</button>
                  <button type="button" className={button} onClick={cancel}>Cancel sign-in</button>
                </div>
              </div>}
            </>}
          </div>}
        </li>
        <li className="space-y-2">
          <button type="button" className="cursor-pointer text-left font-medium disabled:cursor-not-allowed disabled:opacity-50" aria-current={step === 2 ? "step" : undefined} disabled={!usableConnection || busy || running || Boolean(auth)} onClick={() => setStep(2)}>
            2. Choose an album {album && step !== 2 ? `· ${albumTitle ?? "Selected"}` : ""}
          </button>
          {step === 2 && usableConnection && !auth && <div className="space-y-3 pl-4">
            <p className="text-ink-secondary">Choose an album created by HausMaus or create a new one. Existing Google Photos albums can’t be selected here.</p>
            {albumsState === "loading" && <p role="status" className="text-ink-secondary">Loading albums…</p>}
            {albumsState === "error" && <div className="space-y-2">
              <p className="text-ink-secondary">Couldn’t load your existing albums.</p>
              <button type="button" className={button} disabled={busy} onClick={() => void run(async () => { await loadAlbums(status.albumId); })}>Try again</button>
            </div>}
            {albumsState !== "loading" && albumsState !== "error" && <>
              {albums.length > 0 && <label className="flex flex-wrap items-center gap-2"><span>Photo frame album</span>
                <select className={field} value={album} disabled={busy} onChange={(event) => changeAlbum(event.target.value)}>
                  <option value="">Choose an album</option>
                  {albums.map(({ id, title: name }) => <option key={id} value={id}>{name}{id === status.albumId ? " (in use)" : ""}</option>)}
                </select>
              </label>}
              {(creating || (albumsState === "loaded" && albums.length === 0)) ? <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void create(); }}>
                <label className="flex flex-wrap items-center gap-2"><span>New album name</span>
                  <input className={field} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} />
                </label>
                <button type="button" className={button} disabled={busy || !title.trim()} onClick={() => void create()}>Create album</button>
                {albums.length > 0 && <button type="button" className={button} onClick={() => setCreating(false)}>Cancel</button>}
              </form> : albums.length > 0 && <button type="button" className={button} disabled={busy} onClick={() => setCreating(true)}>Create new album</button>}
              {album && <div><button type="button" className={button} disabled={busy} onClick={() => void showAlbum()}>Continue</button></div>}
            </>}
          </div>}
        </li>
        <li className="space-y-2">
          <button type="button" className="cursor-pointer text-left font-medium disabled:cursor-not-allowed disabled:opacity-50" aria-current={step === 3 ? "step" : undefined} disabled={!album || !usableConnection || busy || running || Boolean(auth)} onClick={() => void showAlbum()}>
            3. Add photos and turn on the frame
          </button>
          {step === 3 && album && usableConnection && !auth && <div className="space-y-3 pl-4">
            {!picker && <>
              <p className="text-ink-secondary">Choose photos in Google Photos. Copies will be added to {albumTitle ?? "your album"} automatically; your originals stay in Google Photos. Copies may use Google account storage.</p>
              <button type="button" className={primaryButton} disabled={busy} onClick={() => void pick()}>Choose photos</button>
            </>}
            {picker && (!selection || selection.stage === "picking") && <div className="space-y-2">
              <p role="status" className="text-ink-secondary">Choose photos in Google Photos, select Done, then return here.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} disabled={busy} onClick={() => void openLink(picker)}>Reopen Google Photos</button>
                <button type="button" className={button} onClick={cancel}>Cancel</button>
              </div>
            </div>}
            {selection?.stage === "ready" && !polling && <div className="space-y-2">
              {selection.photos.length > 0 ? <>
                <p role="status">{selection.photos.length} {selection.photos.length === 1 ? "photo selected" : "photos selected"}. They haven’t been added to the album yet.</p>
                <p className="text-ink-secondary">HausMaus adds copies; your originals stay in Google Photos. Copies may use Google account storage.</p>
                <div className="flex flex-wrap gap-2"><button type="button" className={primaryButton} disabled={busy} onClick={() => void add()}>Add photos to album</button>
                  <button type="button" className={button} disabled={busy} onClick={() => void pick()}>Choose different photos</button></div>
              </> : <><p role="status">No supported still photos were selected.</p><button type="button" className={button} disabled={busy} onClick={() => void pick()}>Choose photos again</button></>}
            </div>}
            {(running || (selection?.stage === "ready" && polling)) && (polling ? <p role="status" className="text-ink-secondary">Adding photos to the album. Please wait…</p> : <button type="button" className={button} onClick={() => setPolling(true)}>Check import</button>)}
            {selection && selection.photos.length > 0 && <ul aria-label="Selected photos" className="flex flex-wrap gap-3">{selection.photos.map((photo) => <li key={photo.id} className="w-24 min-w-0 space-y-1">
              {thumbnails[photo.id] && <img src={thumbnails[photo.id]} alt={photo.name} className="aspect-square w-full rounded-lg object-cover" />}
              {!thumbnails[photo.id] && <span className="block break-all text-ink-secondary">{photo.name}</span>}
              {selection.stage === "complete" && photo.status !== "added" && <span className="block text-ink-secondary">{photo.status === "unconfirmed" ? "Check the album before importing again" : "Needs retry"}</span>}
            </li>)}</ul>}
            {selection?.stage === "complete" && <div className="space-y-2">
              <p role="status">{added} {added === 1 ? "photo" : "photos"} added to this album.{failed > 0 ? " Some photos need another try." : ""}</p>
              {failed > 0 && <button type="button" className={primaryButton} disabled={busy} onClick={() => void add()}>Retry failed photos</button>}
              <button type="button" className={button} disabled={busy} onClick={() => void pick()}>Choose more photos</button>
            </div>}
            {canActivate && !running && selection?.stage !== "ready" && <div className="space-y-2">
              <p className="text-ink-secondary">Anyone who can see this screen can see these photos.</p>
              {status.albumId === album ? <button type="button" className={failed ? button : primaryButton} onClick={finishSetup}>Done</button>
                : <button type="button" className={failed ? button : primaryButton} disabled={busy} onClick={() => void save(album)}>Turn on photo frame</button>}
            </div>}
          </div>}
        </li>
      </ol>
      {active && <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy || running || (selection?.stage === "ready" && polling)} onClick={closeSetup}>Close setup</button>
        <button type="button" className={button} disabled={busy || running || (selection?.stage === "ready" && polling)} onClick={() => void save(null)}>Turn off photo frame</button>
      </div>}
    </div>}
  </section>;
}
