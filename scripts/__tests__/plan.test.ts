// plan:check against the real plan and against a copy broken in the ways A9 guards (docs/amendments.md A9).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { parse, stringify } from 'yaml';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const roots: string[] = [];
afterAll(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

type Slot = Record<string, unknown> & { id: string; lang: string; kind: string; wave?: string; primary: string[] };

function runCheck(root: string): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, ['--import', 'tsx', join(REPO, 'scripts', 'plan-check.ts'), '--quiet'], {
      cwd: REPO, env: { ...process.env, CRG_ROOT: root }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: `${err.stdout}\n${err.stderr}` };
  }
}

function rootWith(slots: Slot[]): string {
  const root = mkdtempSync(join(tmpdir(), 'crg-plan-'));
  roots.push(root);
  mkdirSync(join(root, 'plan'));
  writeFileSync(join(root, 'plan', 'slots.yaml'), stringify(slots), 'utf8');
  writeFileSync(join(root, 'plan', 'gold.yaml'), readFileSync(join(REPO, 'plan', 'gold.yaml'), 'utf8'), 'utf8');
  return root;
}
const realSlots = () => parse(readFileSync(join(REPO, 'plan', 'slots.yaml'), 'utf8')) as Slot[];

describe('plan:check (A9 restructure)', () => {
  test('the committed plan passes', () => {
    const r = runCheck(REPO);
    expect(r.out).toContain('plan:check OK');
    expect(r.code).toBe(0);
  });

  test('plan-patch keeps every A9 field and can remove one with null', () => {
    const root = rootWith([]);
    const original = readFileSync(join(REPO, 'plan', 'slots.yaml'), 'utf8');
    writeFileSync(join(root, 'plan', 'slots.yaml'), original, 'utf8');
    const patch = (args: string[]) => execFileSync(process.execPath, ['--import', 'tsx', join(REPO, 'scripts', 'plan-patch.ts'), ...args], {
      cwd: REPO, env: { ...process.env, CRG_ROOT: root }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    patch([]);
    expect(readFileSync(join(root, 'plan', 'slots.yaml'), 'utf8')).toBe(original);
    const target = realSlots().find((s) => typeof s.path === 'string' && typeof s.variant_of === 'string')!;
    writeFileSync(join(root, 'p.yaml'), `${target.id}: { path: null, mechanism: test-template }\n`, 'utf8');
    patch([join(root, 'p.yaml')]);
    const after = (parse(readFileSync(join(root, 'plan', 'slots.yaml'), 'utf8')) as Slot[]).find((s) => s.id === target.id)!;
    expect(after.path).toBeUndefined();
    expect(after.mechanism).toBe('test-template');
    expect(after.variant_of).toBe(target.variant_of);
    expect(after.wave).toBe(target.wave);
  });

  test('flags broken A9 fields', () => {
    const slots = realSlots();
    const byId = new Map(slots.map((s) => [s.id, s]));
    const find = (f: (s: Slot) => boolean) => slots.find(f)!;
    // clean_style and trap disagree
    const trap = find((s) => s.kind === 'clean' && s.clean_style === 'trap');
    trap.trap = false;
    // a cross-module smell planned as a single file
    const shotgun = find((s) => s.kind === 'smell' && s.primary.includes('Shotgun Surgery'));
    delete shotgun.format;
    // variant_of pointing at a later slot
    const later = find((s) => s.wave === 'later' && typeof s.variant_of === 'string');
    const otherLater = find((s) => s.wave === 'later' && s.kind === later.kind && s.id !== later.id && s.primary[0] === later.primary[0])
      ?? find((s) => s.wave === 'later' && s.id !== later.id);
    later.variant_of = otherLater.id;
    // a third slot of one mechanism in one language
    const python = slots.filter((s) => s.lang === 'python' && s.kind === 'bug' && !s.mechanism).slice(0, 3);
    for (const s of python) s.mechanism = 'test-template';
    // an unknown path
    find((s) => s.path === 'async').path = 'concurrency';
    expect(byId.size).toBe(800);

    const r = runCheck(rootWith(slots));
    expect(r.code).toBe(1);
    expect(r.out).toContain(`${trap.id}: trap: false disagrees with clean_style: trap`);
    expect(r.out).toContain(`${shotgun.id}: Shotgun Surgery is a cross-module smell: format must be multi-file`);
    expect(r.out).toContain(`${later.id}: variant_of ${otherLater.id} is not a core slot`);
    expect(r.out).toContain('python: mechanism test-template is used by 3 slots');
    expect(r.out).toContain('path `concurrency` is not one of');
  });
});
