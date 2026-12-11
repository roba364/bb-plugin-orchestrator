Ты — planner двух связанных тикетов эпика ORCH-1 (Orchestrator plugin MVP): ORCH-14 «Recover Manager handoffs after an accepted role report» и ORCH-15 «Reconcile role startup across thread spawn and step registration». Оба про одно место движка (сверка состояния / восстановление), поэтому делаются одной веткой и одним планом. Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-14-15` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены.

## Прочитай
1. Тикеты: `bb tasks get ORCH-14`, `bb tasks get ORCH-15` — What to build и ВСЕ пункты Acceptance. Скачай вложения-наблюдения аудита (`bb tasks attachment --help`): audit-observations.test.ts, autonomy-observations.test.ts (ORCH-14), audit-identity.test.ts (ORCH-15) — это воспроизведения дыр на SDK testing host; используй их как основу RED-тестов.
2. Спека: `bb tasks get ORCH-1` и его комментарии (решения по Needs you / blockRun, rework-лимиты, единственный Manager, reconcile).
3. Код: `engine/tools.ts` (finishStep, notifyManager, spawn ролей), `engine/notify.ts`, `engine/events.ts` (thread.failed/idle, watcher), `engine/reconcile.ts` (сейчас только при старте сервиса), `engine/store/*`, `engine/run-view.ts`, `engine/rpc.ts`, UI карточки run'а `components/runs/*` и Inbox/Needs you; планы `docs/orch/ORCH-4..9/plan.md`; тесты `test/**` и `test/support/**`.
4. Навык `bb-plugin-authoring` и типы SDK `node_modules/@get-bb/plugin-sdk/bundled-types/` — что SDK гарантирует про порядок событий относительно возврата `threads.spawn`, доставку `threads.send`, сервисы и таймеры (периодическая сверка).
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`), без комментариев в нашем коде, модели ролей claude-code / claude-sonnet-5-5 / medium до ORCH-13.

## План должен закрыть
- Модель «доставки Manager'у»: outbox/журнал неотправленных handoff'ов (или иной механизм), идемпотентность повторной доставки (Manager не запускает шаг дважды, нет повторного комментария задачи), лимит повторов, видимая причина + одно действие владельца при невозможности доставить (RPC, сообщение, карточка run'а).
- Потерю самого Manager'а (failed без запущенной роли, пауза между переходом и spawn): когда восстанавливать автоматически (тот же run с последнего сохранённого шага, единственный действующий Manager), когда отдавать владельцу. Явная остановка, ожидание grill-ответа, работающая роль, ожидание merge — без автовосстановления.
- Окно spawn↔регистрация шага: события failed/idle до возврата `threads.spawn` (буфер/предрегистрация шага до spawn), reload между созданием треда и записью ID (восстановить единственную попытку или остановить для разбора), повтор команды не создаёт второго исполнителя. Резидентный watcher сохраняет семантику idle.
- Когда запускается сверка (старт + периодически/по событиям?) и как она не дублирует обычную обработку событий.
- Тесты из acceptance на SDK testing host, включая совмещение обычного события и восстановления.
- Миграции БД, если нужны, совместимые со старыми run'ами.

## Результат
`docs/orch/ORCH-14-15/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (пункты обоих тикетов с префиксом ORCH-14/ORCH-15 + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикетов/спеки и открытые вопросы (с вариантами и рекомендацией). Отклонение без согласования не закладывай как решённое — вынеси вопросом.
