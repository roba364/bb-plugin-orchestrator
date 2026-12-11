Ты — reviewer тикета ORCH-3 «Tracer bullet: research run end-to-end» эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние (разрешены чтение, git log/diff/show, тесты через heavy).

## Вход
- Diff: `git diff epic/orch-1...HEAD` (7e8ef9c — план; f5244e3..f7b765a — реализация).
- План-контракт: `docs/orch/ORCH-3/plan.md`.
- Тикет и решения пользователя: `bb tasks show ORCH-3` (временные модели ролей; задачи run'ов в трекере плагина OR; ветка worktree от провайдера; истории 39–40 и полный guard переходов — в ORCH-4, не находка).
- Известное отклонение worker'а: правка ассерта в `test/tracker.test.ts` («нет agent tools» → «только orch_*»).

## Проверь
1. Корректность движка: загрузчик профилей (ошибки, версия = git HEAD), хранилище runs/steps/events (миграции не пересекаются с доской и трекером), `orch_start_run`/`orch_spawn_role`/`orch_report`/`orch_finish`: валидация вердикта по схеме роли, комментарий в задачу трекера, сообщение Manager'у, перевод задачи в in_review, отказ дублю/чужому треду, run хранит версию профиля.
2. Безопасность выдачи tools: `bb.agents.configure` по `pluginMetadata.role`; права проверяются в каждом tool по хранилищу, а не только по видимости; чужие треды не получают tools; skill `orchestrator` не конфликтует с рабочими плагинами.
3. Acceptance тикета (кроме ручного прогона — его делает Manager) и что тесты проверяют поведение на seam (testing host, загрузчик), а не внутренности.
4. Нет комментариев в нашем коде; нет выхода за scope; нет `bb tasks`/`chief_`/Graph Studio.
Можно прогнать `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, предлагаемое исправление. Не придумывай находки ради количества.
