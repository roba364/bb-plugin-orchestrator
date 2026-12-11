Task      ORCH-8 — UI: Profiles tab
ID        01M9B8NGRGHQJYB0BWT5SQZWYF
Project   ORCH — Orchestrator
Status    done
Priority  none
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-08T16:44:24.208Z
Updated   2026-12-10T08:50:09.287Z

Description
## Parent

ORCH-1

## What to build

Вкладка «Профили» в UI плагина:
- список ролей с настройками из frontmatter (provider, model, reasoning, skills) и документацией из тела;
- переходы каждой цепочки и её Mermaid-схема, где обратные рёбра доработок пунктирные;
- ошибки загрузки профилей, если они есть.

Пока профили битые, новые run'ы не стартуют. Уже идущие run'ы продолжают на той версии, с которой стартовали.

## Acceptance criteria

- [ ] Тест: Mermaid-схема цепочки рисует рёбра доработок пунктиром.
- [ ] Тест через testing host: при битом `Profiles.md` RPC профилей отдаёт ошибки, а `orch_start_run` отказывает.
- [ ] Тест: идущий run продолжает на прежней версии профиля.
- [ ] Скриншот вкладки приложен к тикету.
- [ ] Вкладка показывает фактические условия перехода (when.status) и лимит доработок из того же описания, которым пользуется движок. Например, у shipper → watcher видно условие ok. Проверка снимка уже есть в test/profile-versions.test.ts; переиспользовать её и проверить, что UI показывает ошибку текущих файлов при продолжающемся старом run.

## Blocked by

- ORCH-3


Sub-tasks
(none)

Attachments
ID                          NAME                       SIZE
01M9FJAP2H7712XB583VE9R9ZZ  orch-8-profiles-roles.jpg  127.1 KB
01M9FJAP7KE2BTMMKE7E9RPRF8  orch-8-profiles-chain.jpg  109.4 KB

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-08T16:44:24.394Z  system  agent (thr_npuv9nzqhr)  -            Status changed to Todo by agent (thr_npuv9nzqhr)
2026-12-10T08:35:19.992Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-10T08:35:20.145Z  agent   ORCH-MANAGER            Claude Code  Manager взял, ветка ticket/orch-8 (от epic/orch-1 ecb9811). Роли — claude-code/claude-sonnet-5-5/medium до ORCH-13. Скриншот вкладки делает Manager через browser-automation после merge.
2026-12-10T08:38:56.274Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя по плану ffa6409: зависимость mermaid с динамическим import (шаг 5 разблокирован; если bb plugin build не принимает — PLAN_INVALID, не обходить); допущения приняты: отдельная nav-панель Profiles, рёбра в blocked на схеме, тела ролей предформатированным текстом, при ошибке загрузки — только ошибки, test/**/*.test.tsx в vitest.config.ts.
2026-12-10T08:47:29.993Z  agent   ORCH-MANAGER            Claude Code  Регрессия после merge ff63594: в живом BB app.bundle orchestrator = null, все панели плагина недоступны (гипотеза — code-split чанки mermaid). Тикет остаётся in_progress, worker диагностирует.
2026-12-10T08:50:09.128Z  agent   ORCH-MANAGER            Claude Code  ORCH-8 done. - Branch `ticket/orch-8` → merges `ff63594` (feature, 7b636c5) and `4a2f676` (fix, 210bbce) into `epic/orch-1`. - Checks (Manager, main checkout): `heavy npm test` 55 files / 633 tests passed; `heavy npm run typecheck` 0; `bb plugin build .` 0; all 112 chunk names match the host regex; reload → `app.bundle` served (jsUrl, 1.39 MB app.js + mermaid chunks); command-center and tasks untouched. - Decisions (user): mermaid dependency with dynamic import; separate nav panel Profiles; blocked edges drawn; role bodies as preformatted text; on load errors show errors only. - Review: OK with one minor (`as View` cast) → fixed 7b636c5. - Live regression found by Manager after the first merge: the host 0.51 silently dropped the frontend bundle (`bundle: null`, every orchestrator panel unavailable) because one chunk name `chunks/mermaid.core-HTYMODKH.js` failed the host check `^chunks/[A-Za-z0-9_-]+\.js$`. Fix 210bbce: dynamic import of a local `mermaidLoader` module. Verified live: bundle served, panels back. - Acceptance: dashed back-edges test (test/profile-diagram.test.ts); broken Profiles.md → RPC errors + orch_start_run refusal; running run keeps its snapshot + UI shows current-file errors (test/profile-versions.test.ts); when.status and max rework from the engine description — live: "shipper → watcher when ok", "max rework 3", 4 Mermaid SVGs with dashed rework edges; screenshots attached (orch-8-profiles-roles.jpg, orch-8-profiles-chain.jpg). - Not checked live: the tab with broken Profiles.md (tests only). - Follow-up risk: no automated check for chunk names; a future dependency with a dot in a chunk name would silently break the UI again.
2026-12-10T08:50:09.287Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
