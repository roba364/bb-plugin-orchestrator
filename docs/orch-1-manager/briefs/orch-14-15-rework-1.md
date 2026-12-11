ORCH-14+15, доработка 1/3 по ревью (2 major, 3 minor). Тот же env и ветка, TDD (сначала падающий тест, увидь красный), коммиты на текущей ветке, без комментариев в коде.

Scope расширен решением пользователя: добавлен `engine/epic.ts` (только для пункта 2). Других файлов вне scope плана не трогай; нужен ещё файл — остановись с PLAN_INVALID.

major
1. `engine/spawns.ts:30` `findCreated`: листать детей Manager'а страницами (`offset += 100`, пока страница полная). Ошибка чтения на любой странице → `unreadable`, не `lost`. Тест: >100 детей, потерянный тред на второй странице → усыновлён, второго исполнителя нет.
2. Единственный действующий Manager для всех tools: в `replaceManager` (`engine/store/runs.ts:402`) помечать старую строку `orch_managers` (например `replaced_by`, append-only миграция). `orch_start_run`, `orch_next_task`, `orch_record_decisions` (`engine/tools.ts`, `engine/epic.ts`) отклоняют заменённого Manager'а с `this thread is not the Manager`. Расширь тест `there is one acting Manager` на все 4 tools (включая orch_transition), epic- и не-epic-сценарий.

minor
3. `engine/spawns.ts:93` `resolveSpawns`: sweep не решает намерения моложе 2 мин (константа движка); повторный `orch_spawn_role` — без задержки, как сейчас. Тест на оба случая.
4. `engine/attention.ts`: не поднимать `delivery_stalled`, пока активен `manager_lost`; успешная доставка не стирает чужой kind; убрать мёртвый `spawn_conflict` из `AttentionKind`. Тест: одна карточка Needs you.
5. `engine/manager-recovery.ts:68`: пропускать классификацию Manager'а (без SDK-вызовов), пока поднят attention того же kind, до `orchResumeRun` или изменения состояния run'а. Тест считает SDK-вызовы.

В конце: `~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`. В отчёте — новый head, результаты, Red по каждому пункту.
