Ты — reviewer тикета ORCH-6 «Ship and watch PR to merge» эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние, не вызывай настоящий `gh` и сеть (разрешены чтение, git log/diff/show, тесты через heavy).

## Вход
- Diff: `git diff epic/orch-1...HEAD` (план — коммиты до 5e1aede; реализация — 1499eb9..4ef2aa9).
- План-контракт: `docs/orch/ORCH-6/plan.md` (5e1aede).
- Тикет и решения пользователя: `bb tasks show ORCH-6` (один долгоживущий watcher-тред; закрытый PR → blocked + Needs you; только неразрешённые review threads + упавшие чеки; when на рёбрах shipper→watcher (ok), watcher→worker (fix); guard'ы движка: orch_finish(done) до merge отказывает, шаг watcher'а закрывается при merge/blocked; stuck → blocked; регулярка pr_url; НЕ приняты gh-проверка PR на report shipper'а и правка roles/manager.md).
- Отклонения worker'а: порядок шагов 7/8 для watcher.md; тест orch_finish(done) при mergedAt в pr-watch.test.ts; обновлён shipped-profiles тест условий рёбер; проверка «step still running» в orch_finish перенесена после загрузки профилей.

## Проверь
1. Сервис опроса: только run'ы в состоянии watcher; новый тред доставляется ровно один раз, повтор — нет; упавший чек доставляется (ключ name@head); merge → mergedAt, run done, задача in_review, шаг watcher'а закрыт; закрытый без merge → blocked + карточка; ошибки gh не роняют сервис и не теряют/дублируют доставку; гонки двух проходов.
2. Долгоживущий watcher: idle не роняет шаг, thread.failed/пропажа роняют и освобождают ключи; reconcile после reload; fix без findings отказ; stuck → blocked; orch_finish(done) без merge отказ; blocked закрывает шаг watcher'а.
3. Shipper: регулярка pr_url (отказ в том же треде), URL в run и в задаче; повторный ship после fix — тот же PR.
4. Нет регрессий ORCH-4/5: лимиты, scope guard (shipper/watcher writes:false), снимок профилей.
5. Безопасность вызова gh (execFile без shell, аргументы, таймауты), никакой команды, принудительно запускающей ревью.
6. Тесты проверяют поведение на seam (подменённый gh), а не внутренности; нет комментариев в нашем коде; нет выхода за scope.
Можно прогнать `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, конкретный сценарий отказа, предлагаемое исправление. Не придумывай находки ради количества.
