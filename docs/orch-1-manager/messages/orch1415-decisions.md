Решения пользователя по плану ORCH-14+15 (`docs/orch/ORCH-14-15/plan.md`, 6216c38), Manager:
1. Действие владельца: RPC `orchResumeRun` + кнопка Retry в карточке run'а и Needs you — принято.
2. Manager idle без работающей роли: только карточка Needs you через 10 мин, без автоматического nudge — принято.
3. Замена упавшего Manager'а: новый тред, старый отрезается CAS по manager_thread_id, лимит 2 замены — принято.
4. Лимиты (5 доставок, 2 замены, grace 120 с) — константы движка; периодическая сверка cron `orch-sweep` раз в минуту — принято.
5. (решение Manager'а) Если spike шага 0 покажет, что `getPluginMetadata`/`experimental_listPluginMetadata` недоступны на host'е — worker останавливается с PLAN_INVALID, запасной путь без согласования не берётся.
Вне scope (как в плане): тесты Profiles.md и reviewer→shipper из audit-observations, тесты ORCH-16..18 из autonomy-observations; восстановление потерянного комментария задачи; повторная доставка `run blocked`/`PR merged`.
