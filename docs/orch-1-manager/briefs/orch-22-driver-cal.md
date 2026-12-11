Ты — оператор A/B-стенда оркестратора (ORCH-22, эпик ORCH-1), этап КАЛИБРОВКИ. Код и файлы НЕ меняешь, не коммитишь, git-состояние песочницы не трогаешь (она на ветке `ab/base`, base SHA 00452a5). Никаких push/PR/GitHub. Только CLI стенда и чтение.

Справка: `bb orchestrator ab` (usage), `~/Desktop/dev/bb-plugin-orchestrator/eval/README.md`, раздел «A/B stand» в `~/Desktop/dev/bb-plugin-orchestrator/README.md`, `eval/candidates.yaml`, `eval/ort/cases.yaml`. Результаты пишутся в `~/Desktop/dev/bb-plugin-orchestrator/eval/results/` (не трогай их руками).

## Последовательность (строго по одному прогону, следующий только после collect предыдущего)
Базовые кандидаты (`base: true`) на кейсах k1 и k2, repeat 1:
1. scout claude-sonnet-5-5-medium: k1, k2
2. planner claude-opus-5-5-medium: k1, k2
3. worker claude-sonnet-5-5-medium: k1, k2
4. reviewer claude-opus-5-5-high: k1, k2
5. retro claude-opus-5-5-medium: k1, k2 (если retro не принимает --case — один прогон и отметь это)
6. manager claude-opus-5-5-medium: k1, k2 (целый run на `ab-manager`)
Shipper и watcher НЕ запускай (нужен scratch-репо, будет отдельно).

Для каждого: `bb orchestrator ab run <role> <candidate> --case <k> --repeat 1` → дождись завершения (тред роли idle с отчётом / run в терминальном состоянии; проверяй `bb thread show`, не чаще раза в 30 с) → `bb orchestrator ab collect <id>`. Для manager при collect может понадобиться `--observation` — смотри usage/ошибку; если нужен файл наблюдения, составь его по фактам run'а (`bb orchestrator ab`/`orchGetRun`/события) во временном файле `/tmp/ab-obs-*.json`, и укажи это в отчёте.
После planner и reviewer: `bb orchestrator ab grade <run id>` для каждого из 4 прогонов, а для planner k1 и reviewer k1 — грейд ещё раз (оценка шума грейдера). Дождись грейдеров.

Если команда отказывает или прогон ломается — не обходи и не чини: запиши точную ошибку, переходи к следующему пункту, если он независим.

## Финальный отчёт (одним сообщением, когда всё завершено)
Таблица: роль, кейс, id run'а/треда, accepted, score/details, reworks, время, usage (и источник), cost (и источник), peeked, writes_violation, ошибки. Отдельно: оценки грейдера (два грейда одного артефакта — разброс), любые отказы стенда с текстом ошибки, наблюдения, что в стенде/рубрике/фактах/порогах выглядит неверно для калибровки (с примерами из артефактов). Не предлагай правки кода сам — только наблюдения.
