Ты — planner тикета ORCH-12 эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (форк `bb-plugin-command-center` на ветке `ticket/orch-12`, основа `epic/orch-1`). Git только локально: push, PR, GitHub запрещены.

## Прочитай
1. Тикет: `bb tasks show ORCH-12` (What to build, Acceptance criteria).
2. Спека эпика: `bb tasks show ORCH-1` (Implementation Decisions, Testing Decisions — seam 1 = SDK testing host `@get-bb/plugin-sdk/testing`).
3. Черновой план (справочно, приоритет у тикета): `~/.bb/thread-storage/thr_npuv9nzqhr/reports/2026-12-08-orchestrator-mvp-plan.md`, разделы «Global Constraints» и «Task 1».
4. Сам код: `package.json`, `server.ts` (~200 КБ — ищи grep'ом chief/architect/graph/handoff/ensureChief), `app.tsx`, `skills/`, `README.md`. Проверь, есть ли в `@get-bb/plugin-sdk` (версия из package.json) экспорт `testing` и как им активировать плагин; при необходимости установи зависимости в worktree (node_modules не коммитить).

## Вопросы, которые план должен закрыть
- Менеджер пакетов: в репо `package-lock.json`, а правила хотят `~/.codex/shared/bin/heavy pnpm test`. Реши и зафиксируй (скрипты `test`, `typecheck`).
- Конфликты с рабочим `command-center`, установленным рядом: plugin id (`orchestrator`), имена tools, CLI-команды, RPC, skills, nav, storage/DB, slash-команды. Всё конфликтующее переименовать до `orchestrator` — перечисли, что именно.
- Что удаляется: Chief, project chief, task architect, все вызовы Graph Studio (skills chief*/project-chief, tools `chief_*`, `ensureChief`, `ensureProjectChief`, handoff, роутинг через граф). Что остаётся: доска, Needs you, review lane.
- Как механически проверить «в коде не осталось вызовов Graph Studio» (grep-паттерны).

## Результат
Напиши `docs/orch/ORCH-12/plan.md` с YAML frontmatter:
```
scope: [globs файлов, которые worker вправе менять/создавать/удалять — включая удаляемые]
seams: [тесты, которые пишутся первыми; seam 1 — SDK testing host]
acceptance: [пункты из тикета дословно + как доказать каждый]
out_of_scope: [...]
```
Тело — пошаговый план для worker'а (TDD: сначала падающий тест), конкретные файлы, символы, команды проверки. Никаких комментариев в коде (правило проекта). Закоммить только plan.md (сообщение на английском, без AI-атрибуции).

Финальный ответ: путь к плану, хэш коммита, резюме в 5–10 строк и открытые вопросы (отклонение от тикета — отметь явно).
