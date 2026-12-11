Ты — planner тикета ORCH-20 «Cut CI spend: local gate before push, write the PR body once, fix-push budget» эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-20` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены — PR-состояния моделируются fake `gh` на PATH, как в тестах ORCH-6/18.

## Прочитай
1. Тикет: `bb tasks get ORCH-20` — What to build, ВСЕ пункты Acceptance, вне scope (draft не внедряем; ci.yml target — вне эпика; метрики push/CI — ORCH-10).
2. Спека: `bb tasks get ORCH-1` и комментарии; закрывающие комментарии ORCH-6 (shipper/watcher, петля watcher>worker max_rework 3) и ORCH-18 (готовность PR, orch_pr_ready).
3. Код и роли: `roles/shipper.md`, `roles/watcher.md`, `roles/worker.md`, `profiles/Profiles.md` (цепочка implement/bugfix, max_rework), `engine/` (tools: orch_report/transition, watch.ts, pr.ts, pr-ready.ts, scope), `test/support/**` (fake gh, engine-harness), планы `docs/orch/ORCH-6/plan.md`, `docs/orch/ORCH-18/plan.md`.
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`), без комментариев в нашем коде.

## План должен закрыть
- Локальный гейт: где задаётся команда проверки репозитория (правила репо / AGENTS.md / ключ профиля / аргумент), кто его запускает (shipper перед push) и как движок это проверяет, а не только доверяет роли (например, отчёт shipper'а обязан содержать результат гейта с exit 0 и head sha, иначе отказ; или иной детерминированный механизм). Красный гейт → push не выполняется, run возвращается worker'у или blocked — по правилам цепочки. Как это сочетается с `heavy` и долгими прогонами.
- Тело PR один раз: при обновлении существующего PR shipper не вызывает `gh pr edit` с title/body; как это обеспечить и проверить (fake gh журнал вызовов).
- Бюджет fix-push на PR: N, где считается (push'и shipper'а после открытия PR / fix-раунды watcher>worker), отличие от существующего max_rework 3, видимость в карточке run'а, переход в blocked/stuck с Needs you. Предложи N и место (константа или ключ профиля) — вынеси вопросом.
- Регрессия «один раунд находок watcher'а = ровно один push».
- Тесты из acceptance на testing host.

## Результат
`docs/orch/ORCH-20/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы (с вариантами и рекомендацией). Отклонение без согласования не закладывай как решённое — вынеси вопросом.
