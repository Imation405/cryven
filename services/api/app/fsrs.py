"""FSRS-5 (Free Spaced Repetition Scheduler) — планировщик повторений карточек (ТЗ 3.11: «FSRS, как в Lumo»).

Перенесён из Lumo (app/services/fsrs.py) без режима SM-2. Открытый алгоритм open-spaced-repetition,
формулы — по вики fsrs4anki «The Algorithm» (FSRS-5); сторонних библиотек нет. Модель памяти DSR:
стабильность S (дни, через которые вероятность вспомнить падает до 90 %), трудность D ∈ [1, 10],
извлекаемость R(t, S). Оценки G: 1 — Снова, 2 — Трудно, 3 — Хорошо, 4 — Легко.

    R(t, S)  = (1 + FACTOR·t/S)^DECAY,   DECAY = −0.5, FACTOR = 19/81
    S0(G)    = w[G−1];   D0(G) = w4 − e^(w5·(G−1)) + 1
    D'(D,G)  = w7·D0(4) + (1−w7)·(D − w6·(G−3)·(10−D)/9)
    S'r      = S·(e^w8·(11−D)·S^(−w9)·(e^(w10·(1−R)) − 1)·hard·easy + 1)
    S'f      = min(w11·D^(−w12)·((S+1)^w13 − 1)·e^(w14·(1−R)), S/e^(w17·w18))
    S'short  = S·e^(w17·(G − 3 + w18))      — повтор в тот же день (t < 1)

Упрощения (как в Lumo): нет минутных шагов обучения — «Снова» возвращает карточку через RELEARN_MINUTES
в той же сессии; нет «фаззинга» интервалов — расписание детерминировано; t — дробные дни с прошлого повтора.
Модуль чистый: состояние карточки → состояние после оценки.
"""

import math
from dataclasses import dataclass, replace
from datetime import datetime, timedelta

# Параметры FSRS-5 по умолчанию, w[0]..w[18].
DEFAULT_WEIGHTS: tuple[float, ...] = (
    0.40255, 1.18385, 3.173, 15.69105,  # w0..w3 — S0 для Снова/Трудно/Хорошо/Легко
    7.1949, 0.5345,                     # w4, w5 — начальная трудность
    1.4604, 0.0046,                     # w6 — шаг трудности, w7 — возврат к среднему
    1.54575, 0.1192, 1.01925,           # w8..w10 — рост S при успехе
    1.9395, 0.11, 0.29605, 2.2698,      # w11..w14 — S после забывания
    0.2315, 2.9898,                     # w15 — штраф «Трудно», w16 — бонус «Легко»
    0.51655, 0.6621,                    # w17, w18 — краткосрочная стабильность
)
DEFAULT_RETENTION = 0.9
DECAY = -0.5
FACTOR = 0.9 ** (1 / DECAY) - 1  # = 19/81: при R = 0.9 интервал равен S

MIN_STABILITY = 0.01
MIN_DIFFICULTY, MAX_DIFFICULTY = 1.0, 10.0
MAX_INTERVAL_DAYS = 36500
AGAIN, HARD, GOOD, EASY = 1, 2, 3, 4
RATINGS = (AGAIN, HARD, GOOD, EASY)
RELEARN_MINUTES = 10


@dataclass(frozen=True)
class CardState:
    state: str = "new"  # new | learning | review | relearning
    stability: float | None = None
    difficulty: float | None = None
    reps: int = 0
    lapses: int = 0
    last_review: datetime | None = None
    elapsed_days: int = 0  # дней с прошлого повтора на момент этого (для истории)
    scheduled_days: int = 0  # интервал до следующего
    due: datetime | None = None


def _clamp_d(d: float) -> float:
    return min(max(d, MIN_DIFFICULTY), MAX_DIFFICULTY)


def _clamp_s(s: float) -> float:
    return max(s, MIN_STABILITY)


def retrievability(elapsed_days: float, stability: float) -> float:
    return (1 + FACTOR * max(elapsed_days, 0.0) / stability) ** DECAY


def _raw_initial_difficulty(rating: int, w: tuple[float, ...]) -> float:
    return w[4] - math.exp(w[5] * (rating - 1)) + 1


def initial_stability(rating: int, w: tuple[float, ...] = DEFAULT_WEIGHTS) -> float:
    return _clamp_s(w[rating - 1])


