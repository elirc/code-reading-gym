// A small, forgiving lexer for Python and JS/TS/TSX source. It is not a parser: it only needs to
// separate comments, strings, identifiers, numbers and punctuation well enough for the "tell" lints
// (validate) and the shingle comparison (dedupe).

export type TokType = 'comment' | 'string' | 'ident' | 'number' | 'punct';
export interface Tok {
  type: TokType;
  text: string;
  /** 1-based line of the token's first character. */
  line: number;
}
/** 'jsx' is 'js' plus JSX awareness: text between tags is a string, not a run of identifiers. */
export type Family = 'python' | 'js' | 'jsx';

export function familyOf(fenceLang: string): Family {
  if (fenceLang === 'python') return 'python';
  return fenceLang === 'tsx' || fenceLang === 'jsx' ? 'jsx' : 'js';
}
export function familyOfFile(file: string): Family {
  if (file.endsWith('.py')) return 'python';
  return /\.(tsx|jsx)$/.test(file) ? 'jsx' : 'js';
}

const OPERATORS = [
  '>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '//=',
  '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '**', '->', '+=', '-=', '*=', '/=', '%=', '|=', '&=',
  '^=', '++', '--', '<<', '>>', '::', ':=',
];
const REGEX_PREV_KEYWORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'await', 'yield']);
/** Keywords after which `<Name` starts a JSX element rather than a comparison. */
const TAG_PREV_KEYWORDS = new Set(['return', 'case', 'default', 'yield', 'await', 'typeof', 'void', 'in', 'of', 'delete', 'new', 'else', 'do']);
type JsxCtx = { t: 'children' } | { t: 'expr'; depth: number } | { t: 'tag'; closing: boolean };
const IDENT_START = /[A-Za-z_$À-￿]/;
const IDENT_PART = /[\w$À-￿]/;

