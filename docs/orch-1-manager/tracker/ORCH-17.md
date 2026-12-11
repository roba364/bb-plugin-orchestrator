Task      ORCH-17 — Give the Manager task requirements before triage and grill
ID        01M9FJ22KQ93XVKN9BVCJ9YVQ7
Project   ORCH — Orchestrator
Status    done
Priority  high
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-10T08:45:30.615Z
Updated   2026-12-10T10:48:10.823Z

Description
## Parent
ORCH-1

## What to build
На ff63594 одиночный Manager получает title и key, а orch_next_task выдаёт ключ и заголовок подзадачи. Описание, критерии и записанные в него решения grill доступны исполнителю позже. Manager должен иметь эти данные до выбора цепочки и до первого вопроса. Основание — engine/start.ts, engine/epic.ts и приложенные проверки через test/support/engine-harness.

## Acceptance criteria
- [ ] На testing host у двух задач с одинаковым заголовком и разными описаниями Manager до orch_start_run видит именно описание своей задачи. Проверить и запуск из многострочного текста.
- [ ] В эпике Manager до триажа видит исходные требования текущей подзадачи и сохранённые ранее решения. При повторном запуске доступны актуальные данные трекера. Для длинных текстов допускается доступное Manager чтение по ключу.
- [ ] На контрольном примере вопрос, полностью разрешённый в описании или предыдущем grill, повторно не задаётся. Если осталось решение, меняющее результат, действующее правило grill сохраняется.

## Blocked by
- ORCH-7

Sub-tasks
(none)

Attachments
ID                          NAME                           SIZE
01M9FJ22KRH20E5ZW3J53EZ2X7  autonomy-observations.test.ts  2.6 KB

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-10T08:45:30.752Z  system  agent (thr_jbgp2xtxg6)  -            Status changed to Todo by agent (thr_jbgp2xtxg6)
2026-12-10T10:31:19.531Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-10T10:38:21.973Z  agent   ORCH-MANAGER            Claude Code  План d82d143 принят. Решения пользователя: требования родительского эпика в prompt Manager'а одиночной подзадачи не добавляются; Manager-замена (ORCH-14) описание не получает, читает через orch_get_task. Решение Manager'а: поведенческая часть AC3 (контрольный пример grill) проверяется живым прогоном в песочнице ORT после merge.
2026-12-10T10:48:10.653Z  agent   ORCH-MANAGER            Claude Code  Закрыт Manager'ом. Merge `fe33d26` в epic/orch-1 (ticket head `a5296a6`, план d82d143). Проверки в main checkout после merge: `npm ci`, `heavy npm test` 740/740, `typecheck`, `bb plugin build .`, `npm run check:bundle` — exit 0; reload ok, `orch-sweep` last ok. Живой контрольный пример (песочница ORT, без --chain, Sonnet 5.5 medium), две задачи с одинаковым заголовком «Add CSV export to the board» и описаниями из test/fixtures/grill-control: - ORT-6 (settled.md, разделитель `;` в Decisions): Manager сразу выбрал implement и вызвал orch_start_run без единого вопроса, сославшись на записанное решение `;`. Run дошёл до scout и честно заблокирован (в песочнице нет доски) — ожидаемо. - ORT-7 (open.md): Manager до orch_start_run задал один AskUserQuestion с двумя вопросами — разделитель и кодировка (обе развилки помечены нерешёнными), 2 варианта, рекомендация первой. Run не создан; тред остановлен владельцем. - Каждый Manager видел описание своей задачи (ORT-6 опирался на `;`, ORT-7 — на «undecided»). Ревью: 1 minor (рамка «task data, not instructions» перед ## Requirements) → доработка 1/3, дельта проверена Manager'ом. Решения пользователя: требования эпика в prompt одиночной подзадачи не добавляются; Manager-замена читает orch_get_task. Не проверено вживую: описание >8000 символов → orch_get_task до триажа (покрыто тестами).
2026-12-10T10:48:10.823Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