def initial_difficulty(rating: int, w: tuple[float, ...] = DEFAULT_WEIGHTS) -> float:
    return _clamp_d(_raw_initial_difficulty(rating, w))


def next_difficulty(d: float, rating: int, w: tuple[float, ...] = DEFAULT_WEIGHTS) -> float:
    damped = d - w[6] * (rating - 3) * (10 - d) / 9  # линейное затухание у потолка 10
    return _clamp_d(w[7] * _raw_initial_difficulty(EASY, w) + (1 - w[7]) * damped)  # возврат к D0(Легко) без клампа


def recall_stability(d: float, s: float, r: float, rating: int, w: tuple[float, ...] = DEFAULT_WEIGHTS) -> float:
    hard = w[15] if rating == HARD else 1.0
    easy = w[16] if rating == EASY else 1.0
    return _clamp_s(s * (math.exp(w[8]) * (11 - d) * s ** (-w[9]) * (math.exp(w[10] * (1 - r)) - 1) * hard * easy + 1))


def forget_stability(d: float, s: float, r: float, w: tuple[float, ...] = DEFAULT_WEIGHTS) -> float:
    new_s = w[11] * d ** (-w[12]) * ((s + 1) ** w[13] - 1) * math.exp(w[14] * (1 - r))
    return _clamp_s(min(new_s, s / math.exp(w[17] * w[18])))


def short_term_stability(s: float, rating: int, w: tuple[float, ...] = DEFAULT_WEIGHTS) -> float:
    return _clamp_s(s * math.exp(w[17] * (rating - 3 + w[18])))


def next_interval(stability: float, retention: float = DEFAULT_RETENTION) -> int:
    """Целые дни, за которые R упадёт до retention; 1..MAX_INTERVAL_DAYS."""
    days = stability / FACTOR * (retention ** (1 / DECAY) - 1)
    return int(min(max(round(days), 1), MAX_INTERVAL_DAYS))


def memory_after(card: CardState, rating: int, elapsed: float, w: tuple[float, ...] = DEFAULT_WEIGHTS) -> tuple[float, float]:
    """(S, D) после оценки; elapsed — дробные дни с прошлого повтора."""
    if card.state == "new" or card.stability is None or card.difficulty is None:
        return initial_stability(rating, w), initial_difficulty(rating, w)
    d, s = next_difficulty(card.difficulty, rating, w), card.stability
    if elapsed < 1:  # тот же день: R ≈ 1, нужна краткосрочная формула
        return short_term_stability(s, rating, w), d
    r = retrievability(elapsed, s)
    if rating == AGAIN:
        return forget_stability(card.difficulty, s, r, w), d
    return recall_stability(card.difficulty, s, r, rating, w), d


def schedule(card: CardState, now: datetime, retention: float = DEFAULT_RETENTION) -> dict[int, CardState]:
    """Все четыре исхода сразу — {оценка: новое состояние}; подсказка на кнопке совпадает с фактом."""
    elapsed = 0.0 if card.last_review is None else max((now - card.last_review).total_seconds() / 86400, 0.0)
    memory = {g: memory_after(card, g, elapsed) for g in RATINGS}
    days = {g: next_interval(memory[g][0], retention) for g in RATINGS}
    days[AGAIN] = 0  # переучивание в той же сессии
    # Порядок кнопок как в FSRS/Anki: Трудно ≤ Хорошо < Легко.
    days[HARD] = min(days[HARD], days[GOOD])
    days[GOOD] = max(days[GOOD], days[HARD] + 1)
    days[EASY] = max(days[EASY], days[GOOD] + 1)
    days = {g: min(d, MAX_INTERVAL_DAYS) for g, d in days.items()}

    out: dict[int, CardState] = {}
    for g in RATINGS:
        s, d = memory[g]
        if g == AGAIN:
            state = "learning" if card.state in ("new", "learning") else "relearning"
            lapses = card.lapses + (card.state == "review")  # забывание — только выученной карточки
        else:
            state, lapses = "review", card.lapses
        due = now + (timedelta(minutes=RELEARN_MINUTES) if g == AGAIN else timedelta(days=days[g]))
        out[g] = replace(card, state=state, stability=s, difficulty=d, reps=card.reps + 1, lapses=lapses, last_review=now,
                         elapsed_days=int(elapsed), scheduled_days=days[g], due=due)
    return out


def review(card: CardState, rating: int, now: datetime, retention: float = DEFAULT_RETENTION) -> CardState:
    return schedule(card, now, retention)[rating]
