import type { EngineContext } from "./context";
import { settleStep } from "./settle";

export function registerEvents(context: EngineContext): void {
  async function handle(threadId: string, cause: "idle" | "failed", error: string | null): Promise<void> {
    const step = context.store.runningStepByThread(threadId);
    if (!step) return;
    const run = context.store.getRun(step.run_id);
    if (!run || run.status !== "active") return;
    await settleStep(context, run, step, cause, error);
  }
  context.bb.events.on("thread.idle", ({ thread }) => handle(thread.id, "idle", null));
  context.bb.events.on("thread.failed", ({ thread, error }) => handle(thread.id, "failed", error));
}
