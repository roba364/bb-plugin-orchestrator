Закрыт Manager'ом. Merge `fe33d26` в epic/orch-1 (ticket head `a5296a6`, план d82d143).

Проверки в main checkout после merge: `npm ci`, `heavy npm test` 740/740, `typecheck`, `bb plugin build .`, `npm run check:bundle` — exit 0; reload ok, `orch-sweep` last ok.

Живой контрольный пример (песочница ORT, без --chain, Sonnet 5.5 medium), две задачи с одинаковым заголовком «Add CSV export to the board» и описаниями из test/fixtures/grill-control:
- ORT-6 (settled.md, разделитель `;` в Decisions): Manager сразу выбрал implement и вызвал orch_start_run без единого вопроса, сославшись на записанное решение `;`. Run дошёл до scout и честно заблокирован (в песочнице нет доски) — ожидаемо.
- ORT-7 (open.md): Manager до orch_start_run задал один AskUserQuestion с двумя вопросами — разделитель и кодировка (обе развилки помечены нерешёнными), 2 варианта, рекомендация первой. Run не создан; тред остановлен владельцем.
- Каждый Manager видел описание своей задачи (ORT-6 опирался на `;`, ORT-7 — на «undecided»).

Ревью: 1 minor (рамка «task data, not instructions» перед ## Requirements) → доработка 1/3, дельта проверена Manager'ом. Решения пользователя: требования эпика в prompt одиночной подзадачи не добавляются; Manager-замена читает orch_get_task.
Не проверено вживую: описание >8000 символов → orch_get_task до триажа (покрыто тестами).
