import { blockRun } from "./block";
import { findRunTask, type EngineContext } from "./context";
import { completeRun } from "./finish";
import { launchCiSnapshot } from "./retro/ci";
import { notifyManager } from "./notify";
import { retireLeft, retireReady, syncReadiness } from "./pr-ready";
import { feedbackMessage, newFeedback, readPr, readThreads, type PrView, type ReviewThread } from "./pr";
import { sha256 } from "./scope";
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

  function recordPollFailure(run: RunRow, error: unknown): void {
    const message = reasonOf(error);
    if (lastPollError.get(run.id) === message) return;
    lastPollError.set(run.id, message);
    store.recordEvent(run.id, "pr_poll_failed", { error: message });
  }

  async function finishMerged(run: RunRow): Promise<void> {
    const failure = await completeRun(context, run, "merged");
    if (failure) {
      store.recordEvent(run.id, "merge_finish_failed", { reason: failure });
      return;
    }
    try {
      const found = await findRunTask(context, run);
      if (found.ok) {
        await context.tracker.call("createComment", {
          taskId: found.task.id,
          body: `**PR merged**\n\n${run.pr_url}`,
          notify: false,
        });
      }
    } catch (error) {
      store.recordEvent(run.id, "comment_failed", { reason: reasonOf(error) });
    }
    await notifyManager(context, run, `[orchestrator] ${run.task_key} · PR merged: ${run.pr_url}; the run is done`);
    launchCiSnapshot(context, store.getRun(run.id) ?? run);
  }

  async function pollRun(run: RunRow): Promise<void> {
    const url = run.pr_url!;
    if (run.merged_at !== null) {
      await retireReady(context, run, "merged");
      await finishMerged(run);
      return;
    }
    let view;
    try {
      view = await readPr(url);
    } catch (error) {
      recordPollFailure(run, error);
      return;
    }
    if (view.state === "MERGED" || view.mergedAt) {
      lastPollError.delete(run.id);
      await retireReady(context, run, "merged");
      const parsed = view.mergedAt ? Date.parse(view.mergedAt) : Number.NaN;
      store.setMergedAt(run.id, Number.isNaN(parsed) ? Date.now() : parsed);
      await finishMerged(store.getRun(run.id)!);
      return;
    }
    if (view.state === "CLOSED") {
      lastPollError.delete(run.id);
      await retireReady(context, run, "closed");
      const reason = `the pull request was closed without merge: ${url}`;
      if (await blockRun(context, run, reason, "pr_closed")) {
        await notifyManager(context, run, `[orchestrator] ${run.task_key} · run blocked: ${reason}`);
      }
      return;
    }
    if (view.text !== undefined) {
      const sha = sha256(view.text);
      if (run.pr_text_sha !== sha) {
        if (run.pr_text_sha !== null) store.recordEvent(run.id, "pr_text_edited", { at: Date.now() });
        store.setPrTextSha(run.id, sha);
      }
    }
    let threads;
    try {
      threads = await readThreads(url);
    } catch (error) {
      recordPollFailure(run, error);
      return;
    }
    lastPollError.delete(run.id);
    await deliverFeedback(run, view, threads);
    await syncReadiness(context, store.getRun(run.id) ?? run, view, threads);
  }

  async function deliverFeedback(run: RunRow, view: PrView, threads: ReviewThread[]): Promise<void> {
    const url = run.pr_url!;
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
    await retireLeft(context);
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
