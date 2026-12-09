import type { EngineContext } from "./context";
import { feedbackMessage, newFeedback, readPr, readThreads } from "./pr";
import type { RunRow } from "./store/runs";

const INTERVAL_MS = 60_000;

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export function createPrWatcher(context: EngineContext) {
  const { store } = context;
  const lastPollError = new Map<string, string>();
  const lastDeliverError = new Map<string, string>();

  async function pollRun(run: RunRow): Promise<void> {
    const url = run.pr_url!;
    let view;
    let threads;
    try {
      view = await readPr(url);
      threads = await readThreads(url);
    } catch (error) {
      const message = reasonOf(error);
      if (lastPollError.get(run.id) !== message) {
        lastPollError.set(run.id, message);
        store.recordEvent(run.id, "pr_poll_failed", { error: message });
      }
      return;
    }
    lastPollError.delete(run.id);
    const items = newFeedback(view, threads, store.deliveredKeys(run.id));
    if (items.length === 0) return;
    const step = store.runningStep(run.id);
    if (!step || step.role !== "watcher") return;
    const text = feedbackMessage(run.task_key, url, view.headRefOid, items);
    try {
      await context.bb.sdk.threads.send({
        threadId: step.thread_id,
        mode: "auto",
        input: [{ type: "text", text, mentions: [] }],
      });
    } catch (error) {
      const message = `${step.thread_id}: ${reasonOf(error)}`;
      if (lastDeliverError.get(run.id) !== message) {
        lastDeliverError.set(run.id, message);
        store.recordEvent(run.id, "pr_deliver_failed", { stepId: step.id, error: reasonOf(error) });
      }
      return;
    }
    lastDeliverError.delete(run.id);
    store.markDelivered(run.id, items.map((item) => ({ key: item.key, kind: item.kind })), step.id);
    store.recordEvent(run.id, "pr_feedback_delivered", {
      stepId: step.id,
      keys: items.map((item) => item.key),
      head: view.headRefOid,
    });
  }

  async function pollPullRequests(): Promise<void> {
    for (const candidate of store.listWatchingRuns()) {
      const release = context.reserve(`run:${candidate.id}`);
      if (!release) continue;
      try {
        const run = store.getRun(candidate.id);
        if (!run || run.status !== "active" || run.state !== "watcher" || !run.pr_url) continue;
        await pollRun(run);
      } catch (error) {
        context.bb.log.error(`pr poll of ${candidate.id} failed: ${reasonOf(error)}`);
      } finally {
        release();
      }
    }
  }

  async function start(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        await pollPullRequests();
      } catch (error) {
        context.bb.log.error(`pr poll failed: ${reasonOf(error)}`);
      }
      await sleep(INTERVAL_MS, signal);
    }
  }

  return { pollPullRequests, start };
}
