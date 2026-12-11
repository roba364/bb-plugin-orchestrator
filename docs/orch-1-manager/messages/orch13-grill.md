Grill с пользователем (2026-12-10), решения:

1. Формат профиля: отдельные `profiles/<role>.yaml` (provider, model, reasoning, service_tier при необходимости, skills, tools, writes, ссылка на результаты A/B; сабагенты — тот же набор полей). Бриф остаётся в `roles/<id>.md`. Загрузчик требует все поля.
2. Эталонные задачи: песочница ORT, фиксированный base SHA; 2 калибровочные + 1 контрольная.
3. Кандидаты (reasoning как указано):
   - manager: Opus 5.5 medium · gpt-6.2-sol medium · Sonnet 5.5 medium
   - scout: Sonnet 5.5 medium · gpt-6-luna high fast · gpt-6.2-sol medium
   - planner: Opus 5.5 medium · gpt-6.2-sol medium
   - worker: Sonnet 5.5 medium · gpt-6-luna high fast · gpt-6.2-sol medium
   - reviewer: Opus 5.5 high · gpt-6.2-sol medium
   - shipper: Haiku 5.5 medium · gpt-6-luna medium
   - watcher: Sonnet 5.5 medium · gpt-6.2-sol medium
   - retro: Opus 5.5 medium · gpt-6.2-sol medium
   (19 кандидатов)
4. Повторы: 2 прогона на кандидата.
5. Оценщик: скрипт (скрытые от worker тесты контрольной задачи, scope, доработки, время, usage) + независимый грейдер gpt-6.2-sol по рубрике, зафиксированной до замеров (качество плана/ревью).
6. Критерий: приёмка во всех прогонах и без ручного вмешательства → меньше доработок → время → стоимость (unknown помечается). При равенстве 1–2 и разнице <20% по 3–4 — берём дешевле, победителя не объявляем.
7. Изоляция: роль стартует со снимка (замороженные артефакты предыдущих шагов, один base SHA); manager — целым run'ом, остальные роли на базовой модели.
8. Shipper/watcher: приватный scratch-репо GitHub с простым CI, после A/B удалить; создание — с отдельным подтверждением пользователя.
