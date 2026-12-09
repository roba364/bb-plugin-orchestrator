import type { EngineContext } from "./context";
import type { RunRow } from "./store/runs";

export async function notifyManager(context: EngineContext, run: RunRow, text: string): Promise<string | null> {
  try {
    await context.bb.sdk.threads.send({
      threadId: run.manager_thread_id,
      mode: "auto",
      input: [{ type: "text", text, mentions: [] }],
    });
    return null;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    context.store.recordEvent(run.id, "manager_notify_failed", { reason });
    return `Manager notification failed: ${reason}`;
  }
}
