"""Characterization test: the improved version prices every case like the original, to the cent."""
from decimal import Decimal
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


def expected(country: str, express: bool, is_member: bool, weight: float, subtotal: float) -> Decimal:
    zone = "US" if country == "US" else "NB" if country in ("CA", "MX") else "INTL"
    base, per_kg = RATES[(zone, express)]
    cents = round((base + per_kg * weight) * 100, 6)
    domestic_standard = zone == "US" and not express
    if domestic_standard and (is_member or subtotal > 100):
        return Decimal("0.00")
    if is_member:
        cents = round(cents * 0.9, 6)
    return (Decimal(str(cents)) / 100).quantize(Decimal("0.01"), rounding="ROUND_HALF_UP")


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
    assert price(country, express, is_member, weight_kg, qty, subtotal) == expected(
        country, express, is_member, weight_kg * qty, subtotal
    )


def test_member_gets_free_domestic_standard():
    assert price("US", False, True, 1.0, 1, 40) == Decimal("0.00")


def test_threshold_is_exclusive():
    assert price("US", False, False, 1.0, 1, 100) == Decimal("5.75")
    assert price("US", False, False, 1.0, 1, 100.01) == Decimal("0.00")
