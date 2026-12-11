ORCH-18, доработка 1/3 по ревью (2 minor, ревью OK). Тот же env и ветка, TDD (сначала падающий тест), без комментариев в коде, только файлы scope.
1. `engine/pr-ready.ts:77-87` `retract`: строка `orch_pr_ready` удаляется до `withdrawNeedsYou`; при сбое withdraw карточка «PR is ready» остаётся открытой без ретрая. Удаляй строку только после успешного withdraw (либо оставляй её в состоянии для повторной попытки на следующем проходе). Тест: withdraw падает один раз → карточка снимается на следующем проходе, событие `pr_ready_withdraw_failed` записано.
2. Добавь строку `HAS_HOOKS` в таблицу AC1 (ready при прочих готовых условиях).
В конце: `heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`; в отчёте — новый head, результаты, Red.
