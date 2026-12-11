Ты — planner тикета ORCH-3 «Tracer bullet: research run end-to-end» эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`: форк Command Center без Chief + вендоренный трекер BB Tasks в `tracker/`, CLI `bb orchestrator task …`; основа `ticket/orch-3` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены.

## Прочитай
1. Тикет: `bb tasks show ORCH-3` (+ комментарий с решениями пользователя).
2. Спека: `bb tasks show ORCH-1` — Implementation Decisions (Profiles module, Run store, Transition rule, Spawning) и Testing Decisions (seam 1 — SDK testing host, seam 2 — загрузчик профилей). Комментарии ORCH-1: матрица моделей спеки НЕ согласована; модели выбирает ORCH-13.
3. Черновой план (справочно, приоритет у тикета и решений): `~/.bb/thread-storage/thr_npuv9nzqhr/reports/2026-12-08-orchestrator-mvp-plan.md` — «Global Constraints», Task 2, 3, 5, 9 (в части ORCH-3).
4. Что уже в репо: `docs/orch/ORCH-12/plan.md`, `docs/orch/ORCH-2/plan.md`, `tracker/UPSTREAM.md`, `tracker/register.ts`, `server.ts`, тесты в `test/`. Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`), SDK 0.6.240 (хост bb 0.51.0 = SDK 0.6.216), без комментариев в нашем коде.

## Решения пользователя для ORCH-3
- Модели во frontmatter ролей временно: `manager` = claude-code / claude-opus-5-5 / medium; `scout` (и все будущие саб-роли) = claude-code / claude-sonnet-5-5 / medium. Пометка «заменяется в ORCH-13» — в документации роли, не комментарием в коде.
- Задачи run'ов живут в трекере плагина (проект `Orchestrator`, префикс `OR`), не в builtin BB Tasks. Комментарий со сводкой report и перевод в in_review — через трекер плагина.

## Вопросы, которые план должен закрыть
- Формат `roles/<role>.md` и `profiles/Profiles.md` (YAML frontmatter), только то, что нужно research-цепочке сейчас, но с полями `max_rework`, states, transitions, terminals.
- Версия профиля = git SHA репо плагина: как её брать в рантайме установленного path-плагина и в тестах.
- `/orchestrator <ключ>`: как регистрируется (slash-команда/skill плагина) и как стартует Manager-тред; tools `orch_start_run`, `orch_spawn_role`, `orch_report`, завершение run — кому они выдаются (только Manager и треды run'а — `bb.agents.configure`?), чтобы не выдавать их всем тредам и не конфликтовать с рабочими плагинами.
- Managed worktree на задачу (ветка `orch/<key>`) — через какое API SDK.
- Схема вердикта scout и её валидация; что считается артефактом (`research.md`) и где он лежит.
- Хранилище: таблицы runs/steps/events в БД плагина рядом с доской и трекером, без пересечений миграций.
- Какие проверки нельзя сделать в testing host и остаются ручному прогону Manager'а.

## Результат
`docs/orch/ORCH-3/plan.md` с YAML frontmatter: `scope` (globs), `seams` (тесты первыми: seam 1 testing host, seam 2 загрузчик), `acceptance` (из тикета + как доказать каждый), `out_of_scope` (что относится к ORCH-4+). Тело — пошаговый TDD-план для worker'а с конкретными файлами, символами и командами. Проверь план на самопротиворечия (scope против требуемых файлов, проверки против тестов). Закоммить только plan.md (англ. сообщение, без AI-атрибуции).

Финальный ответ: путь к плану, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы. Отклонение без согласования не закладывай как решённое — вынеси вопросом.
