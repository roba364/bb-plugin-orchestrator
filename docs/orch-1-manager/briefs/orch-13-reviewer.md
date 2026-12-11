Ты — reviewer тикета ORCH-13 «Role profiles and per-role models chosen by A/B tests» (часть A) эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние (разрешены чтение, git log/diff/show, тесты через heavy). Живой GitHub не используй, искусственную нагрузку не запускай.

## Вход
- Diff: `git diff 0ead9df..HEAD` (93e46aa, b02e294; 127 файлов, много — миграция фикстур).
- План-контракт: `docs/orch/ORCH-13/plan.md` (0ead9df), раздел «Часть A» (A1–A9), seams 1, 2, 5, AC1, AC5, AC7. Часть B (`engine/ab`, `eval`, CLI ab) — тикет ORCH-22, её отсутствие не находка.
- Решения: `bb tasks get ORCH-13` (два комментария ORCH-MANAGER). writes:false — только бриф; artifact/verdict/long_lived остаются во frontmatter; саб-агенты только формат+загрузчик; профили пока на текущих моделях, selection pending.
- Отклонения worker'а: `engine/spawn-role.ts` не создан (изменена только передача настроек в tools.ts); у manager.md и retro.md frontmatter убран целиком; legacy-снимки грузятся по старому frontmatter (фикстура `test/fixtures/legacy-snapshot`); known-tools вынесены в `engine/profiles/known-tools.ts`; worker не гонял полный набор после правки `usage.test.ts`.

## Проверь
1. Загрузчик: все обязательные поля (provider, model, reasoning, skills, tools, writes, selection) → понятная ошибка; неизвестные ключи, reasoning, service_tier, skill без каталога, неизвестный tool, роль без yaml / yaml без роли, саб-агент без родителя. Битый профиль не роняет уже идущий run.
2. Применение — реально, не по чтению файлов: threads.spawn роли/Manager'а/retro получает provider/model/reasoningLevel/serviceTier профиля (без service_tier — ключа нет); `bb.agents.configure` даёт tools и skills из профиля только нужной роли; неизвестный run/нечитаемый снимок → пусто (fail closed); retro-поток и Manager не потеряли свои tools после перехода (сверь с поведением до 0ead9df: Manager-tools, 4 retro-tools ORCH-21, orch_report/orch_gate у ролей).
3. Снимок и версия: тексты yaml в снимке run'а, fingerprint/profile_version меняются при изменении профиля; старые снимки (до миграции) грузятся, идущие run'ы и retro-метрики по старым run'ам не ломаются.
4. Profiles.md / README: формат и таблица «чем обеспечено ограничение» честные (writes:false — только бриф; tools — только orch_*).
5. Вкладка Profiles и settings шага: tier, tools, selection.
6. Тесты проверяют поведение на seam; нет комментариев в нашем коде; нет выхода за scope.
Прогони `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`, `npm run check:bundle`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, конкретный сценарий отказа, предлагаемое исправление. Не придумывай находки ради количества.
