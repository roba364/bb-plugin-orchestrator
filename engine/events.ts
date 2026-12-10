import type { EngineContext } from "./context";
import { adoptByEvent } from "./spawns";
import { settleStep } from "./settle";
import { collectUsage } from "./usage";

export function registerEvents(context: EngineContext): void {
  async function handle(
    thread: { id: string; parentThreadId: string | null },
    cause: "idle" | "failed",
    error: string | null,
  ): Promise<void> {
    const threadId = thread.id;
    const step = context.store.runningStepByThread(threadId) ?? (await adoptByEvent(context, thread));
    const run = step ? context.store.getRun(step.run_id) : undefined;
    if (step && run && run.status === "active") await settleStep(context, run, step, cause, error);
    await collectUsage(context, threadId);
  }
  context.bb.events.on("thread.idle", ({ thread }) => handle(thread, "idle", null));
  context.bb.events.on("thread.failed", ({ thread, error }) => handle(thread, "failed", error));
}
