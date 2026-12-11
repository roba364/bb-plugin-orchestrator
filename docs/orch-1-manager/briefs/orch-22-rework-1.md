Доработка 1/3 по ревью ORCH-22. Правила те же: TDD (сначала красный тест, увидь его падение, потом фикс — для каждого пункта), без комментариев, heavy, локальные коммиты, дерево чистое, scope плана + server.ts.

Major:
1. `engine/tools.ts:515` — `orch_report` закрывает run как done при наличии `role_run`, а `orch_start_run` (`tools.ts:284`) пишет такую строку и для run'а Manager'а с цепочкой `ab-manager` → run закрывается после отчёта scout, все кандидаты Manager'а получают ложный `accepted`. Досрочно закрывать только одношаговые стендовые run'ы (не manager). Тест: scout отчитывается внутри `ab-manager` → run остаётся активным и переходит дальше; `test/ab-manager.test.ts` должен проходить цепочку через отчёты ролей, а не ручной `finishRun`.
2. `engine/ab/evaluate.ts:108` — приёмка scout по дословному `text.includes(fact)`. Перевести `facts.txt` в ключевые слова с альтернативами (как `defects.json`); тест на перефразированном research.md.

Minor:
3. `engine/tools.ts:166` — доступ грейдера к `orch_ab_grade` опирать на `pluginMetadata` треда, а не на строку `grader`, записанную после `threads.spawn`.
4. `engine/ab/grade.ts:95` — обезличивание не должно вырезать общие слова (`low/medium/high/fast`) из текста артефакта; вырезать только идентификаторы моделей/кандидатов/провайдеров. Тест: «high priority» в артефакте сохраняется.
5. `engine/ab/command.ts:160` — `ab prepare` пишет нечитаемый `eval/ort/base.sha` внутрь хэша заморозки. Убрать запись или вынести за пределы заморозки так, чтобы повторный prepare не ломал freeze/control.
6. `engine/ab/record.ts:15` — `peeked` смотрит только первые 1000 событий; читать все события (пагинация) или явно отказывать в записи, если лог не дочитан.

В конце полный `heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`. Отчёт одним сообщением: по пунктам, коммиты, проверки, `Red:` по каждому пункту.
