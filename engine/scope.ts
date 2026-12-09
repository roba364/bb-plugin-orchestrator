import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", ["-C", dir, ...args], {
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
  return stdout;
}

export async function headOf(dir: string): Promise<string | null> {
  try {
    const out = (await git(dir, ["rev-parse", "HEAD"])).trim();
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}
