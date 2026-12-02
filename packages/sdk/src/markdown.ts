// Documents as Markdown (spec/agents/docs.md, AGENTS-DOCS-003): what a script writes, made the
// paragraphs of a document (`blocksOf`), and a document's paragraphs written as Markdown
// (`docMarkdown`), each the other's inverse for what Markdown can say. No library: the engine's
// paragraphs are few things (a style, a list, runs with five marks Markdown has), and what is
// read is the same in the Worker, QuickJS and the app.
//
// What Markdown says and how it is kept:
// - `#` … `######`: Heading 1–6. `> `: Quote. `-`, `*`, `+`, `1.`, `1)`: a list, its level by how
//   far it is indented. Any other paragraph: Normal (Title, Subtitle and No Spacing are written
//   as plain paragraphs: Markdown has no way to say them).
// - `**bold**`, `*italic*` or `_italic_`, `~~strike~~`, `<u>underline</u>`, `` `code` `` (the
//   font Consolas). A link `[text](url)` is its text; a picture `![alt](src)` is left out.
// - Lines of one paragraph are one line of text, joined by a space (a paragraph has no line
//   breaks); a line of only `---`, `***` or `___` is left out. A fenced code block is a paragraph
//   per line, No Spacing, in Consolas. `\` before punctuation is that character.

import type { Marks, NumberingFormat, Paragraph, ParagraphList, Run } from '@usual-office/core';

/** The font code is written in, as Word's. */
export const CODE_FONT = 'Consolas';

/** A paragraph as Markdown makes it: no ID yet. */
export type Block = { style: string; runs: Run[]; list?: ParagraphList };

/** The marks Markdown has. */
type MdMarks = { bold?: true; italic?: true; strike?: true; underline?: true; code?: true };

