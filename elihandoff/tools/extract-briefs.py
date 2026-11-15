"""Pull the ready-to-send briefs out of elihandoff/round2-plan.md into elihandoff/briefs/WS-*.md.

Each brief is the fenced block under its "### WS-…" heading. The placeholder line is replaced with the
MACHINE RULES block from section 5, and the shared content brief is split into WS-D and WS-E.
"""
import pathlib
import re

root = pathlib.Path(__file__).resolve().parents[2]
plan = (root / 'elihandoff' / 'round2-plan.md').read_text(encoding='utf-8')
out = root / 'elihandoff' / 'briefs'
out.mkdir(exist_ok=True)

rules = re.search(r"### Machine rules.*?```\n(.*?)```", plan, re.S).group(1).rstrip()
placeholder = '<paste the MACHINE RULES block from round2-plan.md section 5 here>'


def brief_after(heading: str) -> str:
    start = plan.index(heading)
    body = re.search(r"```\n(You are .*?)```", plan[start:], re.S).group(1)
    assert placeholder in body, heading
    return body.replace(placeholder, rules).rstrip() + '\n'


for ws, heading in [('A', '### WS-A'), ('B', '### WS-B'), ('C', '### WS-C')]:
    (out / f'WS-{ws}.md').write_text(brief_after(heading), encoding='utf-8')

content = brief_after('### WS-D and WS-E')
for ws, other in [('D', '[WS-E]'), ('E', '[WS-D]')]:
    lines = [l for l in content.split('\n') if other not in l]
    text = '\n'.join(lines).replace(f'[WS-{ws}]', '       ').replace('<label>', ws)
    (out / f'WS-{ws}.md').write_text(f'Your workstream label is {ws} (use it with heavy.sh).\n\n' + text, encoding='utf-8')

for p in sorted(out.glob('WS-*.md')):
    t = p.read_text(encoding='utf-8')
    print(p.name, len(t.split()), 'words', 'OK' if placeholder not in t else 'PLACEHOLDER LEFT')
