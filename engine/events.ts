import type { EngineContext } from "./context";
import { settleStep } from "./settle";
import { collectUsage } from "./usage";

export function registerEvents(context: EngineContext): void {
  async function handle(threadId: string, cause: "idle" | "failed", error: string | null): Promise<void> {
    const step = context.store.runningStepByThread(threadId);
    const run = step ? context.store.getRun(step.run_id) : undefined;
    if (step && run && run.status === "active") await settleStep(context, run, step, cause, error);
    await collectUsage(context, threadId);
  }
  context.bb.events.on("thread.idle", ({ thread }) => handle(thread.id, "idle", null));
  context.bb.events.on("thread.failed", ({ thread, error }) => handle(thread.id, "failed", error));
}
