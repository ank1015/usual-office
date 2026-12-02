// Documents as scripts change them (spec/agents/docs.md): a paragraph's text set as the
// smallest edit that makes it, a document written as Markdown made the paragraph operations it
// is (its paragraphs keep their IDs, as a page's elements do: `pages.ts`), finding text, and
// what a paragraph shows of its style. No engine here: the host applies what these make.

import type {
  DocStyle,
  MarkChanges,
  Marks,
  Op,
  Paragraph,
  ParagraphChanges,
  ParagraphList,
  Run,
} from '@usual-office/core';

import { type Block, CODE_FONT, normalRuns, paragraphKey, PLAIN_STYLES } from './markdown.ts';
import { align } from './pages.ts';

export const textOf = (p: { runs?: Run[] }): string => (p.runs ?? []).map((r) => r.text).join('');

/** The marks every run may have, as the engine names them. */
export const MARKS = [
  'bold',
  'italic',
  'underline',
  'strike',
  'script',
  'font',
  'size',
  'color',
  'highlight',
] as const;

/** What a paragraph may set apart from its style. */
export const SETTINGS = [
  'align',
  'indentLeft',
  'indentRight',
  'indentFirst',
  'spaceBefore',
  'spaceAfter',
  'lineSpacing',
  'list',
] as const;

/** A run's marks, without its text. */
export function marksOf(run: Run | undefined): Marks {
  const marks: Marks = {};
  if (run === undefined) return marks;
  for (const key of MARKS) {
    const value = run[key];
    if (value !== undefined) (marks as Record<string, unknown>)[key] = value;
  }
  return marks;
}

/** The marks of each UTF-16 unit of a paragraph's text. */
function marksByUnit(runs: Run[]): Marks[] {
  const out: Marks[] = [];
  for (const run of runs) {
    const marks = marksOf(run);
    for (let i = 0; i < run.text.length; i++) out.push(marks);
  }
  return out;
}

/** The marks of the text at `at`, as the engine gives typed text: those before, else after. */
export function marksAt(p: Paragraph, at: number): Marks {
  const units = marksByUnit(p.runs ?? []);
  return units[at > 0 ? at - 1 : 0] ?? {};
}

/** The marks of the unit at `at` (the first of found text). */
export function marksOfUnit(p: Paragraph, at: number): Marks {
  return marksByUnit(p.runs ?? [])[at] ?? {};
}

