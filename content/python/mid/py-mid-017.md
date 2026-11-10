---
id: py-mid-017
title: Shipping cost calculator
headline: Two flag arguments hide six pricing rules
lang: python
level: mid
kind: smell
topic: refactoring
tags: [flag-argument, repeated-switches, lookup-table, magic-literals]
smells: [Flag Argument, Repeated Switches]
refactorings: [Remove Flag Argument, Replace Conditional with Lookup Table, Extract Function, Replace Magic Literal]
bug_class: null
domain: shipping
context: Pricing helper in a Django storefront, called from checkout and the cart preview.
est_minutes: 6
---

## Code

```python
def calculate_shipping(order, express=False, is_member=False):
    total_weight = 0
    for item in order["items"]:
        total_weight += item["weight_kg"] * item["qty"]

    if order["country"] == "US":
        if express:
            cost = 12.0 + total_weight * 1.5
        else:
            cost = 5.0 + total_weight * 0.75
    elif order["country"] in ("CA", "MX"):
        if express:
            cost = 20.0 + total_weight * 2.25
        else:
            cost = 9.0 + total_weight * 1.1
    else:
        if express:
            cost = 35.0 + total_weight * 4.0
        else:
            cost = 15.0 + total_weight * 2.0

    if is_member:
        if order["country"] == "US" and not express:
            cost = 0
        else:
            cost = cost * 0.9

    if order["subtotal"] > 100 and order["country"] == "US" and not express:
        cost = 0

    return round(cost, 2)
```

## Questions

### Q1 mcq
A member in the US picks standard shipping on a $40 order. What do they pay?
- [ ] The standard US rate minus 10%
- [x] Nothing
- [ ] The full standard US rate
- [ ] $5.00 flat
> The test on line 23 is true for a US order that is not express, so line 24 sets the cost to 0. The 10% discount on line 26 sits in the `else` of that test and only applies to the other member cases.

### Q2 line
A non-member's US standard order ships free. Which line holds the condition that decides it?
answer: 28
> Line 28 is the only free-shipping test a non-member reaches, because line 23 sits inside `if is_member`. It spells out "US and not express" a second time, so one policy concept is written in two places.

### Q3 short
Product wants to add an "EU" zone with its own rates. What has to be written in this function today, and what structure would let the same request be met by adding data only?
answer: Today it needs a new `elif` on the country with its own nested `if express`/`else` and two more rate formulas. Keep the rates in a table keyed by zone and speed, and map countries to zones in one place; then a new zone is new entries and no new branches.
> In the improved version an EU zone is one `Zone` member, one `RATES` row and one `ZONE_BY_COUNTRY` entry per EU country. `calculate_shipping` itself does not change.

## Review

- L1 | smell | Two boolean parameters. A positional call is `calculate_shipping(order, True, False)`, which cannot be read without opening this file, and swapping the two values still runs and returns a price. Replace `express` with a `Speed` enum and make `is_member` keyword-only.
- L2-4 | design | Weight is a fact about the order, worked out inline in a pricing function. Extract `total_weight_kg(order)` so the cart preview, checkout and anything else that needs the weight share one definition.
- L6-20 | smell | Six rates encoded as nested branches with bare numbers. This is data dressed up as control flow. A table keyed by zone and speed shows all six rates together, and a new zone becomes a new row instead of a new branch.
- L23 | smell | "US and standard shipping" is a policy concept, and it appears again on line 28. Name it once (`domestic_standard`) so the two free-shipping rules can't drift apart.
- L22-29 | design | Pricing (rate times weight) and promotions (member discount, free shipping) are tangled: `cost` is computed, then overwritten on line 24 or 26, then possibly again on line 29. Decide free shipping first and return early, then price what is left.
- L24 | design | This path and line 29 leave `cost` as the int `0`, and `round(0, 2)` stays an int, while every paid path returns a float. A caller that serializes the result sees `0` for free shipping and `5.75` otherwise. Pick one type, but callers can observe the change, so make it in its own commit and not inside a refactor.
- L31 | question | Floats for money. US express at 6.75 kg costs exactly 22.125, and `round()` rounds halves to the even digit, so the customer is charged 22.12 where an invoice that rounds half up says 22.13. Is that the rounding finance expects? `Decimal` with an explicit rounding mode is the usual answer. It changes prices by a cent on ties, so ship it separately from the refactor.
- L1-31 | praise | The function is pure: no I/O, no globals, deterministic. That makes the refactor safe to do with a characterization test, so keep that property.

## Write-up

### Verdict
This function prices shipping correctly, but it hides six rates and two promotions inside nested conditionals driven by two boolean parameters. The fix is to turn the rates into data, replace the `express` flag with an enum, and state the free-shipping rule once.

