## Parent

ORCH-1

## What to build

Добавляются полные цепочки и guard переходов. Новые роли: `planner`, `worker` (TDD по плану) и `reviewer` (проверяет diff против плана и acceptance). В `Profiles.md` описаны цепочки:

| Цепочка | Роли |
|---|---|
| oneshot | scout → planner → worker → shipper → watcher |
| implement / bugfix | scout → planner → worker → reviewer → shipper → watcher |

Shipper и watcher пока заглушки, их делает отдельный тикет.

Плагин отклоняет переход, которого нет в `Profiles.md`, и возвращает список разрешённых. Он считает доработки — переходы назад по цепочке. Четвёртая доработка в одной петле переводит run в blocked и ставит карточку в Needs you.

Есть защита от сбоев:
- саб-тред ушёл в idle или failed без report → шаг failed, Manager получает сообщение, засчитывается доработка;
- повторный report и report от треда вне run отклоняются.

## Acceptance criteria

- [ ] Тест: в implement переход worker → shipper отклоняется со списком разрешённых, состояние run не меняется, в журнале событие `transition_rejected`.
- [ ] Тест: reviewer → worker засчитывается как доработка.
- [ ] Тест: четвёртая доработка при `max_rework: 3` переводит run в blocked и создаёт карточку Needs you.
- [ ] Тест: idle без report — шаг failed, Manager уведомлён.
- [ ] Тест: дубль report и чужой report отклоняются.
- [ ] Тест на поставляемые профили: в каждой цепочке, кроме research, есть planner; в implement запрещён worker → shipper.
- [ ] При битых профилях (ошибка загрузки) новый run не стартует, ошибка возвращается Manager'у; уже идущие run'ы продолжают на версии профиля, с которой стартовали (истории 39–40 спеки, перенесены из ORCH-3 решением пользователя 2026-12-09).

## Blocked by

- ORCH-3

