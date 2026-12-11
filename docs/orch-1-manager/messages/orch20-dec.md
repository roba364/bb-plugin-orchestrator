План 01480d6 принят. Решения пользователя (все рекомендации):
1. fix_push_budget = 3, ключ цепочки в Profiles.md.
2. Команда гейта — из AGENTS.md репозитория; для push'ей оркестратора тикет приоритетнее правила «полный suite локально перед PR не гоняем» (память обновлена).
3. Красный гейт → gate_failed, новое ребро shipper→worker (петля под max_rework), push не делается.
4. Гейт запускает движок (orch_gate, orch_gates по head), отчёт shipper'а ok — только при зелёном гейте на HEAD, чистом дереве и запушенном HEAD; событие pr_text_edited.
Отклонения приняты: третье ребро с when; orch_gate, новые отказы orch_report, title/body в gh pr view; blocked + Needs you вместо stuck; две строки в карточке Runs.
