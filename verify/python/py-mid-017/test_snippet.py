"""Characterization test: whatever the original returns, the target must return.

The original is loaded explicitly and is the only source of expected values in the grid test, so
nothing in this file knows how shipping is priced. Results must match in value and in type (the
original returns the int 0 on the free paths and a float everywhere else).

When CRG_TARGET=original the grid compares the original with itself; the pinned cases below are
what make that run meaningful, and they document the behavior in readable form.
"""

from itertools import product

import pytest

from crg import TARGET, load_target

original = load_target(name="original")
target = load_target()

COUNTRIES = ["US", "CA", "MX", "DE", "JP"]
SUBTOTALS = [0, 40, 99.99, 100, 100.01, 250]  # 100 exactly is the free-shipping boundary

# Each entry is one order's items as (weight_kg, qty) pairs.
ITEM_SETS = [
    [],
    [(0.5, 1)],
    [(1.0, 2)],
    [(2, 3)],  # integer weights
    [(12.0, 1)],
    [(2.25, 3)],  # 6.75 kg: an exact half cent (22.125) on US express
    [(0.5, 1), (0.25, 2)],  # 1.0 kg: member CA/MX express is 22.25 * 0.9, a hair above 20.025
    [(1.5, 2), (0.25, 3), (3.0, 1)],  # 6.75 kg again, from three lines
    [(0.1, 1), (0.2, 1)],  # floats that do not add exactly
    [(3.45, 1), (9.25, 1), (2.95, 1)],  # price depends on the order of float additions
]


def make_order(country, subtotal, items):
    return {
        "country": country,
        "subtotal": subtotal,
        "items": [{"weight_kg": weight_kg, "qty": qty} for weight_kg, qty in items],
    }


def price(country, subtotal, items, *, express=False, is_member=False):
    """Price one order with the target under test, through whichever signature it has."""
    order = make_order(country, subtotal, items)
    if TARGET == "original":
        return target.calculate_shipping(order, express, is_member)
    speed = target.Speed.EXPRESS if express else target.Speed.STANDARD
    return target.calculate_shipping(order, speed, is_member=is_member)


@pytest.mark.parametrize(
    "country,express,is_member,items,subtotal",
    list(product(COUNTRIES, [False, True], [False, True], ITEM_SETS, SUBTOTALS)),
)
def test_matches_original(country, express, is_member, items, subtotal):
    want = original.calculate_shipping(make_order(country, subtotal, items), express, is_member)
    got = price(country, subtotal, items, express=express, is_member=is_member)
    assert got == want
    assert type(got) is type(want)


def test_defaults_are_standard_speed_for_a_non_member():
    order = make_order("CA", 40, [(1.0, 2)])
    assert target.calculate_shipping(order) == original.calculate_shipping(order, False, False)


# Pinned cases: literal values recorded from the original, for readers and for the original run.


def test_rates_per_zone_and_speed():
    two_kg = [(1.0, 2)]
    assert price("US", 40, two_kg) == 6.5
    assert price("US", 40, two_kg, express=True) == 15.0
    assert price("MX", 40, two_kg) == 11.2
    assert price("CA", 40, two_kg, express=True) == 24.5
    assert price("DE", 40, two_kg) == 19.0
    assert price("JP", 40, two_kg, express=True) == 43.0


def test_member_discount_applies_to_the_whole_cost():
    assert price("US", 40, [(1.0, 2)], express=True, is_member=True) == 13.5
    assert price("DE", 40, [(1.0, 2)], is_member=True) == 17.1


def test_domestic_standard_is_free_for_members_only():
    assert price("US", 40, [(1.0, 2)], is_member=True) == 0
    assert price("CA", 40, [(1.0, 2)], is_member=True) == 10.08


def test_free_shipping_threshold_is_exclusive_and_domestic_standard_only():
    one_kg = [(1.0, 1)]
    assert price("US", 100, one_kg) == 5.75
    assert price("US", 100.01, one_kg) == 0
    assert price("US", 250, one_kg, express=True) == 13.5
    assert price("CA", 250, one_kg) == 10.1


def test_free_shipping_returns_int_zero_and_paid_shipping_a_float():
    assert type(price("US", 250, [(1.0, 1)])) is int
    assert type(price("US", 40, [(1.0, 1)])) is float


def test_exact_half_cent_rounds_to_the_even_cent():
    # 12.0 + 6.75 * 1.5 is exactly 22.125 in binary floating point.
    assert price("US", 0, [(2.25, 3)], express=True) == 22.12


def test_item_weights_are_added_one_at_a_time():
    assert price("US", 0, [(3.45, 1), (9.25, 1), (2.95, 1)], express=True) == 35.47
