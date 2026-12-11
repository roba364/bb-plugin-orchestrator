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
