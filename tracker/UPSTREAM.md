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
