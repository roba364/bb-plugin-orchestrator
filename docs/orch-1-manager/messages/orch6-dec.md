Решения пользователя по плану ce17c7f:
- Q1: ОДИН долгоживущий watcher-тред на весь PR, как в спеке. Перепиши план под это: исключения idle в events.ts/reconcile.ts/settle.ts, новый ключ frontmatter роли, правка загрузчика; как сервис передаёт пачки в живой тред (threads.send), как тред завершается (merge/blocked), как это сочетается с лимитом watcher>worker и fix через Manager/worker.
- Q2: PR закрыт без merge → blocked + карточка Needs you.
- Q3: только неразрешённые review threads + упавшие чеки.
- Расширения: принято ТОЛЬКО условие when на рёбрах (shipper→watcher при ok, watcher→worker при fix) и статус blocked у shipper.
- НЕ приняты: проверка PR через gh на report shipper'а (URL берётся из verdict как есть) и правка roles/manager.md. Если без правки manager.md поведение некорректно (Manager спавнит watcher или зовёт orch_finish(done) до merge) — обеспечь это guard'ом движка в scope (отказ инструмента с понятным текстом), а не текстом роли; если и это невозможно — вынеси вопросом в финальном ответе, не закладывай.
Обнови docs/orch/ORCH-6/plan.md (frontmatter scope/seams/acceptance/out_of_scope, раздел решений, шаги TDD), проверь на самопротиворечия, закоммить только plan.md. Финальный ответ: хэш, что изменилось, оставшиеся вопросы.
