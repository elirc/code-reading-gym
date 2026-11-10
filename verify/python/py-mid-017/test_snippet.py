"""Characterization test: whatever the original does with an order, the target must do.

The original is loaded explicitly and is the only source of expected results in the grid and in
the malformed-order tests, so nothing in those tests knows how shipping is priced. "Does" covers
three things a caller can observe: the value, its type (the original returns the int 0 on the
free paths and a float everywhere else) and, for an order that cannot be priced, the exception.
The caller's order must also come back untouched.

When CRG_TARGET=original those tests compare the original with itself; the pinned cases at the
bottom are what make that run meaningful, and they document the behavior in readable form.
"""

import copy
from itertools import product

import pytest

from crg import TARGET, load_target

original = load_target(name="original")
target = load_target()

# Neither version normalizes the country: "us" and " US" are international.
COUNTRIES = ["US", "CA", "MX", "DE", "JP", "GB", "us", " US"]
# 100 exactly is the free-shipping boundary. Negative subtotals (a refund-heavy cart) are not free.
SUBTOTALS = [-150, 0, 40, 99.99, 100, 100.001, 100.01, 250, 5000]
# Membership is tested for truthiness, not identity, so callers may pass 0 / 1.
MEMBER_FLAGS = [False, True, 0, 1]

