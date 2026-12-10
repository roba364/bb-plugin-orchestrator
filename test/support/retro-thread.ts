import { createRunStore } from "../../engine/store/runs";
import { host, LAUNCHER_PROJECT } from "./engine-harness";

export const RETRO_THREAD = "thr-retro";
export const RETRO_CTX = { threadId: RETRO_THREAD, projectId: LAUNCHER_PROJECT };

export function enrollRetroThread(threadId = RETRO_THREAD): void {
  createRunStore(host!.bb.storage.database()).addRetroThread(threadId);
}
