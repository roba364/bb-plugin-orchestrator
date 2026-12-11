import * as React from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";

import { Button } from "@/components/ui/button";
import type { engineRpcContract } from "../../engine/rpc";
import type { ProfilesView } from "../../engine/profiles/view";
import { MermaidDiagram } from "./MermaidDiagram";

type Loaded = Extract<ProfilesView, { ok: true }>;
type Role = Loaded["roles"][number];
type Chain = Loaded["chains"][number];

function RoleCard({ role }: { role: Role }) {
  return (
    <section data-testid={`role-${role.id}`} className="rounded-lg border p-4">
      <h3 className="text-sm font-semibold">{role.id}</h3>
      <p className="text-xs text-muted-foreground">
        {role.provider} · {role.model} · {role.reasoning}
      </p>
      <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">service tier</dt>
        <dd>{role.serviceTier ?? "default"}</dd>
        <dt className="text-muted-foreground">tools</dt>
        <dd>{role.tools.length === 0 ? "none" : role.tools.join(", ")}</dd>
        <dt className="text-muted-foreground">selection</dt>
        <dd>
          {role.selection.status}
          {role.selection.reason ? ` · ${role.selection.reason}` : ""}
          {role.selection.results !== null && (
            <>
              {" · "}
              <a href={role.selection.results} className="underline">
                {role.selection.results}
              </a>
            </>
          )}
          {role.selection.runs !== null && ` · ${role.selection.runs} runs`}
        </dd>
        <dt className="text-muted-foreground">skills</dt>
        <dd>{role.skills.length === 0 ? "none" : role.skills.join(", ")}</dd>
        <dt className="text-muted-foreground">writes</dt>
        <dd>{role.writes ? "yes" : "no"}</dd>
        <dt className="text-muted-foreground">long-lived</dt>
        <dd>{role.longLived ? "yes" : "no"}</dd>
        <dt className="text-muted-foreground">artifact</dt>
        <dd>{role.artifact ?? "none"}</dd>
        <dt className="text-muted-foreground">chains</dt>
        <dd>{role.chains.length === 0 ? "none" : role.chains.join(", ")}</dd>
        {role.verdict !== null && (
          <>
            <dt className="text-muted-foreground">verdict status</dt>
            <dd>{role.verdict.status.join(", ")}</dd>
            <dt className="text-muted-foreground">verdict fields</dt>
            <dd>
              {role.verdict.fields.map((field) => `${field.name}: ${field.type}${field.required ? "" : "?"}`).join(", ")}
            </dd>
          </>
        )}
      </dl>
      <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">{role.body}</pre>
    </section>
  );
}

function ChainCard({ chain }: { chain: Chain }) {
  return (
    <section data-testid={`chain-${chain.id}`} className="rounded-lg border p-4">
      <h3 className="text-sm font-semibold">{chain.id}</h3>
      <p className="text-xs text-muted-foreground">
        initial {chain.initial} · max rework {chain.maxRework}
      </p>
      <ul className="mt-2 space-y-1 text-xs">
        {chain.transitions.map((edge) => (
          <li key={`${edge.from}>${edge.to}`} data-testid={`transition-${chain.id}-${edge.from}-${edge.to}`}>
            {edge.from} → {edge.to}
            {edge.when !== null && <span className="ml-2 text-muted-foreground">when {edge.when}</span>}
            {edge.rework && <span className="ml-2 font-medium">rework</span>}
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <MermaidDiagram chainId={chain.id} text={chain.diagram} />
      </div>
    </section>
  );
}

export function ProfilesPanel() {
  const rpc = useRpc<typeof engineRpcContract>();
  const [view, setView] = React.useState<ProfilesView | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    try {
      setView(await rpc.call("orchGetProfiles", null));
      setFailure(null);
    } catch (error) {
      setFailure(String(error));
    }
  }, [rpc]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="space-y-6 p-4">
      <header className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">Profiles</h2>
          {view?.ok === true && <p className="text-xs text-muted-foreground">version {view.version.slice(0, 7)}</p>}
        </div>
        <Button variant="outline" size="sm" onClick={() => void refresh()}>
          Refresh
        </Button>
      </header>
      {failure !== null && <p className="text-sm text-destructive">Profiles failed to load: {failure}</p>}
      {view?.ok === false && (
        <section className="rounded-lg border border-destructive p-4">
          <ul className="space-y-1 text-sm">
            {view.errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            New runs are refused until the files are fixed. Runs in flight continue on the version they started with.
          </p>
        </section>
      )}
      {view?.ok === true && (
        <>
          <div className="space-y-3">
            <h2 className="text-sm font-semibold">Roles</h2>
            {view.roles.map((role) => (
              <RoleCard key={role.id} role={role} />
            ))}
          </div>
          <div className="space-y-3">
            <h2 className="text-sm font-semibold">Chains</h2>
            {view.chains.map((chain) => (
              <ChainCard key={chain.id} chain={chain} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
