Доработка 2/3 по повторному ревью ORCH-13A. Правила те же (TDD, без комментариев, heavy, локальные коммиты, чистое дерево).

1. major — `engine/tools.ts:162-165`: Manager на legacy-run'е (снимок до миграции, `tools: []` у manager в legacy-ветке) теряет все tools, т.к. `snapshot?.ok` делает его source и fallback не срабатывает. Брать tools Manager'а из снимка только если снимок не legacy (есть `roleProfiles`); иначе — текущая или последняя успешная загрузка. Тест: legacy-снимок у активного run'а, `resolveAgentConfiguration({ role: "manager" })` → tools текущего профиля.
2. `profiles/Profiles.md`: одна строка-ограничение — после рестарта плагина с битым профилем retro стартует без tools, пока профиль не исправлен.

В конце полный `heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`. Отчёт одним сообщением: что сделано, коммит, проверки, `Red:`.
