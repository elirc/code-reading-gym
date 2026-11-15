// Lookups over the glossary data (glossary.ts).
import { GLOSSARY, type GlossaryEntry, type GlossaryKind } from './glossary';

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, ' ').trim();
const byName = new Map(GLOSSARY.map((e) => [norm(e.name), e]));

/** The entry for a catalog name, matched case- and separator-insensitively. */
export function findEntry(name: string): GlossaryEntry | undefined {
  return byName.get(norm(name));
}

export const KIND_TITLE: Record<GlossaryKind, string> = { smell: 'Smells', 'bug-class': 'Bug classes', refactoring: 'Refactorings' };

export function searchGlossary(query: string, kind?: GlossaryKind): GlossaryEntry[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return GLOSSARY.filter((e) => (!kind || e.kind === kind) && terms.every((t) => `${e.name} ${e.definition} ${e.lookFor}`.toLowerCase().includes(t))).sort((a, b) => a.name.localeCompare(b.name));
}

export { GLOSSARY };
