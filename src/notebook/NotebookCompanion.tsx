import { useEffect, useState } from "react";
import { serverFetch } from "@/lib/relay-server";
import { t } from "@/lib/i18n";
import type { SessionState } from "@/lib/session";
import type { NotebookSession } from "../../shared/notebook-session";
import { NotebookSubmission } from "./NotebookSubmission";

const SESSION_KEY = "omb.notebook.session";
class InvitationUnavailable extends Error {}
let redeeming: { invitation: string; identity: string; promise: Promise<NotebookSession> } | null = null;

function redeem(invitation: string, identity: string): Promise<NotebookSession> {
  if (redeeming?.invitation === invitation && redeeming.identity === identity) return redeeming.promise;
  const promise = serverFetch("/api/notebook/sessions/redeem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ invitation }) }).then(async (res) => {
    if (!res.ok) throw new InvitationUnavailable();
    return await res.json() as NotebookSession;
  });
  redeeming = { invitation, identity, promise };
  void promise.then(() => { if (redeeming?.promise === promise) redeeming = null; }, () => { if (redeeming?.promise === promise) redeeming = null; });
  return promise;
}

export function NotebookCompanion({ session }: { session: SessionState }) {
  const [notebook, setNotebook] = useState<NotebookSession | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [openedRevision, setOpenedRevision] = useState<number | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "pair" | "expired" | "offline">("loading");
  const [link, setLink] = useState(() => ({ hash: location.hash, revision: 0 }));
  const identity = session.kind === "session" ? JSON.stringify([session.id, session.email?.trim().toLowerCase() ?? ""]) : undefined;
  useEffect(() => {
    const changed = (event: HashChangeEvent) => {
      let hash: string;
      try { hash = new URL(event.newURL).hash; } catch { return; }
      if (hash !== location.hash || !new URLSearchParams(hash.slice(1)).get("invite")) return;
      setLink((previous) => ({ hash, revision: previous.revision + 1 }));
    };
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  useEffect(() => {
    if (!identity) { setStatus(session.kind === "unreachable" ? "offline" : "pair"); return; }
    let stopped = false;
    const invitation = link.hash === location.hash ? new URLSearchParams(link.hash.slice(1)).get("invite") : null;
    setNotebook(null);
    setStatus("loading");
    const read = async () => {
      try {
        let current: NotebookSession;
        if (invitation) {
          current = await redeem(invitation, identity);
          if (stopped) return;
          try { sessionStorage.setItem(SESSION_KEY, current.id); } catch {}
          history.replaceState(history.state, "", location.pathname);
        } else {
          const id = sessionStorage.getItem(SESSION_KEY);
          if (!id) { if (!stopped) setStatus("expired"); return; }
          const res = await serverFetch(`/api/notebook/sessions/${encodeURIComponent(id)}`);
          if (!res.ok) { if (!stopped) setStatus("expired"); return; }
          current = await res.json() as NotebookSession;
        }
        if (!stopped) { setNotebook(current); setOwner(identity); setOpenedRevision(link.revision); setStatus("ready"); }
      } catch (error) { if (!stopped) setStatus(error instanceof InvitationUnavailable ? "expired" : "offline"); }
    };
    void read();
    return () => { stopped = true; };
  }, [link, identity, session.kind]);
  useEffect(() => {
    if (!notebook) return;
    let stopped = false;
    const check = async () => {
      try {
        const res = await serverFetch(`/api/notebook/sessions/${encodeURIComponent(notebook.id)}`);
        if (stopped) return;
        if (!res.ok) { setNotebook(null); setStatus("expired"); }
        else setStatus("ready");
      } catch { if (!stopped) setStatus("offline"); }
    };
    const timer = setInterval(() => void check(), 5000);
    return () => { stopped = true; clearInterval(timer); };
  }, [notebook]);
  if (notebook && identity && owner === identity && openedRevision === link.revision) return <><div role="status" className="bg-panel px-4 py-1 text-sm text-ink-secondary">{t(`notebook.${status}`)}</div><NotebookSubmission notebook={notebook} /></>;
  return <main className="mx-auto max-w-lg p-6 text-ink"><h1 className="text-[20px] font-semibold">{t("notebook.title")}</h1><p role="status" className="mt-3 text-sm text-ink-secondary">{t(`notebook.${status}`)}</p>{status === "pair" && <a className="ui-button ui-button-sm mt-4 inline-flex" href="/pair">{t("notebook.signIn")}</a>}{status === "offline" && <button className="ui-button ui-button-sm mt-4" onClick={() => location.reload()}>{t("notebook.tryAgain")}</button>}</main>;
}
