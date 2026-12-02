// A document's Home tab, as Word for the web's (`spec/reference/word/02-home-ribbon.png`,
// DOCS-TAB-002): Undo; Clipboard; Font and Paragraph, each in two rows; Styles; Editing (Find,
// Replace and Select one under the other, DOCS-FIND-001). Each group has
// its name under it, as Word's. Built of the sheet's ribbon controls (`sheet/ribbon/controls.tsx`),
// so the two look alike, are found by the ribbon's search and fold into its ⋯ menu the same.
// It shows what it is given (`ribbonState.ts`) and calls back what is chosen.

import { createContext, type CSSProperties, type ReactNode, useContext, useState } from 'react';

import {
  Button,
  ComboBox,
  Group,
  MenuButton,
  RibbonTab,
  SplitButton,
} from '../sheet/ribbon/controls.tsx';
import { BODY_FONT, fontListEntries } from '../sheet/ribbon/home/fonts.tsx';
import { DOC_SIZES, fontBoxText, parseDocSize } from './fontSize.ts';
import {
  bulletEntries,
  fontColorEntries,
  highlightEntries,
  lineSpacingEntries,
  lookStyle,
  numberingEntries,
  pasteEntries,
  styleEntries,
} from './menus.tsx';
import type { Align, DocRibbonProps } from './ribbonState.ts';

export const DocRibbonContext = createContext<DocRibbonProps | null>(null);

function useDocRibbon(): DocRibbonProps {
  const props = useContext(DocRibbonContext);
  if (props === null) throw new Error('DocHome is drawn by DocRibbon.');
  return props;
}

const ALIGNMENTS: { label: string; icon: string; value: Align; shortcut: string }[] = [
  { label: 'Align Left', icon: 'align-left', value: 'left', shortcut: 'mod+l' },
  { label: 'Center', icon: 'align-center', value: 'center', shortcut: 'mod+e' },
  { label: 'Align Right', icon: 'align-right', value: 'right', shortcut: 'mod+r' },
  { label: 'Justify', icon: 'doc:align-justify', value: 'justify', shortcut: 'mod+j' },
];

/** A group's controls, over its name. In the ⋯ menu only the controls show (`doc.css`). */
export function DocGroupBody({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <div className="doc-group-body">{children}</div>
      <span className="doc-group-label" aria-hidden="true">
        {name}
      </span>
    </>
  );
}

/** Controls one under the other: two rows (Font, Paragraph), or three (Cut, Copy…). */
function Rows({ children }: { children: ReactNode }) {
  return <div className="doc-rows">{children}</div>;
}

function Row({ children }: { children: ReactNode }) {
  return <div className="doc-row">{children}</div>;
}

