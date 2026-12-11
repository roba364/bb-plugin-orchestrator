Ты — planner тикета ORCH-8 «UI: Profiles tab» эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-8` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены.

## Прочитай
1. Тикет: `bb tasks show ORCH-8` — What to build, Acceptance (включая пункт про when.status, лимит доработок и ошибку текущих файлов при идущем старом run).
2. Спека: `bb tasks show ORCH-1` — UI, Profiles, Testing Decisions; комментарии ORCH-1.
3. Итоги ORCH-3..ORCH-7: `docs/orch/ORCH-*/plan.md`, закрывающие комментарии; код `engine/profiles/` (schema, load, снимок версии), `profiles/Profiles.md`, `roles/*.md` (long_lived, writes, статусы, when), UI плагина (существующие панели: `/plugins/orchestrator/inbox`, Tracker `/plugins/orchestrator/tasks`, вендоренный shared-ui), RPC в `server.ts`, тесты `test/profile-versions.test.ts`, `test/shipped-profiles.test.ts`.
4. Навык `bb-plugin-authoring` (UI surfaces, panels, RPC) — `ls ~/.claude/skills ~/.codex/shared/skills` и найди SKILL.md; типы SDK `node_modules/@get-bb/plugin-sdk/bundled-types/`.
5. Черновой план (справочно): `~/.bb/thread-storage/thr_npuv9nzqhr/reports/2026-12-08-orchestrator-mvp-plan.md` — UI Profiles.
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`), без комментариев в нашем коде, модели ролей временно claude-code / claude-sonnet-5-5 / medium до ORCH-13 (ORCH-13 позже займётся профилями по A/B — не закладывай его функциональность).

## План должен закрыть
- Где вкладка «Профили» живёт в UI плагина (новая панель/вкладка рядом с существующими) и как она получает данные (RPC профилей: роли с frontmatter и телом, цепочки с переходами, when-условиями, max_rework, ошибки загрузки текущих файлов).
- Один источник описания для движка и UI (не дублировать парсинг).
- Mermaid: как строится схема, обратные рёбра доработок пунктиром; как рендерится (библиотека? зависимость — вопрос пользователю, если новая), тест на генератор текста схемы.
- Битые профили: RPC отдаёт ошибки, orch_start_run отказывает (уже есть?), идущий run на старом снимке — переиспользовать test/profile-versions.test.ts.
- Тесты из acceptance; скриншот — ручной шаг Manager'а.

## Результат
`docs/orch/ORCH-8/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы. Отклонение без согласования не закладывай как решённое — вынеси вопросом.
