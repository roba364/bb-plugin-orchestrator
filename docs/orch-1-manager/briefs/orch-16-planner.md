Ты — planner тикета ORCH-16 «Keep one active run per tracker task when its key changes» эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-16` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены.

## Прочитай
1. Тикет: `bb tasks get ORCH-16` — What to build, ВСЕ пункты Acceptance и комментарии ORCH-MANAGER (два дополнительных пункта по решению пользователя, см. ниже). Вложение `audit-identity.test.ts` (`bb tasks attachment --help`) — основа RED, бери относящееся к ORCH-16.
2. Спека: `bb tasks get ORCH-1` и комментарии.
3. Код: `tracker/db/store.ts` (moveTaskToProjectTransaction, task_key_aliases, устойчивый ID задачи), `engine/store/runs.ts` (activeRunForTask, orch_runs.task_key, миграции), `engine/tools.ts`, `engine/start.ts`, `engine/epic.ts`, `engine/checkout.ts`, места, где run обращается к задаче по ключу (комментарии, статус in_review, PR, brief'ы ролей); планы `docs/orch/ORCH-4/plan.md`, `docs/orch/ORCH-14-15/plan.md`; тесты `test/**`.
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`), без комментариев в нашем коде.

## Дополнительно в scope (решения пользователя)
A. `engine/checkout.ts` `enforceManagerCheckout`: брать `store.getActingManager` вместо `getManager`; для заменённого Manager'а (`orch_managers.replaced_by`) возвращать null, чтобы tool отказал сам (сейчас при грязном checkout заменённый Manager создаёт лишнюю карточку Needs you). С тестом.
B. Флак `test/runs-panel.test.tsx` (ORCH-9): под высокой нагрузкой машины (load 40–70) разные тесты файла падают по таймауту 20 с, отдельно проходят 15/15. Найди причину (реальные таймеры/ожидания, тяжёлый рендер, отсутствие fake timers) и заложи исправление тестов без ослабления проверок (не просто поднять таймаут, если есть лучший путь).

## План должен закрыть
- Идентичность run'а: устойчивый ID задачи трекера (колонка в orch_runs, миграция и backfill старых записей), уникальность active run по нему (в т.ч. параллельные запросы — ограничение в БД/транзакция), поиск по старому и новому ключу через alias.
- Активный run работает с задачей по устойчивому ID: комментарии/статусы после переноса, уже выданные роли не перенаправляются в другой checkout; исчезнувшая задача → объяснимый результат.
- Новый run после завершения первого.
- Пункты A и B.
- Тесты из acceptance на testing host.

## Результат
`docs/orch/ORCH-16/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + A + B, как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы (с вариантами и рекомендацией). Отклонение без согласования не закладывай как решённое — вынеси вопросом.
