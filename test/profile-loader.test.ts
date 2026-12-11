import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test } from "vitest";

import { loadProfiles } from "../engine/profiles/load";

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeRoot(change: (root: string) => void = () => {}): string {
  const root = mkdtempSync(join(tmpdir(), "orch-loader-"));
  temps.push(root);
  cpSync(resolve("test/fixtures/profiles/valid"), root, { recursive: true });
  change(root);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, stdio: "ignore" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "base");
  return root;
}

function errorsOf(change: (root: string) => void): string {
  const result = loadProfiles(makeRoot(change));
  if (result.ok) throw new Error("expected load errors");
  return result.errors.join("\n");
}

function editProfile(id: string, change: (text: string) => string) {
  return (root: string) => {
    const file = join(root, "profiles", `${id}.yaml`);
    writeFileSync(file, change(readFileSync(file, "utf8")));
  };
}

function dropKey(id: string, key: string) {
  return editProfile(id, (text) => {
    const lines = text.split("\n");
    const start = lines.findIndex((line) => line.startsWith(`${key}:`));
    let end = start + 1;
    while (end < lines.length && /^\s/.test(lines[end]!)) end += 1;
    lines.splice(start, end - start);
    return lines.join("\n");
  });
}

test("a valid root loads with the profile fields on the role", () => {
  const result = loadProfiles(makeRoot());
  if (!result.ok) throw new Error(result.errors.join("\n"));
  expect(result.roles.get("scout")).toMatchObject({
    providerId: "fixture-provider",
    model: "fixture-model",
    reasoningLevel: "low",
    serviceTier: null,
    skills: ["fixture-skill"],
    tools: ["orch_report"],
    writes: false,
    selection: { status: "pending" },
    parent: null,
  });
  expect(result.fingerprint).toMatch(/^[0-9a-f]{64}$/);
});

test.each(["provider", "model", "reasoning", "skills", "tools", "writes", "selection"])(
  "a profile without %s is refused",
  (field) => {
    expect(errorsOf(dropKey("scout", field))).toContain(`profiles/scout.yaml: ${field} is required`);
  },
);

const EXCLUDED = (reason: string) => (text: string) => text.replace("selection:\n  status: pending", `selection:\n  status: excluded\n${reason}`);

test("an excluded selection with a reason loads", () => {
  const root = makeRoot(editProfile("scout", EXCLUDED('  reason: "not measured"')));
  const result = loadProfiles(root);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  expect(result.roles.get("scout")!.selection).toEqual({ status: "excluded", reason: "not measured" });
});

test.each(['  reason: ""', ""])("an excluded selection without a usable reason is refused (%j)", (reason) => {
  expect(errorsOf(editProfile("scout", EXCLUDED(reason)))).toContain("profiles/scout.yaml: selection");
  expect(errorsOf(editProfile("scout", EXCLUDED(reason)))).toContain("reason");
});

test("service_tier is read when present", () => {
  const root = makeRoot(editProfile("scout", (text) => `${text}service_tier: fast\n`));
  const result = loadProfiles(root);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  expect(result.roles.get("scout")!.serviceTier).toBe("fast");
});

test("unknown key, bad reasoning, empty model and bad service_tier are refused", () => {
  expect(errorsOf(editProfile("scout", (text) => `${text}extra: 1\n`))).toContain("profiles/scout.yaml");
  expect(errorsOf(editProfile("scout", (text) => text.replace("reasoning: low", "reasoning: max")))).toContain(
    "profiles/scout.yaml: reasoning",
  );
  expect(errorsOf(editProfile("scout", (text) => text.replace("model: fixture-model", 'model: ""')))).toContain(
    "profiles/scout.yaml: model",
  );
  expect(errorsOf(editProfile("scout", (text) => `${text}service_tier: "Fast Tier"\n`))).toContain(
    "profiles/scout.yaml: service_tier",
  );
});

