Ты — planner тикета ORCH-9 «UI: Runs tab» эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-9` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены.

## Прочитай
1. Тикет: `bb tasks show ORCH-9` — What to build и ВСЕ пункты Acceptance (повтор роли с отдельными временем/вердиктом/артефактом попытки и сохранением первого отчёта; источник input/output usage и единица атрибуции; неизвестный usage; повторная доставка; догон журнала после потери realtime; без удвоения шага).
2. Спека: `bb tasks show ORCH-1` — UI Runs, события журнала, токены, Testing Decisions; комментарии ORCH-1.
3. Итоги ORCH-3..ORCH-8: `docs/orch/ORCH-*/plan.md`, закрывающие комментарии; код `engine/` (store, events, rpc.ts с существующим orchGetRun, brief/артефакты `docs/orch/<KEY>/*.md`), UI: `app.tsx`, `components/profiles/*` (как сделана вкладка Profiles — образец), тесты.
4. Навык `bb-plugin-authoring` (realtime, UI, RPC) и типы SDK `node_modules/@get-bb/plugin-sdk/bundled-types/` — найди, откуда брать usage тредов (input/output tokens) и как публиковать realtime.
5. Черновой план (справочно): `~/.bb/thread-storage/thr_npuv9nzqhr/reports/2026-12-08-orchestrator-mvp-plan.md` — UI Runs.
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`), без комментариев в нашем коде, модели ролей временно claude-code / claude-sonnet-5-5 / medium до ORCH-13.

## Важный урок ORCH-8 (учти)
Хост bb 0.51 молча отбрасывает фронтенд-бандл (`app.bundle: null`, все панели плагина недоступны), если имя чанка в `dist/app.meta.json` не проходит `^chunks/[A-Za-z0-9_-]+\.js$`. Если план добавляет зависимости или динамические импорты — заложи проверку имён чанков после `bb plugin build .` (скрипт/тест), не полагайся на ручную проверку.

## План должен закрыть
- Модель данных: шаги и попытки run'а, где хранятся артефакты каждой попытки (сейчас роль пишет `docs/orch/<KEY>/work.md` и т.п. — повтор перезаписывает файл; как сохранить первый отчёт — снимок содержимого в БД при report?), ограничение для старых run'ов.
- Usage: источник фактических input/output токенов (SDK), единица атрибуции (тред роли = попытка), неизвестное значение, повторная доставка без двойного счёта; доступность для retro (ORCH-10) и сравнения моделей (ORCH-13).
- orchGetRun: уточнить существующий RPC, список run'ов, карточка; realtime-публикация событий журнала и догон после переподключения без удвоения.
- Вкладка Runs (nav-панель рядом с Profiles), ссылки на треды, PR.
- Тесты из acceptance (testing host); скриншоты — ручной шаг Manager'а.

## Результат
`docs/orch/ORCH-9/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы. Отклонение без согласования не закладывай как решённое — вынеси вопросом.
