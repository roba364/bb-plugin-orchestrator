import { z } from "zod";

import { isBackEdge, loopKey } from "../transitions";
import { chainDiagram } from "./diagram";
import type { LoadResult } from "./load";

export const profilesViewSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    version: z.string(),
    roles: z.array(
      z.object({
        id: z.string(),
        provider: z.string(),
        model: z.string(),
        reasoning: z.string(),
        serviceTier: z.string().nullable(),
        skills: z.array(z.string()),
        tools: z.array(z.string()),
        selection: z.object({
          status: z.string(),
          reason: z.string().nullable().optional(),
          results: z.string().nullable(),
          freezeCommit: z.string().nullable(),
          runs: z.number().nullable(),
        }),
        parent: z.string().nullable(),
        writes: z.boolean(),
        longLived: z.boolean(),
        artifact: z.string().nullable(),
        verdict: z
          .object({
            status: z.array(z.string()),
            fields: z.array(z.object({ name: z.string(), type: z.string(), required: z.boolean() })),
          })
          .nullable(),
        body: z.string(),
        chains: z.array(z.string()),
      }),
    ),
    chains: z.array(
      z.object({
        id: z.string(),
        initial: z.string(),
        states: z.array(z.string()),
        terminals: z.array(z.string()),
        maxRework: z.number(),
        transitions: z.array(
          z.object({ from: z.string(), to: z.string(), when: z.string().nullable(), rework: z.boolean() }),
        ),
        diagram: z.string(),
      }),
    ),
  }),
  z.object({ ok: z.literal(false), errors: z.array(z.string()) }),
]);

export type ProfilesView = z.infer<typeof profilesViewSchema>;

export function profilesView(result: LoadResult): ProfilesView {
  if (!result.ok) return { ok: false, errors: result.errors };
  const chains = [...result.chains.values()];
  return {
    ok: true,
    version: result.version,
    roles: [...result.roles.values()]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((role) => ({
        id: role.id,
        provider: role.providerId,
        model: role.model,
        reasoning: role.reasoningLevel,
        serviceTier: role.serviceTier,
        skills: role.skills,
        tools: role.tools,
        selection:
          role.selection.status === "pending"
            ? { status: "pending", reason: null, results: null, freezeCommit: null, runs: null }
            : role.selection.status === "excluded"
              ? { status: "excluded", reason: role.selection.reason, results: null, freezeCommit: null, runs: null }
              : {
                status: role.selection.status,
                reason: null,
                results: role.selection.results,
                freezeCommit: role.selection.freeze_commit,
                runs: role.selection.runs,
              },
        parent: role.parent,
        writes: role.writes,
        longLived: role.longLived,
        artifact: role.artifact,
        verdict: role.verdictSpec
          ? {
              status: role.verdictSpec.status,
              fields: Object.entries(role.verdictSpec.fields).map(([name, field]) => ({
                name,
                type: field.type,
                required: field.required,
              })),
            }
          : null,
        body: role.body,
        chains: chains.filter((chain) => chain.states.includes(role.id)).map((chain) => chain.id),
      })),
    chains: chains.map((chain) => ({
      id: chain.id,
      initial: chain.initial,
      states: chain.states,
      terminals: chain.terminals,
      maxRework: chain.maxRework,
      transitions: Object.entries(chain.transitions).flatMap(([from, targets]) =>
        targets.map((to) => ({
          from,
          to,
          when: chain.conditions[loopKey(from, to)] ?? null,
          rework: isBackEdge(chain, from, to),
        })),
      ),
      diagram: chainDiagram(chain),
    })),
  };
}