test("skills are checked against skills/*/SKILL.md names", () => {
  const errors = errorsOf(editProfile("scout", (text) => text.replace("fixture-skill", "ghost-skill")));
  expect(errors).toContain('profiles/scout.yaml: skill "ghost-skill" is not shipped in skills/');
});

test("a duplicate skill is refused", () => {
  const errors = errorsOf(editProfile("scout", (text) => text.replace("- fixture-skill", "- fixture-skill\n  - fixture-skill")));
  expect(errors).toContain('profiles/scout.yaml: duplicate skill "fixture-skill"');
});

test("tools must be known orch tools", () => {
  const errors = errorsOf(editProfile("scout", (text) => text.replace("- orch_report", "- orch_report\n  - rm_rf")));
  expect(errors).toContain('profiles/scout.yaml: unknown tool "rm_rf"');
});

test("a role with a verdict must list orch_report; the shipper must list orch_gate", () => {
  expect(errorsOf(editProfile("scout", (text) => text.replace("  - orch_report", "  - orch_gate")))).toContain(
    "profiles/scout.yaml: tools must include orch_report",
  );
  const errors = errorsOf((root) => {
    writeFileSync(join(root, "profiles", "shipper.yaml"), readFileSync(join(root, "profiles", "scout.yaml"), "utf8"));
    writeFileSync(join(root, "roles", "shipper.md"), readFileSync(join(root, "roles", "scout.md"), "utf8"));
  });
  expect(errors).toContain("profiles/shipper.yaml: tools must include orch_gate");
});

test("a role without a profile and a profile without a role are refused", () => {
  expect(
    errorsOf((root) => rmSync(join(root, "profiles", "scout.yaml"))),
  ).toContain("roles/scout.md: profiles/scout.yaml is missing");
  expect(
    errorsOf((root) => writeFileSync(join(root, "profiles", "ghost.yaml"), readFileSync(join(root, "profiles", "scout.yaml"), "utf8"))),
  ).toContain("profiles/ghost.yaml: roles/ghost.md is missing");
});

test("a sub-agent file needs its parent and loads with it", () => {
  const withSub = (parent: string) => (root: string) => {
    const profile = readFileSync(join(root, "profiles", "scout.yaml"), "utf8");
    writeFileSync(join(root, "profiles", `${parent}.helper.yaml`), profile);
    writeFileSync(join(root, "roles", `${parent}.helper.md`), "Help.\n");
    mkdirSync(join(root, "skills"), { recursive: true });
  };
  expect(errorsOf(withSub("ghost"))).toContain('profiles/ghost.helper.yaml: parent role "ghost" is missing');
  const loaded = loadProfiles(makeRoot((root) => {
    withSub("scout")(root);
    editProfile("scout.helper", (text) => text.replace("tools:\n  - orch_report", "tools: []"))(root);
  }));
  if (!loaded.ok) throw new Error(loaded.errors.join("\n"));
  expect(loaded.roles.get("scout.helper")).toMatchObject({ parent: "scout" });
});

test("the fingerprint changes with any profile file", () => {
  const base = loadProfiles(makeRoot());
  if (!base.ok) throw new Error("base");
  const changes: ((root: string) => void)[] = [
    editProfile("scout", (text) => text.replace("fixture-model", "other-model")),
    editProfile("scout", (text) => text.replace("low", "high")),
    (root) => writeFileSync(join(root, "roles", "scout.md"), `${readFileSync(join(root, "roles", "scout.md"), "utf8")}More.\n`),
    (root) => writeFileSync(join(root, "profiles", "Profiles.md"), `${readFileSync(join(root, "profiles", "Profiles.md"), "utf8")}\nNote.\n`),
  ];
  const prints = changes.map((change) => {
    const result = loadProfiles(makeRoot(change));
    if (!result.ok) throw new Error(result.errors.join("\n"));
    return result.fingerprint;
  });
  expect(new Set([base.fingerprint, ...prints]).size).toBe(5);
});
