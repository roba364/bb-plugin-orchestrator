Ты — worker тикета ORCH-13 «Role profiles and per-role models chosen by A/B tests» (часть A) эпика ORCH-1. Репо — этот worktree (`bb-plugin-orchestrator`). Git только локально: push, PR, GitHub запрещены.

## Вход
- План-контракт: `docs/orch/ORCH-13/plan.md` (коммит 0ead9df) — прочитай целиком, он принят пользователем со всеми решениями.
- Тикет и решения: `bb tasks get ORCH-13` (два комментария ORCH-MANAGER: решения grill и решения по 9 открытым вопросам плана — тикет разбит, часть B ушла в ORCH-22).
- Если нет `node_modules` — `npm ci`.

## Правила
- TDD (`matt-tdd`): шаги плана RED→GREEN, сначала падающий тест на seam, увидь красный, потом код.
- Меняй только файлы из `scope` плана. Если план неверен или нужен файл вне scope — остановись и верни `PLAN_INVALID: <почему>`, scope не расширяй.
- Без комментариев в нашем коде.
- Тесты и typecheck только через `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`; в конце `bb plugin build .`.
- Плагин в BB не устанавливай, ручные прогоны `/orchestrator` не делай — это Manager после merge.
- Коммиты в текущую ветку worktree, на английском, без AI-атрибуции и Co-Authored-By. В конце рабочее дерево чистое.
- Не трогай `~/Desktop/dev/bb-plugin-command-center`, плагины `command-center`, `tasks`, Graph Studio.

## Финальный ответ
Что сделано по шагам плана, коммиты, проверки с результатами (exit code, число тестов, build), `Red:` (команда и как падали тесты), отклонения от плана, список проверок для ручного прогона Manager'а.

## Дополнительно для ORCH-13 (часть A)
- Делай ТОЛЬКО раздел «Часть A — профили, загрузчик, применение» (шаги A1–A9). Часть B (`engine/ab/**`, `eval/**`, CLI `bb orchestrator ab`, шаги B1–B12) и живые шаги L0–L7 — тикет ORCH-22, не трогай. Scope для этой части — scope плана без `engine/ab/**` и `eval/**`.
- Решения по открытым вопросам плана: `writes: false` — только бриф, без runtime-запрета; `artifact`/`verdict`/`long_lived` остаются во frontmatter `roles/*.md`; саб-агенты — только формат и загрузчик, без файлов профилей.
- Отгружаемые `profiles/<role>.yaml` пока несут текущие модели (manager Opus 5.5 medium, остальные Sonnet 5.5 medium) и `selection` в статусе `pending` (выбор по A/B сделает ORCH-22). Тест shipped-profiles из шага L6 не добавляй.
- Первым делом шаг A1: проверь, что SDK принимает `serviceTier` в `threads.spawn`; если нет — `PLAN_INVALID`.
- Искусственную нагрузку на машину не запускай.
- В конце также `npm run check:bundle`. Финальный отчёт — одним сообщением, когда всё завершено, без промежуточных «жду прогон».
