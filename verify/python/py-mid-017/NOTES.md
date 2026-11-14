# py-mid-017 harness notes

Reviewer-facing detail, moved out of the learner write-up by the improvement council (one home per point).

## Exceptions the refactor preserves

The original reads the item weights, the country and the subtotal on every path, in that order. The improved version keeps that order on purpose, including on orders that ship free:

- a missing `subtotal` raises `KeyError` as before, even for a US standard order that would be free;
- a weight that cannot be multiplied by a rate (`None`, a string) raises the same `TypeError` as before.

The harness pins both against the original.

## The one known difference

A country that cannot be hashed (for example a list) was charged the international rate by the original, because `==` and `in (...)` compare without hashing. The improved version looks the country up in a dict, which raises `TypeError`. The write-up names this in one sentence. The harness's bad-input table pins the other errors against the original; an unhashable country is the documented exception to "behaviour preserved".

## Why not return early

Returning `0` before the weight is computed would read more simply, but it stops raising for bad weights on free orders, which changes observable behaviour (A7: errors raised for bad input are behaviour). The council suggested it; it was kept out deliberately and can ship as its own commit with the harness updated.

## Rate

`Rate` is a `NamedTuple` instead of a bare `(base_fee, per_kg)` tuple explained by a comment. Arithmetic is unchanged (same float operations in the same order), so every recorded price still matches.
