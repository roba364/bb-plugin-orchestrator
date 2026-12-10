import { appendFileSync, chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const PR_URL = "https://github.com/acme/widgets/pull/7";
export const HEAD = "head-sha-1";

export type FakeThread = {
  id: string;
  isResolved: boolean;
  isOutdated?: boolean;
  path?: string | null;
  line?: number | null;
  comments: { author: string; body: string; url: string }[];
};

export type FakePr = {
  state: "OPEN" | "MERGED" | "CLOSED";
  mergedAt: string | null;
  headRefOid: string;
  statusCheckRollup: Record<string, unknown>[];
  headRefName?: string;
  isDraft?: boolean;
  title?: string;
  body?: string;
  mergeable?: string;
  mergeStateStatus?: string;
  reviewDecision?: string | null;
};

const SCRIPT = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const dir = __dirname;
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "calls.log"), JSON.stringify(args) + "\\n");
const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
const has = (name) => fs.existsSync(path.join(dir, name));
const known = (args[0] === "pr" && args[1] === "view") || (args[0] === "api" && args[1] === "graphql") || (args[0] === "run" && args[1] === "list");
if (!known) {
  process.stderr.write("fake gh: unknown arguments " + args.join(" ") + "\\n");
  process.exit(2);
}
if (has("fail.json") || (args[0] === "api" && has("fail-graphql.json"))) {
  process.stderr.write("fake gh: forced failure\\n");
  process.exit(1);
}
if (args[0] === "run" && has("fail-runs.json")) {
  process.stderr.write("fake gh: run list failure\\n");
  process.exit(1);
}
if (args[0] === "run" && has("hang-runs.json")) {
  const until = Date.now() + 20000;
  while (has("hang-runs.json") && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
}
if (args[0] === "run") {
  process.stdout.write(JSON.stringify(has("ci-runs.json") ? read("ci-runs.json") : []));
} else if (args[0] === "pr") {
  process.stdout.write(JSON.stringify(read("pr.json")));
} else {
  const nodes = read("threads.json").map((thread) => ({
    id: thread.id,
    isResolved: thread.isResolved,
    isOutdated: thread.isOutdated ?? false,
    path: thread.path ?? null,
    line: thread.line ?? null,
    comments: { nodes: thread.comments.map((c) => ({ author: { login: c.author }, body: c.body, url: c.url })) },
  }));
  process.stdout.write(
    JSON.stringify({
      data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } },
    }),
  );
}
`;

export type FakeCiRun = {
  databaseId: number;
  conclusion: string;
  status: string;
  headSha?: string;
  workflowName?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type FakeGh = {
  ciRuns(list: FakeCiRun[]): void;
  failRuns(on?: boolean): void;
  hangRuns(on?: boolean): void;
  pr(partial?: Partial<FakePr>): void;
  prRaw(value: Record<string, unknown>): void;
  threads(list: FakeThread[]): void;
  fail(on?: boolean): void;
  failGraphql(on?: boolean): void;
  calls(): string[][];
  dispose(): void;
};

let current: { gh: FakeGh; path: string } | undefined;

export function installFakeGh(): FakeGh {
  const dir = mkdtempSync(join(tmpdir(), "orch-gh-"));
  const file = join(dir, "gh");
  writeFileSync(file, SCRIPT);
  chmodSync(file, 0o755);
  writeFileSync(join(dir, "calls.log"), "");
  const previous = process.env.PATH ?? "";
  process.env.PATH = `${dir}:${previous}`;
  const gh: FakeGh = {
    pr(partial = {}) {
      const base: FakePr = { state: "OPEN", mergedAt: null, headRefOid: HEAD, statusCheckRollup: [], headRefName: "bb/orch/OR-1" };
      writeFileSync(join(dir, "pr.json"), JSON.stringify({ ...base, ...partial }));
    },
    prRaw(value) {
      writeFileSync(join(dir, "pr.json"), JSON.stringify(value));
    },
    ciRuns(list) {
      writeFileSync(
        join(dir, "ci-runs.json"),
        JSON.stringify(
          list.map((entry) => ({
            headSha: HEAD,
            workflowName: "ci",
            createdAt: "2026-12-10T12:00:00Z",
            updatedAt: "2026-12-10T12:05:00Z",
            ...entry,
          })),
        ),
      );
    },
    failRuns(on = true) {
      const target = join(dir, "fail-runs.json");
      if (on) writeFileSync(target, "{}");
      else if (existsSync(target)) rmSync(target);
    },
    hangRuns(on = true) {
      const target = join(dir, "hang-runs.json");
      if (on) writeFileSync(target, "{}");
      else if (existsSync(target)) rmSync(target);
    },
    threads(list) {
      writeFileSync(join(dir, "threads.json"), JSON.stringify(list));
    },
    fail(on = true) {
      const target = join(dir, "fail.json");
      if (on) writeFileSync(target, "{}");
      else if (existsSync(target)) rmSync(target);
    },
    failGraphql(on = true) {
      const target = join(dir, "fail-graphql.json");
      if (on) writeFileSync(target, "{}");
      else if (existsSync(target)) rmSync(target);
    },
    calls() {
      return readFileSync(join(dir, "calls.log"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as string[]);
    },
    dispose() {
      process.env.PATH = previous;
      rmSync(dir, { recursive: true, force: true });
    },
  };
  gh.pr();
  gh.threads([]);
  current = { gh, path: dir };
  return gh;
}

export function disposeFakeGh(): void {
  current?.gh.dispose();
  current = undefined;
}

export function fakeGh(): FakeGh {
  if (!current) throw new Error("fake gh is not installed");
  return current.gh;
}

export const failedCheck = (name: string, conclusion = "FAILURE") => ({
  __typename: "CheckRun",
  name,
  conclusion,
  status: "COMPLETED",
  detailsUrl: `https://ci.example/${name}`,
});

export const failedStatus = (context: string, state = "FAILURE") => ({
  __typename: "StatusContext",
  context,
  state,
  targetUrl: `https://ci.example/${context}`,
});

export const passedCheck = (name: string, conclusion = "SUCCESS") => ({
  __typename: "CheckRun",
  name,
  conclusion,
  status: "COMPLETED",
  detailsUrl: `https://ci.example/${name}`,
});

export const pendingCheck = (name: string, status = "IN_PROGRESS") => ({
  __typename: "CheckRun",
  name,
  conclusion: "",
  status,
  detailsUrl: `https://ci.example/${name}`,
});

export const readyView = (partial: Partial<FakePr> = {}): FakePr => ({
  state: "OPEN",
  mergedAt: null,
  headRefOid: HEAD,
  statusCheckRollup: [passedCheck("ci")],
  isDraft: false,
  mergeable: "MERGEABLE",
  mergeStateStatus: "CLEAN",
  reviewDecision: "APPROVED",
  ...partial,
});
