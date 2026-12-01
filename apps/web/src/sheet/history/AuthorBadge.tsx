// Who made a change, as a round badge: their initials on their colour, or, for Claude, Claude's
// mark. Show Changes' cards have it; collaborators' cursors use the same mark for Claude.

import type { Author } from '@usual-office/core';

import { colorOf, initialsOfAuthor, isClaude } from './people.ts';

/** Claude's colour, as its mark has it. */
export const CLAUDE_COLOR = '#d97757';

/** Claude's mark: a spark of rounded rays, in Claude's colour. */
export function ClaudeMark({ size = 20 }: { size?: number }) {
  // Twelve rays around the middle, a little longer and shorter in turn, as the mark's are.
  const rays = Array.from({ length: 12 }, (_, i) => {
    const angle = (i * Math.PI) / 6;
    const inner = 1.6;
    const outer = i % 2 === 0 ? 9 : 7.4;
    return {
      x1: 10 + inner * Math.cos(angle),
      y1: 10 + inner * Math.sin(angle),
      x2: 10 + outer * Math.cos(angle),
      y2: 10 + outer * Math.sin(angle),
    };
  });
  return (
    <svg
      className="x-claude-mark"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      aria-hidden="true"
    >
      {rays.map((ray, i) => (
        <line key={i} {...ray} stroke={CLAUDE_COLOR} strokeWidth={2.1} strokeLinecap="round" />
      ))}
    </svg>
  );
}

export function AuthorBadge({ author }: { author: Author }) {
  if (isClaude(author)) {
    return (
      <span className="x-change-badge" data-claude="" aria-hidden="true">
        <ClaudeMark size={16} />
      </span>
    );
  }
  return (
    <span className="x-change-badge" aria-hidden="true" style={{ background: colorOf(author) }}>
      {initialsOfAuthor(author)}
    </span>
  );
}
