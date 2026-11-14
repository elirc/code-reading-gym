// Glossary of the catalog names a learner sees after reveal: smells, bug classes and refactorings.
// Names match scripts/lib/catalog.ts (smells, REFACTORINGS) and scripts/plan-catalog.ts (BUG_CLASSES)
// exactly. Definitions are generic and never refer to a specific exercise.

import type { CheckId } from './checks';

export type GlossaryKind = 'smell' | 'bug-class' | 'refactoring';

export interface GlossaryEntry {
  name: string;
  kind: GlossaryKind;
  /** One or two plain sentences, at most 45 words. */
  definition: string;
  /** One sentence, at most 30 words: the concrete cue a reviewer can spot. */
  lookFor: string;
  /** Up to 3 other entry names in this file. */
  related?: string[];
  /** Smells and bug classes: the reading check that finds it (src/lib/checks.ts). Refactorings have none. */
  check?: CheckId;
}

export const GLOSSARY: GlossaryEntry[] = [
  // ------------------------------------------------------------------------------------------
  // General smells
  // ------------------------------------------------------------------------------------------
  {
    name: 'Mysterious Name',
    kind: 'smell',
    check: 'names',
    definition:
      'A function, variable or field whose name does not say what it holds or does. Every reader has to open the code to find out, and a misleading name sends them the wrong way.',
    lookFor:
      'Names like `data`, `tmp`, `handle`, `doIt` or `x2`, or a name whose literal meaning contradicts what the body actually does.',
    related: ['Rename'],
  },
  {
    name: 'Long Function',
    kind: 'smell',
    check: 'trace',
    definition:
      'A function that does so much that you cannot hold it in your head. Reviewers must trace many steps to check any one of them, and changes in one part risk the others.',
    lookFor:
      'A body you have to scroll, blank lines or comments separating stages, and local variables used far from where they were set.',
    related: ['Extract Function', 'Split Phase', 'Decompose Conditional'],
  },
  {
    name: 'Long Parameter List',
    kind: 'smell',
    check: 'names',
    definition:
      'A function that takes many parameters. Callers must remember their order and meaning, and arguments of the same type are easy to swap without any error.',
    lookFor:
      'Signatures with five or more parameters, or call sites passing a row of bare literals whose meaning you cannot tell without the definition.',
    related: ['Introduce Parameter Object', 'Remove Flag Argument', 'Combine Functions into Class'],
  },
  {
    name: 'Duplicated Code',
    kind: 'smell',
    check: 'change',
    definition:
      'The same logic written out in more than one place. A fix or rule change must be made in every copy, and copies that have drifted apart hide which version is right.',
    lookFor:
      'Two or more blocks with the same shape and only names or constants changed, especially copies that differ in one small detail.',
    related: ['Extract Function', 'Extract Custom Hook'],
  },
  {
    name: 'Feature Envy',
    kind: 'smell',
    check: 'change',
    definition:
      "A function that works mostly with another module's data rather than its own. The logic lives far from the data it depends on, so changes to that data ripple into the wrong place.",
    lookFor: 'A function that reads many fields of one other object or module and few of its own.',
    related: ['Move Function', 'Extract Function'],
  },
  {
    name: 'Data Clumps',
    kind: 'smell',
    check: 'change',
    definition:
      'The same few values that always travel together but are passed around separately. Each signature repeats them, and nothing ensures they stay consistent with one another.',
    lookFor:
      'The same group of parameters or fields, such as `start, end, timezone`, repeated across several signatures or structures.',
    related: ['Introduce Parameter Object', 'Replace Primitive with Object'],
  },
  {
    name: 'Primitive Obsession',
    kind: 'smell',
    check: 'change',
    definition:
      'Using bare strings, numbers or tuples for domain ideas such as money, email addresses or units. The rules for those values get re-implemented, or forgotten, at every place they are used.',
    lookFor:
      'Amounts as plain numbers, codes as raw strings, and the same parsing, formatting or validation repeated wherever such a value is handled.',
    related: ['Replace Primitive with Object', 'Introduce Parameter Object'],
  },
  {
    name: 'Repeated Switches',
    kind: 'smell',
    check: 'change',
    definition:
      'The same switch or if/else chain on the same value appearing in several places. Adding a new case means finding and updating every copy, and missing one is a silent bug.',
    lookFor:
      'Several `switch` statements or if/else chains testing the same type, status or kind field with the same set of cases.',
    related: ['Replace Conditional with Lookup Table', 'Replace Conditional with Polymorphism'],
  },
  {
    name: 'Flag Argument',
    kind: 'smell',
    check: 'names',
    definition:
      'A parameter, usually a boolean, that tells a function which of two behaviours to perform. Call sites become unreadable, and the function hides two jobs behind one name.',
    lookFor:
      'A boolean parameter that callers pass as a bare `true`/`false` literal, and that the body branches on near the top.',
    related: ['Remove Flag Argument', 'Introduce Parameter Object'],
  },
  {
    name: 'Deep Nesting',
    kind: 'smell',
    check: 'trace',
    definition:
      'Code indented many levels deep by nested conditions and loops. A reader must keep every enclosing condition in mind to know when a line runs, and the main path is hard to find.',
    lookFor:
      'Three or more levels of `if` or loop nesting, with the real work at the innermost level and `else` branches far below.',
    related: ['Replace Nested Conditional with Guard Clauses', 'Decompose Conditional', 'Extract Function'],
  },
  {
    name: 'Magic Literals',
    kind: 'smell',
    check: 'names',
    definition:
      'Unexplained numbers or strings written directly in the code. Readers cannot tell what they mean, and when the same value appears in several places they cannot tell which copies must change together.',
    lookFor:
      "Bare values like `86400`, `0.2` or `'pending'` in logic, especially when the same literal appears more than once.",
    related: ['Replace Magic Literal', 'Extract Variable'],
  },
  {
    name: 'Global or Mutable Shared Data',
    kind: 'smell',
    check: 'state',
    definition:
      'State that any code can read and change, such as module-level variables or shared mutable objects. When it holds a wrong value you cannot easily find which code changed it, and tests interfere with each other.',
    lookFor:
      'Module-level variables reassigned or mutated from several functions, or one object passed around and modified by many callers.',
    related: ['Encapsulate Variable', 'Inject Dependency'],
  },
  {
    name: 'Shotgun Surgery',
    kind: 'smell',
    check: 'change',
    definition:
      'A single change that forces many small edits across many files. Knowledge of one concept is scattered, so it is easy to miss one of the places that needed updating.',
    lookFor:
      'Knowledge of one concept, such as a list of plan types or a pricing rule, repeated across several files or modules.',
    related: ['Move Function', 'Replace Conditional with Lookup Table', 'Combine Functions into Class'],
  },
  {
    name: 'Divergent Change',
    kind: 'smell',
    check: 'change',
    definition:
      'One module that gets changed for many unrelated reasons, such as storage, formatting and business rules. Unrelated changes collide in it, and each edit risks breaking a different concern.',
    lookFor:
      'One file or function that mixes database access, business rules and output formatting, each a separate reason to edit it.',
    related: ['Split Phase', 'Move Function', 'Extract Function'],
  },
  {
    name: 'Message Chains',
    kind: 'smell',
    check: 'change',
    definition:
      'Code that reaches through a chain of objects to get what it needs. The caller now depends on the whole structure along the path, so any change to that structure breaks it.',
    lookFor: 'Long navigation chains such as `order.customer.account.address.city` or `a.getB().getC().getD()`.',
    related: ['Move Function', 'Encapsulate Variable'],
  },
  {
    name: 'Middle Man',
    kind: 'smell',
    check: 'trace',
    definition:
      'A class or module that mostly just forwards calls to another one. It adds a layer to read and maintain without adding any behaviour of its own.',
    lookFor: 'Most methods are one line that calls the same method on a wrapped object with the same arguments.',
    related: ['Inline Function', 'Move Function'],
  },
  {
    name: 'Speculative Generality',
    kind: 'smell',
    check: 'change',
    definition:
      'Abstractions, parameters or hooks added for future needs that never arrived. Readers must understand flexibility nobody uses, and it makes the real behaviour harder to see.',
    lookFor:
      'Interfaces with one implementation, parameters always passed the same value, or options and extension points that no caller uses.',
    related: ['Inline Function', 'Remove Dead Code'],
  },
  {
    name: 'Temporary Field',
    kind: 'smell',
    check: 'state',
    definition:
      'A field or variable that holds a meaningful value only during some operations and is empty or stale otherwise. Readers cannot tell when it is safe to use.',
    lookFor: 'Fields set in one method and read in another, often null or undefined outside one particular code path.',
    related: ['Split Phase', 'Extract Function', 'Combine Functions into Class'],
  },
  {
    name: 'Large Class or God Module',
    kind: 'smell',
    check: 'change',
    definition:
      'A class or module that has grown to own too many responsibilities. Everything depends on it, it is hard to test in isolation, and every change has to touch the same crowded file.',
    lookFor:
      'Hundreds of lines, many unrelated fields or exports, and groups of methods that use disjoint subsets of the state.',
    related: ['Move Function', 'Combine Functions into Class', 'Split Phase'],
  },
  {
    name: 'Refused Bequest',
    kind: 'smell',
    check: 'names',
    definition:
      'A subclass that inherits methods or data it does not want, ignoring or overriding them to do nothing. The inheritance promises an interface the subclass does not honour, which misleads callers.',
    lookFor:
      'Overrides that throw `not supported`, do nothing, or return a dummy value, and inherited members the subclass never uses.',
    related: ['Move Function', 'Replace Conditional with Polymorphism'],
  },
  {
    name: 'Comments as Deodorant',
    kind: 'smell',
    check: 'names',
    definition:
      'Comments that explain confusing code instead of the code being made clear. The comment covers the smell, and it can drift out of date while the code it describes changes.',
    lookFor:
      'Comments that restate what a block does, label stages of a long function, or explain what a cryptic name really means.',
    related: ['Extract Function', 'Rename', 'Extract Variable'],
  },
  {
    name: 'Dead Code',
    kind: 'smell',
    check: 'trace',
    definition:
      'Code that is never run or whose result is never used. Readers spend time understanding it and may keep it working through changes, all for nothing.',
    lookFor:
      'Unused functions, parameters or imports, branches whose condition can never be true, and commented-out blocks.',
    related: ['Remove Dead Code', 'Inline Function'],
  },
  {
    name: 'Loops That Should Be Pipelines',
    kind: 'smell',
    check: 'trace',
    definition:
      'A hand-written loop doing filtering, mapping or accumulation that a collection pipeline would express directly. The reader must simulate the loop to discover a simple data transformation.',
    lookFor:
      'A loop that pushes into an accumulator, with `if` and `continue` acting as a filter and the loop body computing a mapped value.',
    related: ['Replace Loop with Pipeline'],
  },
  {
    name: 'Insider Trading',
    kind: 'smell',
    check: 'change',
    definition:
      "Two modules that know too much about each other's internals and pass private data back and forth. They cannot change independently, and their coupling is hidden from anyone reading only one of them.",
    lookFor:
      "Code reaching into another module's private fields or underscore-prefixed members, or two modules mutating each other's state.",
    related: ['Move Function', 'Encapsulate Variable'],
  },
  {
    name: 'Lazy Element',
    kind: 'smell',
    check: 'trace',
    definition:
      'A function, class or module that does too little to justify its existence. It adds a name and an indirection for the reader to follow without adding meaning.',
    lookFor:
      'A wrapper whose body is a single call or expression that is no clearer than the name, or a class with one trivial method.',
    related: ['Inline Function', 'Remove Dead Code'],
  },
  {
    name: 'Mixed Levels of Abstraction',
    kind: 'smell',
    check: 'names',
    definition:
      'A function that mixes high-level steps with low-level details, such as a business rule next to string slicing. The reader keeps switching between what the code means and how it works.',
    lookFor:
      'Calls with intention-revealing names interleaved with raw index arithmetic, string building, or byte and SQL handling in the same function.',
    related: ['Extract Function', 'Split Phase'],
  },
  {
    name: 'Query and Modifier Combined',
    kind: 'smell',
    check: 'names',
    definition:
      'A function that both returns a value and changes state. Callers who only want the answer trigger the side effect, so it cannot be called freely, cached, or reordered safely.',
    lookFor:
      'A function named like a question (`get`, `is`, `find`) that also writes, increments, deletes, or sends something.',
    related: ['Separate Query from Modifier'],
  },

  // ------------------------------------------------------------------------------------------
  // Python smells
  // ------------------------------------------------------------------------------------------
  {
    name: 'dicts used as objects',
    kind: 'smell',
    check: 'change',
    definition:
      'In Python, passing plain dicts with fixed string keys where a dataclass or class belongs. Typos in keys fail only at runtime, and every reader must guess which keys exist.',
    lookFor:
      "Repeated `record['field']` or `.get('field', default)` lookups on the same keys across functions, and dicts built with the same literal keys.",
    related: ['Combine Functions into Class', 'Replace Primitive with Object', 'Parse at Boundary'],
  },
  {
    name: 'isinstance ladders',
    kind: 'smell',
    check: 'change',
    definition:
      'In Python, a chain of `isinstance` checks choosing behaviour by type. Each new type needs another branch, and the logic for one type is scattered across every ladder.',
    lookFor:
      'An `if isinstance(x, A): ... elif isinstance(x, B): ...` chain, especially the same chain repeated in several functions.',
    related: ['Replace Conditional with Polymorphism', 'Replace Conditional with Lookup Table'],
  },
  {
    name: 'kitchen-sink utils.py',
    kind: 'smell',
    check: 'change',
    definition:
      'In Python, a catch-all `utils.py` module collecting unrelated helpers. Its name says nothing, everything imports it, and helpers live far from the code that uses them.',
    lookFor: 'A `utils.py` or `helpers.py` mixing date, string, database and business functions with no common theme.',
    related: ['Move Function'],
  },
  {
    name: 'bare except',
    kind: 'smell',
    check: 'failure',
    definition:
      'In Python, an `except:` clause with no exception type. It catches everything, including `KeyboardInterrupt`, `SystemExit` and programming errors, so real bugs are hidden and the program may refuse to stop.',
    lookFor: '`except:` or `except BaseException:` with a body that logs, passes, or returns a default value.',
    related: ['Narrow Exception'],
  },
  {
    name: 'getters and setters ported from Java',
    kind: 'smell',
    check: 'names',
    definition:
      'In Python, writing `get_x()` and `set_x()` methods for plain attributes. Python attributes can be read directly and upgraded to a `@property` later, so the methods add ceremony with no protection.',
    lookFor:
      'Methods like `get_name(self): return self._name` and `set_name(self, v): self._name = v` with no other logic.',
    related: ['Inline Function', 'Encapsulate Variable'],
  },
  {
    name: 'mutable class attributes',
    kind: 'smell',
    check: 'state',
    definition:
      'In Python, a list, dict or set assigned at class level rather than in `__init__`. Every instance shares that one object, so a change made through one instance appears in all of them.',
    lookFor:
      'A class body line like `items = []` or `cache = {}` that methods later mutate through `self.items.append(...)`.',
    related: ['Encapsulate Variable'],
  },

  // ------------------------------------------------------------------------------------------
  // TypeScript smells
  // ------------------------------------------------------------------------------------------
  {
    name: 'any leaking across boundaries',
    kind: 'smell',
    check: 'trust',
    definition:
      'In TypeScript, an `any` value from parsed JSON, an API or a library that spreads into the rest of the code. The compiler stops checking everything it touches, so type errors surface only at runtime.',
    lookFor:
      '`any` in exported function signatures or return types, or `JSON.parse` and `fetch` results passed on without validation.',
    related: ['Parse at Boundary'],
  },
  {
    name: 'optional-everything types',
    kind: 'smell',
    check: 'names',
    definition:
      'In TypeScript, a type where almost every field is optional (`?`). It allows combinations that are not valid states, so every reader must add null checks and guess which fields come together.',
    lookFor:
      'Interfaces where most fields end in `?`, followed by code checking several of them to work out which situation it is in.',
    related: ['Introduce Discriminated Union', 'Parse at Boundary'],
  },
  {
    name: 'stringly-typed state',
    kind: 'smell',
    check: 'state',
    definition:
      'Representing a fixed set of states or structured values as plain `string`. The type system cannot catch a misspelled state or an invalid value, and valid values are documented nowhere.',
    lookFor: "A field typed `string` that is only ever compared against a few literals, such as `status === 'shiped'`.",
    related: [
      'Replace Primitive with Object',
      'Introduce Discriminated Union',
      'Replace Conditional with Lookup Table',
    ],
  },
  {
    name: 'unsafe as assertions',
    kind: 'smell',
    check: 'trust',
    definition:
      'In TypeScript, using `value as SomeType` to tell the compiler what a value is without checking it. If the data does not match, the compiler stays silent and the failure appears later, far from its cause.',
    lookFor: '`as` casts on parsed JSON, API responses or `unknown`, and double casts like `as unknown as T`.',
    related: ['Parse at Boundary', 'Introduce Discriminated Union'],
  },
  {
    name: 'enum vs union misuse',
    kind: 'smell',
    check: 'change',
    definition:
      'In TypeScript, choosing an `enum` where a string-literal union fits better, or the reverse, or mixing both for the same set of values. Conversions multiply, and numeric enums silently accept any number.',
    lookFor:
      'An enum and a matching string union defined side by side, casts between them, or numeric enum values stored and compared as numbers.',
    related: ['Replace Conditional with Lookup Table', 'Introduce Discriminated Union'],
  },
  {
    name: 'boolean soup instead of discriminated unions',
    kind: 'smell',
    check: 'state',
    definition:
      'In TypeScript, modelling one state with several booleans such as `isLoading`, `isError` and `isDone`. Impossible combinations become representable, and every reader must work out which mixes can really happen.',
    lookFor:
      'Two or more related boolean flags on one object, checked together in conditions like `if (!isLoading && !error && data)`.',
    related: ['Introduce Discriminated Union'],
  },

  // ------------------------------------------------------------------------------------------
  // React smells
  // ------------------------------------------------------------------------------------------
  {
    name: 'derived state in useEffect',
    kind: 'smell',
    check: 'state',
    definition:
      'In React, storing a value in state and updating it from a `useEffect` when it could be computed from props or other state. It costs an extra render and can briefly show stale values.',
    lookFor:
      "A `useEffect` whose body only calls a setter with a value computed from its dependencies, like `setFullName(first + ' ' + last)`.",
    related: ['Derive Instead of Sync'],
  },
  {
    name: 'effect chains',
    kind: 'smell',
    check: 'order',
    definition:
      'In React, effects that set state which triggers other effects, forming a hidden sequence. The flow is hard to follow, causes extra renders, and can loop or run out of order.',
    lookFor: "Several `useEffect` hooks where one effect's state update is another effect's dependency.",
    related: ['Derive Instead of Sync', 'Extract Function'],
  },
  {
    name: 'prop drilling',
    kind: 'smell',
    check: 'change',
    definition:
      'In React, passing props through layers of components that do not use them, only to reach a deep child. Every layer must change when the data changes, and the real consumer is hard to find.',
    lookFor: 'Props received and passed straight down unchanged through two or more intermediate components.',
    related: ['Move Function', 'Inline Function'],
  },
  {
    name: 'god components',
    kind: 'smell',
    check: 'change',
    definition:
      'In React, one component that fetches data, holds many pieces of state, handles every event and renders a large tree. It is hard to test, and any change re-reads the whole thing.',
    lookFor: 'A component with many `useState` and `useEffect` calls, several handlers, and hundreds of lines of JSX.',
    related: ['Extract Custom Hook', 'Extract Function', 'Split Phase'],
  },
  {
    name: 'boolean prop explosion',
    kind: 'smell',
    check: 'names',
    definition:
      'In React, a component configured by many boolean props. The combinations multiply, many are contradictory, and the component body fills with conditions about which mix it received.',
    lookFor:
      'Call sites like `<Button primary small outline disabled loading />` and a body branching on several of those flags.',
    related: ['Introduce Discriminated Union'],
  },
  {
    name: 'duplicated server state',
    kind: 'smell',
    check: 'state',
    definition:
      'In React, copying data fetched from a server into local component state or several stores. The copies drift apart, so the screen shows stale or conflicting values after an update.',
    lookFor:
      'Fetched data copied into `useState` with `setX(response)`, or the same record held in more than one component or store.',
    related: ['Derive Instead of Sync'],
  },
  {
    name: 'unstable inline deps',
    kind: 'smell',
    check: 'contract',
    definition:
      'In React, objects, arrays or functions created inline during render and listed as hook dependencies or memoized props. They are new on every render, so effects rerun and memoization never helps.',
    lookFor:
      'A dependency array or memoized child prop holding an inline object, array or arrow function created in the render body.',
    related: ['Extract Variable', 'Extract Function'],
  },
  {
    name: 'useState used for refs',
    kind: 'smell',
    check: 'contract',
    definition:
      'In React, keeping values in `useState` that never affect what is rendered, such as timer IDs or previous values. Each update causes a pointless re-render; `useRef` holds such values without one.',
    lookFor:
      'State that is set but never read in JSX, such as interval IDs, DOM handles, or flags only read inside handlers.',
    related: ['Extract Custom Hook'],
  },
  {
    name: 'list keys from index',
    kind: 'smell',
    check: 'contract',
    definition:
      'In React, using the array index as the `key` for list items. When items are inserted, removed or reordered, React pairs state and DOM with the wrong item.',
    lookFor: '`items.map((item, i) => <Row key={i} ... />)` on a list that can be reordered, filtered, or edited.',
    related: ['Replace Index Key with Stable Key'],
  },

  // ------------------------------------------------------------------------------------------
  // Node smells
  // ------------------------------------------------------------------------------------------
  {
    name: 'fat route handlers',
    kind: 'smell',
    check: 'change',
    definition:
      'In Node, HTTP route handlers that parse input, apply business rules, query the database and format the response all in one function. The logic cannot be reused or tested without a running server.',
    lookFor:
      'A long `app.get` or `router.post` callback mixing `req` and `res` handling with SQL, validation and business rules.',
    related: ['Extract Function', 'Split Phase'],
  },
  {
    name: 'callback and promise mixing',
    kind: 'smell',
    check: 'failure',
    definition:
      'In Node, combining callback-style APIs and promises in one flow. Errors can escape both paths, callbacks can fire twice, and the order of operations becomes hard to follow.',
    lookFor:
      'A `new Promise` wrapping callbacks with extra logic inside, `async` functions that also take a `callback`, or `.then` inside a callback.',
    related: ['Replace Callback with Promise'],
  },
  {
    name: 'config read everywhere',
    kind: 'smell',
    check: 'change',
    definition:
      'In Node, configuration values loaded and parsed in many modules instead of once. Defaults and parsing differ between places, and tests cannot easily substitute settings.',
    lookFor:
      "Repeated config file reads or `config.get('...')` calls with their own defaults, spread across unrelated modules.",
    related: ['Encapsulate Variable', 'Inject Dependency'],
  },
  {
    name: 'swallowed errors in streams',
    kind: 'smell',
    check: 'failure',
    definition:
      "In Node, chaining streams with `.pipe()` without handling each stream's errors. `.pipe()` does not forward errors, so a failure can go unreported, leave streams open, or hang the request.",
    lookFor:
      "`a.pipe(b).pipe(c)` with no `error` listener on each stream, or an empty `on('error', () => {})` handler.",
    related: ['Replace Pipe with Pipeline', 'Narrow Exception'],
  },
  {
    name: 'process.env scattered through the code',
    kind: 'smell',
    check: 'change',
    definition:
      'In Node, reading `process.env` directly in many modules. Missing or malformed variables surface only when that code runs, parsing is repeated inconsistently, and tests must mutate global state.',
    lookFor:
      "`process.env.SOMETHING` read inside functions across many files, often with inline `parseInt` or `|| 'default'`.",
    related: ['Encapsulate Variable', 'Inject Dependency', 'Parse at Boundary'],
  },
  {
    name: 'sync fs calls in request paths',
    kind: 'smell',
    check: 'contract',
    definition:
      'In Node, calling synchronous file system functions such as `readFileSync` while handling a request. They block the single event loop thread, so every other request waits.',
    lookFor:
      '`fs.readFileSync`, `writeFileSync`, `existsSync` or similar inside route handlers or functions they call.',
    related: ['Split Phase', 'Encapsulate Variable'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: logic
  // ------------------------------------------------------------------------------------------
  {
    name: 'off-by-one',
    kind: 'bug-class',
    check: 'edges',
    definition:
      'A loop, index or count that is one too many or one too few. It often passes casual tests and fails only on the first or last item.',
    lookFor:
      'Loop bounds like `i <= arr.length`, `range(1, n)`, slice ends, and `length - 1` arithmetic; check the first and last iteration by hand.',
    related: ['wrong-boundary', 'missing-edge-case'],
  },
  {
    name: 'wrong-boundary',
    kind: 'bug-class',
    check: 'edges',
    definition:
      'A comparison that includes or excludes the edge value incorrectly, such as `<` where `<=` was meant. Values exactly at a limit, like an expiry time or a price threshold, get the wrong result.',
    lookFor:
      '`<` versus `<=` and `>` versus `>=` in range checks, thresholds and expiry tests; ask what happens at exactly the limit.',
    related: ['off-by-one', 'missing-edge-case'],
  },
  {
    name: 'inverted-condition',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'A condition that tests the opposite of what was intended, so the code takes the wrong branch. It often reads plausibly because the surrounding names suggest the right meaning.',
    lookFor:
      'Negations (`!`, `not`), early returns, and `if`/`else` branches whose bodies do not match what the condition name says.',
    related: ['boolean-operator-mistake', 'truthiness'],
  },
  {
    name: 'falsy-zero',
    kind: 'bug-class',
    check: 'edges',
    definition:
      'Treating a valid zero (or empty string) as missing because it is falsy. A count of 0 or a price of 0 is then skipped, defaulted, or reported as absent.',
    lookFor: '`if (!count)`, `value || default`, or `if not amount` applied to numbers that can legitimately be zero.',
    related: ['truthiness', 'errors-as-null'],
  },
  {
    name: 'mutable-default-argument',
    kind: 'bug-class',
    check: 'state',
    definition:
      'In Python, a default value like `[]` or `{}` is created once when the function is defined, not on each call. Mutations persist between calls, so data leaks from one call into the next.',
    lookFor: '`def f(items=[])` or `def f(opts={})` where the function appends to or modifies the default.',
    related: ['aliasing-shared-mutation', 'mutable class attributes'],
  },
  {
    name: 'aliasing-shared-mutation',
    kind: 'bug-class',
    check: 'state',
    definition:
      'Two variables refer to the same object, and a change through one unexpectedly changes what the other sees. Copies that were assumed to be independent are not.',
    lookFor:
      'Objects or arrays assigned or passed then mutated, `new Array(n).fill({})`, shallow copies of nested data, or `[[0] * n] * m`.',
    related: ['reference-vs-value', 'immutability-violation'],
  },
  {
    name: 'stale-closure',
    kind: 'bug-class',
    check: 'order',
    definition:
      "A function captures a variable's value at the time it was created and keeps using that old value after it has changed. Common in callbacks, timers and React hooks.",
    lookFor:
      'Callbacks, `setInterval` or effect handlers reading state or props without listing them as dependencies, or `setX(x + 1)` inside a long-lived callback.',
    related: ['variable-scope', 'async-ordering'],
  },
  {
    name: 'timezone-date-math',
    kind: 'bug-class',
    check: 'contract',
    definition:
      'Date and time arithmetic that ignores time zones, daylight saving or calendar rules. Results shift by hours or a day for some users or on some dates.',
    lookFor:
      'Adding `24 * 60 * 60 * 1000` for a day, mixing local and UTC methods, parsing date strings without a zone, or comparing dates as strings.',
    related: ['flaky-time-dependent-test', 'equality-semantics'],
  },
  {
    name: 'float-money',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'Storing or calculating money with binary floating-point numbers, which cannot represent most decimal fractions exactly. Totals drift by fractions of a cent and comparisons fail.',
    lookFor:
      'Prices as floats like `0.1 + 0.2`, `Math.round(x * 100) / 100` scattered around, or equality checks on computed amounts.',
    related: ['integer-division', 'Primitive Obsession'],
  },
  {
    name: 'integer-division',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'Division that truncates or floors the result when a fractional answer was needed, or the reverse. Averages, percentages and splits come out wrong, often by silently losing the remainder.',
    lookFor:
      '`//` in Python, `Math.floor` or `| 0` on a division, and splits of a total where the remainder is never distributed.',
    related: ['float-money', 'off-by-one'],
  },
  {
    name: 'sort-comparator',
    kind: 'bug-class',
    check: 'contract',
    definition:
      "A sort that uses the wrong ordering, such as JavaScript's default string sort on numbers or a comparator that returns a boolean. The order looks right on small samples but is wrong in general.",
    lookFor:
      '`.sort()` with no comparator on numbers, comparators returning `a > b`, or comparisons that are inconsistent for equal items.',
    related: ['equality-semantics', 'missing-edge-case'],
  },
  {
    name: 'boolean-operator-mistake',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'Using the wrong logical operator or precedence, such as `&&` for `||`, or relying on short-circuit behaviour incorrectly. The condition is true or false in cases the author did not intend.',
    lookFor:
      'Mixed `&&` and `||` without parentheses, negated compound conditions, `??` mixed with `||`, or `a || b` used as a default when `a` can be falsy.',
    related: ['inverted-condition', 'truthiness', 'falsy-zero'],
  },
  {
    name: 'async-ordering',
    kind: 'bug-class',
    check: 'order',
    definition:
      'Code that assumes asynchronous operations finish in the order they started or before the next line runs. Results arrive late or out of order, and the code acts on outdated data.',
    lookFor:
      'Responses written to state without checking they are still current, `forEach` with `async` callbacks, or work started but used before it completes.',
    related: ['missing-await', 'race-condition', 'stale-closure'],
  },
  {
    name: 'missing-await',
    kind: 'bug-class',
    check: 'order',
    definition:
      'Calling an async function without awaiting it, so the code continues with a pending promise instead of the result. Checks pass wrongly, errors go unhandled, and work may not finish.',
    lookFor:
      'Calls to async functions with no `await`, a promise used in an `if`, or `return` of an un-awaited call inside `try`.',
    related: ['async-ordering', 'unhandled-promise-rejection'],
  },
  {
    name: 'race-condition',
    kind: 'bug-class',
    check: 'order',
    definition:
      'The outcome depends on the timing of concurrent operations that read and write the same data. It works in testing and fails under load, when two operations interleave.',
    lookFor:
      'Read-then-write sequences on shared data with an `await` or I/O between, such as check-then-insert or read-modify-write without a lock or transaction.',
    related: ['async-ordering', 'cache-invalidation', 'retry-without-idempotency'],
  },
  {
    name: 'missing-return-after-response',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'In a server handler, sending a response, often an error, and then continuing to run instead of returning. The rest of the handler still executes, may try to send a second response, or performs the action it rejected.',
    lookFor:
      '`res.status(400).send(...)` or `res.json(...)` inside an `if` with no `return`, followed by more handler code.',
    related: ['inverted-condition', 'fat route handlers'],
  },
  {
    name: 'cache-invalidation',
    kind: 'bug-class',
    check: 'state',
    definition:
      'A cache keeps serving data after the source has changed, because an update path forgot to evict or refresh the entry, or the cache key misses part of the input.',
    lookFor:
      'Write or update functions that do not touch the cache, cache keys missing a parameter, or expiry checks that never run.',
    related: ['unbounded-cache', 'race-condition'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: error handling
  // ------------------------------------------------------------------------------------------
  {
    name: 'swallowed-exception',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'Catching an error and doing nothing useful with it, so the failure disappears. The program continues in a bad state and nobody learns that something went wrong.',
    lookFor:
      'Empty `catch` blocks, `except: pass`, or handlers that only log and then carry on as if the operation succeeded.',
    related: ['catching-too-broadly', 'errors-as-null', 'Narrow Exception'],
  },
  {
    name: 'catching-too-broadly',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'Catching every kind of error when only one specific failure was expected. Unrelated bugs, such as typos or null references, get handled as if they were the expected case and are hidden.',
    lookFor:
      '`catch (e)` or `except Exception` around large blocks, with handling that only makes sense for one specific error.',
    related: ['swallowed-exception', 'bare except', 'Narrow Exception'],
  },
  {
    name: 'lost-stack-trace',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'Re-throwing or wrapping an error in a way that discards the original error and its stack trace. Debugging then starts from the wrapper, with no record of where the failure began.',
    lookFor:
      '`throw new Error(e.message)`, `raise X from None`, `raise NewError()` inside `except` without `from e`, or wrapping without a `cause`.',
    related: ['swallowed-exception', 'catching-too-broadly'],
  },
  {
    name: 'errors-as-null',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'Returning `null`, `None` or a default value to signal failure. Callers cannot tell an error from a genuine empty result, and the reason for the failure is lost.',
    lookFor:
      '`catch` blocks that `return null` or `[]`, and callers that treat a missing result the same as nothing found.',
    related: ['swallowed-exception', 'falsy-zero'],
  },
  {
    name: 'partial-write-no-rollback',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'A sequence of writes that stops halfway when one step fails, leaving data inconsistent. Earlier writes are not undone, so records disagree with each other.',
    lookFor:
      'Several inserts, updates or file writes in a row with no transaction, rollback, or cleanup in the error path.',
    related: ['retry-without-idempotency', 'race-condition'],
  },
  {
    name: 'retry-without-backoff',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'Retrying a failed call immediately or at a fixed rapid interval. When a service is overloaded, the retries add load and make recovery slower for everyone.',
    lookFor:
      'Retry loops with no delay, a constant short delay, no cap on attempts, or no random jitter between attempts.',
    related: ['retry-without-idempotency'],
  },
  {
    name: 'retry-without-idempotency',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'Retrying an operation that is not safe to repeat, such as charging a card or sending an email. If the first attempt actually succeeded, the retry does it twice.',
    lookFor:
      'Retries around non-idempotent calls (payments, inserts, messages) with no idempotency key or check for prior success.',
    related: ['retry-without-backoff', 'partial-write-no-rollback'],
  },
  {
    name: 'unhandled-promise-rejection',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'A promise that can reject with nobody handling the error. In Node this can crash the process; elsewhere the failure is silently lost.',
    lookFor:
      'Promises started and not awaited or returned, `.then` without `.catch`, or async calls inside event handlers and `forEach`.',
    related: ['missing-await', 'swallowed-exception'],
  },
  {
    name: 'missing-error-boundary',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'In React, a render error with no error boundary component to catch it, so one failing component unmounts the whole app and leaves a blank screen.',
    lookFor:
      'Risky subtrees, such as those rendering third-party or remote data, with no surrounding error boundary or fallback UI.',
    related: ['unhandled-promise-rejection', 'swallowed-exception'],
  },
  {
    name: 'resource-leak',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'Opening a file, connection, timer or listener and not closing it on every path, especially when an error occurs. The resource stays held and the process eventually runs out of it.',
    lookFor:
      '`open`, `connect` or `setInterval` with no matching close in a `finally`, `with`, or cleanup function, and early returns before cleanup.',
    related: ['swallowed errors in streams', 'partial-write-no-rollback'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: security
  // ------------------------------------------------------------------------------------------
  {
    name: 'sql-injection',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'Building SQL by inserting user input directly into the query text, so crafted input can change what the query does, such as reading or deleting other data.',
    lookFor:
      'Query strings built with `+`, template literals or f-strings containing request values instead of bound parameters.',
    related: ['missing-output-escaping', 'Parse at Boundary'],
  },
  {
    name: 'path-traversal',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'Building a file path from user input without confining it, so values like `../` reach files outside the intended directory.',
    lookFor:
      '`path.join(root, userInput)` or string concatenation with no check that the resolved path stays inside the root; `startsWith` on unresolved paths.',
    related: ['missing-authorization-idor', 'Parse at Boundary'],
  },
  {
    name: 'xss-dangerously-set-inner-html',
    kind: 'bug-class',
    check: 'trust',
    definition:
      "In React, rendering untrusted HTML through `dangerouslySetInnerHTML`, which bypasses React's escaping. Attacker-supplied script can then run in other users' browsers.",
    lookFor:
      '`dangerouslySetInnerHTML={{ __html: value }}` where `value` comes from users, URLs or an API without sanitizing.',
    related: ['missing-output-escaping'],
  },
  {
    name: 'secrets-in-code-or-logs',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'API keys, passwords or tokens written into source code or printed into logs. Anyone with access to the repository or log system can then use them.',
    lookFor: 'Literal keys or passwords in code, and logging of whole request objects, headers, configs or tokens.',
    related: ['process.env scattered through the code'],
  },
  {
    name: 'missing-authorization-idor',
    kind: 'bug-class',
    check: 'trust',
    definition:
      "Fetching or changing a record by an ID from the request without checking that the current user may access it (an insecure direct object reference). Users can read or edit others' data by changing the ID.",
    lookFor:
      'Lookups by `req.params.id` or similar with no ownership or permission check against the authenticated user.',
    related: ['path-traversal'],
  },
  {
    name: 'unsafe-deserialization',
    kind: 'bug-class',
    check: 'trust',
    definition:
      "Turning untrusted bytes into objects with a format that can run code or build arbitrary types, such as Python `pickle` or YAML's full loader.",
    lookFor:
      '`pickle.loads`, `yaml.load` without a safe loader, `eval` on input, or similar deserializers fed request or file data.',
    related: ['prototype-pollution', 'Parse at Boundary'],
  },
  {
    name: 'weak-token-comparison',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'Comparing secrets such as tokens or signatures with ordinary equality, which stops at the first differing character. Timing differences can let an attacker guess the secret piece by piece.',
    lookFor:
      '`==` or `===` on HMACs, API keys or reset tokens instead of a constant-time comparison like `timingSafeEqual` or `hmac.compare_digest`.',
    related: ['equality-semantics'],
  },
  {
    name: 'open-redirect',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'Redirecting to a URL taken from user input without checking where it points. Attackers can craft links on your domain that send victims to a malicious site.',
    lookFor: '`res.redirect(req.query.next)` or similar, with no allow-list or same-origin check on the target.',
    related: ['Parse at Boundary'],
  },
  {
    name: 'prototype-pollution',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'In JavaScript, merging or assigning untrusted keys into objects so a key like `__proto__` modifies the shared prototype. Every object in the process can then gain attacker-chosen properties.',
    lookFor:
      'Recursive merge or set-by-path functions copying user-provided keys without blocking `__proto__`, `constructor` and `prototype`.',
    related: ['unsafe-deserialization'],
  },
  {
    name: 'missing-output-escaping',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'Inserting untrusted text into HTML, or another output format, without escaping its special characters. Injected markup or script then runs for whoever views the output.',
    lookFor:
      'Template strings or string concatenation building HTML from user data, `innerHTML` assignments, or templates with autoescaping turned off.',
    related: ['xss-dangerously-set-inner-html', 'sql-injection'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: performance
  // ------------------------------------------------------------------------------------------
  {
    name: 'n-plus-one-query',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'Running one query to fetch a list and then one more query per item. It is fast in development with little data and slow in production as the list grows.',
    lookFor: 'A database or API call inside a loop over query results, or lazy-loaded relations accessed per item.',
    related: ['quadratic-loop'],
  },
  {
    name: 'quadratic-loop',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'An algorithm whose work grows with the square of its input, often a nested loop or a linear search inside a loop. It looks fine on small inputs and becomes very slow on large ones.',
    lookFor:
      '`includes`, `indexOf`, `find` or `in list` inside a loop over a similar-sized collection, or nested loops over the same data.',
    related: ['n-plus-one-query', 'accidental-complexity'],
  },
  {
    name: 'unnecessary-re-render',
    kind: 'bug-class',
    check: 'state',
    definition:
      'In React, components rendering again when nothing they show has changed, often because a parent passes new object or function props each time. Large trees then feel sluggish.',
    lookFor:
      'Inline objects or callbacks passed to memoized children, context values recreated each render, or state lifted higher than needed.',
    related: ['missing-memoization', 'unstable inline deps'],
  },
  {
    name: 'missing-memoization',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'Repeating an expensive computation on every render or call when its inputs have not changed. Time is wasted and, in React, children re-render needlessly.',
    lookFor:
      'Heavy sorting, filtering or parsing in a render body or hot path with stable inputs, and no `useMemo`, cache or precomputation.',
    related: ['premature-memoization', 'unnecessary-re-render'],
  },
  {
    name: 'premature-memoization',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'Caching or memoizing cheap work, which adds complexity and memory with no measurable gain. Wrong dependencies can also make results stale.',
    lookFor:
      '`useMemo` or `useCallback` around trivial expressions, or caches for cheap pure functions, especially with incomplete dependency lists.',
    related: ['missing-memoization', 'Speculative Generality'],
  },
  {
    name: 'blocking-event-loop',
    kind: 'bug-class',
    check: 'contract',
    definition:
      'Running long synchronous work on the JavaScript event loop, such as heavy computation or sync I/O. While it runs, no other request, timer or UI event is handled.',
    lookFor:
      'Sync file or crypto calls, big `JSON.parse` or loops over large data inside request handlers or UI event handlers.',
    related: ['sync fs calls in request paths', 'whole-file-in-memory'],
  },
  {
    name: 'unbounded-cache',
    kind: 'bug-class',
    check: 'state',
    definition:
      'A cache with no size limit or expiry that keeps growing as new keys arrive. Memory use climbs until the process slows down or crashes.',
    lookFor: 'A module-level `Map`, dict or object that gets new entries and is never pruned, capped or expired.',
    related: ['cache-invalidation', 'resource-leak'],
  },
  {
    name: 'whole-file-in-memory',
    kind: 'bug-class',
    check: 'contract',
    definition:
      'Reading an entire file or response into memory when it could be processed in pieces. Large inputs exhaust memory or stall the process.',
    lookFor:
      '`readFile`, `.read()` or `await response.text()` on uploads, exports or logs of unbounded size, instead of streaming or line iteration.',
    related: ['blocking-event-loop', 'Replace Pipe with Pipeline'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: testing
  // ------------------------------------------------------------------------------------------
  {
    name: 'asserts-nothing',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'A test that runs code but never checks a meaningful result, so it passes even when the code is broken. It gives false confidence.',
    lookFor: 'Tests with no assertions, assertions that are always true, or async assertions that are never awaited.',
    related: ['over-mocking', 'missing-edge-case'],
  },
  {
    name: 'over-mocking',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'A test that replaces so much with mocks that it only checks the mocks. Real bugs in the code or its integration slip through.',
    lookFor:
      "Mocks for the unit under test's own collaborators and data, with assertions only about what the mocks returned or how they were called.",
    related: ['testing-implementation-details', 'asserts-nothing'],
  },
  {
    name: 'testing-implementation-details',
    kind: 'bug-class',
    check: 'change',
    definition:
      'A test that checks how code works internally, such as private state or call order, instead of what it produces. It breaks on harmless refactors and misses real behaviour changes.',
    lookFor:
      'Assertions on private fields, internal method calls, component state, or exact mock call counts rather than outputs.',
    related: ['over-mocking', 'untestable-design'],
  },
  {
    name: 'flaky-time-dependent-test',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'A test whose result depends on the current time, date, time zone or real delays. It passes or fails depending on when or where it runs.',
    lookFor: '`Date.now()`, `new Date()`, `datetime.now()` or `sleep` in tests without a fixed or fake clock.',
    related: ['timezone-date-math', 'untestable-design'],
  },
  {
    name: 'missing-edge-case',
    kind: 'bug-class',
    check: 'edges',
    definition:
      'Tests or code that cover the normal path but not the boundaries, such as empty input, zero, one item, or the maximum. Bugs at those edges go unnoticed.',
    lookFor: 'Test suites with only typical values and no empty, zero, null, single-item or limit cases.',
    related: ['off-by-one', 'wrong-boundary', 'falsy-zero'],
  },
  {
    name: 'untestable-design',
    kind: 'bug-class',
    check: 'change',
    definition:
      'Code that reaches out to hidden dependencies, such as the clock, randomness, network or globals, so a test cannot control or observe them.',
    lookFor:
      'Direct calls to `Date.now()`, `Math.random()`, `fetch`, or module singletons inside logic, with no way to pass them in.',
    related: ['Inject Dependency', 'flaky-time-dependent-test', 'Global or Mutable Shared Data'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: fundamentals
  // ------------------------------------------------------------------------------------------
  {
    name: 'variable-scope',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'A variable resolves to a different binding than the author expected, such as a shadowed name, a loop variable shared by closures, or a global changed instead of a local.',
    lookFor:
      'Inner variables reusing an outer name, `var` in loops with callbacks, Python `global` or late-binding lambdas in loops.',
    related: ['stale-closure', 'Global or Mutable Shared Data'],
  },
  {
    name: 'reference-vs-value',
    kind: 'bug-class',
    check: 'state',
    definition:
      'Confusing copying a reference with copying a value. Changing what you thought was a copy also changes the original, or reassigning a parameter is expected to affect the caller.',
    lookFor:
      'Assigning an object or array then mutating it, shallow spreads of nested data, or functions that reassign parameters expecting caller-visible effects.',
    related: ['aliasing-shared-mutation', 'immutability-violation', 'equality-semantics'],
  },
  {
    name: 'truthiness',
    kind: 'bug-class',
    check: 'edges',
    definition:
      "Relying on a value being truthy or falsy when some valid values, such as `0`, `''`, empty lists or `NaN`, are falsy. Valid data is treated as missing, or invalid data passes.",
    lookFor:
      'Bare `if (x)`, `if not x`, `x || default` or `!!x` on values that may be zero, empty strings or empty collections.',
    related: ['falsy-zero', 'boolean-operator-mistake'],
  },
  {
    name: 'iteration-protocol',
    kind: 'bug-class',
    check: 'contract',
    definition:
      'Iterating a collection in a way that does not do what the author thinks, such as `for...in` on a Map or array, reusing an exhausted iterator, or changing a collection while looping over it.',
    lookFor:
      '`for...in` over arrays or Maps, generators or iterators consumed twice, and appends or deletes inside a loop over the same collection.',
    related: ['Replace Loop with Pipeline', 'aliasing-shared-mutation'],
  },
  {
    name: 'equality-semantics',
    kind: 'bug-class',
    check: 'contract',
    definition:
      'Using an equality check that compares the wrong thing, such as object identity instead of contents, loose `==` coercion, or `is` for values in Python. Matches that should succeed fail, or the reverse.',
    lookFor:
      '`===` or `includes` on objects and Dates, `==` with mixed types, `is` on strings or numbers, or `NaN` comparisons.',
    related: ['reference-vs-value', 'weak-token-comparison'],
  },
  {
    name: 'immutability-violation',
    kind: 'bug-class',
    check: 'state',
    definition:
      'Mutating data that callers or a framework expect to stay unchanged, such as arguments, shared constants or React state. Other code sees surprising changes, or updates are not detected.',
    lookFor:
      'In-place `sort`, `reverse`, `push` or `splice` on arguments or state, and direct assignment to state or props fields.',
    related: ['aliasing-shared-mutation', 'reference-vs-value'],
  },
  {
    name: 'accidental-complexity',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'Complexity that comes from how the code is written rather than from the problem it solves, such as needless state, steps or data structures. It hides bugs and makes simple behaviour hard to verify.',
    lookFor:
      'Hand-rolled logic a built-in already does, extra flags or copies of state, or work repeated that one simpler pass would cover.',
    related: ['quadratic-loop', 'Speculative Generality'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: plausible but wrong
  // ------------------------------------------------------------------------------------------
  {
    name: 'library-contract-misuse',
    kind: 'bug-class',
    check: 'contract',
    definition:
      'Calling a standard or library function in a way that looks idiomatic but relies on behaviour it does not have, such as a missing default timeout or a method that works differently than its name suggests.',
    lookFor:
      'Familiar calls used on assumption: `strip` used to remove a suffix, network calls without a timeout, `parseInt` without a radix, or ignored return values.',
    related: ['comment-contradicts-code', 'over-defensive-fallback'],
  },
  {
    name: 'comment-contradicts-code',
    kind: 'bug-class',
    check: 'names',
    definition:
      'A comment or docstring promises one behaviour while the code does another. Reviewers who trust the comment approve the bug, and callers rely on the documented behaviour.',
    lookFor:
      'Docstrings or JSDoc stating ranges, units, inclusiveness or scope; check each claim against the code instead of reading past it.',
    related: ['Comments as Deodorant', 'library-contract-misuse'],
  },
  {
    name: 'over-defensive-fallback',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'Handling a failure or missing value by silently substituting a default, so a real misconfiguration or corrupt input carries on looking normal. The bug surfaces later as wrong behaviour instead of a clear error.',
    lookFor:
      "`catch` blocks returning `{}` or defaults, `env.get('X') or FALLBACK` for required settings, and `?? defaultValue` on values that must exist.",
    related: ['swallowed-exception', 'errors-as-null', 'Parse at Boundary'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: React accessibility
  // ------------------------------------------------------------------------------------------
  {
    name: 'missing-accessible-name',
    kind: 'bug-class',
    check: 'names',
    definition:
      "In React or any web UI, an interactive element or form field with no name a screen reader can announce. Assistive technology users hear only 'button' or 'edit text' and cannot tell what it does.",
    lookFor:
      'Icon-only buttons with no `aria-label`, inputs without a linked `<label>`, and images used as links without `alt` text.',
    related: ['keyboard-inaccessible', 'unannounced-status-change'],
  },
  {
    name: 'keyboard-inaccessible',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'In React or any web UI, a control that works with a mouse but cannot be reached or activated with the keyboard. Keyboard and screen-reader users cannot use the feature at all.',
    lookFor:
      '`onClick` on a `div` or `span` with no `role`, `tabIndex` or key handler, where a real `<button>` or link belongs.',
    related: ['missing-accessible-name', 'focus-not-managed'],
  },
  {
    name: 'focus-not-managed',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'In React or any web UI, keyboard focus is not moved or restored when content changes, such as a dialog opening or closing or a client-side page change. Keyboard users end up lost on the page.',
    lookFor:
      'Dialogs, menus and route changes with no focus call on open and no return of focus to the trigger on close.',
    related: ['keyboard-inaccessible', 'unannounced-status-change'],
  },
  {
    name: 'unannounced-status-change',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'In React or any web UI, a success, error or loading message that appears visually but is not announced to screen readers. Users relying on assistive technology never learn the outcome.',
    lookFor:
      'Status or error text swapped into a plain element with no `role="status"`, `role="alert"` or `aria-live` region.',
    related: ['missing-accessible-name', 'focus-not-managed'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: React 19 (server components, actions, use(), Suspense)
  // ------------------------------------------------------------------------------------------
  {
    name: 'hydration-mismatch',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'In React server rendering, the HTML the server sends differs from what the first client render produces. React reports an error and re-renders on the client, causing flicker and wasted work.',
    lookFor:
      'Render code using `Date`, `Math.random()`, locale formatting, `window` or browser storage, producing different output on server and client.',
    related: ['unnecessary-re-render', 'flaky-time-dependent-test'],
  },
  {
    name: 'uncached-promise-in-render',
    kind: 'bug-class',
    check: 'contract',
    definition:
      'In React, creating a new promise during render and passing it to `use()` or a Suspense boundary. Each render starts a fresh request and suspends again, which can loop.',
    lookFor:
      '`use(fetchSomething(id))` or similar where the promise is created in the component body rather than cached or passed in from a parent.',
    related: ['request-waterfall', 'missing-memoization'],
  },
  {
    name: 'request-waterfall',
    kind: 'bug-class',
    check: 'order',
    definition:
      'Independent data requests made one after another instead of together, often because each nested component waits for its own fetch before rendering the next. Total load time becomes the sum of every round trip.',
    lookFor:
      'Sequential `await` calls whose inputs do not depend on each other, or nested async components that each fetch before rendering children.',
    related: ['n-plus-one-query', 'uncached-promise-in-render'],
  },
  {
    name: 'optimistic-update-without-rollback',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'Updating the UI before the server confirms a change, without restoring the previous state when the request fails. Users see a change that never actually happened.',
    lookFor:
      'State set before an `await`ed save, with a `catch` that only logs or shows a toast and never reverts the state.',
    related: ['partial-write-no-rollback', 'duplicated server state'],
  },
  {
    name: 'server-only-data-exposed',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'In React server components, passing secrets or private fields as props to a client component. Everything passed to the client is serialized into the page, where any user can read it.',
    lookFor:
      "Whole database records, tokens or keys passed as props to a `'use client'` component instead of only the fields it displays.",
    related: ['secrets-in-code-or-logs', 'mass-assignment'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: security gaps
  // ------------------------------------------------------------------------------------------
  {
    name: 'ssrf',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'Server-side request forgery: the server fetches a URL supplied by a user without restricting where it points. Attackers can make it reach internal services or cloud metadata endpoints that are not public.',
    lookFor:
      'Server-side `fetch`, `requests.get` or webhook and image-proxy calls on user-provided URLs with no allow-list of hosts or block on private addresses.',
    related: ['open-redirect', 'Parse at Boundary'],
  },
  {
    name: 'command-injection',
    kind: 'bug-class',
    check: 'trust',
    definition: 'Building a shell command from user input, so crafted input can run additional commands on the server.',
    lookFor:
      '`exec`, `os.system` or `subprocess` with `shell=True` given a command string that includes request or file-name values, instead of an argument list.',
    related: ['sql-injection', 'path-traversal'],
  },
  {
    name: 'jwt-verification-gap',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'Accepting a JSON Web Token without fully verifying it: skipping the signature check, allowing the `none` algorithm, or ignoring expiry, issuer or audience claims. Forged or misdirected tokens are then trusted.',
    lookFor:
      '`jwt.decode` without verification, `verify_signature: False`, no `algorithms` list, or verification options missing `audience` and `issuer`.',
    related: ['weak-token-comparison', 'missing-authorization-idor'],
  },
  {
    name: 'mass-assignment',
    kind: 'bug-class',
    check: 'trust',
    definition:
      'Copying a whole request body onto a record, so users can set fields they should not control, such as `role`, `isAdmin` or `ownerId`.',
    lookFor:
      '`Object.assign(user, req.body)`, `{ ...req.body }` passed to an update, or `Model(**data)` with no allow-list of editable fields.',
    related: ['missing-authorization-idor', 'Parse at Boundary'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: data correctness
  // ------------------------------------------------------------------------------------------
  {
    name: 'sql-null-semantics',
    kind: 'bug-class',
    check: 'edges',
    definition:
      'In SQL, any comparison with NULL is unknown rather than true or false, so rows with NULL silently drop out of `=`, `!=`, `<` and `NOT IN` filters.',
    lookFor:
      'WHERE conditions on nullable columns with `!=`, `<` or `NOT IN`, without `IS NULL`, `IS DISTINCT FROM` or `COALESCE`.',
    related: ['sql-join-semantics', 'falsy-zero'],
  },
  {
    name: 'sql-join-semantics',
    kind: 'bug-class',
    check: 'edges',
    definition:
      'In SQL, a join that changes the row set in an unintended way, such as a WHERE filter that turns a LEFT JOIN into an inner join, or a join that duplicates rows before an aggregate.',
    lookFor:
      'WHERE conditions on the right table of a LEFT JOIN, and `SUM` or `COUNT` over a query joining one-to-many tables.',
    related: ['sql-null-semantics', 'n-plus-one-query'],
  },
  {
    name: 'unicode-text-handling',
    kind: 'bug-class',
    check: 'edges',
    definition:
      'Treating text as if one character were one byte or code unit. Emoji, accented letters and other scripts get cut in half, miscounted, compared wrongly or garbled by the wrong encoding.',
    lookFor:
      '`.length`, slicing or truncation on user text, case-insensitive compares with `lower()`, missing normalization, or bytes decoded without an explicit encoding.',
    related: ['equality-semantics', 'off-by-one'],
  },
  {
    name: 'calendar-arithmetic',
    kind: 'bug-class',
    check: 'edges',
    definition:
      'Treating calendar units as fixed lengths, such as a month as 30 days or a year as 365 days. Results drift around month ends and leap years.',
    lookFor:
      'Day counts standing in for months or years, `365 * 86400000`, month increments that overflow, or end-of-month dates rolled forward.',
    related: ['timezone-date-math', 'Magic Literals'],
  },
  {
    name: 'implicit-type-coercion',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'A language silently converting a value to another type, as in JavaScript with `+`, `==` or numeric strings. The code produces concatenated strings, NaN, or surprising matches instead of an error.',
    lookFor:
      'Arithmetic on form, query or environment values without explicit `Number()` or `int()`, `==` between mixed types, and `+` mixing strings and numbers.',
    related: ['equality-semantics', 'truthiness', 'Parse at Boundary'],
  },
  {
    name: 'type-unsoundness',
    kind: 'bug-class',
    check: 'names',
    definition:
      'The static types promise something the runtime value does not deliver, such as a type guard that checks too little or an index lookup typed as always present. The compiler stays quiet while the bug ships.',
    lookFor:
      'Custom type guards checking one field, `Record<string, T>` lookups used without an undefined check, non-null `!` assertions, and `as` casts.',
    related: ['unsafe as assertions', 'any leaking across boundaries', 'Parse at Boundary'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: Python asyncio
  // ------------------------------------------------------------------------------------------
  {
    name: 'fire-and-forget-task',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'In Python asyncio, starting a task with `create_task` and keeping no reference or result. Its exceptions are never seen, and the event loop holds only a weak reference, so the task can be garbage-collected mid-run.',
    lookFor:
      '`asyncio.create_task(...)` whose return value is discarded, with no task set, `TaskGroup`, or later `await`.',
    related: ['unhandled-promise-rejection', 'missing-await', 'uncancelled-sibling-tasks'],
  },
  {
    name: 'uncancelled-sibling-tasks',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'In Python asyncio, when one of several concurrent tasks fails, the others keep running unsupervised. They waste resources and can write results after the caller has given up.',
    lookFor:
      '`asyncio.gather` without cancelling the remaining tasks on error, where an `asyncio.TaskGroup` would cancel siblings automatically.',
    related: ['fire-and-forget-task', 'resource-leak'],
  },
  {
    name: 'timeout-wrong-scope',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'A timeout placed around the wrong amount of work, such as a whole retry loop instead of each attempt, or a single call when the total must be bounded. Requests are cut off too early or never at all.',
    lookFor:
      '`asyncio.timeout` or `wait_for`, or an `AbortSignal`, wrapping a loop of retries, or a per-call timeout where the caller needs an overall deadline.',
    related: ['retry-without-backoff', 'library-contract-misuse'],
  },
  {
    name: 'async-deadlock',
    kind: 'bug-class',
    check: 'order',
    definition:
      'Asynchronous code waiting for something that can never happen, such as a queue `join` whose `task_done` was skipped or a lock awaited by its own holder. The program hangs with no error.',
    lookFor:
      '`queue.task_done()` not in a `finally`, locks acquired in nested calls, or a coroutine awaiting a result that only it can produce.',
    related: ['race-condition', 'unclean-shutdown'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: Node operations
  // ------------------------------------------------------------------------------------------
  {
    name: 'unclean-shutdown',
    kind: 'bug-class',
    check: 'order',
    definition:
      'In Node or any server, failing to stop accepting work, finish in-flight requests and close connections when told to shut down. Deploys cut requests off mid-way or hang until the process is killed.',
    lookFor:
      'No `SIGTERM` handler, or one that exits immediately or awaits `server.close()` while keep-alive connections, timers or queues stay open.',
    related: ['resource-leak', 'async-deadlock'],
  },
  {
    name: 'lost-async-context',
    kind: 'bug-class',
    check: 'state',
    definition:
      "In Node, per-request data such as a request ID kept in a module variable instead of the request or `AsyncLocalStorage`. Concurrent requests overwrite it, so after an `await` the code reads another request's value.",
    lookFor:
      'Module-level variables set by middleware and read later in handlers or loggers, especially after an `await`.',
    related: ['Global or Mutable Shared Data', 'race-condition'],
  },
  {
    name: 'unhandled-error-event',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'In Node, an event emitter such as a stream or socket that emits `error` with no listener attached. Node throws the error, which crashes the process.',
    lookFor:
      'Streams, sockets, child processes or custom emitters created without an `on("error", ...)` listener, especially when chained with `.pipe()`.',
    related: ['swallowed errors in streams', 'Replace Pipe with Pipeline', 'unhandled-promise-rejection'],
  },
  {
    name: 'unbounded-concurrency',
    kind: 'bug-class',
    check: 'order',
    definition:
      'Starting an operation for every item at once with no limit, such as thousands of requests under one `Promise.all`. It exhausts sockets, memory or rate limits and is often slower than a bounded pool.',
    lookFor:
      '`Promise.all(items.map(fetch...))` or `asyncio.gather(*...)` over a list of unknown or large size with no concurrency limit.',
    related: ['n-plus-one-query', 'retry-without-backoff'],
  },
  {
    name: 'misleveled-logging',
    kind: 'bug-class',
    check: 'failure',
    definition:
      'Logging events at the wrong severity, such as expected client errors as `error` or real failures as `debug`. Alerts fire constantly or never, and real incidents get lost in the noise.',
    lookFor:
      'Expected outcomes like 404s or validation failures logged at error level, or caught failures logged at debug or info.',
    related: ['swallowed-exception', 'secrets-in-code-or-logs'],
  },

  // ------------------------------------------------------------------------------------------
  // Bug classes: test review
  // ------------------------------------------------------------------------------------------
  {
    name: 'tautological-test',
    kind: 'bug-class',
    check: 'trace',
    definition:
      'A test whose expected value is computed the same way as the code under test, or taken from that code. Any bug is reproduced in both places, so the test can never fail.',
    lookFor:
      'Expected values built with the same formula or helper as the implementation, instead of literal values worked out independently.',
    related: ['asserts-nothing', 'over-mocking'],
  },

  // ------------------------------------------------------------------------------------------
  // Refactorings
  // ------------------------------------------------------------------------------------------
  {
    name: 'Extract Function',
    kind: 'refactoring',
    definition:
      'Move a fragment of code into its own function named after what it does. The caller then reads as a list of intentions, and the fragment can be tested and reused on its own.',
    lookFor:
      'A block you need a comment or a long look to explain, or the same few lines appearing in more than one place.',
    related: ['Long Function', 'Duplicated Code', 'Comments as Deodorant'],
  },
  {
    name: 'Inline Function',
    kind: 'refactoring',
    definition:
      'Replace calls to a function with its body and delete the function. Use it when the body is as clear as the name, or the indirection only adds a layer to read.',
    lookFor: 'A function whose body is one obvious line, or that only forwards its arguments to another function.',
    related: ['Lazy Element', 'Middle Man', 'Speculative Generality'],
  },
  {
    name: 'Extract Variable',
    kind: 'refactoring',
    definition:
      'Give part of a complex expression its own well-named local variable. The name explains the intent, and the expression is easier to read and debug.',
    lookFor:
      'Long conditions or calculations with repeated sub-expressions, or inline values whose meaning is not obvious.',
    related: ['Magic Literals', 'Comments as Deodorant', 'unstable inline deps'],
  },
  {
    name: 'Rename',
    kind: 'refactoring',
    definition:
      'Change the name of a variable, function, field or module so it says what the thing is or does, updating every use. Fowler covers it as Rename Variable, Rename Field and Change Function Declaration.',
    lookFor:
      'A name you have to read the body to understand, or one whose literal meaning does not match what the code does.',
    related: ['Mysterious Name', 'Comments as Deodorant'],
  },
  {
    name: 'Introduce Parameter Object',
    kind: 'refactoring',
    definition:
      'Replace a group of parameters that travel together with a single object or record. Signatures shrink, call sites read by name, and behaviour about the group gains a natural home.',
    lookFor:
      'The same cluster of parameters repeated across several functions, or a signature too long to call correctly from memory.',
    related: ['Long Parameter List', 'Data Clumps', 'Flag Argument'],
  },
  {
    name: 'Replace Primitive with Object',
    kind: 'refactoring',
    definition:
      'Wrap a bare string, number or tuple that represents a domain idea in its own small type, which holds its validation, formatting and comparison rules in one place.',
    lookFor:
      'The same parsing, formatting or validation repeated wherever a raw value such as money, a phone number or a unit is used.',
    related: ['Primitive Obsession', 'Data Clumps', 'stringly-typed state'],
  },
  {
    name: 'Replace Conditional with Polymorphism',
    kind: 'refactoring',
    definition:
      'Replace a conditional that picks behaviour by type with separate classes or objects that each implement that behaviour. Adding a new type then means adding one new implementation.',
    lookFor: 'The same `switch` on a type field, or a chain of type checks, repeated in several functions.',
    related: ['Repeated Switches', 'isinstance ladders'],
  },
  {
    name: 'Replace Conditional with Lookup Table',
    kind: 'refactoring',
    definition:
      'Replace a switch or if/else chain that maps keys to values or handlers with a dictionary or map. The mapping becomes data that is easy to read, extend and check for gaps.',
    lookFor:
      'A switch or if/else chain where each branch only returns a value or calls one function based on the same key.',
    related: ['Repeated Switches', 'Shotgun Surgery', 'enum vs union misuse'],
  },
  {
    name: 'Decompose Conditional',
    kind: 'refactoring',
    definition:
      'Extract a complicated condition and each of its branches into functions named for what they mean. The `if` then reads as a business rule instead of a puzzle.',
    lookFor: 'Long compound conditions or bulky branch bodies where the reason for the branch is not obvious.',
    related: ['Deep Nesting', 'Long Function'],
  },
  {
    name: 'Replace Nested Conditional with Guard Clauses',
    kind: 'refactoring',
    definition:
      'Handle unusual or invalid cases first with early returns, so the main path sits unindented at the end. Readers see the exceptions up front and the normal case plainly.',
    lookFor:
      'Nested `if`/`else` where the outer branches only reject or return early and the real work sits at the deepest level.',
    related: ['Deep Nesting'],
  },
  {
    name: 'Remove Flag Argument',
    kind: 'refactoring',
    definition:
      'Replace a boolean or mode parameter that switches behaviour with separate, explicitly named functions for each case. Call sites then say what they do.',
    lookFor: 'Calls passing literal `true`/`false` or mode strings that select a branch inside the function.',
    related: ['Flag Argument', 'Long Parameter List'],
  },
  {
    name: 'Split Phase',
    kind: 'refactoring',
    definition:
      'Divide code that does two different things in sequence, such as parsing and then computing, into separate phases joined by an intermediate data structure. Each phase can be understood and changed alone.',
    lookFor:
      'A function whose first half gathers or parses data and whose second half uses it, with the halves sharing many local variables.',
    related: ['Divergent Change', 'Long Function', 'Mixed Levels of Abstraction'],
  },
  {
    name: 'Move Function',
    kind: 'refactoring',
    definition:
      'Move a function to the module or class whose data it mostly uses or whose concept it belongs to. Related code ends up together and coupling between modules drops.',
    lookFor:
      "A function that uses another module's data more than its own, or that you must edit whenever that other module changes.",
    related: ['Feature Envy', 'Shotgun Surgery', 'Insider Trading'],
  },
  {
    name: 'Combine Functions into Class',
    kind: 'refactoring',
    definition:
      'Gather functions that all operate on the same data into a class that holds that data. The shared data stops being passed around, and the operations become discoverable in one place.',
    lookFor: 'Several functions all taking the same record or dict as their first argument.',
    related: ['dicts used as objects', 'Data Clumps', 'Large Class or God Module'],
  },
  {
    name: 'Encapsulate Variable',
    kind: 'refactoring',
    definition:
      'Route all access to widely used data through functions instead of touching the variable directly. Changes and validation then have one place to happen, and mutations become easy to find.',
    lookFor: 'A module-level or shared variable that many places read and assign directly.',
    related: ['Global or Mutable Shared Data', 'process.env scattered through the code', 'config read everywhere'],
  },
  {
    name: 'Replace Loop with Pipeline',
    kind: 'refactoring',
    definition:
      'Rewrite a loop as a chain of collection operations such as filter, map and reduce, or a comprehension. Each step of the transformation is named and read in order.',
    lookFor: 'A loop that filters with `if`/`continue`, transforms each item, and pushes into an accumulator.',
    related: ['Loops That Should Be Pipelines', 'Deep Nesting'],
  },
  {
    name: 'Separate Query from Modifier',
    kind: 'refactoring',
    definition:
      'Split a function that both returns a value and changes state into one function that only answers and another that only acts. The query can then be called freely.',
    lookFor: 'A function that returns a value and also writes, sends or mutates something callers may not expect.',
    related: ['Query and Modifier Combined'],
  },
  {
    name: 'Replace Magic Literal',
    kind: 'refactoring',
    definition:
      'Replace an unexplained number or string with a named constant. The name documents the meaning, and every use can be found and changed together.',
    lookFor:
      'Bare literals in logic whose meaning needs a comment, or the same literal value repeated in several places.',
    related: ['Magic Literals'],
  },
  {
    name: 'Introduce Discriminated Union',
    kind: 'refactoring',
    definition:
      'In TypeScript, model alternative states as a union of object types that share a literal tag field, such as `status`. The compiler then rules out impossible combinations and checks that every case is handled.',
    lookFor:
      'Several booleans or optional fields that together encode one state, and code checking combinations of them.',
    related: ['boolean soup instead of discriminated unions', 'optional-everything types', 'boolean prop explosion'],
  },
  {
    name: 'Lift State Up',
    kind: 'refactoring',
    definition:
      'In React, move shared state to the closest common parent of the components that need it, and pass it down as props, so there is one source of truth instead of copies kept in sync.',
    lookFor:
      'Sibling components each holding their own copy of the same state and syncing them through effects or callbacks.',
    related: ['Insider Trading', 'duplicated server state', 'Derive Instead of Sync'],
  },
  {
    name: 'Extract Custom Hook',
    kind: 'refactoring',
    definition:
      'In React, move related state, effects and handlers out of a component into a function whose name starts with `use`. The component shrinks to rendering, and the logic can be reused and tested.',
    lookFor:
      'A cluster of `useState`, `useEffect` and handlers in a component that serve one concern, or the same cluster copied across components.',
    related: ['god components', 'Duplicated Code', 'useState used for refs'],
  },
  {
    name: 'Derive Instead of Sync',
    kind: 'refactoring',
    definition:
      'Compute a value from existing props or state during render instead of copying it into separate state and keeping it updated with an effect. There is no copy left to go stale.',
    lookFor: 'State updated only inside a `useEffect` from other state or props, or the same data held in two places.',
    related: ['derived state in useEffect', 'effect chains', 'duplicated server state'],
  },
  {
    name: 'Remove Dead Code',
    kind: 'refactoring',
    definition:
      'Delete code that is never executed or whose result is never used. Version control keeps it if it is ever needed again, and readers no longer have to understand it.',
    lookFor: 'Unreferenced functions, unreachable branches, unused parameters, and commented-out code.',
    related: ['Dead Code', 'Speculative Generality', 'Lazy Element'],
  },
  {
    name: 'Replace Callback with Promise',
    kind: 'refactoring',
    definition:
      'Convert callback-style asynchronous code to promises and `async`/`await`. Errors flow through one path, and the steps read in order instead of nesting.',
    lookFor:
      'Nested `(err, result) =>` callbacks, or callbacks wrapped by hand in `new Promise` where a promise API or `util.promisify` exists.',
    related: ['callback and promise mixing', 'Deep Nesting'],
  },
  {
    name: 'Replace Pipe with Pipeline',
    kind: 'refactoring',
    definition:
      'In Node, replace chained `.pipe()` calls with `stream.pipeline()`, which forwards an error from any stream, destroys all of them on failure, and reports completion through a single callback or promise.',
    lookFor: '`a.pipe(b).pipe(c)` chains with separate or missing error handlers on each stream.',
    related: ['swallowed errors in streams', 'resource-leak'],
  },
  {
    name: 'Replace Index Key with Stable Key',
    kind: 'refactoring',
    definition:
      "In React, use a stable unique identifier from the data, such as a database ID, as each list item's `key` instead of its array index, so state stays with the right item when the list changes.",
    lookFor: '`key={index}` or `key={i}` in a `.map` over items that have their own ID field.',
    related: ['list keys from index'],
  },
  {
    name: 'Narrow Exception',
    kind: 'refactoring',
    definition:
      'Catch only the specific error types you expect and can handle, around only the code that can raise them. Everything else propagates, so unexpected failures stay visible.',
    lookFor:
      'Broad `catch` or `except Exception` blocks around large regions whose handler only makes sense for one specific error.',
    related: ['bare except', 'catching-too-broadly', 'swallowed-exception'],
  },
  {
    name: 'Parse at Boundary',
    kind: 'refactoring',
    definition:
      'Validate and convert untrusted input into a precise type once, where it enters the system, such as an API handler or config loader. Inner code then works with trusted, well-typed values and needs no repeated checks.',
    lookFor:
      'Raw request, JSON or environment values passed deep into the code, with type casts or repeated validation along the way.',
    related: ['any leaking across boundaries', 'unsafe as assertions', 'dicts used as objects'],
  },
  {
    name: 'Inject Dependency',
    kind: 'refactoring',
    definition:
      'Pass collaborators such as the clock, a database client or configuration into code as parameters, instead of letting it import or construct them itself. Tests and callers can then supply their own.',
    lookFor:
      'Functions that call `Date.now()`, create clients, or read global config internally, making them hard to test.',
    related: ['untestable-design', 'Global or Mutable Shared Data', 'config read everywhere'],
  },
];
