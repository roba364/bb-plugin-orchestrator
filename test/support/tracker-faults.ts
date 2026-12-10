export const trackerFaults = { failing: new Set<string>(), calls: [] as string[] };

type Tracker = { cli: unknown; call: (method: string, input: unknown) => Promise<unknown> };

export function wrapTracker<T extends Tracker>(tracker: T): T {
  return {
    ...tracker,
    async call(method: string, input: unknown) {
      trackerFaults.calls.push(method);
      if (trackerFaults.failing.has(method)) throw new Error(`injected ${method} failure`);
      return tracker.call(method, input);
    },
  };
}
