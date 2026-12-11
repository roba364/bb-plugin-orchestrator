ORCH-9, доработка 1/3 по ревью (3 minor). Работай в том же env и ветке, TDD (сначала падающий тест, где применимо), коммиты на текущей ветке.

1. Тест: `bb.realtime.publish` бросает исключение → `orch_report` успешен, событие записано в журнал (test/runs-realtime.test.ts).
2. `components/runs/RunCard.tsx` `ArtifactBlock`: у `fetchArtifact(step.id)` нет `catch`. Добавь состояние ошибки — текст ошибки рядом с кнопкой, без unhandled rejection.
3. `engine/rpc.ts` `orchListRuns`: убрать до 100 вызовов `tracker.getTaskByKey` на каждое событие. Предпочтительно — in-memory кэш заголовков по `taskKey` с TTL (например 60 c), с тестом, что повторный вызов в пределах TTL не ходит в tracker. Если снимок заголовка при создании run'а проще и не требует новой миграции сверх плана — опиши выбор в отчёте.

Опционально (не обязательно): показать в UI, что список ограничен 100 run'ами.

Не выходи за scope плана docs/orch/ORCH-9/plan.md. В конце: `~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`; в отчёте — новый head и результаты.
