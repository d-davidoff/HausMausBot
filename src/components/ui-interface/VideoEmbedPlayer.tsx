import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import type { PluginVideo } from "../../../shared/plugin-video";

export function VideoEmbedPlayer({ video, actions, hidden = false, onClose, onAction }: { video: PluginVideo; actions: Array<{ id: string; label: string }>; hidden?: boolean; onClose(): void; onAction(id: string): void }) {
  const dialog = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  useModalDialog(dialog, onClose);
  useEffect(() => {
    if (!hidden) {
      dialog.current?.focus();
    } else if (dialog.current?.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, [hidden]);
  return createPortal(
    <div hidden={hidden} className={hidden ? "hidden" : "ui-scrim fixed inset-0 z-50 flex items-center justify-center p-4"} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-label={t("pluginVideo.playerTitle", { title: video.title })} tabIndex={-1}
        className="ui-modal flex h-full max-h-[calc(100dvh-32px)] w-full max-w-3xl flex-col gap-3 p-4 outline-none">
        <header className="flex shrink-0 items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-[15px] font-semibold">{video.title}</h2>
          <button type="button" className="ui-icon-button" aria-label={t("pluginVideo.closePlayer")} onClick={onClose}><X size={16} aria-hidden="true" /></button>
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl bg-inset">
          {video.embedUrl ? (
            <iframe title={t("pluginVideo.playerTitle", { title: video.title })} src={video.embedUrl}
              sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin" tabIndex={0}
              className="h-full w-full max-w-md border-0" />
          ) : <p className="p-4 text-[13px] text-ink-secondary">{t("pluginVideo.platformOnly", { platform: video.platform })}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {actions.map((action) => <button key={action.id} type="button" className="ui-button ui-button-md" onClick={() => onAction(action.id)}>{action.label}</button>)}
          <button type="button" className="ui-button ui-button-md" onClick={() => { setError(false); void openExternalLink(video.url).catch(() => setError(true)); }}>
            {t("pluginVideo.openIn", { platform: video.platform })}<ExternalLink size={16} aria-hidden="true" />
          </button>
          {error && <span role="alert" className="text-[13px] text-danger">{t("pluginVideo.openError")}</span>}
        </div>
      </div>
    </div>, document.body,
  );
}
