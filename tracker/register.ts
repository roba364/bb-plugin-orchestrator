import { defineCli, type BbPluginApi } from "@get-bb/plugin-sdk";

import { createStore, registerHandlers, registerTasksApi } from "./api";
import { registerAttachments } from "./attachments";
import { tasksCliSpec } from "./cli";
import { registerDelegation } from "./delegate";
import { registerLifecycle } from "./lifecycle";
import { tasksRpcContract } from "./shared/contract";
import { configureTasksCliCommand } from "./shared/cli-name";

const TASKS_PLUGIN_VERSION = "0.1.2";

type TasksMethod = keyof typeof tasksRpcContract;

export async function registerTracker(bb: BbPluginApi) {
  configureTasksCliCommand("bb orchestrator task");

  const store = createStore(bb);
  registerTasksApi(bb, store);
  registerAttachments(bb, store.tasks);
  registerDelegation(bb, store);
  await registerLifecycle(bb, store);

  const spec = tasksCliSpec(bb, store, {
    name: "Tracker",
    version: TASKS_PLUGIN_VERSION,
  });
  const cli = defineCli({
    ...spec,
    name: "orchestrator",
    commands: Object.fromEntries(
      Object.entries(spec.commands).map(([name, command]) => [`task ${name}`, command]),
    ),
  });

  const handlers = registerHandlers(bb, store);

  async function call(method: TasksMethod, input: unknown): Promise<unknown> {
    const contract = tasksRpcContract[method];
    const handler = handlers[method] as (input: unknown) => unknown;
    return contract.output.parse(await handler(contract.input.parse(input)));
  }

  return { cli, call };
}
