Ты — planner тикета ORCH-13 «Role profiles and per-role models chosen by A/B tests» эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-13` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены (исключение — будущий scratch-репо для A/B, его создаёт только Manager после подтверждения пользователя; в план заложи как шаг Manager'а).

## Прочитай
1. Тикет: `bb tasks get ORCH-13` — все пункты Acceptance и комментарий ORCH-MANAGER «Grill с пользователем» — это согласованные решения (формат профиля, эталоны, матрица кандидатов, 2 прогона, оценщик, критерий, изоляция со снимка, scratch-репо). Не пересматривай их.
2. Методология: https://github.com/AlexGladkov/evals/blob/main/MANIFEST.md (калибровка vs контроль, независимый оценщик, критерий до замеров).
3. Спека `bb tasks get ORCH-1` (матрица моделей — не решение), закрывающие комментарии ORCH-10/21 (метрики, usage, profile_version), ORCH-20 (gate).
4. Код: `profiles/Profiles.md`, `roles/*.md`, загрузчик профилей/ролей в `engine/` (где парсится frontmatter, profile_version), `engine/tools.ts` (сейчас `skills: []` для ролей — skills грузятся из YAML), спавн ролей (provider/model/reasoning/service tier в `bb thread spawn`/SDK), `engine/retro/metrics.ts` (usage, время), testing host в `test/support/**`, песочница `~/Desktop/dev/orch-sandbox-ort` (проект ORT).
5. Навык `bb-plugin-authoring`; каталоги моделей: `bb provider models codex --json`, `bb provider models claude-code --json` (gpt-6-luna поддерживает service tier `fast`).
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`), без комментариев в нашем коде. Искусственную нагрузку на машину не запускай.

## План должен закрыть
- Формат `profiles/<role>.yaml` (+ сабагенты), миграция с frontmatter `roles/*.md`, загрузчик с проверкой всех полей, профиль влияет на profile_version; Profiles.md.
- Реальное применение: спавн роли запрашивает выбранные provider/model/reasoning/service_tier; skills из профиля доступны роли (убрать `skills: []`); для tools и writes — чем обеспечивается каждое ограничение. Тест через testing host, а не только наличие полей.
- A/B-стенд: эталонные задачи ORT (2 калибровочные + 1 контрольная, фиксированный base SHA, скрытые от worker проверки), запуск роли со снимка артефактов, manager целым run'ом; запись на каждый результат: отпечаток снимка ролей, входная ревизия, provider/model/reasoning/tier, критерий качества, доработки, usage и источник стоимости (unknown, если тариф неизвестен); скрипт-оценщик + рубрика грейдера gpt-6.2-sol (рубрика коммитится ДО замеров); таблица результатов по ролям/кандидатам; правило выбора из grill.
- Изменение модели и изменение маршрута проверяются раздельно.
- Что делается кодом worker'а (детерминированно, тестами), а что — живые A/B-прогоны Manager'ом (38 прогонов + калибровка), и в каком порядке; кто и как обновляет профили по итогам со ссылкой на результаты.
- Если объём слишком велик для одного тикета — предложи разбиение вопросом (например A: профили+загрузчик+применение, B: стенд+прогоны+выбор), не решай сам.

## Результат
`docs/orch/ORCH-13/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки/решений grill и открытые вопросы (с вариантами и рекомендацией). Отклонение без согласования не закладывай как решённое — вынеси вопросом.
