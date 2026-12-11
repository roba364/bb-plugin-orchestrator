Решения пользователя по открытым вопросам плана cba2319:
1. Guard'ы движка и закрытие шага watcher'а при merge/blocked — ПРИНЯТЫ.
2. Статус watcher'а `stuck` — ДОБАВИТЬ: ребро watcher→blocked при stuck, run blocked с карточкой Needs you (через blockRun).
3. Проверка формата pr_url регуляркой (https://github.com/<owner>/<repo>/pull/<n>) на ok-report shipper'а — ДОБАВИТЬ, без gh; при несовпадении отказ orch_report в том же треде shipper'а.
Внеси в docs/orch/ORCH-6/plan.md (решения, scope, acceptance, шаги TDD), проверь на самопротиворечия, закоммить только plan.md. Финальный ответ: хэш и что изменилось.