### What to notice
Start with the signature: two boolean parameters with defaults are the strongest early clue that one function is doing several jobs. Then scan the shape. Lines 6 to 20 repeat the same `if express` split three times with only the numbers changing, which signals a table, not logic. Finally, search for repeated conditions: `order["country"] == "US" and not express` appears on lines 23 and 28. Repeated predicates are where rules drift apart.

Notice also what you did not need to read closely. The weight loop on lines 2 to 4 is ordinary, and the arithmetic in each branch is the same formula, a base fee plus a per-kilogram rate. A skilled reviewer skims those and spends their attention on the structure: which decisions the function makes (zone, speed, membership, order size) and how many places make each one. In the rate block the zone is decided once and the speed three times. The promotions then test country and speed twice more, on lines 23 and 28.

Last, follow `cost` to the `return`. Lines 24 and 29 assign the int `0`; every other path holds a float. The function returns two types.

### Why it matters
Pricing code changes often, usually under deadline. Adding an EU zone today means a new `elif` with its own nested speed check and two more hand-written formulas, and adding a third speed means editing all three zone branches. The duplicated free-shipping condition is a latent bug: if the business extends free standard shipping to Canada, someone will update line 28 and miss line 23.

The flags cost something at every call site too. A reader of `calculate_shipping(order, True, False)` cannot tell which flag is which without opening this file, and a call with the two values swapped still runs and prices a US express order for a non-member as a free standard one. None of this is a bug today. It is the kind of code where each change takes longer than it should, until one of them ships a wrong price.

### Improved version
Behavior is preserved exactly. For every order the original can price, this version returns the same value with the same type: the float operations run in the same order, the result goes through the same `round()`, and free shipping is still the int `0`.

The signature is not preserved. `express` becomes `speed`, a `Speed` member, and `is_member` is keyword-only. `calculate_shipping(order)` works as before; every call that passed a flag changes in the same commit, and one that is missed raises instead of mispricing.

```python
from enum import Enum


class Speed(Enum):
    STANDARD = "standard"
    EXPRESS = "express"


class Zone(Enum):
    DOMESTIC = "domestic"
    NEIGHBOR = "neighbor"
    INTERNATIONAL = "international"


ZONE_BY_COUNTRY = {"US": Zone.DOMESTIC, "CA": Zone.NEIGHBOR, "MX": Zone.NEIGHBOR}

# (base fee, fee per kg) for each zone and speed
RATES = {
    Zone.DOMESTIC: {Speed.STANDARD: (5.0, 0.75), Speed.EXPRESS: (12.0, 1.5)},
    Zone.NEIGHBOR: {Speed.STANDARD: (9.0, 1.1), Speed.EXPRESS: (20.0, 2.25)},
    Zone.INTERNATIONAL: {Speed.STANDARD: (15.0, 2.0), Speed.EXPRESS: (35.0, 4.0)},
}
FREE_SHIPPING_SUBTOTAL = 100
MEMBER_DISCOUNT = 0.9


def total_weight_kg(order):
    total = 0
    for item in order["items"]:
        total += item["weight_kg"] * item["qty"]
    return total


def calculate_shipping(order, speed=Speed.STANDARD, *, is_member=False):
    weight_kg = total_weight_kg(order)
    zone = ZONE_BY_COUNTRY.get(order["country"], Zone.INTERNATIONAL)

    domestic_standard = zone is Zone.DOMESTIC and speed is Speed.STANDARD
    if domestic_standard and (order["subtotal"] > FREE_SHIPPING_SUBTOTAL or is_member):
        return 0

    base_fee, per_kg = RATES[zone][speed]
    cost = base_fee + weight_kg * per_kg
    if is_member:
        cost = cost * MEMBER_DISCOUNT
    return round(cost, 2)
```

Two things are left alone on purpose. The weight loop stays a loop: since Python 3.12 the built-in `sum()` corrects for float rounding error as it adds, so swapping it in changes some totals in the last bit, and items of 3.45, 9.25 and 2.95 kg on US express would cost 35.48 instead of 35.47. Float money stays too: an exact half cent such as 22.125 still rounds to 22.12. Moving to `Decimal` with an explicit rounding mode, and returning one type, changes what callers see, so it is a follow-up commit with its own review.

### Takeaways
- Boolean parameters are a smell at the call site first: if the call reads `f(x, True, False)`, reach for an enum or keyword-only arguments.
- When branches differ only in their numbers, the numbers want to be a table.
- A condition written twice is a rule waiting to drift. Name it once.
- A refactor preserves everything a caller can observe, rounding and return type included. Park the fixes you spot as follow-ups, and let a test that compares against the old code prove nothing moved.

### Go deeper
- Martin Fowler, *Refactoring* (2nd ed.), "Remove Flag Argument".
- Michael Feathers, *Working Effectively with Legacy Code*, chapter 13, on characterization tests.
- Python docs, "Built-in Functions", the entries for `round()` and `sum()`.
