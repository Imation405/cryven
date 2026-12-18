"""FSRS-5: сверка с эталонными значениями официальной реализации и свойства расписания.

Эталон — тесты fsrs-rs v1.4.0 (open-spaced-repetition, поколение FSRS-5, те же 19 параметров по умолчанию):
src/model.rs (next_difficulty, next_stability, power_forgetting_curve) и src/inference.rs (next_interval).
Rust считает во float32, поэтому сравнение — с относительной точностью 1e-5.
"""

import math
from datetime import UTC, datetime, timedelta

import pytest

from app import fsrs

NOW = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
REF = pytest.approx


def test_reference_next_difficulty() -> None:
    # model.rs: D = 5.0, G = 1..4; после затухания и после возврата к среднему
    w = fsrs.DEFAULT_WEIGHTS
    damped = [5.0 - w[6] * (g - 3) * (10 - 5.0) / 9 for g in fsrs.RATINGS]
    assert damped == REF([6.622667, 5.811333, 5.0, 4.188667], rel=1e-5)
    assert [fsrs.next_difficulty(5.0, g) for g in fsrs.RATINGS] == REF([6.607035, 5.7994337, 4.9918327, 4.1842318], rel=1e-5)


def test_reference_next_stability() -> None:
    # model.rs: S = 5.0, D = [1,2,3,4], R = [0.9,0.8,0.7,0.6], G = [1,2,3,4]
    cases = list(zip([1.0, 2.0, 3.0, 4.0], [0.9, 0.8, 0.7, 0.6], fsrs.RATINGS, strict=True))
    assert [fsrs.recall_stability(d, 5.0, r, g) for d, r, g in cases] == REF([25.77614, 14.121894, 60.40441, 208.97597], rel=1e-5)
    assert [fsrs.forget_stability(d, 5.0, r) for d, r, _ in cases] == REF([1.7028502, 1.9798818, 2.3759942, 2.8885393], rel=1e-5)
    assert [fsrs.short_term_stability(5.0, g) for g in fsrs.RATINGS] == REF([2.5051427, 4.199207, 7.038856, 11.798775], rel=1e-5)


def test_reference_initial_state() -> None:
    w = fsrs.DEFAULT_WEIGHTS
    assert [fsrs.initial_stability(g) for g in fsrs.RATINGS] == list(w[:4])
    assert [fsrs.initial_difficulty(g) for g in fsrs.RATINGS] == REF([w[4] - math.exp(w[5] * (g - 1)) + 1 for g in fsrs.RATINGS])


def test_reference_forgetting_curve_and_interval() -> None:
    # model.rs power_forgetting_curve: (t, S) → R
    pairs = [(0, 1), (1, 2), (2, 3), (3, 4), (4, 4), (5, 2)]
    assert [fsrs.retrievability(t, s) for t, s in pairs] == REF([1.0, 0.946059, 0.9299294, 0.9221679, 0.90000004, 0.79394597], rel=1e-5)
    # inference.rs test_next_interval: S = 1, r = 0.1..1.0 (не больше потолка, не меньше 1 дня)
    assert [fsrs.next_interval(1.0, r / 10) for r in range(1, 11)] == [422, 102, 43, 22, 13, 8, 4, 2, 1, 1]


def test_new_card_and_growth_with_good() -> None:
    results = fsrs.schedule(fsrs.CardState(), NOW)
    assert {g: r.scheduled_days for g, r in results.items()} == {1: 0, 2: 1, 3: 3, 4: 16}
    assert results[fsrs.AGAIN].due == NOW + timedelta(minutes=fsrs.RELEARN_MINUTES)
    card, now, intervals = fsrs.CardState(), NOW, []
    for _ in range(6):
        card = fsrs.review(card, fsrs.GOOD, now)
        intervals.append(card.scheduled_days)
        now = card.due  # type: ignore[assignment]
    assert intervals == [3, 11, 35, 101, 269, 669]  # как в Lumo
    assert (card.state, card.lapses, card.reps) == ("review", 0, 6)


def test_lapse_and_relearning() -> None:
    card, now = fsrs.CardState(), NOW
    for _ in range(4):
        card = fsrs.review(card, fsrs.GOOD, now)
        now = card.due  # type: ignore[assignment]
    failed = fsrs.review(card, fsrs.AGAIN, now)
    assert (failed.state, failed.lapses, failed.scheduled_days) == ("relearning", 1, 0)
    assert failed.stability < card.stability / 2 and failed.difficulty > card.difficulty  # type: ignore[operator]
    assert fsrs.review(failed, fsrs.AGAIN, failed.due).lapses == 1  # type: ignore[arg-type]  # повторный провал — не новый lapse
    back = fsrs.review(failed, fsrs.GOOD, failed.due)  # type: ignore[arg-type]
    assert back.state == "review" and 1 <= back.scheduled_days < card.scheduled_days


def test_button_order() -> None:
    card = fsrs.review(fsrs.CardState(), fsrs.GOOD, NOW)
    days = {g: r.scheduled_days for g, r in fsrs.schedule(card, NOW + timedelta(days=5)).items()}
    assert days[fsrs.AGAIN] == 0 < days[fsrs.HARD] < days[fsrs.GOOD] < days[fsrs.EASY]


@pytest.mark.parametrize("rating", fsrs.RATINGS)
def test_bounds(rating: int) -> None:
    card, now = fsrs.CardState(), NOW
    for _ in range(30):
        card = fsrs.review(card, rating, now)
        assert 1 <= card.difficulty <= 10 and card.stability >= fsrs.MIN_STABILITY  # type: ignore[operator]
        assert card.scheduled_days <= fsrs.MAX_INTERVAL_DAYS
        now = card.due  # type: ignore[assignment]
