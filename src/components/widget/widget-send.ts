import { api, type Message } from "@/state/store";
import type { WidgetOther, WidgetValues } from "../../../shared/widget";
import { randomUuid } from "@/lib/random-uuid";

export interface WidgetPress {
  botId: string;
  groupId?: string;
  threadId?: string;
  messageId: string;
  ref: string;
  rev: number;
  values?: WidgetValues;
  other?: WidgetOther;
  sendId: string;
}

export type WidgetSendResult =
  | { ok: true; message?: Message }
  /** `refused`: the server said no, in `error`. Otherwise no answer came, and the same sendId may be sent again. */
  | { ok: false; refused: boolean; error?: string };

export const newWidgetSendId = (): string => randomUuid();

export async function sendWidgetAction(press: WidgetPress): Promise<WidgetSendResult> {
  try {
    const data = await api<{ message?: Message } | undefined>(press.groupId ? `/api/groups/${press.groupId}/messages` : `/api/bots/${press.botId}/messages`, {
      method: "POST",
      body: JSON.stringify({
        threadId: press.threadId,
        sendId: press.sendId,
        widgetAction: { messageId: press.messageId, ref: press.ref, rev: press.rev, ...(press.values ? { values: press.values } : {}), ...(press.other ? { other: press.other } : {}) },
      }),
    });
    return { ok: true, ...(data?.message ? { message: data.message } : {}) };
  } catch (error) {
    const refused = typeof (error as { status?: unknown } | null)?.status === "number";
    return { ok: false, refused, ...(refused && error instanceof Error && error.message ? { error: error.message } : {}) };
  }
}
