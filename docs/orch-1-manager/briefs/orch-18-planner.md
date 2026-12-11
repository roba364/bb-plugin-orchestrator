Ты — planner тикета ORCH-18 эпика ORCH-1 (Orchestrator plugin MVP): watcher должен сообщать владельцу, что конкретный PR готов к его merge. Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-18` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены — живой GitHub в этом тикете не используется; PR-состояния моделируются fake `gh` на PATH, как в тестах ORCH-6.

## Прочитай
1. Тикет: `bb tasks get ORCH-18` — What to build и ВСЕ пункты Acceptance. Вложение `autonomy-observations.test.ts` (`bb tasks attachment --help`): в RED только относящееся к ORCH-18.
2. Спека: `bb tasks get ORCH-1` и комментарии; закрывающие комментарии ORCH-6 (watcher, сервис `orch-pr-watch`, Needs you, blocked, отложенный живой PR → ORCH-11) и ORCH-14+15 (attention/Needs you, handoff, sweep).
3. Код: watcher и PR-сервис (`engine/` — найди pr-watch, events, notify, attention, block, epic.ts — как эпик ждёт merge), существующие поверхности уведомлений (карточки Needs you / inbox, push-уведомления — что уже используется плагином), `test/support/**` (fake gh), планы `docs/orch/ORCH-6/plan.md`, `docs/orch/ORCH-14-15/plan.md`.
4. Что `gh` отдаёт для готовности: `gh pr view --json isDraft,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup,...` — определи наблюдаемые условия (draft, правила репо/required checks, ревью, конфликты), неопределённое (UNKNOWN, пустые данные) ≠ готовность.
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`), без комментариев в нашем коде.

## План должен закрыть
- Модель готовности к merge: какие поля gh и какие значения = ready / not ready / unknown; почему один зелёный check или отсутствие данных не доказательство.
- Однократное уведомление (задача, PR, ожидаемое действие) через существующую поверхность; дедуп при повторном опросе и reload (что хранится в БД); снятие устаревшего состояния при новом commit / blocking feedback; повторный переход к готовности снова виден.
- Уведомление не завершает run и не запускает следующую подзадачу; merge пользователем продолжает эпик как раньше. Автомерж вне scope.
- Тесты из acceptance на testing host с fake gh.

## Результат
`docs/orch/ORCH-18/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы (с вариантами и рекомендацией). Отклонение без согласования не закладывай как решённое — вынеси вопросом.