const PUNCTUATION = /^[!-/:-@[-`{-~]$/;
const SPACE = /\s/;
const ALNUM = /[\p{L}\p{N}]/u;
/** The deepest a span may nest: past it, delimiters are text. */
const MAX_DEPTH = 16;

// ─── Reading ────────────────────────────────────────────────────────────────────────────────

/** A run of the text and marks, as the engine has it. */
function runOf(text: string, marks: MdMarks): Run {
  const run: Run = { text };
  if (marks.bold) run.bold = true;
  if (marks.italic) run.italic = true;
  if (marks.underline) run.underline = true;
  if (marks.strike) run.strike = true;
  if (marks.code) run.font = CODE_FONT;
  return run;
}

const sameMarks = (a: Marks, b: Marks) =>
  a.bold === b.bold &&
  a.italic === b.italic &&
  a.underline === b.underline &&
  a.strike === b.strike &&
  a.script === b.script &&
  a.font === b.font &&
  a.size === b.size &&
  a.color === b.color &&
  a.highlight === b.highlight;

/** Runs as the engine keeps them: none empty, none with the same marks as the one before. */
export function normalRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    if (run.text === '') continue;
    const last = out.at(-1);
    if (last !== undefined && sameMarks(last, run)) last.text += run.text;
    else out.push({ ...run });
  }
  return out;
}

type Piece = [string, MdMarks];
type Delimiter = '**' | '__' | '~~' | '*' | '_';
const OPENERS: Delimiter[] = ['**', '__', '~~', '*', '_'];
const MARK_OF: Record<Delimiter, keyof MdMarks> = {
  '**': 'bold',
  __: 'bold',
  '~~': 'strike',
  '*': 'italic',
  _: 'italic',
};

function opensAt(src: string, i: number, d: Delimiter): boolean {
  if (!src.startsWith(d, i)) return false;
  const after = src[i + d.length];
  if (after === undefined || SPACE.test(after)) return false;
  // `_` inside a word (snake_case, x__y__z) is not emphasis.
  if (d[0] === '_') {
    let start = i;
    while (src[start - 1] === '_') start--;
    if (ALNUM.test(src[start - 1] ?? '')) return false;
  }
  return true;
}

function closesAt(src: string, i: number, closer: string): boolean {
  if (!src.startsWith(closer, i)) return false;
  if (closer === '</u>') return true;
  const before = src[i - 1];
  if (before === undefined || SPACE.test(before)) return false;
  if (closer[0] === '_') {
    let end = i + closer.length;
    while (src[end] === '_') end++;
    if (ALNUM.test(src[end] ?? '')) return false;
  }
  return true;
}

/** `[text](url)` at `i` (at its `[`): where its text is, and where it ends. */
function linkAt(src: string, i: number): { from: number; to: number; end: number } | undefined {
  let depth = 0;
  let j = i;
  for (; j < src.length; j++) {
    const c = src[j];
    if (c === '\\') j++;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) break;
  }
  if (j >= src.length || src[j + 1] !== '(') return undefined;
  let k = j + 2;
  let parens = 1;
  for (; k < src.length; k++) {
    const c = src[k];
    if (c === '\\') k++;
    else if (c === '(') parens++;
    else if (c === ')' && --parens === 0) break;
  }
  if (k >= src.length) return undefined;
  return { from: i + 1, to: j, end: k + 1 };
}

/**
 * The text from `i` to its `closer` (to the end when there is none), as pieces with their
 * marks; undefined when the closer is not there, so that its opener is text.
 */
function span(
  src: string,
  i: number,
  closer: string | undefined,
  marks: MdMarks,
  depth: number,
): { end: number; pieces: Piece[] } | undefined {
  const pieces: Piece[] = [];
  let text = '';
  const flush = () => {
    if (text !== '') pieces.push([text, marks]);
    text = '';
  };
  while (i < src.length) {
    const c = src[i] ?? '';
    if (closer !== undefined && closesAt(src, i, closer)) {
      // `*a**b**c*`: a single closer that starts a double opener is that opener, if it closes.
      const double = `${closer}${closer}` as Delimiter;
      if (closer.length === 1 && src.startsWith(double, i)) {
        const inner = span(src, i + 2, double, { ...marks, [MARK_OF[double]]: true }, depth + 1);
        if (inner !== undefined && inner.pieces.length > 0) {
          flush();
          pieces.push(...inner.pieces);
          i = inner.end;
          continue;
        }
      }
      flush();
      return { end: i + closer.length, pieces };
    }
    if (c === '\\' && PUNCTUATION.test(src[i + 1] ?? '')) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (c === '`') {
      let n = 1;
      while (src[i + n] === '`') n++;
      const fence = '`'.repeat(n);
      let close = src.indexOf(fence, i + n);
      while (close !== -1 && src[close + n] === '`') {
        let after = close;
        while (src[after] === '`') after++;
        close = src.indexOf(fence, after);
      }
      if (close === -1) {
        text += fence;
        i += n;
        continue;
      }
      let code = src.slice(i + n, close);
      if (code.length >= 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '') {
        code = code.slice(1, -1);
      }
      flush();
      if (code !== '') pieces.push([code, { ...marks, code: true }]);
      i = close + n;
      continue;
    }
    if (depth < MAX_DEPTH && src.startsWith('<u>', i)) {
      const inner = span(src, i + 3, '</u>', { ...marks, underline: true }, depth + 1);
      if (inner !== undefined) {
        flush();
        pieces.push(...inner.pieces);
        i = inner.end;
        continue;
      }
    }
    const br = /^<br\s*\/?>/i.exec(src.slice(i, i + 8));
    if (br !== null) {
      text += ' ';
      i += br[0].length;
      continue;
    }
    if (c === '!' && src[i + 1] === '[') {
      const picture = linkAt(src, i + 1);
      if (picture !== undefined) {
        i = picture.end;
        continue;
      }
    }
    if (c === '[' && depth < MAX_DEPTH) {
      const link = linkAt(src, i);
      if (link !== undefined) {
        const inner = span(src.slice(link.from, link.to), 0, undefined, marks, depth + 1);
        flush();
        pieces.push(...(inner?.pieces ?? []));
        i = link.end;
        continue;
      }
    }
    let matched = false;
    if (depth < MAX_DEPTH) {
      for (const d of OPENERS) {
        if (!opensAt(src, i, d) || src.indexOf(d, i + d.length) === -1) continue;
        const inner = span(src, i + d.length, d, { ...marks, [MARK_OF[d]]: true }, depth + 1);
        if (inner === undefined || inner.pieces.length === 0) continue;
        flush();
        pieces.push(...inner.pieces);
        i = inner.end;
        matched = true;
        break;
      }
    }
    if (!matched) {
      text += c;
      i++;
    }
  }
  if (closer !== undefined) return undefined;
  flush();
  return { end: i, pieces };
}

