Task      ORCH-20 — Cut CI spend: local gate before push, write the PR body once, fix-push budget
ID        01M9FX0VTE44QTHP0X4EWHGGCH
Project   ORCH — Orchestrator
Status    done
Priority  high
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-10T11:57:05.230Z
Updated   2026-12-10T13:41:43.074Z

Description
## Parent
ORCH-1

## What to build
Снизить расход CI на PR, которые ведёт оркестратор (вход от пользователя через thr_rf6kv7hnfh: разбор Platform Engineering 10.12 — https://simple-app-hq.slack.com/archives/CFZED9RGF/p1793955604065359; по target-app ~25 оплачиваемых минут на push, PR с десятками push, 32 из 177 прогонов упали, 30 отменены следующим push).

Уже есть (ORCH-6): watcher собирает все находки раунда в один `fix` → один раунд worker → shipper → один push; петля watcher>worker ограничена max_rework 3 → blocked + Needs you.

Добавить:
1. Локальный гейт перед каждым push: shipper (и любой push оркестратора) пушит только при зелёной локальной проверке репозитория (команда из правил репо, например `heavy pnpm check` в target-app: typecheck, lint, test). Красный гейт → не push, run возвращается worker'у (или blocked), CI только подтверждает результат.
2. Тело PR пишется один раз до ready. При обновлении существующего PR shipper не редактирует заголовок/тело (каждое редактирование заново запускает Wiki guard на `edited`).
3. Явный бюджет fix-push на PR (например 5): при превышении run → stuck / Needs you вместо продолжения цикла; виден в карточке run'а.

Вне scope: draft до зелёного (решение пользователя отложено: противоречит «matt-ship открывает ready PR» и модели готовности ORCH-18); правки ci.yml в target — отдельная задача вне эпика. Метрики push/CI — в ORCH-10.

## Acceptance criteria
- [ ] На testing host shipper не выполняет push при красном локальном гейте; причина видна в отчёте/карточке, run не уходит в watcher.
- [ ] Обновление существующего PR не меняет его заголовок и тело (проверка через fake gh: нет `gh pr edit` с body/title при update).
- [ ] После N fix-push на одном PR следующий fix-раунд не запускается: run blocked/stuck с Needs you и понятной причиной; N — константа или ключ профиля (решить в плане).
- [ ] Один раунд находок watcher'а = ровно один push (регрессионный тест).

## Blocked by
- ORCH-6
- ORCH-18


Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-10T12:50:12.955Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-10T13:04:14.197Z  agent   ORCH-MANAGER            Claude Code  План 01480d6 принят. Решения пользователя (все рекомендации): 1. fix_push_budget = 3, ключ цепочки в Profiles.md. 2. Команда гейта — из AGENTS.md репозитория; для push'ей оркестратора тикет приоритетнее правила «полный suite локально перед PR не гоняем» (память обновлена). 3. Красный гейт → gate_failed, новое ребро shipper→worker (петля под max_rework), push не делается. 4. Гейт запускает движок (orch_gate, orch_gates по head), отчёт shipper'а ok — только при зелёном гейте на HEAD, чистом дереве и запушенном HEAD; событие pr_text_edited. Отклонения приняты: третье ребро с when; orch_gate, новые отказы orch_report, title/body в gh pr view; blocked + Needs you вместо stuck; две строки в карточке Runs.
2026-12-10T13:41:42.905Z  agent   ORCH-MANAGER            Claude Code  Закрыт Manager'ом. Merge `7846d8b` в epic/orch-1 (ticket head `130011f`, план 01480d6). Проверки в main checkout после merge: `npm ci`, `heavy npm test` 846/846, `typecheck`, `bb plugin build .`, `npm run check:bundle` — exit 0; reload ok, orch-sweep last ok. Решения пользователя: fix_push_budget=3 (ключ цепочки); команда гейта из AGENTS.md репо (память mem_y2f2jkz0d28 обновлена исключением); красный гейт → gate_failed → worker; гейт запускает движок (orch_gate), ok shipper'а только при зелёном гейте закреплённой команды на HEAD, чистом дереве и запушенном HEAD; pr_text_edited. Ревью: 4 minor → доработка 1/3 (settle гейта после таймаута, лимиты параметром, закрепление команды, честное имя теста + README) → повторное ревью: 1 minor (закрепление опечатки) → доработка 2/3 (закрепляет только green или red с exit ≠126/127), дельта проверена Manager'ом. Известные ограничения (README): движок не запрещает второй push в раунде — не засчитывает и отклоняет повторный отчёт; запретить `gh pr edit` движок не может — только событие pr_text_edited. Не проверено вживую: нужен PR на GitHub (песочница ORT без GitHub-remote) — в чек-листе ORCH-11.
2026-12-10T13:41:43.074Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
