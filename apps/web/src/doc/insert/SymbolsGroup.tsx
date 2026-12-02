import { Group, MenuButton, Tiles } from '../../sheet/ribbon/controls.tsx';
import { DocGroupBody } from '../DocHome.tsx';
import { typeText } from '../edits.ts';
import { EmojiPicker } from './EmojiPicker.tsx';
import { insertEdit, insertionMarks } from './insertEdit.ts';

const SYMBOLS = [...'©®™§¶€£¥°±×÷≠≤≥∞…—–•→←'];

function insertGlyph(glyph: string) {
  insertEdit((index, sheet, at) => typeText(index, sheet, at, glyph, insertionMarks(index, at)));
}

export function SymbolsGroup() {
  return (
    <>
      <Group name="Symbols">
        <DocGroupBody name="Symbols">
          <div className="doc-insert-control">
            <MenuButton
              label="Symbol"
              icon="doc:symbol"
              text
              menu={() => [
                {
                  type: 'custom',
                  label: 'Common symbols',
                  render: () => (
                    <Tiles
                      items={SYMBOLS}
                      columns={6}
                      name={(symbol) => symbol}
                      render={(symbol) => symbol}
                      onPick={insertGlyph}
                      className="doc-symbol-tiles"
                    />
                  ),
                },
              ]}
            />
          </div>
        </DocGroupBody>
      </Group>
      <Group name="Emojis">
        <DocGroupBody name="Emojis">
          <div className="doc-insert-control">
            <MenuButton
              label="Emoji"
              icon="doc:emoji"
              text
              menu={() => [
                {
                  type: 'custom',
                  label: 'Emoji picker',
                  render: () => <EmojiPicker pick={insertGlyph} />,
                },
              ]}
            />
          </div>
        </DocGroupBody>
      </Group>
    </>
  );
}
