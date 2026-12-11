Доработка 1/3 по ревью ORCH-13 (часть A). Правила те же: TDD (красный тест → фикс), без комментариев, heavy для тестов, коммиты локально, дерево чистое. Scope плана расширен решением пользователя: разрешены `components/runs/RunCard.tsx` и `test/runs-panel.test.tsx` (уже в test/**).

1. major — `engine/tools.ts:158-161`: tools Manager'а и retro берутся из текущих файлов; битый `profiles/*.yaml` → `tools: []` → идущий run встаёт при повторном резолве конфигурации Manager-треда. Исправь так, чтобы битый профиль не отнимал tools у Manager'а/retro идущего run'а (держать последний успешно загруженный результат или брать профиль из снимка активного run'а). Тест «Manager tools при битом профиле» через testing host (`resolveAgentConfiguration`).
2. minor — `engine/manager-spawn.ts:47`: список tools в промпте Manager'а строить из профиля (`input.role.tools`), а не из `MANAGER_TOOLS`.
3. minor — удалить неиспользуемый `RETRO_TOOLS` (`engine/retro/types.ts:28`); `MANAGER_TOOLS` убрать, если после п.2 он больше не нужен (кроме legacy-снимков — там оставь, если нужен).
4. minor — `components/runs/RunCard.tsx:78`: показать service tier в строке настроек шага, когда он задан; тест в `test/runs-panel.test.tsx`.
5. nit — `components/profiles/ProfilesPanel.tsx:25-28`: `selection.results` — ссылкой.
6. nit — `engine/profiles/load.ts:readSkillNames`: сверять skills по frontmatter `name:` из `SKILL.md`, а не по имени каталога.

В конце полный `heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`. Финальный отчёт одним сообщением: что сделано по пунктам, коммиты, проверки (exit, число тестов), `Red:`.
