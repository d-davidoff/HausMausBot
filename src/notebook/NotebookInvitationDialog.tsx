import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { serverFetch } from "@/lib/relay-server";
import type { NotebookInvitation } from "../../shared/notebook-session";

type Target = { botId: string; threadId: string; messageId: string; onClose: () => void };

export function NotebookInvitationDialog({ botId, threadId, messageId, onClose }: Target) {
  const dialog = useRef<HTMLDivElement>(null);
  useModalDialog(dialog, onClose);
  const [invitation, setInvitation] = useState<NotebookInvitation | null>(null);
  const [status, setStatus] = useState<"loading" | "waiting" | "connected" | "expired" | "offline" | "error">("loading");
  const [address, setAddress] = useState(location.origin);
  const [generation, setGeneration] = useState(0);
  const pending = useRef<Promise<NotebookInvitation> | null>(null);
  const connected = useRef(false);

  useEffect(() => {
    let stopped = false;
    setStatus("loading");
    pending.current ??= serverFetch("/api/notebook/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ botId, threadId, messageId }) }).then(async (res) => {
      if (!res.ok) throw new Error("unavailable");
      return await res.json() as NotebookInvitation;
    });
    void pending.current.then((value) => { if (!stopped) { setInvitation(value); setStatus("waiting"); } }, () => { if (!stopped) setStatus("error"); });
    return () => { stopped = true; };
  }, [botId, threadId, messageId, generation]);

  useEffect(() => {
    if (!invitation || status === "expired" || status === "error") return;
    let stopped = false;
    const check = async () => {
      if (Date.now() >= invitation.expiresAt && !connected.current) { setStatus("expired"); return; }
      try {
        const res = await serverFetch(`/api/notebook/sessions/${invitation.sessionId}`);
        if (stopped) return;
        if (res.ok) { connected.current = true; setStatus("connected"); }
        else if (connected.current) setStatus("expired");
        else setStatus("waiting");
      } catch { if (!stopped) setStatus("offline"); }
    };
    void check();
    const timer = setInterval(() => void check(), 3000);
    return () => { stopped = true; clearInterval(timer); };
  }, [invitation, status]);

  let link = "";
  try {
    const url = new URL(address);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password && invitation) {
      url.pathname = "/notebook"; url.search = ""; url.hash = `invite=${encodeURIComponent(invitation.invitation)}`; link = url.href;
    }
  } catch {}
  const local = /^(localhost|127(?:\.\d+){3}|\[::1\])$/i.test((() => { try { return new URL(address).hostname; } catch { return ""; } })());
  function renew() { pending.current = null; connected.current = false; setInvitation(null); setGeneration((n) => n + 1); }
  return createPortal(<div className="ui-scrim fixed inset-0 z-50 flex items-center justify-center p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialog} role="dialog" tabIndex={-1} aria-modal="true" aria-label={t("notebook.solve")} className="ui-modal w-full max-w-md bg-panel p-5 text-ink">
      <h2 className="text-[17px] font-semibold">{t("notebook.solve")}</h2>
      <p className="mt-2 text-sm text-ink-secondary">{t("notebook.scan")}</p>
      <label className="mt-3 block text-sm" htmlFor="notebook-address">{t("notebook.address")}</label>
      <input id="notebook-address" className="mt-1 w-full rounded-lg border border-hairline bg-inset p-2 text-sm" value={address} onChange={(event) => setAddress(event.target.value)} />
      {local && <p className="mt-2 text-sm text-warning">{t("notebook.localAddress")}</p>}
      {link && status !== "expired" && status !== "connected" && <div className="mt-4 inline-block rounded-lg bg-white p-3"><QRCodeSVG value={link} size={180} level="M" bgColor="#ffffff" fgColor="#111111" /></div>}
      <p role="status" className="mt-3 text-sm text-ink-secondary">{t(`notebook.${status}`)}</p>
      {link && status !== "expired" && status !== "connected" && <div className="mt-3"><label htmlFor="notebook-link" className="block text-sm">{t("notebook.link")}</label><input id="notebook-link" className="mt-1 w-full rounded-lg border border-hairline bg-inset p-2 text-sm" readOnly value={link} onFocus={(event) => event.currentTarget.select()} /><button className="ui-button ui-button-sm mt-2" onClick={() => void copyText(link)}>{t("notebook.copyLink")}</button></div>}
      {(status === "expired" || status === "error") && <button className="ui-button ui-button-sm mt-3" onClick={renew}>{t("notebook.newInvitation")}</button>}
      <div className="mt-4 flex justify-end"><button className="ui-button ui-button-sm" onClick={onClose}>{t("common.close")}</button></div>
    </div>
  </div>, document.body);
}
