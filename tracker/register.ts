import { defineCli, type BbPluginApi } from "@get-bb/plugin-sdk";

import { createStore, registerHandlers, registerTasksApi } from "./api";
import { registerAttachments } from "./attachments";
import { tasksCliSpec } from "./cli";
import { registerDelegation } from "./delegate";
import { delegationRpcContract } from "./delegate/contract";
import { registerLifecycle } from "./lifecycle";
import { tasksRpcContract } from "./shared/contract";
import { configureTasksCliCommand } from "./shared/cli-name";

const TASKS_PLUGIN_VERSION = "0.1.2";

const contracts = { ...tasksRpcContract, ...delegationRpcContract };

type TrackerMethod = keyof typeof contracts;
type Handler = (input: unknown) => unknown;

function captureRpcHandlers(bb: BbPluginApi, captured: Map<unknown, unknown>): BbPluginApi {
  const rpc = new Proxy(bb.rpc, {
    get(target, property) {
      if (property !== "register") return Reflect.get(target, property);
      return (contract: unknown, handlers: unknown) => {
        captured.set(contract, handlers);
        return (target.register as (...args: unknown[]) => unknown)(contract, handlers);
      };
    },
  });
  return new Proxy(bb, {
    get: (target, property) => (property === "rpc" ? rpc : Reflect.get(target, property)),
  });
}

export async function registerTracker(bb: BbPluginApi) {
  configureTasksCliCommand("bb orchestrator task");

  const store = createStore(bb);
  registerTasksApi(bb, store);
  registerAttachments(bb, store.tasks);
  const captured = new Map<unknown, unknown>();
  registerDelegation(captureRpcHandlers(bb, captured), store);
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

  const handlers = {
    ...registerHandlers(bb, store),
    ...(captured.get(delegationRpcContract) as object),
  } as Record<string, Handler>;

  async function call(method: string, input: unknown): Promise<unknown> {
    if (!(method in contracts)) throw new Error(`Unknown tracker method: ${method}`);
    const contract = contracts[method as TrackerMethod];
    return contract.output.parse(await handlers[method]!(contract.input.parse(input)));
  }

  return { cli, call };
}
