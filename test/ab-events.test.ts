import { expect, test } from "vitest";

import { readAllEvents } from "../engine/ab/events";

type Args = { threadId: string; afterSeq?: number; limit?: number; order?: string };

function fakeBb(total: number, options: { failAfter?: number } = {}) {
  const calls: Args[] = [];
  const bb = {
    sdk: {
      threads: {
        events: {
          list: async (args: Args) => {
            calls.push(args);
            if (args.limit !== undefined && args.limit > 100) throw new Error("limit is refused above 100");
            if (options.failAfter !== undefined && calls.length > options.failAfter) throw new Error("log unavailable");
            const from = args.afterSeq ?? 0;
            return Array.from({ length: total }, (_, index) => index + 1)
              .filter((seq) => seq > from)
              .slice(0, args.limit ?? 100)
              .map((seq) => ({ seq, data: { text: `event ${seq}` } }));
          },
        },
      },
    },
  };
  return { bb: bb as never, calls };
}

test("every page of the event log is read, 100 rows at a time", async () => {
  const { bb, calls } = fakeBb(250);
  const result = await readAllEvents(bb, "thr-1");
  expect(result.ok).toBe(true);
  expect(result.ok && result.rows.map((row) => (row as { seq: number }).seq)).toEqual(Array.from({ length: 250 }, (_, index) => index + 1));
  expect(Math.max(...calls.map((call) => call.limit ?? 100))).toBeLessThanOrEqual(100);
});

test("a log that cannot be read to the end is reported, not cut short", async () => {
  const { bb } = fakeBb(250, { failAfter: 1 });
  const result = await readAllEvents(bb, "thr-1");
  expect(result).toMatchObject({ ok: false });
});
