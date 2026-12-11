// @vitest-environment jsdom

import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { resolve } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";

const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(async (_id: string, text: string) => ({ svg: `<svg data-diagram="${text.length}"></svg>` })),
}));

vi.mock("../components/profiles/mermaidLoader", () => ({ default: mermaid }));

import { loadProfiles } from "../engine/profiles/load";
import { profilesView } from "../engine/profiles/view";

const app = await loadPluginApp(() => import("../app"));

function shippedView() {
  return profilesView(loadProfiles(resolve(".")));
}

function panel() {
  const registered = app.navPanels.find((entry) => entry.id === "profiles");
  if (!registered) throw new Error("profiles panel missing");
  return registered;
}

beforeEach(() => {
  mermaid.initialize.mockClear();
  mermaid.render.mockClear();
  mermaid.render.mockImplementation(async (_id: string, text: string) => ({ svg: `<svg data-diagram="${text.length}"></svg>` }));
});

afterEach(cleanup);

function open(rpc: () => unknown) {
  return renderSlot(panel(), { subPath: "" }, { rpc: { orchGetProfiles: rpc } });
}

test("registers a Profiles nav panel next to Orchestrator and Tracker", () => {
  expect(app.navPanels.map((entry) => [entry.id, entry.path])).toEqual(
    expect.arrayContaining([
      ["inbox", "inbox"],
      ["tasks", "tasks"],
      ["profiles", "profiles"],
    ]),
  );
  expect(panel().title).toBe("Profiles");
});

test("the panel lists roles with their settings and body", async () => {
  const view = shippedView();
  if (!view.ok) throw new Error("view");
  const worker = view.roles.find((role) => role.id === "worker")!;
  const slot = open(() => view);
  const card = await slot.findByTestId("role-worker");
  expect(card.textContent).toContain(worker.provider);
  expect(card.textContent).toContain(worker.model);
  expect(card.textContent).toContain(worker.reasoning);
  expect(card.textContent).toContain(worker.body.trim().split("\n")[0]);
  for (const role of view.roles) expect(slot.getByTestId(`role-${role.id}`)).toBeDefined();
  expect(slot.container.textContent).toContain(`version ${view.version.slice(0, 7)}`);
});

test("the panel shows an excluded selection with its reason", async () => {
  const view = shippedView();
  if (!view.ok) throw new Error("view");
  const shown = {
    ...view,
    roles: view.roles.map((role) =>
      role.id === "scout"
        ? { ...role, selection: { status: "excluded", reason: "no push access", results: null, freezeCommit: null, runs: null } }
        : role,
    ),
  };
  const slot = open(() => shown);
  const scout = await slot.findByTestId("role-scout");
  expect(scout.textContent).toContain("excluded");
  expect(scout.textContent).toContain("no push access");
});

test("the panel shows the service tier, the tools and the selection with its results", async () => {
  const view = shippedView();
  if (!view.ok) throw new Error("view");
  const shown = {
    ...view,
    roles: view.roles.map((role) =>
      role.id === "worker"
        ? {
            ...role,
            serviceTier: "fast",
            selection: { status: "selected", results: "eval/results/worker.md", freezeCommit: "abc1234", runs: 6 },
          }
        : role,
    ),
  };
  const slot = open(() => shown);
  const worker = await slot.findByTestId("role-worker");
  expect(worker.textContent).toContain("service tier");
  expect(worker.textContent).toContain("fast");
  expect(worker.textContent).toContain("orch_report");
  expect(worker.textContent).toContain("selected");
  expect(worker.textContent).toContain("eval/results/worker.md");
  const link = worker.querySelector("a");
  expect(link?.textContent).toBe("eval/results/worker.md");
  expect(link?.getAttribute("href")).toBe("eval/results/worker.md");
  expect(slot.getByTestId("role-shipper").querySelector("a")).toBeNull();
  const shipper = slot.getByTestId("role-shipper");
  expect(shipper.textContent).toContain("default");
  expect(shipper.textContent).toContain("excluded");
  expect(slot.getByTestId("role-manager").textContent).toContain("orch_start_run");
});

test("the panel shows when conditions and the rework limit", async () => {
  const view = shippedView();
  const slot = open(() => view);
  const shipper = await slot.findByTestId("transition-implement-shipper-watcher");
  expect(shipper.textContent).toContain("ok");
  expect(shipper.textContent).not.toContain("rework");
  const fix = slot.getByTestId("transition-implement-watcher-worker");
  expect(fix.textContent).toContain("fix");
  expect(fix.textContent).toContain("rework");
  expect(slot.getByTestId("chain-implement").textContent).toContain("max rework 3");
});

test("load errors replace the roles and say that runs in flight continue", async () => {
  const slot = open(() => ({ ok: false, errors: ["profiles/Profiles.md: broken"] }));
  expect(await slot.findByText("profiles/Profiles.md: broken")).toBeDefined();
  expect(slot.queryByTestId("role-worker")).toBeNull();
  expect(slot.queryByTestId("chain-implement")).toBeNull();
  const text = slot.container.textContent!;
  expect(text).toContain("New runs are refused until the files are fixed");
  expect(text).toContain("Runs in flight continue on the version they started with");
});

test("Refresh loads the profiles again", async () => {
  const view = shippedView();
  const replies: unknown[] = [view, { ok: false, errors: ["roles/scout.md: broken"] }];
  const slot = open(() => replies.shift());
  await slot.findByTestId("role-worker");
  fireEvent.click(slot.getByRole("button", { name: /refresh/i }));
  expect(await slot.findByText("roles/scout.md: broken")).toBeDefined();
});

test("the diagram text from the RPC is handed to Mermaid", async () => {
  const view = shippedView();
  if (!view.ok) throw new Error("view");
  const slot = open(() => view);
  await slot.findByTestId("chain-implement");
  const implement = view.chains.find((chain) => chain.id === "implement")!;
  await waitFor(() => expect(mermaid.render.mock.calls.map((call) => call[1])).toContain(implement.diagram));
  expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ startOnLoad: false, securityLevel: "strict" }));
  await waitFor(() => expect(slot.getByTestId("diagram-implement").innerHTML).toContain("<svg"));
});

test("a failing Mermaid render falls back to the diagram text", async () => {
  mermaid.render.mockRejectedValue(new Error("no render"));
  const view = shippedView();
  if (!view.ok) throw new Error("view");
  const slot = open(() => view);
  const implement = view.chains.find((chain) => chain.id === "implement")!;
  await waitFor(() => expect(slot.getByTestId("diagram-implement").textContent).toBe(implement.diagram));
});
