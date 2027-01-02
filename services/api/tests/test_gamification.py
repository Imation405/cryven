import re
from datetime import date, timedelta

import pytest

from app import gamification as gm
from app.progress import TRAINER_SKILLS

from .conftest import REPO

D = date(2026, 12, 18)


def days(*offsets: int) -> set[date]:
    return {D - timedelta(days=o) for o in offsets}


@pytest.mark.parametrize(("xp", "level"), [(0, 1), (49, 1), (50, 2), (149, 2), (150, 3), (299, 3), (300, 4), (500, 5), (24_799, 31), (24_800, 32)])
def test_levels(xp: int, level: int) -> None:
    assert gm.level_for(xp) == level
    assert gm.level_threshold(level) <= xp < gm.level_threshold(level + 1)


def test_lesson_xp() -> None:
    assert [gm.lesson_xp(s) for s in (None, 0, 9, 80, 100, 150)] == [10, 10, 10, 18, 20, 20]


def test_streak_counts_until_yesterday_if_today_is_empty() -> None:
    assert gm.compute_streak(days(0, 1, 2), D) == 3
    assert gm.compute_streak(days(1, 2), D) == 2  # сегодня ещё не учился — серия не оборвана
    assert gm.compute_streak(days(2, 3), D) == 0
    assert gm.compute_streak(set(), D) == 0


def test_frozen_day_holds_but_does_not_count() -> None:
    assert gm.compute_streak(days(0, 2, 3), D, days(1)) == 3
    assert gm.best_streak(days(0, 2, 3, 10, 11), days(1)) == 3
    assert gm.best_streak(days(5, 6, 7, 8), set()) == 4
    assert gm.best_streak(set()) == 0


def test_freezes_cover_whole_gap_or_nothing() -> None:
    assert gm.freezes_to_use(days(3), set(), 2, D) == sorted(days(1, 2))
    assert gm.freezes_to_use(days(4), set(), 2, D) == []  # пропуск 3 дня, заморозок 2
    assert gm.freezes_to_use(days(1), set(), 2, D) == []  # пропуска нет
    assert gm.freezes_to_use(days(3), set(), 0, D) == []
    assert gm.freezes_to_use(set(), set(), 2, D) == []


def test_trainer_skills_match_content_schema() -> None:
    src = (REPO / "packages/content-schema/src/types.ts").read_text(encoding="utf-8")
    block = re.search(r"TRAINER_SKILLS = \[(.*?)\] as const", src, re.S)
    assert block is not None
    assert set(re.findall(r'"([a-z0-9_]+)"', block.group(1))) == TRAINER_SKILLS
