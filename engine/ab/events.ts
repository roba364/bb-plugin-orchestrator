import type { BbPluginApi } from "@get-bb/plugin-sdk";

const PAGE = 100;

export async function readAllEvents(bb: BbPluginApi, threadId: string): Promise<{ ok: true; rows: unknown[] } | { ok: false; error: string }> {
  const rows: unknown[] = [];
  let after = 0;
  try {
    for (;;) {
      const page = await bb.sdk.threads.events.list({ threadId, order: "asc", limit: PAGE, ...(after > 0 ? { afterSeq: after } : {}) });
      rows.push(...page);
      if (page.length < PAGE) return { ok: true, rows };
      const last = (page.at(-1) as { seq?: number } | undefined)?.seq;
      if (typeof last !== "number" || last <= after) return { ok: false, error: `the event log of thread ${threadId} cannot be paged` };
      after = last;
    }
  } catch (error) {
    return { ok: false, error: `the event log of thread ${threadId} could not be read to the end: ${error instanceof Error ? error.message : String(error)}` };
  }
}
