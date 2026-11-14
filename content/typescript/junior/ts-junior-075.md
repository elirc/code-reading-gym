---
id: ts-junior-075
title: Holiday cottage stay quote
headline: The loop visits the departure day too, so every stay is charged one extra night
lang: typescript
level: junior
kind: bug
topic: logic
tags: [off-by-one, half-open-range, loop-bound, date-arithmetic]
smells: []
refactorings: []
bug_class: off-by-one
domain: scheduling-calendars
context: Prices a stay in the booking widget of a holiday-cottage site. The date picker sends arrival and departure as `YYYY-MM-DD` strings, and Friday and Saturday nights are charged at the weekend rate.
est_minutes: 5
path: data-correctness
notice_first: L19-23
questions_in_order: true
---

## Code

```typescript
export interface RatePlan {
  weeknight: number;
  weekend: number;
  cleaningFee: number;
  minimumNights: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKEND_NIGHTS = new Set([5, 6]); // Friday and Saturday, by getUTCDay()

function toUtcDay(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function nightsBetween(arrival: string, departure: string): Date[] {
  const first = toUtcDay(arrival);
  const last = toUtcDay(departure);
  if (last <= first) {
    throw new RangeError('departure must be after arrival');
  }
  const nights: Date[] = [];
  for (let t = first; t <= last; t += DAY_MS) {
    nights.push(new Date(t));
  }
  return nights;
}

export function quoteStay(arrival: string, departure: string, plan: RatePlan) {
  const nights = nightsBetween(arrival, departure);
  if (nights.length < plan.minimumNights) {
    throw new RangeError(`stays here are at least ${plan.minimumNights} nights`);
  }
  let lodging = 0;
  for (const night of nights) {
    lodging += WEEKEND_NIGHTS.has(night.getUTCDay()) ? plan.weekend : plan.weeknight;
  }
  return { nights: nights.length, lodging, total: lodging + plan.cleaningFee };
}
```

## Questions

### Q1 mcq
The plan is `{ weeknight: 120, weekend: 150, cleaningFee: 40, minimumNights: 2 }`. A guest arrives on Friday 6 November 2026 and leaves on Sunday 8 November. What does `quoteStay` return?
- [x] `{ nights: 3, lodging: 420, total: 460 }`
  why: The loop visits Friday, Saturday and Sunday, and Sunday is priced as a weeknight.
- [ ] `{ nights: 2, lodging: 300, total: 340 }`
  why: Two weekend nights is what the guest sleeps, so it is the answer you get by reading intent.
- [ ] `{ nights: 3, lodging: 450, total: 490 }`
  why: Counts three nights and treats Sunday as part of the weekend.
- [ ] `{ nights: 2, lodging: 270, total: 310 }`
  why: Counts two nights but prices Saturday and Sunday, as if the first night were skipped.
> Friday is day 5 and Sunday is day 0. The loop starts at Friday and keeps going while `t` is at most Sunday, so it pushes Friday, Saturday and Sunday. Two weekend nights and one weeknight make 420, plus the 40 cleaning fee. The guest leaves on Sunday morning and never sleeps a Sunday night.

### Q2 line
For the stay in Q1, which line decides how many nights are charged?
answer: 23
> Line 23 runs the loop from the arrival day up to and including the departure day. Line 19 only refuses empty or reversed stays, and line 31 compares a count that line 23 has already made.

### Q3 short
With the same plan, a guest asks for a single night, Tuesday 10 to Wednesday 11 November. The owner set `minimumNights: 2` to refuse exactly this. What happens?
answer: The loop counts Tuesday and Wednesday, so the one-night stay looks like two nights. It passes the minimum-stay check and is quoted as two weeknights, 240 plus the 40 fee.
point: The one-night stay is counted as two nights.
point: It passes the minimum-stay check that should refuse it.
point: The guest is quoted two weeknights, 280 in total.
> The extra night hides two problems at once: the price is too high and the owner's rule is silently weakened. With `t < last` the stay is one night and line 31 throws.

## Review

- L23 | bug | `t <= last` visits the departure day as well as the arrival day, so every stay gets one night too many: one night is counted as two, Friday to Sunday as three. Nobody sleeps there on the departure day. Stop before it with `t < last`.
- L31 | question | Is there a test for a stay of exactly `minimumNights`, and one for one night fewer? Because of line 23 a one-night booking passes a two-night minimum today, and a boundary test on both sides of the minimum would have caught it.
- L12 | question | `Date.UTC` rolls `2026-02-30` over into 2 March and turns text it cannot read into `NaN`, which reaches the minimum-stay error with a misleading message. The date picker may never send those, but should the API refuse a date that does not round-trip?
- L13 | praise | Working in UTC days means every step of the loop is exactly 24 hours, so a stay over the weekend the clocks change still lands on midnight each time.
- L19-21 | praise | Refusing an empty or reversed stay before counting keeps a zero-night quote, which would charge only the cleaning fee, out of the booking flow.

## Write-up

### What to notice
Every count of things between two points has to decide whether each end is included. Read the loop on line 23 and name the first and last value of `t`. It starts on the arrival day and, because of `<=`, ends on the departure day. A stay from Tuesday to Wednesday therefore pushes two dates.

Now ask what one item is. A night is the date you go to sleep. The guest sleeps on the arrival date but leaves on the departure date, so the arrival is in and the departure is out. That is a half-open range, and a half-open range from `first` to `last` holds `last - first` days. A loop over it uses `<`.

The code itself gives a hint. Line 19 refuses a stay where departure equals arrival, so the author knows that stay has zero nights. With `<=` the loop would have counted it as one.

### Why it matters
Every guest pays for a night they do not stay, and a weekend that ends on Sunday is charged a Sunday night too. The minimum stay stops working as well: with a minimum of two, a one-night stay is counted as two and accepted, which is exactly the booking the owner wanted to refuse.

None of this throws. The quotes look reasonable, and the error only shows when a guest adds up the nights.

### Fixed version
One character changes on line 23.

```typescript
export interface RatePlan {
  weeknight: number;
  weekend: number;
  cleaningFee: number;
  minimumNights: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKEND_NIGHTS = new Set([5, 6]); // Friday and Saturday, by getUTCDay()

function toUtcDay(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function nightsBetween(arrival: string, departure: string): Date[] {
  const first = toUtcDay(arrival);
  const last = toUtcDay(departure);
  if (last <= first) {
    throw new RangeError('departure must be after arrival');
  }
  const nights: Date[] = [];
  for (let t = first; t < last; t += DAY_MS) {
    nights.push(new Date(t));
  }
  return nights;
}

export function quoteStay(arrival: string, departure: string, plan: RatePlan) {
  const nights = nightsBetween(arrival, departure);
  if (nights.length < plan.minimumNights) {
    throw new RangeError(`stays here are at least ${plan.minimumNights} nights`);
  }
  let lodging = 0;
  for (const night of nights) {
    lodging += WEEKEND_NIGHTS.has(night.getUTCDay()) ? plan.weekend : plan.weeknight;
  }
  return { nights: nights.length, lodging, total: lodging + plan.cleaningFee };
}
```

### Takeaways
- Nights, like most ranges, include the start and exclude the end: count end minus start, and a loop running while `t <= end` counts one extra.
- Before trusting a loop bound, name the first and last value it visits and check each against the domain.
- Test a counting rule on the smallest real case: one night, one item, one page.

### Go deeper
- Edsger W. Dijkstra, "Why numbering should start at zero" (EWD 831), on half-open ranges.
- MDN Web Docs, "Date.UTC()".
