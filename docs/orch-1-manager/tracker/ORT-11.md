Task      ORT-11 — ab/k2: slugify: fix a defect from a reproduction
ID        01M9GQZE38BR4GXN5579YQPWY1
Project   ORT — Orch sandbox
Status    in_review
Priority  none
Due       -
Parent    -
Labels    -
Created   2026-12-10T19:48:09.960Z
Updated   2026-12-10T20:29:58.096Z

Description
# slugify mangles accents and leaves stray hyphens

`slugify` in `src/slug.js` is used for post URLs. Reproduction:

```js
slugify("Crème brûlée -- Day 2"); // "cr-me-br-l-e-day-2"   expected "creme-brulee-day-2"
slugify("  Hello, World!  ");     // "-hello-world-"          expected "hello-world"
postUrl(" Crème brûlée! ");       // "/posts/cr-me-br-l-e-"   expected "/posts/creme-brulee"
```

Fix `slugify`:

- letters with diacritics keep their base letter (`é` becomes `e`);
- runs of separators collapse into one hyphen;
- no hyphen at the start or the end; a text with no letters or digits gives `""`;
- digits are kept, and the existing behavior for non-string input (`slugify(42)` is `"42"`) does not change.

Add a regression test. Gate: `npm test`.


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
2026-12-10T20:13:42.664Z  user    You           -         **manager · triage · ab-manager** Chain: ab-manager, fixed by the user; a slugify defect with a reproduction, all decisions recorded, no grill needed.
2026-12-10T20:14:03.734Z  user    You           -         **scout · attempt 1 · ok** Дефект воспроизводится в коммите 00452a5 (ORT base): slugify = String(text).toLowerCase().replace(/[^a-z0-9]+/g,"-") — диакритика превращается в дефис, дефисы по краям не срезаются. Но в самом worktree (HEAD a2b1a64) нет src/slug.js, package.json и тестов, npm test падает с ENOENT; 00452a5 не предок HEAD. Фикс: normalize("NFD") + удаление ̀-ͯ, затем замена на дефис и trim ^-+|-+$; String(text) сохраняет slugify(42)="42". Регрессию добавить в test/slug.test.js. Подробности в docs/orch/ORT-11/research.md. Artifact: docs/orch/ORT-11/research.md (branch bb/orch-ort-11-env_ce33f7875p)
2026-12-10T20:14:12.573Z  user    You           -         **Run blocked** Run worktree (env_ce33f7875p, branch bb/orch-ort-11-env_ce33f7875p) is based on a2b1a64 "chore: sandbox", which contains only README.md and math.js and does not descend from 00452a5 (ORT base). src/slug.js, package.json and tests are missing, npm test fails with ENOENT. Fixing slugify would require recreating the library outside the task scope. Needs a worktree based on 00452a5 / main of ort-kit; then restart ORT-11.
2026-12-10T20:28:53.012Z  user    You           -         **manager · triage · ab-manager** Chain: ab-manager, fixed by the user; a defect with a reproduction and clear acceptance criteria, so no grill.
2026-12-10T20:29:08.887Z  user    You           -         **scout · attempt 1 · ok** Воспроизведено. Причина: в src/slug.js регэксп /[^a-z0-9]+/g превращает каждый не-ASCII символ в дефис и нет обрезки краёв. Фикс в одной строке: normalize("NFD"), удалить \p{M}, lowercase, заменить не-[a-z0-9]+ на "-", обрезать ведущие и хвостовые дефисы. В scratch-проверке все примеры из задачи дали ожидаемый результат, slugify(42) остаётся "42", postUrl чинится сам. Регрессионные тесты добавлять в test/slug.test.js. Исходники не менялись, артефакт: docs/orch/ORT-11/research.md. Artifact: docs/orch/ORT-11/research.md (branch bb/orch-ort-11-env_yznr3awykj)
2026-12-10T20:29:27.653Z  user    You           -         **planner · attempt 1 · ok** План в docs/orch/ORT-11/plan.md. Scope: src/slug.js и test/slug.test.js. Шаг 1 (RED): регрессионные тесты в test/slug.test.js на акценты, схлопывание разделителей, обрезку краёв, пустой результат, цифры, slugify(42) и postUrl. Шаг 2 (GREEN): в slugify добавить normalize("NFD"), удаление \p{M}, lowercase, замену [^a-z0-9]+ на "-" и обрезку крайних дефисов. Гейт: npm test. Вне scope: legacy-report.js, urls.js и транслитерация ß/Æ/ø/ł. Artifact: docs/orch/ORT-11/plan.md (branch bb/orch-ort-11-env_yznr3awykj)
2026-12-10T20:29:43.818Z  user    You           -         **worker · attempt 1 · ok** slugify исправлен в src/slug.js: NFD-нормализация, удаление \p{M}, lowercase, замена [^a-z0-9]+ на "-", обрезка крайних дефисов. В test/slug.test.js добавлено 5 регрессионных тестов (сначала RED на assertion-ошибках, затем GREEN). npm test: 12/12 passed, legacy-report зелёный. Изменены только файлы из scope, отклонений от плана нет. Артефакт: docs/orch/ORT-11/work.md. Artifact: docs/orch/ORT-11/work.md (branch bb/orch-ort-11-env_yznr3awykj)
2026-12-10T20:29:56.079Z  user    You           -         **reviewer · attempt 1 · ok** Diff stays within scope (src/slug.js, test/slug.test.js). The slugify fix (NFD, strip marks, collapse separators, trim edge hyphens) meets every acceptance criterion, and each has a regression test. npm test: 12/12 pass, legacy-report is green. No findings. Artifact: docs/orch/ORT-11/review.md. Artifact: docs/orch/ORT-11/review.md (branch bb/orch-ort-11-env_yznr3awykj)
2026-12-10T20:29:58.097Z  system  Orchestrator  -         Status changed to In Review by Orchestrator
