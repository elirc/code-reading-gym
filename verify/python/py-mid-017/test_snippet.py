"""Characterization test: the improved version prices every case like the original, to the cent.

One documented difference: the original rounds a binary float with round(), so an exact half-cent
tie (22.125) can land one cent below ROUND_HALF_UP. The improved version uses Decimal and always
rounds such ties up. The write-up calls this change out; the test pins it instead of hiding it.
"""
from decimal import ROUND_HALF_UP, Decimal
from itertools import product

import pytest

from crg import TARGET, load_target

mod = load_target()

COUNTRIES = ["US", "CA", "MX", "DE", "JP"]
WEIGHTS = [(0.5, 1), (1.0, 2), (2.25, 3), (12.0, 1)]  # (weight_kg, qty)
SUBTOTALS = [0, 40, 100, 100.01, 250]

# Expected prices come from the original implementation, recorded once.
RATES = {
    ("US", False): (5.0, 0.75), ("US", True): (12.0, 1.5),
    ("NB", False): (9.0, 1.1), ("NB", True): (20.0, 2.25),
    ("INTL", False): (15.0, 2.0), ("INTL", True): (35.0, 4.0),
}


CENT = Decimal("0.01")


def exact_cost(country: str, express: bool, is_member: bool, weight: float, subtotal: float) -> Decimal:
    """The price before rounding, in exact decimal arithmetic."""
    zone = "US" if country == "US" else "NB" if country in ("CA", "MX") else "INTL"
    base, per_kg = RATES[(zone, express)]
    domestic_standard = zone == "US" and not express
    if domestic_standard and (is_member or subtotal > 100):
        return Decimal("0")
    cost = Decimal(str(base)) + Decimal(str(per_kg)) * Decimal(str(weight))
    if is_member:
        cost *= Decimal("0.9")
    return cost


def is_half_cent_tie(exact: Decimal) -> bool:
    return (exact * 1000) % 10 == 5


def expected(country: str, express: bool, is_member: bool, weight: float, subtotal: float) -> Decimal:
    return exact_cost(country, express, is_member, weight, subtotal).quantize(CENT, rounding=ROUND_HALF_UP)


def price(country: str, express: bool, is_member: bool, weight_kg: float, qty: int, subtotal: float) -> Decimal:
    if TARGET == "original":
        order = {"country": country, "subtotal": subtotal, "items": [{"weight_kg": weight_kg, "qty": qty}]}
        return Decimal(str(mod.calculate_shipping(order, express, is_member))).quantize(Decimal("0.01"))
    order = mod.Order(
        country=country,
        subtotal=Decimal(str(subtotal)),
        total_weight_kg=Decimal(str(weight_kg)) * qty,
    )
    speed = mod.Speed.EXPRESS if express else mod.Speed.STANDARD
    return mod.shipping_cost(order, speed, is_member=is_member)


@pytest.mark.parametrize(
    "country,express,is_member,weight,subtotal",
    list(product(COUNTRIES, [False, True], [False, True], WEIGHTS, SUBTOTALS)),
)
def test_price_matches(country, express, is_member, weight, subtotal):
    weight_kg, qty = weight
    got = price(country, express, is_member, weight_kg, qty, subtotal)
    want = expected(country, express, is_member, weight_kg * qty, subtotal)
    if TARGET == "original" and is_half_cent_tie(exact_cost(country, express, is_member, weight_kg * qty, subtotal)):
        # Documented change: float round() may drop an exact half cent; Decimal ROUND_HALF_UP never does.
        assert got in (want, want - CENT)
    else:
        assert got == want


def test_grid_contains_half_cent_ties():
    # Keeps the documented-difference branch above honest: the grid really exercises it.
    assert is_half_cent_tie(exact_cost("US", True, False, 6.75, 0))
    if TARGET == "improved":
        assert price("US", True, False, 2.25, 3, 0) == Decimal("22.13")


def test_member_gets_free_domestic_standard():
    assert price("US", False, True, 1.0, 1, 40) == Decimal("0.00")


def test_threshold_is_exclusive():
    assert price("US", False, False, 1.0, 1, 100) == Decimal("5.75")
    assert price("US", False, False, 1.0, 1, 100.01) == Decimal("0.00")
