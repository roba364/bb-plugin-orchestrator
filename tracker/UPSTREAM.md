# Upstream

Forked from `get-bb/bb` at commit `e2445b06cf7e37a233c074d3c9abfc65d5497684` (2026-12-07), `plugins/tasks` v0.1.2.
License: MIT, `Copyright (c) 2026 Michael Yong` (see `LICENSE`, byte-for-byte the upstream root license). It covers everything under `tracker/`, including `vendor/`.

## Copied paths

| Here | Upstream |
|---|---|
| `tracker/**` (108 `.ts`/`.tsx` files, all but `vitest.config.ts`) | `plugins/tasks/**` |
| `tracker/vendor/shared-ui/src/**` (36 files) | `packages/shared-ui/src/**` |
| `tracker/vendor/plugin-registry/flavors/components/ui/icon.tsx` | `packages/plugin-registry/flavors/components/ui/icon.tsx` |
| `tracker/vendor/domain/src/{machine-icon,machine-kind}.ts` | `packages/domain/src/{machine-icon,machine-kind}.ts` |
| `LICENSE` | `LICENSE` |

Files added by this repo: `tracker/vendor/domain/src/index.ts` (replaces the 84-export `@bb/domain` root), `tracker/register.ts`, `tracker/shared/cli-name.ts`, this file.

The plan listed 30 shared-ui files. Six more were required by their relative imports and copied from the same commit: `components/ui/{responsive-overlay.tsx,overlay-trigger.ts,overlay-anchor.ts,menu-item-hover.tsx,motion.ts}` and `components/ui/hooks/use-media-query.ts`.

Not copied: upstream `vitest.config.ts` (replaced by the root `vitest.config.ts`), `README.md`, `PLUGIN_OVERVIEW.md`, `attachments/README.md`, `skills/`.

## Local patches

- **P1.** In non-test files outside `vendor/`, import specifiers `"@/…"` became `"@tracker-ui/…"` (root `tsconfig.json` paths map them to `tracker/vendor/shared-ui/src`). Test files are unchanged.
- **P2.** `shared/cli-name.ts` (new) holds the CLI command prefix (`bb tasks` by default, `bb orchestrator task` after `registerTracker`). The literal `bb tasks` in `cli/index.ts`, `delegate/index.ts` and `steer/index.ts` became `tasksCliCommand()`. In `cli/index.ts` the module-level `PROJECT_OPTION` and `REQUIRED_PROJECT_OPTION` descriptions became getters so they read the prefix at registration time. `mentions/index.ts` is not patched because it is not registered at runtime.
- **P3.** `cli/index.ts` exports `tasksCliSpec(bb, store, status): PluginCliSpec`; `registerTasksCli` is now `bb.cli.register(defineCli(tasksCliSpec(...)))`. Behavior is unchanged.
- **P4.** `views/detail/threads.tsx`: "re-attach it with bb tasks attach" became "re-attach it with bb orchestrator task attach".

## Not wired at runtime

`registerMentions` (mentions/index.ts), the thread tab `task` and the message directive `task` (views/embed) are copied with their tests but not registered by the orchestrator plugin, to avoid duplicating the builtin Tasks plugin. The upstream `ping` RPC and agent skill are not used.

## Verification

With `U_ROOT` a checkout of the upstream commit above (`U=$U_ROOT/plugins/tasks`, `S=$U_ROOT/packages`), run from the repo root:

```sh
(cd "$U" && find . -name '*.test.ts' -o -name '*.test.tsx') | while read -r f; do cmp -s "$U/$f" "tracker/$f" || echo "DIFF $f"; done
(cd tracker/vendor/shared-ui/src && find . -type f) | while read -r f; do cmp -s "$S/shared-ui/src/$f" "tracker/vendor/shared-ui/src/$f" || echo "DIFF $f"; done
cmp "$S/plugin-registry/flavors/components/ui/icon.tsx" tracker/vendor/plugin-registry/flavors/components/ui/icon.tsx
cmp "$S/domain/src/machine-icon.ts" tracker/vendor/domain/src/machine-icon.ts
cmp "$S/domain/src/machine-kind.ts" tracker/vendor/domain/src/machine-kind.ts
cmp "$U_ROOT/LICENSE" tracker/LICENSE
diff <(sed 's#"@tracker-ui/#"@/#g' tracker/X) "$U/X"
```

The last command, for each non-test file `X` copied from upstream, may differ only in `cli/index.ts` (P2, P3), `delegate/index.ts`, `steer/index.ts` (P2) and `views/detail/threads.tsx` (P4).
