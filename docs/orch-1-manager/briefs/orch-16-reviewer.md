Ты — reviewer тикета ORCH-16 «Keep one active run per tracker task when its key changes» эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние (разрешены чтение, git log/diff/show, тесты через heavy). Не запускай искусственную нагрузку на машину.

## Вход
- Diff: `git diff epic/orch-1...HEAD` (план 2023ff4; реализация 11bfbcc..41eabe7, 23 файла).
- План-контракт: `docs/orch/ORCH-16/plan.md`.
- Тикет и решения пользователя: `bb tasks get ORCH-16` (Q1 пометить дубль task_identity_conflict без остановки; Q2 merge при удалённой задаче → done + task_missing; Q3 ИЗМЕНЁН против плана — отказ уже в CLI `bb orchestrator start`; приняты orch_managers.task_id и тесты переименования префикса; пункт A enforceManagerCheckout → getActingManager; пункт B флак runs-panel).
- Отклонения worker'а: таймаут хука beforeAll 180 с (FEED_BUILD_TIMEOUT_MS); buildFeed → shared()/buildLimitedFeed(); runs-title-cache считает getTask; findIndex в store.test.ts; renameProjectPrefix через RPC; legacy-тест в store.test.ts; failed не проверен (недостижим); проигрыш гонки в БД покрыт только store-тестом.

## Проверь
1. Уникальность active run по task_id: частичный индекс + reserve; все пути старта (orch_start_run, orch_next_task в эпике, CLI start) — по старому и новому ключу, параллельно; нет второго worktree/Manager-треда/пишущей роли. Cleanup при ActiveRunExistsError.
2. Миграция и backfill: идемпотентность, порядок индекс→backfill, Q1 для дублей, legacy run без task_id блокирует старт по ключу, новый run после done/blocked.
3. Все обращения run'а к задаче по id (comments, статусы, in_review, PR, brief'ы ролей, rpc/run-view), уже выданные роли не перенаправляются в другой checkout; исчезнувшая задача → объяснимый результат; Q2.
4. Пункт A без побочных эффектов; совместимость с ORCH-14 (replaced_by, recovery) и ORCH-18 (pr-ready по run).
5. Пункт B: исправление устраняет причину (дорогой buildFeed на тест), ассерты не ослаблены, изоляция тестов сохранена (shared fixture read-only — не мутируют ли её тесты), таймаут хука 180 с оправдан.
6. Тесты проверяют поведение на seam; нет комментариев в нашем коде; нет выхода за scope.
Прогони `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`, `npm run check:bundle`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, конкретный сценарий отказа, предлагаемое исправление. Не придумывай находки ради количества.
