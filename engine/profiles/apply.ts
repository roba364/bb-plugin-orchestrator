import type { RoleDef } from "./schema";

export type SpawnSettings = {
  providerId: string;
  model: string;
  reasoningLevel: "low" | "medium" | "high";
  serviceTier?: string;
};

export function spawnSettingsOf(role: RoleDef): SpawnSettings {
  return {
    providerId: role.providerId,
    model: role.model,
    reasoningLevel: role.reasoningLevel,
    ...(role.serviceTier ? { serviceTier: role.serviceTier } : {}),
  };
}
