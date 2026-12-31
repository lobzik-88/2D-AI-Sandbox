# Licensing and notices (NOTICE)

**English** | [Русский](docs/ru/NOTICE.md)

2D AI Sandbox is a fork of [AI Town](https://github.com/a16z-infra/ai-town) (MIT).
The repository combines two licenses; the boundary is drawn per file.

## 1. AI Town code and materials — MIT

- License: **MIT**, `Copyright (c) 2023 a16z-infra` — full text in [LICENSE](LICENSE).
- Scope: every file whose path matches a file of the upstream `a16z-infra/ai-town`
  (including modified derivatives), plus `docs/UPSTREAM-README.md` (a copy of the upstream README).
- Exact list (213 files): [licenses/upstream-mit-files.txt](licenses/upstream-mit-files.txt).

## 2. Original 2D AI Sandbox work — PolyForm Noncommercial 1.0.0

- License: **PolyForm Noncommercial License 1.0.0** — full text in
  [LICENSE-NONCOMMERCIAL](LICENSE-NONCOMMERCIAL).
- Rightsholder: `Copyright (c) 2026 Mashkov G.O.` (mashkov.g.o@gmail.com, https://github.com/lobzik-88/2D-AI-Sandbox).
- **Required Notice:** `Copyright (c) 2026 Mashkov G.O. (mashkov.g.o@gmail.com)`
- Scope: original 2D AI Sandbox files not present in upstream AI Town
  (world mechanics, NPC logic, construction, votes, chronicle, map, UI, documentation, scripts, etc.).
- Exact list (191 files): [licenses/polyform-files.txt](licenses/polyform-files.txt).

### What is allowed for free

Any **non-commercial** purpose: personal use, entertainment, hobby, research,
experiment, study, non-profit organisations — provided the notices are kept
(the license text/URL and the `Required Notice`). You may copy, modify and distribute
(including forks) for these purposes. A patent license is granted.

### What is prohibited without permission

**Commercial use** — sale, paid services, integration into a commercial
product, earning revenue and any other profit-making — is allowed only with a separate
written permission of the rightsholder. Requests: [GitHub Issues](https://github.com/lobzik-88/2D-AI-Sandbox/issues),
[mashkov.g.o@gmail.com](mailto:mashkov.g.o@gmail.com) or [@lobzik-88](https://github.com/lobzik-88).

### Misc

- The license is provided "as is", without warranties and without liability of the authors.
- A global license granted to the recipient for one part does not extend to the other
  part: MIT code of AI Town may be used under MIT, original files only under
  PolyForm Noncommercial 1.0.0.
- Copies of the repository already distributed under MIT before this NOTICE appeared keep
  the MIT terms for their recipients — they cannot be revoked.
- The name and logo "2D AI Sandbox", as well as the original world name "СНТ Рассвет 2D", are not
  licensed: the licenses cover only code and materials. Common geographic
  names are not rights of the project and are not part of the license documents.
- The apple tree sprite (`public/assets/spritesheets/apple_tree.png`) comes from Pixel Village Pack v1 by lazydev (CC0 1.0, https://lazydev.dev).
- Third-party map/UI assets added 31.12.2026 (all licenses stored next to the files):
  - **Kenney Tiny Farm** — CC0 1.0, https://kenney.nl/assets/tiny-farm — selected plot/crop sprites in `public/assets/third-party/kenney_tiny-farm/` (`License.txt`).
  - **Pixel Trees — 10 Free Pixel Art Trees** by Riclmbr — CC0 1.0, https://riclmbr.itch.io/pixel-trees-10-free-pixel-art-trees — `public/assets/third-party/pixel_trees/home_apple_tree.png` (`LICENSE.txt`).
  - **Twemoji** 72×72 PNG graphics — CC-BY 4.0, https://github.com/jdecked/twemoji — selected icons in `public/assets/emoji/`; attribution: "Twemoji graphics © Twitter, Inc. and other contributors, licensed under CC-BY 4.0"; license text in `licenses/twemoji-CC-BY-4.0.txt`.
- When adding new files to the repository: if a file does not exist in upstream AI Town,
  it belongs to section 2 (PolyForm Noncommercial 1.0.0) and should be added to
  `licenses/polyform-files.txt`; when syncing with upstream, re-check both lists.
