---
id: py-mid-017
title: Shipping cost calculator
headline: Two flag arguments hide six pricing rules
lang: python
level: mid
kind: smell
topic: refactoring
tags: [flag-argument, repeated-switches, magic-literals, primitive-obsession]
smells: [Flag Argument, Repeated Switches, Magic Literals]
refactorings: [Remove Flag Argument, Replace Conditional with Lookup Table, Split Phase]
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
> Line 23 zeroes the cost for US members on standard shipping. The 10% discount on line 26 only applies to the other cases.

### Q2 line
Which line restates a business rule that already appears elsewhere in the function?
answer: 28
> Line 28 repeats the "US and not express" test from line 23. Free shipping is one policy written in two places.

### Q3 short
Product wants to add an "EU" zone with its own rates. Name the two changes to this function that would make that a one-line edit.
answer: Move the rates into a lookup table keyed by zone and speed, and map countries to zones in one place.
> Today a new zone means a new branch with its own nested `if express`. With a table, it means one new entry.

## Review

- L1 | smell | Two booleans in the signature. Call sites read `calculate_shipping(order, True, False)`, and nobody can tell which flag is which without opening this file. Replace `express` with a `Speed` enum and pass the customer (or a `is_member` keyword-only argument).
- L2-4 | design | Weight is a fact about the order, computed here by reaching into its dict. Give the order a `total_weight_kg` property so every caller gets the same answer.
- L6-20 | smell | Six rates encoded as nested branches with bare numbers. This is data dressed up as control flow. A table keyed by `(zone, speed)` makes the rates reviewable at a glance and adding a zone a one-line change.
- L23 | smell | "US and standard shipping" is a policy concept, and it appears again on line 28. Name it once (`domestic_standard`) so the two free-shipping rules can't drift apart.
- L22-29 | design | Pricing (rate times weight) and promotions (member discount, free shipping) are tangled. Split them into two phases: compute the base cost, then apply rules. The free-shipping checks can then run first and return early.
- L31 | question | Floats for money: `round()` rounds half to even, and floats can't represent most cents exactly (`round(2.675, 2)` is `2.67`). Is that acceptable for checkout totals? `Decimal` with `ROUND_HALF_UP` is the usual choice. That's a behavior change, so ship it separately from the refactor.
- L1-31 | praise | The function is pure: no I/O, no globals, deterministic. That makes the refactor safe to do with a characterization test, so keep that property.

## Write-up

### Verdict
This function prices shipping correctly, but it hides six rates and two promotions inside nested conditionals driven by boolean flags. The fix is to turn the rates into data and separate pricing from promotions.

### What to notice
Start with the signature: two boolean defaults are the strongest early clue that one function is doing several jobs. Then scan the shape. Lines 6 to 20 repeat the same `if express` split three times with only the numbers changing, which signals a table, not logic. Finally, search for repeated conditions: `country == "US" and not express` appears on lines 23 and 28. Repeated predicates are where rules drift apart.

Notice also what you did not need to read closely. The weight loop on lines 2 to 4 is ordinary, and the arithmetic in each branch is the same formula, a base fee plus a per-kilogram rate. A skilled reviewer skims those and spends their attention on the structure: how many independent decisions the function makes (zone, speed, membership, order size) and whether each decision is made in exactly one place. Here the zone decision is made once, the speed decision three times, and the free-shipping decision twice.

### Why it matters
Pricing code changes often, usually under deadline. Adding an EU zone today means a new branch with its own nested flag check, and adding a third speed means editing every branch (Shotgun Surgery inside one function). The duplicated free-shipping condition is a latent bug: if marketing changes the threshold rule, someone will update line 28 and miss line 23.

The flags cost something at every call site too. A reader of `calculate_shipping(order, True, False)` in the checkout view cannot tell an express order for a non-member from a standard order for a member without opening this file, and a swapped pair of arguments type-checks, runs, and quietly gives a customer free shipping. None of this is a bug today. It is the kind of code where the next three changes each take longer than they should, and where the fourth one ships a wrong price.

### Improved version
Behavior is preserved except for the move to `Decimal`, which you would land as a separate commit.

```python
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from enum import Enum


class Speed(Enum):
    STANDARD = "standard"
    EXPRESS = "express"


class Zone(Enum):
    DOMESTIC = "domestic"
    NEIGHBOR = "neighbor"
    INTERNATIONAL = "international"


@dataclass(frozen=True)
class Rate:
    base: Decimal
    per_kg: Decimal


@dataclass(frozen=True)
class Order:
    country: str
    subtotal: Decimal
    total_weight_kg: Decimal


RATES = {
    (Zone.DOMESTIC, Speed.STANDARD): Rate(Decimal("5.00"), Decimal("0.75")),
    (Zone.DOMESTIC, Speed.EXPRESS): Rate(Decimal("12.00"), Decimal("1.50")),
    (Zone.NEIGHBOR, Speed.STANDARD): Rate(Decimal("9.00"), Decimal("1.10")),
    (Zone.NEIGHBOR, Speed.EXPRESS): Rate(Decimal("20.00"), Decimal("2.25")),
    (Zone.INTERNATIONAL, Speed.STANDARD): Rate(Decimal("15.00"), Decimal("2.00")),
    (Zone.INTERNATIONAL, Speed.EXPRESS): Rate(Decimal("35.00"), Decimal("4.00")),
}
NEIGHBORS = {"CA", "MX"}
FREE_SHIPPING_THRESHOLD = Decimal("100")
MEMBER_DISCOUNT = Decimal("0.9")


def zone_for(country: str) -> Zone:
    if country == "US":
        return Zone.DOMESTIC
    if country in NEIGHBORS:
        return Zone.NEIGHBOR
    return Zone.INTERNATIONAL


def ships_free(subtotal: Decimal, zone: Zone, speed: Speed, is_member: bool) -> bool:
    domestic_standard = zone is Zone.DOMESTIC and speed is Speed.STANDARD
    return domestic_standard and (is_member or subtotal > FREE_SHIPPING_THRESHOLD)


def shipping_cost(order: Order, speed: Speed, *, is_member: bool) -> Decimal:
    zone = zone_for(order.country)
    if ships_free(order.subtotal, zone, speed, is_member):
        return Decimal("0.00")
    rate = RATES[(zone, speed)]
    cost = rate.base + rate.per_kg * order.total_weight_kg
    if is_member:
        cost *= MEMBER_DISCOUNT
    return cost.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
```

### Takeaways
- Boolean parameters are a smell at the call site first: if the call reads `f(x, True, False)`, reach for an enum or keyword-only arguments.
- When branches differ only in their numbers, the numbers want to be a table.
- A condition written twice is a rule waiting to drift. Name it once.
- Split "compute the price" from "apply the promotions": each phase becomes small enough to test on its own.

### Go deeper
- Martin Fowler, *Refactoring* (2nd ed.), "Remove Flag Argument" and "Split Phase".
- Python docs, `decimal` module, "Quick-start tutorial".
