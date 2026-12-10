import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Origin = {
  dir: string;
  pushes(): string[];
  remoteHead(branch?: string): string | null;
  commitsOn(branch?: string): number;
  dispose(): void;
};

function run(args: string[], cwd?: string): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

export function createOrigin(work: string, branch = "main"): Origin {
  const root = mkdtempSync(join(tmpdir(), "orch-origin-"));
  const bare = join(root, "origin.git");
  const log = join(root, "pushes.log");
  run(["init", "-q", "--bare", bare]);
  writeFileSync(log, "");
  const hook = join(bare, "hooks", "post-receive");
  writeFileSync(
    hook,
    `#!/bin/sh\nwhile read old new ref; do echo "$new $ref" >> "${log}"; done\n`,
  );
  chmodSync(hook, 0o755);
  run(["-C", work, "remote", "add", "origin", bare]);
  run(["-C", work, "push", "-q", "-u", "origin", branch]);
  writeFileSync(log, "");
  return {
    dir: bare,
    pushes: () => readFileSync(log, "utf8").split("\n").filter(Boolean),
    remoteHead(name = branch) {
      try {
        return run(["-C", bare, "rev-parse", "--verify", "-q", `refs/heads/${name}`]).trim() || null;
      } catch {
        return null;
      }
    },
    commitsOn(name = branch) {
      return Number(run(["-C", bare, "rev-list", "--count", `refs/heads/${name}`]).trim());
    },
    dispose() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
