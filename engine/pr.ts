import { execFile } from "node:child_process";

export type PrState = "OPEN" | "MERGED" | "CLOSED";

export type PrView = {
  state: PrState;
  mergedAt: string | null;
  headRefOid: string;
  statusCheckRollup: Record<string, unknown>[];
  checksReported: boolean;
  isDraft?: boolean;
  mergeable?: string;
  mergeStateStatus?: string;
  reviewDecision?: string | null;
  text?: string;
};

export type ReviewThread = {
  id: string;
  isResolved: boolean;
  path: string | null;
  line: number | null;
  comments: { author: string; body: string; url: string }[];
};

export type Feedback =
  | { kind: "thread"; key: string; thread: ReviewThread }
  | { kind: "check"; key: string; name: string; conclusion: string; url: string; head: string };

const MAX_PAGES = 5;
const MAX_BODY = 2000;
const FAILED_CONCLUSIONS = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE"]);
const FAILED_STATES = new Set(["FAILURE", "ERROR"]);

const VIEW_FIELDS =
  "state,mergedAt,headRefOid,statusCheckRollup,isDraft,mergeable,mergeStateStatus,reviewDecision,title,body";

const THREADS_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $cursor: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          isResolved
          isOutdated
          path
          line
          comments(first: 20) { nodes { author { login } body url } }
        }
      }
    }
  }
}`;

function run(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("gh", args, { maxBuffer: 16 * 1024 * 1024, timeout: 60_000 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${(stderr || error.message).trim()}`));
        return;
      }
      resolve(stdout);
    });
  });
}

async function ghJson(args: string[]): Promise<unknown> {
  const text = await run(args);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`gh ${args.slice(0, 2).join(" ")} returned text that is not JSON`);
  }
}

export async function readPr(url: string): Promise<PrView> {
  const value = (await ghJson(["pr", "view", url, "--json", VIEW_FIELDS])) as Partial<PrView> & { title?: unknown; body?: unknown };
  return {
    state: value.state ?? "OPEN",
    mergedAt: value.mergedAt ?? null,
    headRefOid: value.headRefOid ?? "",
    statusCheckRollup: Array.isArray(value.statusCheckRollup) ? value.statusCheckRollup : [],
    checksReported: Array.isArray(value.statusCheckRollup),
    isDraft: typeof value.isDraft === "boolean" ? value.isDraft : undefined,
    mergeable: typeof value.mergeable === "string" ? value.mergeable : undefined,
    mergeStateStatus: typeof value.mergeStateStatus === "string" ? value.mergeStateStatus : undefined,
    reviewDecision: value.reviewDecision === null || typeof value.reviewDecision === "string" ? value.reviewDecision : undefined,
    text: typeof value.title === "string" && typeof value.body === "string" ? `${value.title}\0${value.body}` : undefined,
  };
}

export function parsePrUrl(url: string): { owner: string; repo: string; number: string } {
  const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)$/.exec(url);
  if (!match) throw new Error(`not a pull request URL: ${url}`);
  return { owner: match[1]!, repo: match[2]!, number: match[3]! };
}

type RawThread = {
  id: string;
  isResolved: boolean;
  path?: string | null;
  line?: number | null;
  comments?: { nodes?: { author?: { login?: string } | null; body?: string; url?: string }[] };
};

export async function readThreads(url: string): Promise<ReviewThread[]> {
  const { owner, repo, number } = parsePrUrl(url);
  const threads: ReviewThread[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const args = [
      "api", "graphql",
      "-f", `query=${THREADS_QUERY}`,
      "-f", `owner=${owner}`,
      "-f", `repo=${repo}`,
      "-F", `number=${number}`,
      ...(cursor ? ["-f", `cursor=${cursor}`] : []),
    ];
    const value = (await ghJson(args)) as {
      data?: {
        repository?: {
          pullRequest?: { reviewThreads?: { pageInfo?: { hasNextPage?: boolean; endCursor?: string | null }; nodes?: RawThread[] } };
        };
      };
    };
    const connection = value.data?.repository?.pullRequest?.reviewThreads;
    if (!connection) throw new Error("gh api graphql returned no review threads");
    for (const node of connection.nodes ?? []) {
      threads.push({
        id: node.id,
        isResolved: node.isResolved,
        path: node.path ?? null,
        line: node.line ?? null,
        comments: (node.comments?.nodes ?? []).map((comment) => ({
          author: comment.author?.login ?? "unknown",
          body: comment.body ?? "",
          url: comment.url ?? "",
        })),
      });
    }
    if (!connection.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) break;
    cursor = connection.pageInfo.endCursor;
  }
  return threads;
}

export function failedChecks(view: PrView): Extract<Feedback, { kind: "check" }>[] {
  const found: Extract<Feedback, { kind: "check" }>[] = [];
  for (const entry of view.statusCheckRollup) {
    const type = entry.__typename;
    if (type === "CheckRun") {
      const conclusion = String(entry.conclusion ?? "");
      if (!FAILED_CONCLUSIONS.has(conclusion)) continue;
      const name = String(entry.name ?? "check");
      found.push({
        kind: "check",
        key: `check:${name}@${view.headRefOid}`,
        name,
        conclusion,
        url: String(entry.detailsUrl ?? ""),
        head: view.headRefOid,
      });
    } else if (type === "StatusContext") {
      const state = String(entry.state ?? "");
      if (!FAILED_STATES.has(state)) continue;
      const name = String(entry.context ?? "status");
      found.push({
        kind: "check",
        key: `check:${name}@${view.headRefOid}`,
        name,
        conclusion: state,
        url: String(entry.targetUrl ?? ""),
        head: view.headRefOid,
      });
    }
  }
  return found;
}

export function newFeedback(view: PrView, threads: ReviewThread[], delivered: Set<string>): Feedback[] {
  const items: Feedback[] = [];
  for (const thread of threads) {
    if (thread.isResolved) continue;
    items.push({ kind: "thread", key: `thread:${thread.id}`, thread });
  }
  items.push(...failedChecks(view));
  return items.filter((item) => !delivered.has(item.key));
}

function clip(text: string): string {
  return text.length > MAX_BODY ? `${text.slice(0, MAX_BODY)}…` : text;
}

export function feedbackMessage(taskKey: string, url: string, head: string, items: Feedback[]): string {
  const threads = items.filter((item): item is Extract<Feedback, { kind: "thread" }> => item.kind === "thread");
  const checks = items.filter((item): item is Extract<Feedback, { kind: "check" }> => item.kind === "check");
  const lines = [`[orchestrator] ${taskKey} · PR feedback`, `PR: ${url} (head ${head})`, ""];
  if (threads.length > 0) {
    lines.push("Review threads:");
    for (const { thread } of threads) {
      const place = thread.path ? `${thread.path}${thread.line ? `:${thread.line}` : ""}` : "no file";
      lines.push(`- ${thread.id} · ${place} · ${thread.comments[0]?.author ?? "unknown"} · ${thread.comments[0]?.url ?? ""}`);
      const body = thread.comments.map((comment) => `${comment.author}: ${comment.body}`).join("\n");
      lines.push(...clip(body).split("\n").map((line) => `  ${line}`));
    }
    lines.push("");
  }
  if (checks.length > 0) {
    lines.push("Failed checks:");
    for (const check of checks) lines.push(`- ${check.name} · ${check.conclusion} · ${check.url} · ${check.head}`);
    lines.push("");
  }
  lines.push(
    "Handle each item: fix, answer or decline with a reason; reply in the PR thread and resolve it. Do not poll the PR yourself: after you have handled this message, wait for the next one.",
  );
  return lines.join("\n");
}
