import { useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { randomUuid } from "@/lib/random-uuid";
import { serverFetch } from "@/lib/relay-server";
import type { NotebookAttemptReceipt, NotebookSession } from "../../shared/notebook-session";
import { NotebookCanvas } from "./NotebookCanvas";

type Pending = { id: string; image: string; snapshot: string };
type Saved = { pending: Pending | null; accepted: string | null };
type SubmissionStatus = "" | "notebook.savedSubmissionUnavailable" | "notebook.retryPending" | "notebook.sent" | "notebook.sending" | "notebook.submissionExpired" | "notebook.imageUnsupported" | "notebook.submissionBusy" | "notebook.submissionFailed" | "notebook.receiptNotSaved" | "notebook.submissionNotSaved";
const empty: Saved = { pending: null, accepted: null };

function storageKey(memberId: string, exerciseId: string) {
  return `notebook-submission:${JSON.stringify([memberId, exerciseId])}`;
}

function readSaved(key: string): Saved {
  const value = localStorage.getItem(key);
  if (!value) return empty;
  const saved: unknown = JSON.parse(value);
  if (!saved || typeof saved !== "object") throw new Error("Invalid saved submission");
  const { pending, accepted } = saved as Saved;
  if ((accepted !== null && typeof accepted !== "string") || (pending !== null && (!pending || typeof pending.id !== "string" || typeof pending.snapshot !== "string" || typeof pending.image !== "string" || !pending.image.startsWith("data:image/png;base64,")))) throw new Error("Invalid saved submission");
  return { pending, accepted };
}

function imageData(image: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read image"));
    reader.readAsDataURL(image);
  });
}

function imageBytes(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data.slice("data:image/png;base64,".length));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function NotebookSubmission({ notebook }: { notebook: NotebookSession }) {
  const exerciseId = JSON.stringify([notebook.exercise.botId, notebook.exercise.threadId, notebook.exercise.messageId]);
  return <SubmissionPage key={storageKey(notebook.memberId, exerciseId)} notebook={notebook} exerciseId={exerciseId} />;
}

function SubmissionPage({ notebook, exerciseId }: { notebook: NotebookSession; exerciseId: string }) {
  const key = storageKey(notebook.memberId, exerciseId);
  const [initial] = useState(() => {
    try { return { saved: readSaved(key), error: "" }; }
    catch { return { saved: empty, error: "notebook.savedSubmissionUnavailable" }; }
  });
  const [saved, setSaved] = useState(initial.saved);
  const [status, setStatus] = useState<SubmissionStatus>(initial.error ? "notebook.savedSubmissionUnavailable" : initial.saved.pending ? "notebook.retryPending" : initial.saved.accepted ? "notebook.sent" : "");
  const [sending, setSending] = useState(false);
  const locked = useRef(false);
  const unusable = Boolean(initial.error);

  function persist(next: Saved) {
    localStorage.setItem(key, JSON.stringify(next));
    setSaved(next);
  }

  async function send(pending: Pending) {
    setStatus("notebook.sending");
    const response = await serverFetch(`/api/notebook/sessions/${encodeURIComponent(notebook.id)}/attempts/${encodeURIComponent(pending.id)}`, {
      method: "POST", headers: { "content-type": "image/png" }, body: imageBytes(pending.image),
    });
    if (!response.ok) {
      if (response.status === 404 || response.status === 401 || response.status === 403) setStatus("notebook.submissionExpired");
      else if (response.status === 409) {
        const body = await response.json().catch(() => null) as { code?: string } | null;
        setStatus(body?.code === "image_unsupported" ? "notebook.imageUnsupported" : "notebook.submissionBusy");
      } else setStatus("notebook.submissionFailed");
      return;
    }
    const receipt = await response.json() as NotebookAttemptReceipt;
    if (response.status !== 202 || receipt.ok !== true || receipt.threadId !== notebook.exercise.threadId || typeof receipt.message?.id !== "string" || receipt.message.replyToId !== notebook.exercise.messageId) throw new Error("Invalid submission receipt");
    try {
      const current = readSaved(key);
      if (current.pending?.id !== pending.id) {
        setSaved(current);
        setStatus(current.pending ? "notebook.retryPending" : current.accepted === pending.snapshot ? "notebook.sent" : "");
        return;
      }
      persist({ pending: null, accepted: pending.snapshot });
    }
    catch { setSaved({ pending, accepted: pending.snapshot }); setStatus("notebook.receiptNotSaved"); return; }
    setStatus("notebook.sent");
  }

  async function run(pending: Pending) {
    try { await send(pending); }
    catch { setStatus("notebook.submissionFailed"); }
    finally { locked.current = false; setSending(false); }
  }

  async function submit(image: Blob, snapshot: string) {
    if (locked.current || saved.pending || unusable) return;
    locked.current = true;
    setSending(true);
    try {
      const pending = { id: randomUuid(), image: await imageData(image), snapshot };
      try {
        const current = readSaved(key);
        if (current.pending || current.accepted === snapshot) {
          setSaved(current);
          setStatus(current.pending ? "notebook.retryPending" : "notebook.sent");
          locked.current = false; setSending(false); return;
        }
        persist({ ...current, pending });
      }
      catch { setStatus("notebook.submissionNotSaved"); locked.current = false; setSending(false); return; }
      await run(pending);
    } catch { setStatus("notebook.submissionFailed"); locked.current = false; setSending(false); }
  }

  function retry() {
    if (locked.current || !saved.pending) return;
    locked.current = true;
    setSending(true);
    void run(saved.pending);
  }

  return <>
    {status && <p role="status" className="bg-panel px-4 py-2 text-sm text-ink-secondary">{t(status)}</p>}
    <NotebookCanvas memberId={notebook.memberId} exerciseId={exerciseId} title={notebook.exercise.label} exercise={notebook.exercise.preview}
      onExport={unusable ? undefined : submit} pending={Boolean(saved.pending)} onRetry={retry} sending={sending} acceptedSnapshot={saved.accepted} />
  </>;
}
