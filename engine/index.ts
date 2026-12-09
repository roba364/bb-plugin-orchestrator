import type { BbPluginApi, PluginCliContext, PluginCliResult } from "@get-bb/plugin-sdk";

import type { EngineContext, Tracker } from "./context";
import { pluginRoot } from "./profiles/root";
import { registerRpc } from "./rpc";
import { migrateEngine } from "./store/migrations";
import { createRunStore } from "./store/runs";
import { runStart, START_COMMAND } from "./start";
import { registerTools } from "./tools";

export function registerEngine(bb: BbPluginApi, { tracker }: { tracker: Tracker }) {
  const db = bb.storage.database();
  migrateEngine(db);
  const context: EngineContext = { bb, store: createRunStore(db), tracker, root: pluginRoot() };
  registerTools(context);
  registerRpc(context);
  return {
    commands: [START_COMMAND],
    start: (argv: string[], ctx: PluginCliContext): Promise<PluginCliResult> =>
      runStart(context, argv, ctx),
  };
}
