**ORCH-12 done** — влит в `epic/orch-1` merge-коммитом `f9f9878` (ветка `ticket/orch-12` = `bfc0fa9`).

Коммиты: 05cccfb, 0412ffd (plan.md), bb07998 (fork без Chief), f4500c5, bfc0fa9 (фиксы ревью).

Проверено Manager'ом:
- `heavy npm test` — exit 0, 14/14 (3 файла); `heavy npm run typecheck` — exit 0.
- grep Graph Studio/chief по *.ts/*.tsx (без test/) — только фразы голосовой грамматики `lib/voice-command.ts` (out_of_scope плана); `skills/` удалён.
- `bb plugin install` из ~/Desktop/dev/bb-plugin-orchestrator → `orchestrator@0.1.0 running`, `command-center@0.7.1 running`.
- Тест через SDK testing host: нет tools `chief_*` (Red у worker'а: 7/9 падали, регистрировались chief_project_chief/chief_handoff/chief_roster).

Доработки: plan loop 1 (PLAN_INVALID — шаг 5 противоречил README/test), review loop 2 (major: архив чужих прикреплённых тредов; major: архив отвязанных своих тредов) → итог OK.
Решения пользователя: npm, удалить user-inbox, notify off, чистые миграции.
Саб-треды: planner thr_64x9bdfcb2, worker thr_px2tcea5y4, reviewer thr_kba3isrc7q. Время: ~2.5 ч.
