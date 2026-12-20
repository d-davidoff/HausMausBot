/** The selected exercise shown in a notebook session. */
export interface NotebookExercise {
  botId: string;
  threadId: string;
  messageId: string;
  label: string;
  preview: string;
}

/** A short-lived invitation that requires a separately authenticated member. */
export interface NotebookInvitation {
  sessionId: string;
  invitation: string;
  expiresAt: number;
}

/** The current exercise and expiry of an active notebook session. */
export interface NotebookSession {
  id: string;
  exercise: NotebookExercise;
  expiresAt: number;
}