/** A paragraph's text as Markdown writes it, as runs. */
export function inlineOf(markdown: string): Run[] {
  const text = markdown.replace(/[\t\n\r]/g, ' ').trim();
  const pieces = span(text, 0, undefined, {}, 0)?.pieces ?? [];
  return normalRuns(pieces.map(([t, marks]) => runOf(t, marks)));
}

type Open = { style: string; list?: ParagraphList; lines: string[] };

function blockOf(open: Open): Block {
  const text = open.lines
    .map((line, i) =>
      // A hard line break (a `\` at a line's end) is a space too.
      i < open.lines.length - 1 && /(^|[^\\])(\\\\)*\\$/.test(line) ? line.slice(0, -1) : line,
    )
    .map((line) => line.trim())
    .join(' ');
  const block: Block = { style: open.style, runs: inlineOf(text) };
  if (open.list !== undefined) block.list = open.list;
  return block;
}

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const ITEM = /^( *)([-*+]|(\d{1,9})([.)]))(?:[ \t]+(.*))?$/;
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The paragraphs Markdown writes, in order. */
export function markdownBlocks(markdown: string): Block[] {
  const lines = markdown
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\t/g, '    '));
  const blocks: Block[] = [];
  let open: Open | undefined;
  /** The indents of the list items open, outermost first. */
  let indents: number[] = [];
  let fence: string | undefined;
  const end = () => {
    if (open !== undefined) blocks.push(blockOf(open));
    open = undefined;
  };
  for (const line of lines) {
    if (fence !== undefined) {
      const trimmed = line.trim();
      if (trimmed.startsWith(fence) && /^[`~]+$/.test(trimmed) && trimmed[0] === fence[0]) {
        fence = undefined;
        continue;
      }
      const text = line.replace(/[\r\n]/g, '');
      blocks.push({ style: 'No Spacing', runs: text === '' ? [] : [{ text, font: CODE_FONT }] });
      continue;
    }
    if (line.trim() === '') {
      end();
      continue;
    }
    const fenced = FENCE.exec(line);
    // A backtick fence's info string cannot itself contain backticks.
    if (
      fenced !== null &&
      (fenced[0].includes('~') || !line.slice(fenced[0].length).includes('`'))
    ) {
      end();
      indents = [];
      fence = fenced[1];
      continue;
    }
    if (RULE.test(line)) {
      end();
      indents = [];
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      end();
      indents = [];
      blocks.push({
        style: `Heading ${heading[1]?.length ?? 1}`,
        runs: inlineOf(heading[2] ?? ''),
      });
      continue;
    }
    const item = ITEM.exec(line);
    // A number other than 1 does not start a list in the middle of a paragraph ("in\n2020. Then").
    const interrupts =
      item !== null &&
      !(
        open !== undefined &&
        open.list === undefined &&
        item[3] !== undefined &&
        Number(item[3]) !== 1
      );
    if (item !== null && interrupts) {
      end();
      const indent = item[1]?.length ?? 0;
      while (indents.length > 0 && (indents.at(-1) ?? 0) >= indent) indents.pop();
      const level = Math.min(indents.length, 8);
      indents.push(indent);
      const list: ParagraphList =
        item[3] === undefined
          ? { kind: 'bullet', level }
          : {
              kind: 'number',
              level,
              ...(item[4] === ')' ? { format: '1)' as NumberingFormat } : {}),
            };
      open = { style: 'Normal', list, lines: [item[5] ?? ''] };
      continue;
    }
    if (/^ {0,3}>/.test(line)) {
      const text = line.replace(/^(?:\s*>[ ]?)+/, '');
      if (text.trim() === '') {
        end();
        continue;
      }
      if (open?.style !== 'Quote' || open.list !== undefined) {
        end();
        open = { style: 'Quote', lines: [] };
      }
      open.lines.push(text);
      indents = [];
      continue;
    }
    if (open === undefined) {
      indents = [];
      open = { style: 'Normal', lines: [] };
    }
    open.lines.push(line);
  }
  end();
  return blocks;
}

// ─── Writing ────────────────────────────────────────────────────────────────────────────────

type Segment = { text: string; marks: (keyof MdMarks)[]; code: boolean };
/** The order marks are opened in, outermost first. */
const ORDER: (keyof MdMarks)[] = ['underline', 'strike', 'bold', 'italic'];
const OPEN: Record<string, string> = { underline: '<u>', strike: '~~', bold: '**', italic: '*' };
const CLOSE: Record<string, string> = { underline: '</u>', strike: '~~', bold: '**', italic: '*' };

/** Text as Markdown reads it back as itself. */
function escaped(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? '';
    const before = text[i - 1] ?? '';
    const after = text[i + 1] ?? '';
    if (
      c === '\\' ||
      c === '*' ||
      c === '`' ||
      c === '[' ||
      (c === '_' && !(ALNUM.test(before) && ALNUM.test(after))) ||
      (c === '~' && (before === '~' || after === '~')) ||
      (c === '<' && /[A-Za-z/]/.test(after)) ||
      (c === '&' && /^&#?\w+;/.test(text.slice(i))) ||
      (c === '!' && after === '[')
    ) {
      out += `\\${c}`;
    } else out += c;
  }
  return out;
}

/** A paragraph's text as Markdown's first characters would not take it for a block. */
function escapedStart(body: string): string {
  if (/^[#>+-]/.test(body)) return `\\${body}`;
  const number = /^(\d{1,9})([.)])/.exec(body);
  if (number !== null) return `${number[1]}\\${body.slice(number[1]?.length ?? 0)}`;
  return body;
}

function codeSpan(text: string): string {
  let longest = 0;
  for (const m of text.matchAll(/`+/g)) longest = Math.max(longest, m[0].length);
  const fence = '`'.repeat(longest + 1);
  const pad =
    text.startsWith('`') || text.endsWith('`') || (text.startsWith(' ') && text.endsWith(' '));
  return pad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

/** Runs as Markdown, with the marks it has. */
export function inlineMarkdown(runs: Run[]): string {
  const segments: Segment[] = [];
  for (const run of runs) {
    const marks = ORDER.filter((m) => run[m as 'bold'] === true);
    const code = run.font === CODE_FONT;
    const last = segments.at(-1);
    if (last !== undefined && last.code === code && last.marks.join() === marks.join()) {
      last.text += run.text;
    } else segments.push({ text: run.text, marks, code });
  }
  let out = '';
  const stack: (keyof MdMarks)[] = [];
  /** White space after the last text, written once the marks around it are known. */
  let pending = '';
  for (const segment of segments) {
    const lead = /^\s*/.exec(segment.text)?.[0] ?? '';
    const core = segment.text.slice(lead.length).trimEnd();
    if (core === '') {
      pending += segment.text;
      continue;
    }
    const trail = segment.text.slice(lead.length + core.length);
    // Close from the top down to the first mark this text does not have; open what it lacks.
    const keep = stack.findIndex((m) => !segment.marks.includes(m));
    if (keep !== -1) {
      for (const m of stack.splice(keep).toReversed()) out += CLOSE[m];
    }
    out += pending + lead;
    for (const m of segment.marks) {
      if (stack.includes(m)) continue;
      out += OPEN[m];
      stack.push(m);
    }
    out += segment.code ? codeSpan(core) : escaped(core);
    pending = trail;
  }
  for (const m of stack.toReversed()) out += CLOSE[m];
  return out + pending;
}

const HEADING_STYLE = /^Heading ([1-6])$/;

/** What Markdown says of a paragraph apart from its text: its kind, list and level. */
function kindOf(p: { style: string; list?: ParagraphList | undefined }): string {
  if (p.list !== undefined) {
    return p.list.kind === 'bullet'
      ? `bullet:${p.list.level}`
      : `number:${p.list.level}:${p.list.format === '1)' ? ')' : '.'}`;
  }
  const heading = HEADING_STYLE.exec(p.style);
  if (heading !== null) return `h${heading[1]}`;
  return p.style === 'Quote' ? 'quote' : 'text';
}

/** A paragraph as Markdown, apart from its list's numbers and indents: what says two are the same. */
export function paragraphKey(p: {
  style: string;
  runs?: Run[];
  list?: ParagraphList | undefined;
}): string {
  return `${kindOf(p)}|${inlineMarkdown(p.runs ?? [])}`;
}

/** Styles Markdown writes as a plain paragraph. */
export const PLAIN_STYLES = new Set(['Normal', 'Title', 'Subtitle', 'No Spacing']);

/**
 * Paragraphs as Markdown: one block each, list items on lines next to each other, numbered as
 * the document numbers them (spec/docs/engine.md), each level indented under the one before.
 * Empty paragraphs are left out.
 */
export function docMarkdown(paragraphs: readonly Paragraph[]): string {
  const out: string[] = [];
  /** Each list level's count, and the column its text starts at. */
  let counts: number[] = [];
  let columns: number[] = [];
  let inList = false;
  for (const p of paragraphs) {
    const body = inlineMarkdown(p.runs ?? []);
    const list = p.list;
    if (list === undefined) {
      counts = [];
      columns = [];
    }
    if (body === '' && list === undefined) {
      inList = false;
      continue;
    }
    let line: string;
    if (list !== undefined) {
      const level = list.level;
      counts.length = Math.min(counts.length, level + 1);
      columns.length = Math.min(columns.length, level);
      let indent = 0;
      for (let l = 0; l < level; l++) indent = columns[l] ?? indent + 2;
      let marker = '-';
      if (list.kind === 'number') {
        counts[level] = (counts[level] ?? 0) + 1;
        marker = `${counts[level]}${list.format === '1)' ? ')' : '.'}`;
      }
      columns[level] = indent + marker.length + 1;
      line = `${' '.repeat(indent)}${marker} ${escapedStart(body)}`.trimEnd();
      out.push(inList ? `\n${line}` : out.length === 0 ? line : `\n\n${line}`);
      inList = true;
      continue;
    }
    const heading = HEADING_STYLE.exec(p.style);
    if (heading !== null) line = `${'#'.repeat(Number(heading[1]))} ${body}`.trimEnd();
    else if (p.style === 'Quote') line = `> ${escapedStart(body)}`;
    else line = escapedStart(body);
    out.push(out.length === 0 ? line : `\n\n${line}`);
    inList = false;
  }
  return out.join('');
}

/** One paragraph as Markdown, by itself: a list item unindented, with its own number. */
export function paragraphMarkdown(p: Paragraph): string {
  const list = p.list;
  if (list === undefined) return docMarkdown([p]);
  const line = docMarkdown([{ ...p, list: { ...list, level: 0 } }]);
  const number = list.kind === 'number' ? /^(\d+)[.)]$/.exec(p.label ?? '') : null;
  return number === null ? line : line.replace(/^\d+/, number[1] ?? '1');
}
