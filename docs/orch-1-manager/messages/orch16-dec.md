План 2023ff4 принят. Решения пользователя:
- Q1: старые дубли active run одной задачи — старшему task_id, младшему NULL + событие task_identity_conflict, ничего не останавливать.
- Q2: merge PR у удалённой задачи — run done + событие task_missing.
- Q3: ИЗМЕНЕНО против плана — `bb orchestrator start` (по старому или новому ключу, через alias) при активном run той же задачи отказывает сразу в CLI с id run'а и ничего не создаёт (ни Manager-треда, ни worktree). engine/start.ts уже в scope. Нужен тест; защита на orch_start_run остаётся.
- Отклонения planner'а приняты: orch_managers.task_id; тесты на переименование префикса проекта.
Пункты A (enforceManagerCheckout → getActingManager) и B (флак runs-panel) — в scope.