const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLow = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** The common start and end of two texts, never splitting a character of two units. */
function common(a: string, b: string): { start: number; end: number } {
  const most = Math.min(a.length, b.length);
  let start = 0;
  while (start < most && a[start] === b[start]) start++;
  if (start > 0 && start < most && isHigh(a.charCodeAt(start - 1))) start--;
  let end = 0;
  while (end < most - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  if (end > 0 && isLow(a.charCodeAt(a.length - end))) end--;
  return { start, end };
}

/** What Markdown says of marks: bold, italic, underline, strike, and code (its font). */
const mdOf = (m: Marks) =>
  [
    m.bold === true,
    m.italic === true,
    m.underline === true,
    m.strike === true,
    m.font === CODE_FONT,
  ]
    .map(Number)
    .join('');

/** A piece of a paragraph's text taken out (`from`…`to`) and `text` typed in its place. */
type Hunk = { from: number; to: number; text: string; at: number };

/** Words, and each other character (a character of two units is one). */
const TOKENS = /[\p{L}\p{N}_]+|[\s\S]/gu;

/** Where each token starts, and the end. */
function startsOf(tokens: string[]): number[] {
  const out = [0];
  for (const t of tokens) out.push((out.at(-1) ?? 0) + t.length);
  return out;
}

/** The pieces that make `before` into `after`, word by word, in order. */
function hunksOf(before: string, after: string): Hunk[] {
  const a = before.match(TOKENS) ?? [];
  const b = after.match(TOKENS) ?? [];
  const aAt = startsOf(a);
  const bAt = startsOf(b);
  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  for (const [oi, ni] of [...align(a, b), [a.length, b.length] as [number, number]]) {
    if (oi > i || ni > j) {
      hunks.push({
        from: aAt[i] ?? 0,
        to: aAt[oi] ?? 0,
        text: after.slice(bAt[j] ?? 0, bAt[ni] ?? 0),
        at: bAt[j] ?? 0,
      });
    }
    i = oi + 1;
    j = ni + 1;
  }
  return hunks;
}

/**
 * The operations that make a paragraph's text `text`, word by word: what differs taken out and
 * typed in (so that what is kept keeps its marks, and edits made beside it merge). Typed over
 * text taken out, it has that text's marks, as typing over a selection does. With `runs`, the
 * text then takes the Markdown marks of those runs (bold, italic, underline, strike, code);
 * others (colour, size…) stay as typing gives them.
 */
export function textEdits(sheet: string, p: Paragraph, text: string, runs?: Run[]): Op[] {
  const ops: Op[] = [];
  const units = marksByUnit(p.runs ?? []);
  const desired = runs === undefined ? undefined : marksByUnit(runs);
  // From the last to the first, so that each one's offsets are where it was.
  for (const hunk of hunksOf(textOf(p), text).toReversed()) {
    const over = hunk.to > hunk.from ? units[hunk.from] : undefined;
    if (hunk.to > hunk.from) {
      ops.push({ type: 'deleteText', sheet, paragraph: p.id, from: hunk.from, to: hunk.to });
      if (desired !== undefined) units.splice(hunk.from, hunk.to - hunk.from);
    }
    if (hunk.text === '') continue;
    const inherited = over ?? units[hunk.from > 0 ? hunk.from - 1 : 0] ?? {};
    let marks: Marks | undefined = over === undefined ? undefined : { ...over };
    if (desired !== undefined) {
      // The Markdown marks of what is typed, over those it would have had.
      const want = desired[hunk.at] ?? {};
      marks = { ...inherited };
      for (const key of ['bold', 'italic', 'underline', 'strike'] as const) {
        if (want[key] === true) marks[key] = true;
        else delete marks[key];
      }
      if (want.font === CODE_FONT) marks.font = CODE_FONT;
      else if (marks.font === CODE_FONT) delete marks.font;
    }
    ops.push({
      type: 'insertText',
      sheet,
      paragraph: p.id,
      at: hunk.from,
      text: hunk.text,
      ...(marks === undefined ? {} : { marks }),
    });
    if (desired !== undefined) {
      const end = hunk.from + hunk.text.length;
      units.length += hunk.text.length;
      units.copyWithin(end, hunk.from);
      units.fill(marks ?? inherited, hunk.from, end);
    }
  }
  if (desired === undefined) return ops;
  // Where the Markdown marks are not yet what they are to be, set them.
  let i = 0;
  while (i < text.length) {
    const want = desired[i] ?? {};
    const have = units[i] ?? {};
    if (mdOf(want) === mdOf(have)) {
      i++;
      continue;
    }
    let j = i + 1;
    while (
      j < text.length &&
      mdOf(desired[j] ?? {}) === mdOf(want) &&
      mdOf(units[j] ?? {}) === mdOf(have)
    ) {
      j++;
    }
    const marks: MarkChanges = {};
    for (const key of ['bold', 'italic', 'underline', 'strike'] as const) {
      if ((want[key] === true) !== (have[key] === true))
        marks[key] = want[key] === true ? true : null;
    }
    if ((want.font === CODE_FONT) !== (have.font === CODE_FONT)) {
      marks.font = want.font === CODE_FONT ? CODE_FONT : null;
    }
    ops.push({ type: 'formatText', sheet, paragraph: p.id, from: i, to: j, marks });
    i = j;
  }
  return ops;
}

const sameList = (a: ParagraphList | undefined, b: ParagraphList | undefined) =>
  a === undefined || b === undefined
    ? a === b
    : a.kind === b.kind &&
      a.level === b.level &&
      (a.kind === 'bullet' || b.kind === 'bullet' || a.format === b.format);

/** The style a paragraph written as `block` is to have: a plain paragraph keeps a plain style. */
function styleFor(old: Paragraph, block: Block): string {
  return PLAIN_STYLES.has(old.style) && PLAIN_STYLES.has(block.style) ? old.style : block.style;
}

/** How alike two paragraphs' texts are, from 0 (nothing in common) to 1: their words in common. */
function likeness(a: string, b: string): number {
  if (a === b) return 1;
  const x = a.match(TOKENS) ?? [];
  const y = b.match(TOKENS) ?? [];
  // Too long to compare word by word: their common start and end.
  if (x.length * y.length > 1_000_000) {
    const { start, end } = common(a, b);
    return (2 * (start + end)) / (a.length + b.length);
  }
  let shared = 0;
  for (const [i] of align(x, y)) shared += x[i]?.length ?? 0;
  return (2 * shared) / (a.length + b.length);
}

/** A paragraph as written: the engine's, without its label. */
function written(p: Paragraph): Paragraph {
  const { label: _label, ...rest } = p;
  return rest;
}

export type Written = {
  /** The smallest operations that make the document `blocks`. */
  ops: Op[];
  /** The document written whole, its paragraphs' IDs carried over: when `ops` do not make it. */
  whole: Paragraph[];
};

/**
 * The document `before` written as `blocks`. Paragraphs whose Markdown is the same keep their
 * IDs and all they set (alignment, colours: what Markdown cannot say); one whose text changed is
 * paired with the old one it is most like, in its place, and keeps its ID; the rest are taken out
 * and put in.
 */
export function writeBlocks(
  sheet: string,
  before: readonly Paragraph[],
  blocks: readonly Block[],
  newId: () => string,
): Written {
  const wanted = blocks.length > 0 ? blocks : [{ style: 'Normal', runs: [] }];
  const oldKeys = before.map(paragraphKey);
  const newKeys = wanted.map(paragraphKey);
  const same = align(oldKeys, newKeys);
  /** Each new block's old paragraph, and whether it is unchanged. */
  const pairs = new Map<number, { old: number; same: boolean }>();
  const omittedBefore = new Map<number, Paragraph[]>();
  const kept = new Set<number>();
  let lastOld = -1;
  let lastNew = -1;
  for (const [oi, ni] of [...same, [before.length, wanted.length] as [number, number]]) {
    // Between two that are the same, a new one takes the next old one its text is like.
    let from = lastOld + 1;
    if (lastOld >= 0 && oi < before.length && from < oi && lastNew + 1 === ni) {
      const omitted = before.slice(from, oi);
      // The export leaves these out, even when the paragraphs on both sides survive.
      if (omitted.every((p) => p.list === undefined && textOf(p) === '')) {
        omittedBefore.set(ni, omitted);
        for (let o = from; o < oi; o++) kept.add(o);
      }
    }
    for (let n = lastNew + 1; n < ni; n++) {
      const text = textOf(wanted[n] ?? { runs: [] });
      for (let o = from; o < oi; o++) {
        if (likeness(textOf(before[o] ?? { runs: [] }), text) >= 0.5) {
          pairs.set(n, { old: o, same: false });
          from = o + 1;
          break;
        }
      }
    }
    if (oi < before.length) pairs.set(ni, { old: oi, same: true });
    lastOld = oi;
    lastNew = ni;
  }

  const ops: Op[] = [];
  const whole: Paragraph[] = [];
  /** Paragraphs to put in, after the paragraph `after`. */
  let pending: { after: string | undefined; paragraphs: Paragraph[] } | undefined;
  const inserts: Op[] = [];
  const flush = () => {
    if (pending !== undefined && pending.paragraphs.length > 0) {
      inserts.push({
        type: 'insertParagraphs',
        sheet,
        after: pending.after,
        paragraphs: pending.paragraphs,
      });
    }
    pending = undefined;
  };
  let previous: string | undefined;
  wanted.forEach((block, n) => {
    const pair = pairs.get(n);
    const old = pair === undefined ? undefined : before[pair.old];
    if (pair !== undefined && old !== undefined) {
      flush();
      kept.add(pair.old);
      previous = old.id;
      if (pair.same) {
        for (const p of omittedBefore.get(n) ?? []) whole.push(written(p));
        whole.push(written(old));
        return;
      }
      ops.push(...textEdits(sheet, old, textOf(block), block.runs));
      const style = styleFor(old, block);
      const settings: ParagraphChanges = {};
      if (!sameList(old.list, block.list)) settings.list = block.list ?? null;
      const changes = Object.keys(settings).length > 0;
      if (style !== old.style || changes) {
        ops.push({
          type: 'setParagraph',
          sheet,
          paragraph: old.id,
          ...(style === old.style ? {} : { style }),
          ...(changes ? { settings } : {}),
        });
      }
      const next: Paragraph = { ...written(old), style, runs: normalRuns(block.runs) };
      if (block.list === undefined) delete next.list;
      else if (!sameList(old.list, block.list)) next.list = block.list;
      whole.push(next);
      return;
    }
    const made: Paragraph = { id: newId(), style: block.style, runs: normalRuns(block.runs) };
    if (block.list !== undefined) made.list = block.list;
    pending ??= { after: previous, paragraphs: [] };
    pending.paragraphs.push(made);
    whole.push(made);
    previous = made.id;
  });
  flush();
  ops.push(...inserts);
  const removed = before.filter((_, o) => !kept.has(o)).map((p) => p.id);
  if (removed.length > 0) ops.push({ type: 'removeParagraphs', sheet, paragraphs: removed });
  return { ops, whole };
}

/** New paragraphs from blocks, each with a new ID. */
export function paragraphsOf(blocks: readonly Block[], newId: () => string): Paragraph[] {
  return blocks.map((block) => {
    const p: Paragraph = { id: newId(), style: block.style, runs: normalRuns(block.runs) };
    if (block.list !== undefined) p.list = block.list;
    return p;
  });
}

/** Whether a document is as made: one empty paragraph. */
export const isBlank = (paragraphs: readonly Paragraph[]) =>
  paragraphs.length === 1 &&
  textOf(paragraphs[0] ?? {}) === '' &&
  paragraphs[0]?.list === undefined;

// ─── Finding ────────────────────────────────────────────────────────────────────────────────

const WORD = /[\p{L}\p{N}_]/u;

export type Found = { paragraph: string; from: number; to: number; text: string };

/** Where `text` is in the paragraphs, each paragraph's in order; at most `most`. */
export function findIn(
  paragraphs: readonly Paragraph[],
  text: string,
  options: { matchCase?: boolean; wholeWord?: boolean },
  most: number,
): Found[] {
  const found: Found[] = [];
  const pattern = new RegExp(
    text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    options.matchCase === true ? 'g' : 'gi',
  );
  for (const p of paragraphs) {
    const body = textOf(p);
    for (const m of body.matchAll(pattern)) {
      const from = m.index;
      const to = from + m[0].length;
      if (
        options.wholeWord === true &&
        (WORD.test(body[from - 1] ?? '') || WORD.test(body[to] ?? ''))
      ) {
        continue;
      }
      found.push({ paragraph: p.id, from, to, text: m[0] });
      if (found.length >= most) return found;
    }
  }
  return found;
}

/** The operations that put `text` where `from`…`to` was, with the marks of what was there. */
export function replaceEdits(
  sheet: string,
  p: Paragraph,
  from: number,
  to: number,
  text: string,
): Op[] {
  const ops: Op[] = [];
  const marks = marksOfUnit(p, from);
  if (to > from) ops.push({ type: 'deleteText', sheet, paragraph: p.id, from, to });
  if (text !== '') {
    ops.push({
      type: 'insertText',
      sheet,
      paragraph: p.id,
      at: from,
      text,
      ...(to > from ? { marks } : {}),
    });
  }
  return ops;
}

// ─── What a paragraph shows ─────────────────────────────────────────────────────────────────

/** A paragraph's settings as it shows them: its own, else its list's indents, else its style's. */
export function shownSettings(p: Paragraph, style: DocStyle | undefined) {
  const list = p.list;
  return {
    align: p.align ?? style?.align ?? 'left',
    indentLeft:
      p.indentLeft ?? (list === undefined ? (style?.indentLeft ?? 0) : 36 * (list.level + 1)),
    indentRight: p.indentRight ?? style?.indentRight ?? 0,
    indentFirst: p.indentFirst ?? (list === undefined ? 0 : -18),
    spaceBefore: p.spaceBefore ?? style?.spaceBefore ?? 0,
    spaceAfter: p.spaceAfter ?? style?.spaceAfter ?? 0,
    lineSpacing: p.lineSpacing ?? style?.lineSpacing ?? 1,
  };
}

/** How many words: the pieces of text between spaces, as the status bar counts them. */
export function countWords(text: string): number {
  let words = 0;
  let inWord = false;
  for (const char of text) {
    const space = /\s/.test(char);
    if (!space && !inWord) words++;
    inWord = !space;
  }
  return words;
}
