// A catalog name (smell, bug class, refactoring) that links to its glossary entry when there is one.
import { findEntry } from '../lib/glossaryIndex';
import { hrefFor } from '../lib/router';

export function GlossaryLink({ name }: { name: string }) {
  const entry = findEntry(name);
  if (!entry) return <>{name}</>;
  return (
    <a className="glossary-link" href={hrefFor.term(entry.name)}>
      {name}
    </a>
  );
}
