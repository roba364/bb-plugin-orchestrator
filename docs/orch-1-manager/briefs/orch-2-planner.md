Ты — planner тикета ORCH-2 «Tracker fork from BB Tasks» эпика ORCH-1 (Orchestrator plugin MVP). Код плагина НЕ пишешь — только spike и план.

Репо: этот worktree (`bb-plugin-orchestrator`, форк Command Center без Chief, ветка-основа `ticket/orch-2` от `epic/orch-1`). Git только локально: push, PR, GitHub-репо запрещены. Клонировать публичный `get-bb/bb` для чтения можно (во временный каталог вне репо, например `$TMPDIR/orch-2-bb`).

## Прочитай
1. Тикет: `bb tasks show ORCH-2`.
2. Спека: `bb tasks show ORCH-1` (Implementation Decisions про трекер, Testing Decisions: «The tracker fork keeps its upstream tests as they are»).
3. Черновой план (справочно, приоритет у тикета): `~/.bb/thread-storage/thr_npuv9nzqhr/reports/2026-12-08-orchestrator-mvp-plan.md`, «Global Constraints» и «Task 7».
4. Итог ORCH-12 (что уже в репо): `docs/orch/ORCH-12/plan.md`, `bb tasks show ORCH-12` (комментарии с решениями пользователя: npm, `heavy npm test`/`heavy npm run typecheck`, тесты через `@get-bb/plugin-sdk/testing`).

## Шаг 0 — spike (≤1 ч)
Источник: `plugins/tasks` из `get-bb/bb` (MIT). Установленный builtin `tasks@0.1.2` для сверки версии. Выясни, сколько файлов тянет `@bb/shared-ui` и прочие workspace-зависимости монорепо (`@bb/*`). Если shared-ui тянет больше ~15 файлов — СТОП: план не пиши, финальный ответ `SPIKE_DECISION_NEEDED` с цифрами и двумя вариантами (vendored shared-ui vs упрощённый UI трекера на компонентах форка CC), с рекомендацией. Если меньше — выбери путь сам и обоснуй.

## Вопросы, которые план должен закрыть
- CLI-неймспейс без конфликта с `bb tasks` (например `bb orchestrator task …`), ключи/префикс проекта (по умолчанию ORCH? учти, что рабочий BB Tasks уже имеет проект ORCH — конфликт ли это).
- Storage: трекер в той же БД плагина, что и доска (спека: «Everything sits in one database»).
- Как доска плагина показывает задачи своего трекера (сейчас она читает builtin BB Tasks) — минимально, чтобы выполнить acceptance «задача, созданная через CLI плагина, видна на доске плагина», не ломая текущую доску.
- Какие апстрим-тесты переносятся «как есть» и как они запускаются в vitest этого репо.
- Тест «подзадачи эпика в порядке сортировки».
- LICENSE/копирайт апстрима.
- Конфликты с рабочими `tasks`/`command-center` (tools, skills, RPC, CLI, slash) — ничего не дублировать так, чтобы агентам выдавались два одинаковых tool/skill.

## Результат
`docs/orch/ORCH-2/plan.md` с YAML frontmatter: `scope` (globs, включая удаляемые/переносимые), `seams` (тесты первыми; seam 1 — SDK testing host), `acceptance` (из тикета + как доказать), `out_of_scope`. Тело — пошаговый план для worker'а (TDD), с итогом spike в отдельном разделе. Проверь план на самопротиворечия (например, grep-проверки, которые ловят файлы, требуемые самим планом). Без комментариев в коде. Закоммить только plan.md (англ. сообщение, без AI-атрибуции).

Финальный ответ: итог spike (цифры), путь к плану и хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы.
