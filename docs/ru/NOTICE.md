# Лицензирование и уведомления (NOTICE)

**Русский** | [English](../../NOTICE.md)

2D AI Sandbox — форк [AI Town](https://github.com/a16z-infra/ai-town) (MIT).
Репозиторий сочетает две лицензии; граница проведена по файлам.

## 1. Код и материалы AI Town — MIT

- Лицензия: **MIT**, `Copyright (c) 2023 a16z-infra` — полный текст в [LICENSE](../../LICENSE).
- Область: все файлы, путь которых совпадает с файлами апстрима `a16z-infra/ai-town`
  (включая изменённые производные), а также `docs/UPSTREAM-README.md` (копия README апстрима).
- Точный список (213 файлов): [licenses/upstream-mit-files.txt](../../licenses/upstream-mit-files.txt).

## 2. Оригинальные наработки 2D AI Sandbox — PolyForm Noncommercial 1.0.0

- Лицензия: **PolyForm Noncommercial License 1.0.0** — полный текст в
  [LICENSE-NONCOMMERCIAL](../../LICENSE-NONCOMMERCIAL).
- Правообладатель: `Copyright (c) 2026 Mashkov G.O.` (mashkov.g.o@gmail.com, https://github.com/lobzik-88/2D-AI-Sandbox).
- **Required Notice:** `Copyright (c) 2026 Mashkov G.O. (mashkov.g.o@gmail.com)`
- Область: оригинальные файлы 2D AI Sandbox, отсутствующие в апстриме AI Town
  (механики мира, NPC-логика, стройка, голосования, хроника, карта, UI, документация, скрипты и т.д.).
- Точный список (191 файлов): [licenses/polyform-files.txt](../../licenses/polyform-files.txt).

### Что разрешено бесплатно

Любая **некоммерческая** цель: личное использование, развлечение, хобби, исследование,
эксперимент, учёба, некоммерческие организации — при условии сохранения уведомлений
(текст/URL лицензии и `Required Notice`). Можно копировать, изменять и распространять
(включая форки) для этих целей. Патентная лицензия предоставляется.

### Что запрещено без разрешения

**Коммерческое использование** — продажа, платные сервисы, интеграция в коммерческий
продукт, получение дохода и иное извлечение прибыли — допускается только по отдельному
письменному разрешению правообладателя. Запрос: [GitHub Issues](https://github.com/lobzik-88/2D-AI-Sandbox/issues),
[mashkov.g.o@gmail.com](mailto:mashkov.g.o@gmail.com) или [@lobzik-88](https://github.com/lobzik-88).

### Прочее

- Лицензия предоставляется «как есть» (as is), без гарантий и ответственности авторов.
- Глобальная лицензия, переданная получателю одной из частей, не распространяется на другую
  часть: MIT-код AI Town можно использовать на условиях MIT, оригинальные файлы — только на
  условиях PolyForm Noncommercial 1.0.0.
- Копии репозитория, уже распространённые под MIT до появления этого NOTICE, сохраняют
  условия MIT для получателей — отозвать их нельзя.
- Название и логотип «2D AI Sandbox», а также оригинальное название мира «СНТ Рассвет 2D» не
  лицензируются: лицензии покрывают только код и материалы. Общеупотребительные географические
  названия правами проекта не являются и в лицензионные документы не входят.
- Спрайт яблони (`public/assets/spritesheets/apple_tree.png`) взят из пака Pixel Village Pack v1 by lazydev (CC0 1.0, https://lazydev.dev).
- Сторонние ассеты карты/UI, добавленные 31.12.2026 (лицензии лежат рядом с файлами):
  - **Kenney Tiny Farm** — CC0 1.0, https://kenney.nl/assets/tiny-farm — выбранные спрайты грядок/культур в `public/assets/third-party/kenney_tiny-farm/` (`License.txt`).
  - **Pixel Trees — 10 Free Pixel Art Trees** от Riclmbr — CC0 1.0, https://riclmbr.itch.io/pixel-trees-10-free-pixel-art-trees — `public/assets/third-party/pixel_trees/home_apple_tree.png` (`LICENSE.txt`).
  - **Twemoji** 72×72 PNG — CC-BY 4.0, https://github.com/jdecked/twemoji — выбранные иконки в `public/assets/emoji/`; атрибуция: "Twemoji graphics © Twitter, Inc. and other contributors, licensed under CC-BY 4.0"; текст лицензии — `licenses/twemoji-CC-BY-4.0.txt`.
- При добавлении новых файлов в репозиторий: если файл не существует в апстриме AI Town,
  он относится к разделу 2 (PolyForm Noncommercial 1.0.0) и его следует внести в
  `licenses/polyform-files.txt`; при синхронизации с апстримом — сверять оба списка.
