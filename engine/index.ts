import type { BbPluginApi, PluginCliContext, PluginCliResult } from "@get-bb/plugin-sdk";

import { createReservations, type EngineContext, type Tracker } from "./context";
import { registerEpicTools } from "./epic";
import { registerEvents } from "./events";
import { pluginRoot } from "./profiles/root";
import { MARK_COMMAND, RETRO_COMMAND, runMark, runRetro } from "./retro/command";
import { registerRetroTools } from "./retro/tools";
import { reconcileRunningSteps, sweepAll } from "./reconcile";
import { registerRpc } from "./rpc";
import { backfillTaskIds } from "./store/identity";
import { migrateEngine } from "./store/migrations";
import { createRunStore } from "./store/runs";
import { runStart, START_COMMAND } from "./start";
import { registerTools } from "./tools";
import { createPrWatcher } from "./watch";

export const RUNS_CHANNEL = "orch-runs";

function publishEvent(bb: BbPluginApi) {
  return (runId: string, eventId: number, kind: string): void => {
    try {
      bb.realtime.publish(RUNS_CHANNEL, { runId, eventId, kind });
    } catch {
      return;
    }
  };
}

export function registerEngine(
  bb: BbPluginApi,
  { tracker, needsYou, withdrawNeedsYou }: Pick<EngineContext, "needsYou" | "withdrawNeedsYou"> & { tracker: Tracker },
) {
  const db = bb.storage.database();
  migrateEngine(db);
  backfillTaskIds(db);
  const context: EngineContext = { bb, store: createRunStore(db, { onEvent: publishEvent(bb) }), tracker, needsYou, withdrawNeedsYou, root: pluginRoot(), ...createReservations() };
  registerTools(context);
  registerEpicTools(context);
  registerRetroTools(context);
  registerRpc(context);
  registerEvents(context);
  bb.background.schedule("orch-sweep", "* * * * *", () => sweepAll(context));
  bb.background.service("orch-reconcile", { start: () => reconcileRunningSteps(context) });
  bb.background.service("orch-pr-watch", { start: createPrWatcher(context).start });
  return {
    commands: [START_COMMAND, MARK_COMMAND, RETRO_COMMAND],
    start: (argv: string[], ctx: PluginCliContext): Promise<PluginCliResult> =>
      runStart(context, argv, ctx),
    mark: (argv: string[]): Promise<PluginCliResult> => runMark(context, argv),
    retro: (argv: string[], ctx: PluginCliContext): Promise<PluginCliResult> => runRetro(context, argv, ctx),
  };
}
