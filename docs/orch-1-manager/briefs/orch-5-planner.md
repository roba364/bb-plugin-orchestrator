Ты — planner тикета ORCH-5 «Scope guard on plan.md» эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-5` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены.

## Прочитай
1. Тикет: `bb tasks show ORCH-5` — What to build, Acceptance, комментарии.
2. Спека: `bb tasks show ORCH-1` — разделы про plan.md, scope guard, worker/planner, Testing Decisions; комментарии ORCH-1.
3. Итог ORCH-4: `docs/orch/ORCH-4/plan.md`, `bb tasks show ORCH-4` (комментарий о закрытии: ручной прогон и follow-ups), код `engine/` (tools.ts, transitions, settle, brief), `roles/*.md`, `profiles/Profiles.md`, тесты `test/`.
4. Черновой план (справочно): `~/.bb/thread-storage/thr_npuv9nzqhr/reports/2026-12-08-orchestrator-mvp-plan.md` — часть про scope guard.
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`), без комментариев в нашем коде, задачи run'ов — в трекере плагина (OR), модели ролей временно claude-code / claude-sonnet-5-5 / medium до ORCH-13.

## Факты из живого прогона ORCH-4 (учти)
- Planner run'а пишет `docs/orch/<KEY>/plan.md`, роли пишут отчёты в `docs/orch/<KEY>/*.md`, и всё это остаётся НЕОТСЛЕЖИВАЕМЫМ в worktree run'а. Guard по тикету учитывает незакоммиченные изменения — реши, как служебные файлы run'а не превращаются в нарушение и где guard берёт plan.md. Если это меняет поведение ролей или тикет — вынеси вопросом.
- Worker → planner уже разрешён только при вердикте `plan_invalid` (ORCH-4). Проверь, что acceptance «plan_invalid ведёт run в planner» уже покрыт или что надо добавить.

## План должен закрыть
- Где и когда срабатывает guard (на orch_report worker'а со статусом ok), что считается базой diff (ветка run'а от какого коммита), как учитываются незакоммиченные/неотслеживаемые файлы, переименования (оба пути), удаления.
- Формат scope (globs) и парсинг frontmatter plan.md; fail closed без scope или при битом frontmatter.
- Как нарушение превращается в доработку (вердикт/переход/счётчик, текст с перечнем файлов) в рамках механики ORCH-4.
- Тесты на настоящем временном git-репо (seam), все пункты acceptance тикета.
- Что проверяется только ручным прогоном Manager'ом.

## Результат
`docs/orch/ORCH-5/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы. Отклонение без согласования не закладывай как решённое — вынеси вопросом.
