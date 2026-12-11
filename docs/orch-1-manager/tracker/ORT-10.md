Task      ORT-10 — ab/k1: parseDuration: new function with edge cases
ID        01M9GQYZRG87704NS5X8FCS7MQ
Project   ORT — Orch sandbox
Status    in_review
Priority  none
Due       -
Parent    -
Labels    -
Created   2026-12-10T19:47:55.280Z
Updated   2026-12-10T20:28:37.281Z

Description
# Parse durations back into milliseconds

`formatDuration(ms)` in `src/duration.js` turns milliseconds into text such as `1h 1m 1s`. Add the inverse, `parseDuration(text)`, to `src/duration.js` and export it from `src/index.js`.

Rules:

- Units: `d`, `h`, `m`, `s`, `ms` (`m` is minutes, `ms` is milliseconds). The result is the total in milliseconds.
- A value is a non-negative integer written directly before its unit: `90s`, `1h30m`, `1h 30m`. Whitespace between parts is optional; leading and trailing whitespace is ignored.
- Parts go from the largest unit to the smallest and each unit appears at most once: `1h 30m` is valid, `30m 1h` and `1h 1h` are not.
- `0s` and `0ms` are valid and give `0`.
- Anything else throws a `RangeError` whose message starts with `invalid duration`: an empty or blank string, a non-string, an unknown unit, a bare number, a fractional or signed number.
- `parseDuration(formatDuration(ms))` returns `ms` for every non-negative integer `ms`.

Add tests next to the existing ones. Gate: `npm test`.


Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR        PROVIDER  BODY
2026-12-10T20:12:44.959Z  user    You           -         **manager · triage · ab-manager** Chain: ab-manager, fixed by the user; adds public parseDuration with edge-case tests, all decisions already recorded, no grill needed.
2026-12-10T20:13:15.251Z  user    You           -         **scout · attempt 1 · ok** В воркtree (HEAD a2b1a64) нет исходников ort-kit — они в ab/base / 00452a5 (src/duration.js, src/index.js, test/duration.test.js, package.json). formatDuration использует UNITS [d,h,m,s,ms] от большего к меньшему; parseDuration нужно добавить в src/duration.js, экспортировать из src/index.js, тесты — в test/duration.test.js (node:test, gate: npm test). Ключевые нюансы: ms проверять раньше m, строгая проверка всей строки, строго возрастающий индекс единицы (отсекает 30m 1h и 1h 1h), RangeError с «invalid duration» для не-строк/пустых/голых чисел/дробных/знаковых/неизвестных единиц/«1 h»; round-trip выполняется для безопасных целых. Артефакт: docs/orch/ORT-10/research.md. Код не запускался. Artifact: docs/orch/ORT-10/research.md (branch bb/orch-ort-10-env_qn393cqzk3)
2026-12-10T20:13:24.485Z  user    You           -         **Run blocked** Task worktree branch bb/orch-ort-10-env_qn393cqzk3 is based on unrelated commit a2b1a64 'chore: sandbox' (README.md, math.js only); ort-kit sources (src/duration.js, src/index.js, tests, package.json) exist only on ab/base / 00452a5. The worker cannot implement parseDuration without re-basing the branch, which is outside role scope. Recreate the run worktree on ab/base (00452a5) and restart.
2026-12-10T20:27:15.097Z  user    You           -         **manager · triage · ab-manager** Chain: ab-manager, fixed by the user; new parseDuration function with clear acceptance criteria, all decisions already recorded.
2026-12-10T20:27:35.884Z  user    You           -         **scout · attempt 1 · ok** Это новая функция, не баг. formatDuration в src/duration.js уже использует UNITS (d,h,m,s,ms от большего к меньшему); parseDuration нужно добавить туда же и реэкспортировать в src/index.js. План: разбор циклом по регулярке с альтернативами ms|d|h|m|s (ms раньше m), проверка строго возрастающего индекса единицы в UNITS (отсекает '30m 1h' и '1h 1h'), typeof-проверка строки, trim, пустая строка/голое число/дробь/знак/неизвестная единица → RangeError('invalid duration...'). Вывод formatDuration всегда входит в грамматику, round-trip работает. Тесты добавлять в test/duration.test.js. Артефакт: docs/orch/ORT-10/research.md. Ничего не запускалось, исходники не менялись. Artifact: docs/orch/ORT-10/research.md (branch bb/orch-ort-10-env_vjyxxvz8yr)
2026-12-10T20:28:02.212Z  user    You           -         **planner · attempt 1 · ok** План записан в docs/orch/ORT-10/plan.md. Scope: src/duration.js, src/index.js, test/duration.test.js. TDD в 3 шага: валидный разбор (регулярка с sticky-циклом, ms раньше m, строго возрастающий индекс единицы), отказы (порядок, повторы, не-строка, пустая строка, дробь, знак, пробел между числом и единицей) и round-trip с formatDuration. Решения по пробелам спеки: ведущие нули допустимы, `1 h` отклоняется, проверки на safe integer нет. Artifact: docs/orch/ORT-10/plan.md (branch bb/orch-ort-10-env_vjyxxvz8yr)
2026-12-10T20:28:22.647Z  user    You           -         **worker · attempt 1 · ok** Добавлен parseDuration в src/duration.js (sticky-regex, ms раньше m, строго возрастающий порядок единиц), экспорт в src/index.js, тесты в test/duration.test.js (валидный разбор, порядок/повторы, невалидный ввод, round-trip с MAX_SAFE_INTEGER). TDD: RED подтверждён, затем GREEN; npm test: 11/11 pass. Отклонений от плана нет. Artifact: docs/orch/ORT-10/work.md (branch bb/orch-ort-10-env_vjyxxvz8yr)
2026-12-10T20:28:35.633Z  user    You           -         **reviewer · attempt 1 · ok** parseDuration is implemented as specified: a sticky regex with ms before m, strictly increasing unit order, a typeof check first, and RangeError messages starting with 'invalid duration'. It is exported from src/index.js. The change stays inside the plan scope and legacy-report is untouched. Every acceptance criterion has a test (valid input, order and repeats, invalid input, round-trip). npm test: 11/11 pass. Artifact: docs/orch/ORT-10/review.md (branch bb/orch-ort-10-env_vjyxxvz8yr)
2026-12-10T20:28:37.281Z  system  Orchestrator  -         Status changed to In Review by Orchestrator