# Each entry is one order's items as (weight_kg, qty) pairs.
ITEM_SETS = [
    [],
    [(0.5, 1)],
    [(1.0, 2)],
    [(2, 3)],  # integer weights
    [(12.0, 1)],
    [(30.0, 1)],  # heavier than any plausible surcharge threshold
    [(150.0, 2)],  # 300 kg: no cap on weight
    [(1.0, 0)],  # zero quantity weighs nothing but still pays the base fee
    [(2.0, -1)],  # a negative quantity is not clamped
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


def call_target(order, express, is_member):
    """Call the target under test through whichever signature it has."""
    if TARGET == "original":
        return target.calculate_shipping(order, express, is_member)
    speed = target.Speed.EXPRESS if express else target.Speed.STANDARD
    return target.calculate_shipping(order, speed, is_member=is_member)


def price(country, subtotal, items, *, express=False, is_member=False):
    return call_target(make_order(country, subtotal, items), express, is_member)


# One test per (country, speed, member flag); each walks every item set and subtotal.
@pytest.mark.parametrize(
    "country,express,is_member", list(product(COUNTRIES, [False, True], MEMBER_FLAGS))
)
def test_matches_original(country, express, is_member):
    for items, subtotal in product(ITEM_SETS, SUBTOTALS):
        case = f"items={items} subtotal={subtotal}"
        order = make_order(country, subtotal, items)
        untouched = copy.deepcopy(order)

        want = original.calculate_shipping(copy.deepcopy(order), express, is_member)
        got = call_target(order, express, is_member)

        assert got == want, case
        assert type(got) is type(want), case
        assert order == untouched, f"the caller's order was modified: {case}"


def test_defaults_are_standard_speed_for_a_non_member():
    order = make_order("CA", 40, [(1.0, 2)])
    assert target.calculate_shipping(order) == original.calculate_shipping(order, False, False)


# Orders the original cannot price. The expected exception is whatever the original raises.

GOOD_ITEMS = [{"weight_kg": 1.0, "qty": 2}]
MALFORMED_ORDERS = {
    "no subtotal, international": {"country": "DE", "items": GOOD_ITEMS},
    "no subtotal, domestic": {"country": "US", "items": GOOD_ITEMS},
    "subtotal is None": {"country": "DE", "subtotal": None, "items": GOOD_ITEMS},
    "subtotal is a string": {"country": "US", "subtotal": "150", "items": GOOD_ITEMS},
    "no country": {"subtotal": 250, "items": GOOD_ITEMS},
    "no items": {"country": "US", "subtotal": 250},
    "item without qty": {"country": "US", "subtotal": 250, "items": [{"weight_kg": 1.0}]},
    "item without weight": {"country": "CA", "subtotal": 40, "items": [{"qty": 1}]},
    "weight is a string": {
        "country": "US",
        "subtotal": 250,
        "items": [{"weight_kg": "2", "qty": 2}],
    },
    "weight too large for a float": {
        "country": "US",
        "subtotal": 250,
        "items": [{"weight_kg": 10**400, "qty": 1}],
    },
}


@pytest.mark.parametrize(
    "name,express,is_member", list(product(MALFORMED_ORDERS, [False, True], [False, True]))
)
def test_malformed_orders_fail_as_the_original_does(name, express, is_member):
    order = MALFORMED_ORDERS[name]
    with pytest.raises(Exception) as want:
        original.calculate_shipping(copy.deepcopy(order), express, is_member)
    with pytest.raises(Exception) as got:
        call_target(copy.deepcopy(order), express, is_member)
    assert got.type is want.type
    assert str(got.value) == str(want.value)


# Pinned cases: literal values recorded from the original, for readers and for the original run.


def test_rates_per_zone_and_speed():
    two_kg = [(1.0, 2)]
    assert price("US", 40, two_kg) == 6.5
    assert price("US", 40, two_kg, express=True) == 15.0
    assert price("MX", 40, two_kg) == 11.2
    assert price("CA", 40, two_kg, express=True) == 24.5
    assert price("DE", 40, two_kg) == 19.0
    assert price("JP", 40, two_kg, express=True) == 43.0


def test_price_is_linear_in_weight_with_no_surcharge_or_cap():
    assert price("US", 40, [(30.0, 1)]) == 27.5
    assert price("DE", 40, [(150.0, 2)], express=True) == 1235.0


def test_zero_and_negative_quantities_are_priced_as_given():
    assert price("US", 40, [(1.0, 0)]) == 5.0
    assert price("US", 40, [(2.0, -1)]) == 3.5


def test_country_codes_are_matched_exactly():
    assert price("us", 40, [(1.0, 2)]) == 19.0
    assert price(" US", 40, [(1.0, 2)]) == 19.0
    assert price("us", 250, [(1.0, 2)], is_member=True) == 17.1


def test_member_discount_applies_to_the_whole_cost():
    assert price("US", 40, [(1.0, 2)], express=True, is_member=True) == 13.5
    assert price("DE", 40, [(1.0, 2)], is_member=True) == 17.1
    assert price("DE", 40, [(1.0, 2)], is_member=1) == 17.1


def test_domestic_standard_is_free_for_members_only():
    assert price("US", 40, [(1.0, 2)], is_member=True) == 0
    assert price("US", 40, [(1.0, 2)], is_member=1) == 0
    assert price("CA", 40, [(1.0, 2)], is_member=True) == 10.08


def test_free_shipping_threshold_is_exclusive_and_domestic_standard_only():
    one_kg = [(1.0, 1)]
    assert price("US", 100, one_kg) == 5.75
    assert price("US", 100.01, one_kg) == 0
    assert price("US", -150, one_kg) == 5.75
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


def test_the_order_is_not_modified():
    order = make_order("US", 40, [(3.0, 1), (1.0, 2)])
    untouched = copy.deepcopy(order)
    call_target(order, False, False)
    assert order == untouched


def test_an_order_without_a_subtotal_is_rejected_on_every_path():
    order = {"country": "DE", "items": [{"weight_kg": 1.0, "qty": 2}]}
    with pytest.raises(KeyError, match="subtotal"):
        call_target(order, False, False)
    with pytest.raises(KeyError, match="subtotal"):
        call_target({**order, "country": "US"}, False, True)


def test_an_item_without_a_quantity_is_rejected():
    order = {"country": "US", "subtotal": 250, "items": [{"weight_kg": 1.0}]}
    with pytest.raises(KeyError, match="qty"):
        call_target(order, False, False)
