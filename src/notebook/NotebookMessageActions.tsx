import { useState, type ComponentProps } from "react";
import { Tablet } from "lucide-react";
import { MessageActions } from "@/components/MessageActions";
import { t } from "@/lib/i18n";
import { NotebookInvitationDialog } from "./NotebookInvitationDialog";

export function NotebookMessageActions({ botId, threadId, messageId, enabled, menu = [], ...props }: ComponentProps<typeof MessageActions> & {
  botId: string;
  threadId: string;
  messageId: string;
  enabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const notebook = { key: "notebook", icon: <Tablet size={17} strokeWidth={1.5} />, label: t("notebook.solve"), onSelect: () => setOpen(true) };
  return <>
    <MessageActions {...props} menu={enabled ? [...menu, notebook] : menu} />
    {open && <NotebookInvitationDialog botId={botId} threadId={threadId} messageId={messageId} onClose={() => setOpen(false)} />}
  </>;
}
