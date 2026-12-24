#!/usr/bin/env python3
"""
Детерминированный сборщик хроники 2D AI Sandbox (без LLM-вызовов).

Читает события/мир/память из Convex (через `convex data`), собирает markdown-главы:
  - мысли и значимые действия NPC из decision-событий;
  - системные вехи (стройки, новости, голосования, сделки, записки, вклады);
  - ОДНУ сводку на разговор из memories (без полных диалогов).

Главы привязаны к стройкам: новая глава начинается на завершении стройки
(`town_hall_news`, `social_work_completed`). Глава 1 — старт.

Запуск из корня репозитория:
    python3 scripts/chronicle.py                 # все главы текущей симуляции
    python3 scripts/chronicle.py --sim 1         # номер симуляции в заголовках/папке
    python3 scripts/chronicle.py --since 1798050802669
    python3 scripts/chronicle.py --out chronicle
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path

MSK = timezone(timedelta(hours=3))
REPO = Path(__file__).resolve().parents[1]
CONVEX_BIN = REPO / "node_modules" / ".bin" / "convex"


def convex_data(table: str, limit: int = 20000, order: str = "asc") -> list[dict]:
    cmd = [
        str(CONVEX_BIN),
        "data",
        table,
        "--limit",
        str(limit),
        "--order",
        order,
        "--format",
        "json",
    ]
    env = os.environ.copy()
    node_bin = Path.home() / ".hermes" / "tools" / "node-26.12.1-linux-x64" / "bin"
    if node_bin.exists():
        env["PATH"] = f"{node_bin}:{env.get('PATH', '')}"
    out = subprocess.run(cmd, cwd=REPO, env=env, capture_output=True, text=True, check=True)
    text = out.stdout.strip()
    if not text:
        return []
    # convex data сериализует bytes как Bytes("..."), это не валидный JSON.
    text = re.sub(r'Bytes\("([^"]*)"\)', r'"\1"', text)
    return json.loads(text)


def ts_ms(dt_str: str | None) -> int | None:
    if not dt_str:
        return None
    try:
        return int(dt_str)
    except ValueError:
        pass
    try:
        dt = datetime.fromisoformat(dt_str.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() * 1000)
    except ValueError:
        raise SystemExit(f"Не понял время: {dt_str!r} (нужен ISO или unix ms)")


def fmt_time(t: int) -> str:
    return datetime.fromtimestamp(t / 1000, MSK).strftime("%H:%M")


def fmt_date(t: int) -> str:
    return datetime.fromtimestamp(t / 1000, MSK).strftime("%d.%m.%Y")


def fmt_dt(t: int) -> str:
    return datetime.fromtimestamp(t / 1000, MSK).strftime("%d.%m.%Y %H:%M МСК")


def clean(s: str, limit: int | None = None) -> str:
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    if limit and len(s) > limit:
        s = s[: limit - 1].rstrip() + "…"
    return s


class Names:
    def __init__(self, player_descriptions: list[dict], world: dict):
        self.by_player: dict[str, str] = {}
        for p in player_descriptions:
            pid = p.get("playerId")
            if pid:
                self.by_player[pid] = p.get("name") or pid
        for p in world.get("players") or []:
            pid = p.get("id")
            if pid and pid not in self.by_player:
                self.by_player[pid] = pid

    def name(self, actor: str | None) -> str:
        if not actor or actor in ("system", "treasury"):
            return "Город"
        return self.by_player.get(actor, actor)


def extract_decision(payload: dict) -> tuple[str | None, list[dict]]:
    raw = payload.get("rawReply")
    if not isinstance(raw, str):
        return None, []
    try:
        parsed = json.loads(raw)
    except Exception:
        return None, []
    if not isinstance(parsed, dict):
        return None, []
    acts = parsed.get("actions")
    if not isinstance(acts, list):
        return None, []
    thought = None
    rest: list[dict] = []
    for a in acts:
        if not isinstance(a, dict):
            continue
        if a.get("type") == "record_thought" and a.get("text") and thought is None:
            thought = clean(a.get("text"))
        else:
            rest.append(a)
    return thought, rest


ACTION_LABELS = {
    "gather_node": "добывает ресурс",
    "fish": "рыбачит",
    "plant_seed": "сажает семена",
    "water_plot": "поливает грядку",
    "harvest_plot": "собирает урожай",
    "steal_crop": "крадёт урожай",
    "eat": "ест",
    "shop": "идёт в лавку",
    "craft": "мастерит",
    "equip": "берёт инструмент в руку",
    "unequip": "убирает инструмент",
    "talk": "заводит разговор",
    "talk_accept": "принимает разговор",
    "talk_decline": "отклоняет разговор",
    "mill_load": "работает у мельницы",
    "mill_take": "забирает муку",
    "mill_steal": "крадёт муку",
    "collect_water": "набирает воду",
    "experiment": "ставит опыт",
    "pick_up": "поднимает предмет",
    "drop": "выбрасывает предмет",
    "buy_land": "покупает участок",
    "build_house": "строит дом",
    "steal": "крадёт урожай",
    "harvest": "собирает урожай",
    "water": "поливает грядку",
}

# Эти действия уже отражены отдельными событиями (input/system) или шумны.
SKIP_ACTION_SUMMARY = {
    "record_thought",
    "move",
    "wait",
    "read_note",
    "activity",
    "post_note",
    "remove_note",
    "build_deposit",
    "vote",
    "talk",
    "talk_accept",
    "talk_decline",
    "trade_open",
    "trade_accept",
    "trade_decline",
    "trade_offer",
    "trade_confirm",
    "trade_cancel",
    "trade_sell",
}


def describe_actions(actions: list[dict], names: Names) -> list[str]:
    out: list[str] = []
    counts: Counter[str] = Counter()
    for a in actions:
        t = a.get("type")
        if not t or t in SKIP_ACTION_SUMMARY:
            continue
        if t == "talk":
            continue
        label = ACTION_LABELS.get(t)
        if not label:
            label = str(t)
        if t == "shop":
            label = "торгует в лавке"
        counts[label] += 1
    for label, n in counts.items():
        out.append(f"{label}×{n}" if n > 1 else label)
    return out


def load_data(since: int | None):
    events = convex_data("events", limit=10000, order="asc")
    worlds = convex_data("worlds", limit=5, order="desc")
    memories = convex_data("memories", limit=5000, order="asc")
    player_descriptions = convex_data("playerDescriptions", limit=100, order="asc")
    agent_descriptions = convex_data("agentDescriptions", limit=100, order="asc")
    if not worlds:
        raise SystemExit("Нет мира в таблице worlds")
    world = worlds[0]
    if since is not None:
        events = [e for e in events if (e.get("t") or 0) >= since]
        memories = [m for m in memories if (m.get("_creationTime") or 0) >= since]
    return events, world, memories, player_descriptions, agent_descriptions


def build_memories_section(memories: list[dict], names: Names) -> list[dict]:
    """Одна сводка на разговор: memories type=conversation, dedupe по conversationId."""
    groups: dict[str, list[dict]] = defaultdict(list)
    for m in memories:
        data = m.get("data") or {}
        if data.get("type") != "conversation":
            continue
        cid = str(data.get("conversationId") or m.get("_id") or "?")
        groups[cid].append(m)
    items = []
    for cid, rows in groups.items():
        rows.sort(key=lambda x: x.get("_creationTime") or 0)
        m = rows[-1]
        desc = clean(m.get("description") or "")
        t = int(m.get("_creationTime") or 0)
        items.append({"t": t, "kind": "dialogue", "cid": cid, "text": desc, "saves": len(rows)})
    return items


def build_chapter_items(
    events: list[dict],
    memories: list[dict],
    world: dict,
    names: Names,
) -> tuple[list[dict], list[list[int]]]:
    """Вернуть (все элементы хроники, границы глав в индексах элементов? -> отдельно)."""
    # Собираем элементы с t, chapter-независимо; главы режем по milestone t.
    items: list[dict] = []
    # Сначала системные/игровые события, кроме шума.
    invite_by_id: dict[str, dict] = {}
    ballots_by_id: dict[str, dict] = {}
    for b in [((world.get("voting") or {}).get("ballot")), ((world.get("voting") or {}).get("previous"))]:
        if isinstance(b, dict) and b.get("id"):
            ballots_by_id[b["id"]] = b
    site_names = {c.get("id"): c.get("name") or c.get("id") for c in (world.get("constructions") or [])}

    for e in events:
        t = int(e.get("t") or 0)
        kind = e.get("kind") or ""
        actor = e.get("actor") or "system"
        who = names.name(actor)
        try:
            payload = json.loads(e.get("payload") or "{}")
        except Exception:
            payload = {}
        if not isinstance(payload, dict):
            payload = {}

        if kind == "decision":
            thought, acts = extract_decision(payload)
            if thought:
                items.append({"t": t, "kind": "thought", "who": who, "text": thought})
            desc = describe_actions(acts, names)
            if desc:
                items.append({"t": t, "kind": "actions", "who": who, "text": "; ".join(desc)})

        elif kind == "input":
            name = payload.get("name")
            args = payload.get("args") if isinstance(payload.get("args"), dict) else {}
            ok = payload.get("ok", True)
            if not ok:
                continue
            if name == "postNote":
                txt = clean(args.get("text") or "")
                if txt:
                    items.append({"t": t, "kind": "note", "who": who, "text": txt})
            elif name == "buildDeposit":
                pass  # отдельное системное событие build_deposit
            elif name == "vote":
                bid = str(args.get("ballotId") or "")
                opt = str(args.get("optionId") or "")
                ballot = ballots_by_id.get(bid)
                label = opt
                q = ""
                if ballot:
                    q = ballot.get("question") or ""
                    for o in ballot.get("options") or []:
                        if o.get("id") == opt:
                            label = o.get("label") or opt
                items.append({"t": t, "kind": "vote", "who": who, "text": f"голосует «{label}»" + (f" ({q})" if q else "")})

        elif kind == "build_deposit":
            acc = payload.get("accepted") or {}
            parts = []
            if acc.get("sticks"):
                parts.append(f"палок {acc['sticks']}")
            if acc.get("stones"):
                parts.append(f"камней {acc['stones']}")
            if acc.get("gold"):
                parts.append(f"золота {acc['gold']}")
            ret = payload.get("returned") or {}
            ret_parts = []
            for key, label in (("sticks", "палки"), ("stones", "камни"), ("gold", "золото")):
                if ret.get(key):
                    ret_parts.append(f"{label} {ret[key]}")
            site = site_names.get(payload.get("siteId"), payload.get("siteId") or "стройка")
            if parts:
                txt = f"вносит в стройку ({site}): {', '.join(parts)}"
                if ret_parts:
                    txt += f"; возвращено: {', '.join(ret_parts)}"
                items.append({"t": t, "kind": "deposit", "who": who, "text": txt})

        elif kind == "note_posted":
            pass  # текст берём из input postNote
        elif kind == "note_removed":
            items.append({"t": t, "kind": "note_removed", "who": who, "text": "снимает свою записку с доски"})
        elif kind == "note_read":
            pass

        elif kind == "trade_invited":
            inv = str(payload.get("inviteId") or "")
            invite_by_id[inv] = {"actor": actor, "toId": payload.get("toId"), "kind": payload.get("kind") or "trade"}
            to = names.name(payload.get("toId"))
            kindt = "подарок" if (payload.get("kind") or "trade") == "gift" else "обмен"
            items.append({"t": t, "kind": "trade", "who": who, "text": f"предлагает {to} {kindt}"})
        elif kind == "trade_invite_declined":
            inv = invite_by_id.get(str(payload.get("inviteId") or ""), {})
            giver = names.name(inv.get("actor"))
            kindt = "подарок" if inv.get("kind") == "gift" else "обмен"
            items.append({"t": t, "kind": "trade", "who": who, "text": f"отклоняет {kindt} от {giver}"})
        elif kind == "trade_invite_accepted":
            inv = invite_by_id.get(str(payload.get("inviteId") or ""), {})
            giver = names.name(inv.get("actor"))
            kindt = "подарок" if inv.get("kind") == "gift" else "обмен"
            items.append({"t": t, "kind": "trade", "who": who, "text": f"принимает {kindt} от {giver}"})
        elif kind == "trade_expired":
            a = names.name(payload.get("aId"))
            b = names.name(payload.get("bId"))
            items.append({"t": t, "kind": "trade", "who": "Город", "text": f"сделка {a} ↔ {b} истекла"})

        elif kind == "town_hall_news":
            items.append({"t": t, "kind": "milestone", "who": "Город", "text": clean(payload.get("text") or "Ратуша возведена")})
        elif kind == "social_work_completed":
            k = payload.get("kind") or "стройка"
            items.append({"t": t, "kind": "milestone", "who": "Город", "text": f"завершена общественная стройка: {k}"})
        elif kind == "mechanic_unlock":
            ms = payload.get("unlockedMechanics") or []
            if ms:
                items.append({"t": t, "kind": "milestone", "who": "Город", "text": f"открыты механики: {', '.join(map(str, ms))}"})
        elif kind == "mechanic_news":
            items.append({"t": t, "kind": "milestone", "who": "Город", "text": clean(payload.get("text") or "новость о механике")})
        elif kind == "vote_started":
            q = payload.get("question") or ""
            opts = payload.get("options") or []
            labels = []
            ballot = ballots_by_id.get(str(payload.get("ballotId") or ""))
            if ballot and isinstance(ballot.get("options"), list):
                opts = ballot.get("options")
            if isinstance(opts, list):
                for o in opts:
                    if isinstance(o, dict):
                        labels.append(str(o.get("label") or o.get("id")))
                    else:
                        labels.append(str(o))
            text = "стартует голосование"
            if q:
                text += f": {q}"
            if labels:
                text += f" (варианты: {', '.join(labels)})"
            items.append({"t": t, "kind": "milestone", "who": "Город", "text": text})
        elif kind == "treasury_social_work":
            amt = payload.get("amount") or payload.get("gold")
            items.append({"t": t, "kind": "treasury", "who": "Город", "text": f"казна оплачивает общественную работу" + (f" ({amt} зол.)" if amt else "")})
        elif kind == "fishing_spot_cooldown":
            items.append({"t": t, "kind": "fishing", "who": who, "text": f"рыбное место {payload.get('spotId')} уходит на КД"})

    # Диалоги — по одной сводке на разговор.
    items.extend(build_memories_section(memories, names))

    # Для памяти: некоторые conversation-сводки могли быть созданы до since, уже отфильтровано.
    items = [it for it in items if it.get("t")]
    items.sort(key=lambda x: (x["t"], {"thought": 0, "actions": 1, "dialogue": 2}.get(x["kind"], 3)))
    # Убираем подряд идущие точные повторы одного автора в пределах 2 минут
    # (например, пачку «снимает свою записку» или одинаковые мысли).
    deduped: list[dict] = []
    last_seen: dict[tuple, int] = {}
    for it in items:
        key = (it.get("kind"), it.get("who"), it.get("text"))
        prev = last_seen.get(key)
        if prev is not None and it["t"] - prev <= 120_000:
            continue
        last_seen[key] = it["t"]
        deduped.append(it)
    items = deduped

    # Границы глав: старт + завершения строек. town_hall_news / social_work_completed.
    boundary_ts: list[tuple[int, str]] = []
    for e in events:
        k = e.get("kind") or ""
        if k not in ("town_hall_news", "social_work_completed"):
            continue
        t = int(e.get("t") or 0)
        try:
            payload = json.loads(e.get("payload") or "{}")
        except Exception:
            payload = {}
        if k == "town_hall_news":
            boundary_ts.append((t, "Ратуша построена"))
        else:
            kind = payload.get("kind") if isinstance(payload, dict) else None
            title = {"mill": "Мельница восстановлена", "boards": "Доски объявлений"}.get(kind, f"Стройка завершена: {kind or ''}".strip())
            boundary_ts.append((t, title))
    # если один и тот же момент — одна граница
    boundary_ts = sorted(set(boundary_ts))
    if boundary_ts:
        boundaries = [boundary_ts[0][0]] + [t for t, _ in boundary_ts[1:]]
    else:
        boundaries = []
    return items, boundary_ts


def write_chapters(
    items: list[dict],
    boundary_ts: list[tuple[int, str]],
    world: dict,
    names: Names,
    player_descriptions: list[dict],
    agent_descriptions: list[dict],
    events: list[dict],
    memories_count: int,
    sim: int,
    out_dir: Path,
) -> dict:
    sim_dir = out_dir / f"simulation-{sim}"
    sim_dir.mkdir(parents=True, exist_ok=True)
    if not items:
        raise SystemExit("Нет событий для хроники")
    start_t = min(it["t"] for it in items)
    end_t = max(it["t"] for it in items)

    # Границы: каждая milestone-стройка начинает следующую главу.
    bts = sorted(set(t for t, _ in boundary_ts))
    # если завершение раньше старта (не должно), игнорируем
    bts = [t for t in bts if t > start_t]
    chapter_starts = [start_t] + bts
    chapter_titles = ["Старт"] + [title for t, title in sorted(set(boundary_ts)) if t in bts]
    # дедупликация названий/стартов при равенстве
    seen = set()
    cs, ct = [], []
    for st, title in zip(chapter_starts, chapter_titles):
        if st in seen:
            continue
        seen.add(st)
        cs.append(st)
        ct.append(title)
    chapter_starts, chapter_titles = cs, ct

    # Состояние мира сейчас
    city = world.get("cityName")
    voting = world.get("voting") or {}
    ballot = voting.get("ballot") if isinstance(voting.get("ballot"), dict) else None
    constr = world.get("constructions") or []
    th = next((c for c in constr if c.get("id") == "town_hall"), None)
    th_pct = 0
    if th:
        th_pct = min(100, int((th.get("progressMs") or 0) / (th.get("durationMs") or 1) * 100))
    cast_lines = []
    pd_by_player = {p.get("playerId"): p for p in player_descriptions}
    # связь agentId -> playerId по world.agents
    agent_player = {a.get("id"): a.get("playerId") for a in (world.get("agents") or []) if isinstance(a, dict)}
    for ad in agent_descriptions:
        pid = agent_player.get(ad.get("agentId"))
        name = names.name(pid) if pid else ad.get("agentId")
        ident = clean(ad.get("identity") or "")
        plan = clean(ad.get("plan") or "")
        if ident:
            prefix = f"{name} — "
            if ident.startswith(prefix):
                ident = ident[len(prefix):]
            cast_lines.append(f"- **{name}** — {ident}" + (f" Цель: {plan}" if plan else ""))
    for p in player_descriptions:
        if p.get("playerId") not in agent_player.values():
            txt = clean(p.get("description") or "")
            if txt:
                cast_lines.append(f"- **{p.get('name')}** (человек) — {txt}")

    world_summary = []
    if city:
        world_summary.append(f"- Город: **{city}**")
    else:
        world_summary.append("- Город: название ещё не выбрано")
    world_summary.append(
        f"- Ратуша: {'построена' if th and th.get('status') == 'completed' else 'строится'} ({th_pct}%)"
    )
    if world.get("unlockedMechanics"):
        world_summary.append(f"- Открытые механики: {', '.join(world.get('unlockedMechanics') or [])}")
    else:
        world_summary.append("- Открытые механики: пока нет")
    if ballot:
        opts = ", ".join(o.get("label", o.get("id", "?")) for o in (ballot.get("options") or []))
        world_summary.append(
            f"- Голосование: «{ballot.get('question', '?')}» — статус {ballot.get('status', '?')}, варианты: {opts}"
        )
    world_summary.append(
        f"- Игроков: {len(world.get('players') or [])} (NPC: {len(agent_descriptions)}, человек: {sum(1 for p in world.get('players') or [] if p.get('human'))})"
    )
    world_summary.append(f"- Казна: {((world.get('council') or {}).get('gold') if isinstance(world.get('council'), dict) else world.get('council')) or 0} зол.")

    state_chapters = []
    for idx, (st, title) in enumerate(zip(chapter_starts, chapter_titles), start=1):
        en = chapter_starts[idx] if idx < len(chapter_starts) else None
        is_last = idx == len(chapter_starts)
        if en is None:
            ch_items = [it for it in items if it["t"] >= st]
            status = "в работе"
        else:
            ch_items = [it for it in items if st <= it["t"] < en]
            status = "завершена"
        # Для последней главы диапазон до конца
        if is_last:
            period = f"{fmt_dt(min(it['t'] for it in ch_items))} — продолжается (срез {fmt_dt(end_t)})" if ch_items else fmt_dt(st)
        else:
            last_t = max((it["t"] for it in ch_items), default=st)
            period = f"{fmt_dt(min(it['t'] for it in ch_items))} — {fmt_dt(last_t)}" if ch_items else fmt_dt(st)

        lines: list[str] = []
        lines.append(f"# Симуляция {sim} · Глава {idx}. {title}")
        lines.append("")
        lines.append(f"**Статус:** {status}  ")
        lines.append(f"**Период:** {period}  ")
        lines.append(f"**Элементов хроники в главе:** {len(ch_items)} (срез на {fmt_dt(end_t)})")
        lines.append("")

        if idx == 1:
            lines.append("## Состав города")
            lines.extend(cast_lines)
            lines.append("")
            lines.append("## Мир на момент среза")
            lines.extend(world_summary)
            lines.append("")

        # Мини-статистика
        kinds = Counter(it["kind"] for it in ch_items)
        stats = []
        if kinds.get("thought"):
            stats.append(f"мыслей: {kinds['thought']}")
        if kinds.get("dialogue"):
            stats.append(f"разговоров (сводок): {kinds['dialogue']}")
        if kinds.get("note"):
            stats.append(f"записок: {kinds['note']}")
        if kinds.get("deposit"):
            stats.append(f"вкладов в стройку: {kinds['deposit']}")
        if kinds.get("trade"):
            stats.append(f"сделок/подарков: {kinds['trade']}")
        if stats:
            lines.append("**В главе:** " + "; ".join(stats) + ".")
            lines.append("")

        lines.append("## Хроника")
        lines.append("")
        current_day = None
        for it in ch_items:
            day = fmt_date(it["t"])
            if day != current_day:
                current_day = day
                lines.append(f"### {day}")
                lines.append("")
            tm = fmt_time(it["t"])
            k = it["kind"]
            if k == "thought":
                lines.append(f"- `{tm}` 💭 **{it['who']}:** «{it['text']}»")
            elif k == "actions":
                lines.append(f"- `{tm}` 🛠 {it['who']}: {it['text']}")
            elif k == "note":
                lines.append(f"- `{tm}` 📝 **{it['who']}** (доска): «{it['text']}»")
            elif k == "deposit":
                lines.append(f"- `{tm}` 🏗 **{it['who']}** {it['text']}")
            elif k == "trade":
                lines.append(f"- `{tm}` 🤝 **{it['who']}** {it['text']}")
            elif k == "vote":
                lines.append(f"- `{tm}` 🗳 **{it['who']}** {it['text']}")
            elif k == "milestone":
                lines.append(f"- `{tm}` 🏛 **{it['text']}**")
            elif k == "dialogue":
                text = it["text"]
                m = re.match(
                    r"Conversation with (.+?) at (\d{1,2}/\d{1,2}/\d{4}, \d{1,2}:\d{2}:\d{2} [AP]M):\s*(.*)",
                    text,
                    re.S,
                )
                if m:
                    text = f"Разговор с {m.group(1)}: {clean(m.group(3))}"
                lines.append(f"- `{tm}` 💬 {text}")
            elif k == "fishing":
                lines.append(f"- `{tm}` 🎣 **{it['who']}**: {it['text']}")
            else:
                lines.append(f"- `{tm}` **{it['who']}**: {it['text']}")
        if not ch_items:
            lines.append("- *(событий в главе пока нет)*")
        lines.append("")

        filename = f"chapter-{idx:02d}-{re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-') or 'chapter'}.md"
        # русские названия -> простой slug по индексу, стабильнее
        filename = f"chapter-{idx:02d}.md"
        (sim_dir / filename).write_text("\n".join(lines), encoding="utf-8")
        state_chapters.append(
            {
                "number": idx,
                "title": title,
                "status": status,
                "start": st,
                "end": en,
                "file": filename,
                "items": len(ch_items),
            }
        )

    state = {
        "simulation": sim,
        "generatedAt": int(datetime.now(timezone.utc).timestamp() * 1000),
        "period": {"start": start_t, "end": end_t},
        "sources": {
            "events": len(events),
            "memories": memories_count,
            "conversations": sum(1 for it in items if it["kind"] == "dialogue"),
        },
        "chapters": state_chapters,
        "note": "Хроника детерминированная: события/память из Convex, без LLM-вызовов; диалоги — одна сводка на разговор.",
    }
    (sim_dir / "state.json").write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return state


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sim", type=int, default=1, help="номер симуляции")
    ap.add_argument("--out", default="chronicle", help="папка выгрузки (от корня репо)")
    ap.add_argument("--since", default=None, help="начало периода (ISO или unix ms)")
    args = ap.parse_args()
    since = ts_ms(args.since)
    events, world, memories, player_descriptions, agent_descriptions = load_data(since)
    names = Names(player_descriptions, world)
    items, boundary_ts = build_chapter_items(events, memories, world, names)
    state = write_chapters(
        items, boundary_ts, world, names, player_descriptions, agent_descriptions,
        events, len(memories), args.sim, Path(args.out) if Path(args.out).is_absolute() else REPO / args.out,
    )
    print(json.dumps({
        "chapters": [{"number": c["number"], "title": c["title"], "status": c["status"], "items": c["items"], "file": c["file"]} for c in state["chapters"]],
        "sources": state["sources"],
        "out": str((Path(args.out) if Path(args.out).is_absolute() else REPO / args.out) / f"simulation-{args.sim}"),
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
