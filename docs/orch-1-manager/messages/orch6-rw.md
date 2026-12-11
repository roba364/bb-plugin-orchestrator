Ревью ORCH-6: по сути OK, закрой три minor (в scope плана, TDD: сначала красный тест на подменённом gh):
1. engine/pr.ts ~100-102: owner, repo, cursor передавать через `-f` (строка, без @file), `-F` только для number. Тест: репо с числовым/boolean именем (org/123) и owner вида `@x` — запрос уходит строкой.
2. engine/watch.ts ~65-75: ошибка readThreads не должна скрывать MERGED/CLOSED. Сначала readPr и ветки MERGED/CLOSED, threads читать только для открытого PR. Тест: pr view = MERGED, api graphql падает → mergedAt записан, run done, задача in_review.
3. engine/tools.ts ~416: если run.pr_url уже задан и повторный ok-report shipper'а несёт другой URL — отказ orch_report в том же треде (без счётчика, как неверный формат), текст: нужно обновить тот же PR. Тест.
Коммиты в текущую ветку, без комментариев в коде, heavy npm test / typecheck / bb plugin build. Финальный ответ: коммиты, проверки, Red.
