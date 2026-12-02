// The status bar's word count (DOCS-TAB-003): a word is what is between spaces.

/** How many words `text` has: its pieces between spaces (any white space, line ends too). */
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

/** What the status bar says: "N words", or "X of N words" while text is selected. */
export function wordStatus(total: number, selected?: number): string {
  const unit = total === 1 ? 'word' : 'words';
  return selected === undefined ? `${total} ${unit}` : `${selected} of ${total} ${unit}`;
}