export function tokenize(source: string, family: Family): Tok[] {
  const src = source.replace(/\r\n?/g, '\n');
  const toks: Tok[] = [];
  let i = 0;
  let line = 1;
  const n = src.length;

  const push = (type: TokType, start: number, end: number, startLine: number) => {
    toks.push({ type, text: src.slice(start, end), line: startLine });
  };
  const countLines = (start: number, end: number) => {
    for (let k = start; k < end; k++) if (src.charCodeAt(k) === 10) line++;
  };
  const lineStartsWith = (pos: number): boolean => {
    // true when only whitespace precedes pos on its line
    for (let k = pos - 1; k >= 0; k--) {
      const c = src[k];
      if (c === '\n') return true;
      if (c !== ' ' && c !== '\t') return false;
    }
    return true;
  };
  /** End index (exclusive) of a single-line quoted string starting at `start`. */
  const scanQuoted = (start: number, quote: string): number => {
    let k = start + 1;
    while (k < n) {
      const c = src[k];
      if (c === '\\') { k += 2; continue; }
      if (c === '\n') return k;
      if (c === quote) return k + 1;
      k++;
    }
    return n;
  };
  /** End index (exclusive) of a template literal starting at the backtick at `start`. */
  const scanTemplate = (start: number): number => {
    let k = start + 1;
    while (k < n) {
      const c = src[k];
      if (c === '\\') { k += 2; continue; }
      if (c === '`') return k + 1;
      if (c === '$' && src[k + 1] === '{') {
        let depth = 1;
        k += 2;
        while (k < n && depth > 0) {
          const d = src[k];
          if (d === '`') { k = scanTemplate(k); continue; }
          if (d === '"' || d === "'") { k = scanQuoted(k, d); continue; }
          if (d === '{') depth++;
          else if (d === '}') depth--;
          k++;
        }
        continue;
      }
      k++;
    }
    return n;
  };

  // JSX state (family 'jsx' only): which construct the lexer is inside.
  const jsx = family === 'jsx';
  const ctx: JsxCtx[] = [];
  const top = () => ctx[ctx.length - 1];
  const tagStartsAt = (pos: number): boolean => {
    const next = src[pos + 1] ?? '';
    if (next !== '>') {
      const m = /^<[A-Za-z_$][\w$.:-]*(\s+extends\b|[\s/>])/.exec(src.slice(pos, pos + 160));
      if (!m || /extends/.test(m[1]!)) return false; // `<T,>(...)` and `<T extends U>` are generics
    }
    const prev = toks[toks.length - 1];
    if (!prev) return true;
    if (prev.type === 'ident') return TAG_PREV_KEYWORDS.has(prev.text);
    if (prev.type === 'number' || prev.type === 'string') return false;
    return !/^(\)|\]|\+\+|--)$/.test(prev.text);
  };

  while (i < n) {
    const c = src[i]!;

    if (jsx && top()?.t === 'children') {
      if (c === '<') {
        const closing = src[i + 1] === '/';
        ctx.push({ t: 'tag', closing });
        push('punct', i, i + (closing ? 2 : 1), line);
        i += closing ? 2 : 1;
        continue;
      }
      if (c === '{') {
        ctx.push({ t: 'expr', depth: 1 });
        push('punct', i, i + 1, line);
        i++;
        continue;
      }
      // JSX text: prose for the reader of the page, so it is a string, not code.
      let k = i;
      while (k < n && src[k] !== '<' && src[k] !== '{') k++;
      const text = src.slice(i, k);
      const lead = text.length - text.trimStart().length;
      countLines(i, i + lead);
      if (text.trim() !== '') toks.push({ type: 'string', text: text.trim(), line });
      countLines(i + lead, k);
      i = k;
      continue;
    }

    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\f' || c === '\v') { i++; continue; }

    if (jsx) {
      const t = top();
      if (t?.t === 'tag') {
        if (c === '/' && src[i + 1] === '>') {
          ctx.pop();
          push('punct', i, i + 2, line);
          i += 2;
          continue;
        }
        if (c === '>') {
          ctx.pop();
          if (t.closing) { if (top()?.t === 'children') ctx.pop(); } else ctx.push({ t: 'children' });
          push('punct', i, i + 1, line);
          i++;
          continue;
        }
        if (c === '{') {
          ctx.push({ t: 'expr', depth: 1 });
          push('punct', i, i + 1, line);
          i++;
          continue;
        }
      } else if (c === '<' && tagStartsAt(i)) {
        ctx.push({ t: 'tag', closing: false });
        push('punct', i, i + 1, line);
        i++;
        continue;
      } else if (t?.t === 'expr' && (c === '{' || c === '}')) {
        t.depth += c === '{' ? 1 : -1;
        if (t.depth === 0) ctx.pop();
        push('punct', i, i + 1, line);
        i++;
        continue;
      }
    }

    if (family === 'python') {
      if (c === '#') {
        let k = i;
        while (k < n && src[k] !== '\n') k++;
        push('comment', i, k, line);
        i = k;
        continue;
      }
      const m = /^[rRbBfFuU]{0,2}("""|'''|"|')/.exec(src.slice(i, i + 5));
      if (m) {
        const quote = m[1]!;
        const bodyStart = i + m[0].length;
        let k = bodyStart;
        if (quote.length === 3) {
          while (k < n && !src.startsWith(quote, k)) k += src[k] === '\\' ? 2 : 1;
          k = Math.min(n, k + 3);
        } else {
          k = scanQuoted(bodyStart - 1, quote);
        }
        // A triple-quoted string that starts a statement is a docstring: prose, so treat it as a comment.
        const prev = toks[toks.length - 1];
        const startsStatement = !prev || prev.text === ':' || prev.type === 'comment'
          || (prev.line < line && !/^[=(,[{+%]$/.test(prev.text) && prev.text !== 'return');
        const docstring = quote.length === 3 && lineStartsWith(i) && startsStatement;
        const startLine = line;
        countLines(i, k);
        push(docstring ? 'comment' : 'string', i, k, startLine);
        i = k;
        continue;
      }
    } else {
      if (c === '/' && src[i + 1] === '/') {
        let k = i;
        while (k < n && src[k] !== '\n') k++;
        push('comment', i, k, line);
        i = k;
        continue;
      }
      if (c === '/' && src[i + 1] === '*') {
        let k = src.indexOf('*/', i + 2);
        k = k === -1 ? n : k + 2;
        const startLine = line;
        countLines(i, k);
        push('comment', i, k, startLine);
        i = k;
        continue;
      }
      if (c === '"' || c === "'") {
        const k = scanQuoted(i, c);
        push('string', i, k, line);
        i = k;
        continue;
      }
      if (c === '`') {
        const k = scanTemplate(i);
        const startLine = line;
        countLines(i, k);
        push('string', i, k, startLine);
        i = k;
        continue;
      }
      if (c === '/') {
        const prev = toks[toks.length - 1];
        const regexAllowed = !prev
          || (prev.type === 'punct' && !/^(\)|\]|\}|\+\+|--)$/.test(prev.text))
          || (prev.type === 'ident' && REGEX_PREV_KEYWORDS.has(prev.text));
        if (regexAllowed) {
          // Try to read a regex literal on this line.
          let k = i + 1;
          let inClass = false;
          let closed = false;
          while (k < n && src[k] !== '\n') {
            const d = src[k];
            if (d === '\\') { k += 2; continue; }
            if (d === '[') inClass = true;
            else if (d === ']') inClass = false;
            else if (d === '/' && !inClass) { closed = true; k++; break; }
            k++;
          }
          if (closed && k > i + 2) {
            while (k < n && /[a-z]/.test(src[k]!)) k++;
            push('string', i, k, line);
            i = k;
            continue;
          }
        }
      }
    }

    if (IDENT_START.test(c)) {
      let k = i + 1;
      while (k < n && IDENT_PART.test(src[k]!)) k++;
      push('ident', i, k, line);
      i = k;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let k = i + 1;
      while (k < n && /[\w.]/.test(src[k]!)) k++;
      push('number', i, k, line);
      i = k;
      continue;
    }
    const op = OPERATORS.find((o) => src.startsWith(o, i));
    const len = op ? op.length : 1;
    push('punct', i, i + len, line);
    i += len;
  }
  return toks;
}

/** `buggyTotal` -> ['buggy', 'total']; `MAX_RETRY_count2` -> ['max', 'retry', 'count', '2']. */
export function identParts(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])([0-9])/g, '$1 $2')
    .replace(/([0-9])([A-Za-z])/g, '$1 $2')
    .split(/[\s_$]+/)
    .filter(Boolean)
    .map((p) => p.toLowerCase());
}
