// What a document's Home ribbon is given (`DocRibbon.tsx`): the selection's state, as the editor
// reads it from the engine, and what each control does, which the editor makes operations of.
// The ribbon keeps no state of the document's own.
//
// Until the engine has documents (`spec/docs/engine.md`), the few engine shapes this names
// (alignment, a list, a style's look) are written here; once it does, they are its generated
// types (AGENTS.md: types are written once, in Rust).

export type Align = 'left' | 'center' | 'right' | 'justify';

/** `script` as a run gives it. */
export type Script = 'sub' | 'super';

/** A bulleted or numbered list, as a paragraph's `list` gives it, without its level. */
export type ListState =
  { kind: 'bullet'; bullet?: string | undefined } | { kind: 'number'; format?: string | undefined };

/** A style's look, as `Workbook.docStyles()` gives it: what the gallery draws it with. */
export type StyleLook = {
  name: string;
  font: string;
  /** Points. */
  size: number;
  color: string;
  bold?: boolean | undefined;
  italic?: boolean | undefined;
  /** Points. */
  letterSpacing?: number | undefined;
};

/**
 * The selection's state. A value `undefined` is mixed: the selection has more than one (the
 * box is blank, the button not pressed). A mark is `true` when all of the selection has it.
 */
export type DocRibbonState = {
  canUndo: boolean;
  canRedo: boolean;
  /** Whether text is selected, to cut or copy. */
  canCopy: boolean;
  /** The font's name, as the selection shows it (its own, or its style's). */
  font: string | undefined;
  /** Points. */
  size: number | undefined;
  bold: boolean | undefined;
  italic: boolean | undefined;
  underline: boolean | undefined;
  strike: boolean | undefined;
  /** `null` when none of it is sub- or superscript. */
  script: Script | null | undefined;
  align: Align | undefined;
  /** `null` when none of the paragraphs is in a list. */
  list: ListState | null | undefined;
  /** The paragraphs' style's name. */
  style: string | undefined;
  /** A multiple of a line (1, 1.15, 2). */
  lineSpacing: number | undefined;
  /** Points. */
  spaceBefore: number | undefined;
  spaceAfter: number | undefined;
  /** The styles the gallery shows, in its order, each with its look. */
  styles: readonly StyleLook[];
  /** Format Painter is waiting for the text to give the format to; left out, it is not shown. */
  painting?: boolean | undefined;
};

/** What each control does. Each is the editor's: a change through its `apply`. */
export type DocRibbonActions = {
  undo: () => void;
  redo: () => void;
  /** Paste, with the copied text's formatting, or as text only (Ctrl+Shift+V). */
  paste: (how: 'keep' | 'text') => void;
  cut: () => void;
  copy: () => void;
  /** Format Painter: when left out, the button is not shown. */
  formatPainter?: (() => void) | undefined;
  setFont: (font: string) => void;
  setSize: (points: number) => void;
  /** Increase Font Size (1) and Decrease Font Size (-1): each run to its next size. */
  stepSize: (direction: 1 | -1) => void;
  clearFormatting: () => void;
  /** Bold, Italic, Underline and Strikethrough: on, or off when all of the selection has it. */
  toggleMark: (mark: 'bold' | 'italic' | 'underline' | 'strike') => void;
  /** Subscript and Superscript: on, or off when all of the selection has it. */
  toggleScript: (script: Script) => void;
  /** A highlight colour (`#RRGGBB`), or `null` for No Color. */
  setHighlight: (color: string | null) => void;
  /** A font colour (`#RRGGBB`), or `null` for Automatic. */
  setColor: (color: string | null) => void;
  /** Bullets' main part: a bulleted list, or not when the paragraphs are one. */
  toggleBullets: () => void;
  /** A bullet from the Bullet Library, or `null` for None. */
  setBullet: (bullet: string | null) => void;
  toggleNumbering: () => void;
  /** A format from the Numbering Library (`1.`, `a)`), or `null` for None. */
  setNumbering: (format: string | null) => void;
  /** Increase Indent (1) and Decrease Indent (-1). */
  indent: (direction: 1 | -1) => void;
  setAlign: (align: Align) => void;
  setLineSpacing: (lines: number) => void;
  /** Add Space Before Paragraph (`true`) or Remove it. */
  spaceBefore: (add: boolean) => void;
  /** Add Space After Paragraph (`true`) or Remove it. */
  spaceAfter: (add: boolean) => void;
  setStyle: (style: string) => void;
};

export type DocRibbonProps = { state: DocRibbonState; actions: DocRibbonActions };
