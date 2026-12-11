## Parent

ORCH-1

## What to build

Приёмка MVP вместе с пользователем (HITL). Через `/orchestrator` проходят три реальных рана в репозитории target:
1. oneshot-баг;
2. implement-задача;
3. эпик из двух задач.

Каждый доходит до merge-ready PR. Затем один `/orchestrator-retro` заводит задачи в ORCH-RETRO. По трём ранам готовится отчёт с метриками.

После приёмки и согласия пользователя отдельным изменением выключаем Graph Studio и обновляем глобальные правила: связку matt-ship → pr-bot-loop, delegation и память.

## Acceptance criteria

- [ ] Три рана дошли до merge-ready PR, ссылки на PR в комментариях этого тикета.
- [ ] Retro завёл как минимум одну задачу в ORCH-RETRO.
- [ ] Отчёт с метриками по трём ранам приложен.
- [ ] Решение пользователя по выключению Graph Studio зафиксировано.

## Blocked by

- ORCH-5
- ORCH-6
- ORCH-7
- ORCH-8
- ORCH-9
- ORCH-10
- ORCH-13

