План 68cef08 принят. Решения пользователя:
1. Разбить на два тикета: ORCH-10 = часть A (шаги 1–6: захват начала запроса, времена, orch_metrics, push/CI, orch_run_case, mark; AC3, AC5, AC6 в части метрик — unknown usage и версии профилей, AC7, AC8, AC13). Часть B (шаги 7–12; AC1, AC2, AC4, AC6-гонка, AC9–AC12) — новый тикет ORCH-21.
2. Эпик ORCH-RETRO: найти существующий (OR-7), иначе создать в проекте трекера, связанном с bb-проектом retro-потока.
3. CI-прогоны: снимок `gh run list` после merge/блока + ленивая догрузка в orch_metrics.
4. Tools ретро — в отдельном retro-потоке (bb orchestrator retro, roles/retro.md).
5. Принято расширение: orch_run_case, orch_retro_verify, `bb orchestrator mark --stand`.
6. Определения: окно по created_at run'а; проверенный ответ research = orch_finish done; acceptance_unverified = done с критериями без reviewer ok, зелёного гейта на pushed_head и CI success; версия кода = base_sha + pushed_head, версия профиля = profile_version.
