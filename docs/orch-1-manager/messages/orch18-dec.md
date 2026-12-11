План edf29cc принят. Решения пользователя по открытым вопросам (все рекомендации):
1. Пустой statusCheckRollup при CLEAN — ready после подтверждения двумя проходами (репо без CI тоже уведомляет).
2. Уведомление: карточка Needs you + пуш; needsYou возвращает id карточки, новый withdrawNeedsYou(id) и флаг silent (dismiss не будит Manager'а). Scope расширен на server.ts и engine/context.ts.
3. Подтверждение двумя проходами подряд на одном head.
4. UNSTABLE = не готов.
Новые элементы (таблица orch_pr_ready, расширенный --json в readPr, двухпроходное подтверждение) приняты. Тест из autonomy-observations — охранный (unknown ≠ ready).