export function DocHome() {
  const { state, actions } = useDocRibbon();
  // What the main parts of Text Highlight Color and Font Color apply: the last chosen, as Word's.
  const [highlight, setHighlight] = useState('#ffff00');
  const [fontColor, setFontColor] = useState('#ff0000');
  const look = state.styles.find((s) => s.name === state.style);
  const list = state.list;

  return (
    // `doc-ribbon` gives the ribbon's card Word's height (`doc.css`).
    <div className="doc-ribbon">
      <RibbonTab label="Document formatting">
        <Group name="Undo">
          <DocGroupBody name="Undo">
            <Rows>
              <Button
                label="Undo"
                icon="undo"
                shortcut="mod+z"
                disabled={!state.canUndo}
                onClick={actions.undo}
              />
              <Button
                label="Redo"
                icon="redo"
                shortcut="mod+y"
                disabled={!state.canRedo}
                onClick={actions.redo}
              />
            </Rows>
          </DocGroupBody>
        </Group>
        <Group name="Clipboard">
          <DocGroupBody name="Clipboard">
            <div className="doc-large">
              <SplitButton
                label="Paste"
                icon="paste"
                text
                shortcut="mod+v"
                onClick={() => actions.paste('keep')}
                menu={() => pasteEntries(actions)}
              />
            </div>
            <Rows>
              <Button
                label="Cut"
                icon="cut"
                shortcut="mod+x"
                disabled={!state.canCopy}
                onClick={actions.cut}
              />
              <Button
                label="Copy"
                icon="copy"
                shortcut="mod+c"
                disabled={!state.canCopy}
                onClick={actions.copy}
              />
              {actions.formatPainter === undefined ? null : (
                <Button
                  label="Format Painter"
                  icon="format-painter"
                  pressed={state.painting === true}
                  onClick={actions.formatPainter}
                />
              )}
            </Rows>
          </DocGroupBody>
        </Group>
        <Group name="Font">
          <DocGroupBody name="Font">
            <Rows>
              <Row>
                <ComboBox
                  label="Font"
                  value={fontBoxText(state.font)}
                  width={120}
                  menuClassName="x-font-menu"
                  menu={() =>
                    fontListEntries(
                      (family) => (family ?? BODY_FONT) === state.font,
                      (family) => actions.setFont(family ?? BODY_FONT),
                    )
                  }
                  onCommit={actions.setFont}
                />
                <ComboBox
                  label="Font Size"
                  value={state.size === undefined ? '' : String(state.size)}
                  width={56}
                  menu={() =>
                    DOC_SIZES.map((size) => ({
                      label: String(size),
                      checked: size === state.size,
                      run: () => actions.setSize(size),
                    }))
                  }
                  onCommit={(text) => {
                    const typed = parseDocSize(text);
                    if (typed !== undefined) actions.setSize(typed);
                  }}
                />
                <Button
                  label="Increase Font Size"
                  icon="grow-font"
                  onClick={() => actions.stepSize(1)}
                />
                <Button
                  label="Decrease Font Size"
                  icon="shrink-font"
                  onClick={() => actions.stepSize(-1)}
                />
                <Button
                  label="Clear All Formatting"
                  icon="clear-formats"
                  onClick={actions.clearFormatting}
                />
              </Row>
              <Row>
                <Button
                  label="Bold"
                  icon="bold"
                  shortcut="mod+b"
                  pressed={state.bold === true}
                  onClick={() => actions.toggleMark('bold')}
                />
                <Button
                  label="Italic"
                  icon="italic"
                  shortcut="mod+i"
                  pressed={state.italic === true}
                  onClick={() => actions.toggleMark('italic')}
                />
                <Button
                  label="Underline"
                  icon="underline"
                  shortcut="mod+u"
                  pressed={state.underline === true}
                  onClick={() => actions.toggleMark('underline')}
                />
                <Button
                  label="Strikethrough"
                  icon="strikethrough"
                  pressed={state.strike === true}
                  onClick={() => actions.toggleMark('strike')}
                />
                <Button
                  label="Subscript"
                  icon="subscript"
                  shortcut="mod+="
                  pressed={state.script === 'sub'}
                  onClick={() => actions.toggleScript('sub')}
                />
                <Button
                  label="Superscript"
                  icon="superscript"
                  shortcut="mod+shift+="
                  pressed={state.script === 'super'}
                  onClick={() => actions.toggleScript('super')}
                />
                <SplitButton
                  label="Text Highlight Color"
                  icon="doc:highlight"
                  style={{ '--swatch': highlight } as CSSProperties}
                  onClick={() => actions.setHighlight(highlight)}
                  menuRole="dialog"
                  menuClassName="x-color-menu doc-highlight-menu"
                  menu={() =>
                    highlightEntries((color) => {
                      if (color !== null) setHighlight(color);
                      actions.setHighlight(color);
                    })
                  }
                />
                <SplitButton
                  label="Font Color"
                  icon="font-color"
                  style={{ '--swatch': fontColor } as CSSProperties}
                  onClick={() => actions.setColor(fontColor)}
                  menuRole="dialog"
                  menuClassName="x-color-menu"
                  menu={() =>
                    fontColorEntries((color) => {
                      if (color !== null) setFontColor(color);
                      actions.setColor(color);
                    })
                  }
                />
              </Row>
            </Rows>
          </DocGroupBody>
        </Group>
        <Group name="Paragraph">
          <DocGroupBody name="Paragraph">
            <Rows>
              <Row>
                <SplitButton
                  label="Bullets"
                  icon="doc:bullets"
                  pressed={list?.kind === 'bullet'}
                  onClick={actions.toggleBullets}
                  menuLabel="Bullet Library"
                  menuClassName="doc-list-menu"
                  menu={() => bulletEntries(actions)}
                />
                <SplitButton
                  label="Numbering"
                  icon="doc:numbering"
                  pressed={list?.kind === 'number'}
                  onClick={actions.toggleNumbering}
                  menuLabel="Numbering Library"
                  menuClassName="doc-list-menu"
                  menu={() => numberingEntries(actions)}
                />
                <Button
                  label="Decrease Indent"
                  icon="indent-decrease"
                  onClick={() => actions.indent(-1)}
                />
                <Button
                  label="Increase Indent"
                  icon="indent-increase"
                  onClick={() => actions.indent(1)}
                />
              </Row>
              <Row>
                {ALIGNMENTS.map(({ label, icon, value, shortcut }) => (
                  <Button
                    key={value}
                    label={label}
                    icon={icon}
                    shortcut={shortcut}
                    pressed={state.align === value}
                    onClick={() => actions.setAlign(value)}
                  />
                ))}
                <MenuButton
                  label="Line and Paragraph Spacing"
                  icon="doc:line-spacing"
                  menu={() => lineSpacingEntries(state, actions)}
                />
              </Row>
            </Rows>
          </DocGroupBody>
        </Group>
        <Group name="Styles">
          <DocGroupBody name="Styles">
            <div className="doc-styles">
              <MenuButton
                label="Styles"
                icon={
                  <span className="doc-style-box">
                    <span
                      className="doc-style-name"
                      style={look === undefined ? undefined : lookStyle(look, 16)}
                    >
                      {state.style ?? ''}
                    </span>
                    <span className="doc-style-font">
                      {look === undefined ? '' : `${look.font}, ${look.size}`}
                    </span>
                  </span>
                }
                menuClassName="doc-styles-menu"
                menu={() => styleEntries(state, actions)}
              />
            </div>
          </DocGroupBody>
        </Group>
        <Group name="Editing">
          <DocGroupBody name="Editing">
            <Rows>
              <Button label="Find" icon="find" text shortcut="mod+f" onClick={actions.find} />
              <Button
                label="Replace"
                icon="replace"
                text
                shortcut="mod+h"
                onClick={actions.replace}
              />
              <MenuButton
                label="Select"
                icon="doc:select"
                text
                menu={() => [
                  {
                    label: 'Select All',
                    icon: 'doc:select',
                    shortcut: 'mod+a',
                    run: actions.selectAll,
                  },
                ]}
              />
            </Rows>
          </DocGroupBody>
        </Group>
      </RibbonTab>
    </div>
  );
}
