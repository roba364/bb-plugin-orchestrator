Доработка 3/3 ORCH-22 — по живой калибровке (решение пользователя: правка стенда). Правила те же (TDD: красный тест, увидь падение, фикс; без комментариев; heavy; локальные коммиты; чистое дерево).

Живой факт: песочница `~/Desktop/dev/orch-sandbox-ort` после `ab prepare` стоит на `ab/base` (00452a5, tree ca76d3c), её `main` = старая база (a2b1a64, tree 939bf6b). `bb.sdk.environments.experimental_create({ projectId, name, hold, wait })` в `engine/ab/start.ts` (и аналог в `engine/ab/manager-run.ts`) создаёт worktree от ветки проекта по умолчанию (main) → проверка tree отказывает для всех ролей и Manager'а: `the checkout is not at the frozen base tree (expected ca76d3c…, found 939bf6b…)`.

1. major — чекаут роли и Manager'а стенда должен создаваться от `ab/base` (тот ref, который пишет `ab prepare`). Найди в SDK параметр базовой ветки/ref для `environments.experimental_create` (типы `@bb/plugin-sdk`); если его нет — верни `PLAN_INVALID` с объяснением и вариантами, не изобретай обход. Тест через testing host: create вызывается с базой `ab/base`.
2. minor — после отказа (`discard`) в песочнице остаются git worktree `orch-ab-*` (видели 4 после «the checkout was removed»). Выясни по SDK, почему `environments.delete` не убирает worktree с `hold: "user"` (или чем ещё), и исправь, если это в нашем коде; если это поведение host — опиши в отчёте, без обхода.

В конце полный `heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`. Отчёт одним сообщением: что сделано, коммиты, проверки, `Red:`.
