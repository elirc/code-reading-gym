# How to practise on a planted round

1. **Read cold.** `git diff main...review/round-N`. Allow yourself 45 to 60 minutes. Don't open the key.
2. **Write your review** in `my-reviews/round-N.md`. Use one entry per finding: file:line, severity
   (blocking / should-fix / nit), what is wrong, and a concrete input that breaks it. Also write your overall call:
   approve, approve with nits, or request changes.
3. **Mark confidence** on each finding: sure, likely or hunch.
4. **Compare** with the key, and score each planted defect as caught, partly or missed. Also count false alarms, and
   check whether you flagged either decoy.
5. **Reflect** in one line per miss: "What would I check next time to catch this?" Keep a running list. It becomes
   your personal checklist.
6. **Next round:** ask the planting agent for `round-N+1` and give it your misses. For example: "Weight toward
   categories I missed: pagination, invariant. Include one repeat of a missed category in a different file."

Track caught / missed per category across rounds. After about 5 rounds the weak categories are obvious.

To move a good find into Code Reading Gym, turn it into a diff or multi-file snippet (`docs/authoring.md`).
