# 2D AI Sandbox

Небольшая 2D-песочница, в которой живут LLM-персонажи: у каждого свой характер, память и — в планах — дела: инвентарь, огород, рыбалка, крафт, потребности и жильё. Человек заходит в мир и живёт рядом с ними.

**Видение:** «либо 2D Minecraft, либо мультяшный RimWorld» — компактный мир (масштаб Darwinia, не бесконечный Minecraft), 2D-браузер (PixiJS), без тяжёлого рендера. Мозги персонажей — локальные/внешние LLM (в перспективе — разные модели у разных NPC).

Проект вырос из спайка на форке [AI Town](https://github.com/a16z-infra/ai-town) (MIT, Convex + PixiJS).

## Статус

Ранний прототип (форк AI Town после спайка 17.12.2026): локальный мир на 5 NPC, русская локализация, человек-игрок, локальная LLM через OpenAI-совместимый прокси. Планы — [docs/ROADMAP.md](docs/ROADMAP.md).

## Что уже есть

- 5 NPC с профилями (характер, план), памятью (резюме разговоров, рефлексии, отношения) и диалогами на русском; LLM — одна локальная модель на всех через nginx-прокси (`llm-proxy.conf`).
- Человек-игрок: вход по имени, ходьба, чат, приглашение NPC в разговор (можно пригласить занятого — его прежний разговор закрывается, незавершённые LLM-вызовы не рвутся).
- Фиксы спайка: работа по LAN без secure-context (`src/uuid.ts` — fallback для `crypto.randomUUID`), idle-таймаут 15 мин с обновлением `lastInput` на любом вводе, `admin.resetWorld`, русские промпты/профили/UI.
- Convex-бэкенд в Docker (self-hosted), Vite-фронт, карта 45×32 из `data/gentle.js`, персонажи в `data/characters.ts`.

## Быстрый старт (локально)

Нужны Node >= 22 (требование `convex` 1.51) и Docker с compose.

1. `docker compose up -d backend dashboard llm-proxy` — Convex (:3210/:3211), dashboard (:6791), прокси LLM (:8099; поправьте `llm-proxy.conf` под свои порты llama.cpp).
2. Ключ администратора: `docker compose exec backend ./generate_admin_key.sh`; создайте `.env.local`:
   ```
   CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210
   CONVEX_SELF_HOSTED_ADMIN_KEY="<admin-key>"
   VITE_CONVEX_URL=http://localhost:3210
   ```
   (если играть с другого компьютера — в `VITE_CONVEX_URL` LAN-IP: его читает браузер.)
3. `npm ci`
4. `npx convex dev --once` — деплой функций; затем `npx convex run init` — создать мир.
5. LLM (OpenAI-совместимые chat + embeddings, например llama.cpp):
   ```
   npx convex env set LLM_API_URL http://host.docker.internal:8099
   npx convex env set LLM_MODEL <модель>
   npx convex env set LLM_EMBEDDING_MODEL <модель эмбеддингов>
   npx convex env set LLM_DISABLE_THINKING 1   # для reasoning-моделей (Gemma 4 и т.п.)
   ```
6. Фронт: `npm run dev:frontend` → http://localhost:5173/ai-town/.

`gpu-window.sh` — обвязка конкретного сервера (llama.cpp в окне GPU-очереди), для локального запуска не нужна.

## Структура

- `convex/` — бэкенд Convex: движок мира (`aiTown/`), агенты и память (`agent/`).
- `src/` — фронтенд React + PixiJS.
- `data/` — карта, персонажи, ассеты.
- `docs/ROADMAP.md` — дорожная карта.
- `ARCHITECTURE.md` — описание архитектуры AI Town (upstream); полный upstream-README — `docs/UPSTREAM-README.md`.

## Лицензия

MIT — см. [LICENSE](LICENSE) (форк [a16z-infra/ai-town](https://github.com/a16z-infra/ai-town)).
