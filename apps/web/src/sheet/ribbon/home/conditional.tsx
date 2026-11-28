// Conditional Formatting, as Excel's (38): Highlight Cell Rules ›, Top/Bottom Rules ›, Data
// Bars ›, Color Scales ›, Icon Sets ›; New Rule, Clear Rules ›, Manage Rules (a task pane).

import type {
  ConditionalEffect,
  ConditionalRule,
  FormatPatch,
  IconSet,
  RelativeDate,
} from '@usual-office/core';
import { useState } from 'react';

import { type Editor, useEditor } from '../../editor.tsx';
import { openDialog, openPane, RibbonDialog, RibbonField } from '../controls.tsx';
import type { MenuEntry } from '../menu.tsx';
import { Tiles } from '../controls.tsx';

/** Excel's preset looks for a highlighted cell. */
const LOOKS: { name: string; format: FormatPatch }[] = [
  { name: 'Light Red Fill with Dark Red Text', format: { fillColor: '#ffc7ce', textColor: '#9c0006' } },
  { name: 'Yellow Fill with Dark Yellow Text', format: { fillColor: '#ffeb9c', textColor: '#9c5700' } },
  { name: 'Green Fill with Dark Green Text', format: { fillColor: '#c6efce', textColor: '#006100' } },
  { name: 'Light Red Fill', format: { fillColor: '#ffc7ce' } },
  { name: 'Red Text', format: { textColor: '#9c0006' } },
];

type Kind =
  | 'greaterThan'
  | 'lessThan'
  | 'between'
  | 'equalTo'
  | 'textContains'
  | 'dateOccurring'
  | 'duplicate'
  | 'top'
  | 'topPercent'
  | 'bottom'
  | 'bottomPercent'
  | 'aboveAverage'
  | 'belowAverage';

const TITLES: Record<Kind, [string, string]> = {
  greaterThan: ['Greater Than', 'Format cells that are GREATER THAN:'],
  lessThan: ['Less Than', 'Format cells that are LESS THAN:'],
  between: ['Between', 'Format cells that are BETWEEN:'],
  equalTo: ['Equal To', 'Format cells that are EQUAL TO:'],
  textContains: ['Text That Contains', 'Format cells that contain the text:'],
  dateOccurring: ['A Date Occurring', 'Format cells that contain a date occurring:'],
  duplicate: ['Duplicate Values', 'Format cells that contain:'],
  top: ['Top 10 Items', 'Format cells that rank in the TOP:'],
  topPercent: ['Top 10%', 'Format cells that rank in the TOP:'],
  bottom: ['Bottom 10 Items', 'Format cells that rank in the BOTTOM:'],
  bottomPercent: ['Bottom 10%', 'Format cells that rank in the BOTTOM:'],
  aboveAverage: ['Above Average', 'Format cells that are ABOVE AVERAGE:'],
  belowAverage: ['Below Average', 'Format cells that are BELOW AVERAGE:'],
};

const DATES: [RelativeDate, string][] = [
  ['yesterday', 'Yesterday'],
  ['today', 'Today'],
  ['tomorrow', 'Tomorrow'],
  ['pastWeek', 'In the last 7 days'],
  ['pastMonth', 'Last month'],
  ['pastYear', 'Last year'],
];

function addRule(editor: Editor, effect: ConditionalEffect) {
  const rule: ConditionalRule = { id: crypto.randomUUID(), ranges: editor.ranges, effect };
  const done = editor.apply({ type: 'setConditionalRule', sheet: editor.sheet, rule });
  editor.focusGrid();
  return done;
}

const numberOf = (text: string) =>
  text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : undefined;

/** A Highlight Cell Rules or Top/Bottom Rules dialog: its value(s), and the look. */
function RuleDialog({ kind, close }: { kind: Kind; close: () => void }) {
  const editor = useEditor();
  const [title, prompt] = TITLES[kind];
  const ranked = kind === 'top' || kind === 'bottom' || kind === 'topPercent' || kind === 'bottomPercent';
  const [value, setValue] = useState(ranked ? '10' : '');
  const [high, setHigh] = useState('');
  const [date, setDate] = useState<RelativeDate>('yesterday');
  const [unique, setUnique] = useState(false);
  const [look, setLook] = useState(0);
  const format = LOOKS[look]?.format ?? {};

  function effect(): ConditionalEffect | undefined {
    const n = numberOf(value);
    switch (kind) {
      case 'greaterThan':
      case 'lessThan':
      case 'equalTo':
        return n === undefined
          ? undefined
          : { type: 'condition', condition: { type: kind, value: n }, format };
      case 'between': {
        const h = numberOf(high);
        return n === undefined || h === undefined
          ? undefined
          : { type: 'condition', condition: { type: 'between', low: n, high: h }, format };
      }
      case 'textContains':
        return value === ''
          ? undefined
          : { type: 'condition', condition: { type: 'textContains', value }, format };
      case 'dateOccurring':
        return { type: 'condition', condition: { type: 'dateIsRelative', date }, format };
      case 'duplicate':
        return { type: 'duplicate', unique, format };
      case 'aboveAverage':
      case 'belowAverage':
        return { type: 'average', below: kind === 'belowAverage', format };
      default:
        return n === undefined || n < 1
          ? undefined
          : {
              type: 'rank',
              bottom: kind.startsWith('bottom'),
              percent: kind.endsWith('Percent'),
              count: Math.round(n),
              format,
            };
    }
  }

  const made = effect();
  return (
    <RibbonDialog
      title={title}
      action="OK"
      close={close}
      disabled={made === undefined}
      submit={() => {
        if (made !== undefined && addRule(editor, made)) close();
      }}
    >
      <p className="ribbon-info">{prompt}</p>
      {kind === 'dateOccurring' ? (
        <RibbonField label="Date">
          <select value={date} onChange={(e) => setDate(e.currentTarget.value as RelativeDate)}>
            {DATES.map(([d, name]) => (
              <option key={d} value={d}>
                {name}
              </option>
            ))}
          </select>
        </RibbonField>
      ) : kind === 'duplicate' ? (
        <RibbonField label="Values">
          <select
            value={unique ? 'unique' : 'duplicate'}
            onChange={(e) => setUnique(e.currentTarget.value === 'unique')}
          >
            <option value="duplicate">Duplicate</option>
            <option value="unique">Unique</option>
          </select>
        </RibbonField>
      ) : kind === 'aboveAverage' || kind === 'belowAverage' ? null : (
        <RibbonField label={kind === 'between' ? 'From' : ranked ? 'Rank' : 'Value'}>
          <input autoFocus value={value} onChange={(e) => setValue(e.currentTarget.value)} />
        </RibbonField>
      )}
      {kind === 'between' ? (
        <RibbonField label="To">
          <input value={high} onChange={(e) => setHigh(e.currentTarget.value)} />
        </RibbonField>
      ) : null}
      <RibbonField label="With">
        <select value={look} onChange={(e) => setLook(Number(e.currentTarget.value))}>
          {LOOKS.map((l, i) => (
            <option key={l.name} value={i}>
              {l.name}
            </option>
          ))}
        </select>
      </RibbonField>
    </RibbonDialog>
  );
}

const open = (kind: Kind) => () =>
  openDialog((close) => <RuleDialog kind={kind} close={close} />);

/** Fill Color's "Highlight when…": the Greater Than rule. */
export function openHighlightRules(_editor: Editor) {
  open('greaterThan')();
}

/** New Rule: any rule, with a formula as Excel's "Use a formula" too. */
function NewRule({ close }: { close: () => void }) {
  const editor = useEditor();
  const [kind, setKind] = useState('greaterThan');
  const [condition, setCondition] = useState('0');
  const [color, setColor] = useState('#ffc7ce');
  const valid =
    kind === 'greaterThan'
      ? numberOf(condition) !== undefined
      : kind === 'customFormula'
        ? condition.startsWith('=')
        : kind !== 'contains' || condition !== '';
  const format: FormatPatch = { fillColor: color };
  function make(): ConditionalEffect {
    switch (kind) {
      case 'contains':
        return { type: 'condition', condition: { type: 'textContains', value: condition }, format };
      case 'duplicate':
        return { type: 'duplicate', unique: false, format };
      case 'unique':
        return { type: 'duplicate', unique: true, format };
      case 'rank':
        return { type: 'rank', bottom: false, percent: false, count: 10, format };
      case 'average':
        return { type: 'average', below: false, format };
      case 'dataBar':
        return { type: 'dataBar', color };
      case 'colorScale':
        return {
          type: 'colorScale',
          stops: [
            { percent: 0, color: '#ffffff' },
            { percent: 100, color },
          ],
        };
      case 'icons':
        return { type: 'icons', set: 'threeArrows', thresholds: [33, 67], reverse: false };
      case 'customFormula':
        return { type: 'condition', condition: { type: 'customFormula', formula: condition }, format };
      default:
        return {
          type: 'condition',
          condition: { type: 'greaterThan', value: Number(condition) },
          format,
        };
    }
  }
  return (
    <RibbonDialog
      title="New Formatting Rule"
      action="OK"
      close={close}
      disabled={!valid}
      submit={() => {
        if (addRule(editor, make())) close();
      }}
    >
      <RibbonField label="Rule">
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="greaterThan">Greater than</option>
          <option value="contains">Text contains</option>
          <option value="duplicate">Duplicate values</option>
          <option value="unique">Unique values</option>
          <option value="rank">Top ten</option>
          <option value="average">Above average</option>
          <option value="dataBar">Data bar</option>
          <option value="colorScale">Color scale</option>
          <option value="icons">Icon set</option>
          <option value="customFormula">Use a formula</option>
        </select>
      </RibbonField>
      {['greaterThan', 'contains', 'customFormula'].includes(kind) ? (
        <RibbonField label={kind === 'customFormula' ? 'Formula' : 'Value'}>
          <input value={condition} onChange={(e) => setCondition(e.target.value)} />
        </RibbonField>
      ) : null}
      {kind === 'icons' ? null : (
        <RibbonField label="Color">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </RibbonField>
      )}
    </RibbonDialog>
  );
}

const readable = (text: string) =>
  text.replace(/(^.|[A-Z])/g, (letter, _part, at: number) =>
    at === 0 ? letter.toUpperCase() : ` ${letter.toLowerCase()}`,
  );

/** Manage Rules: the sheet's rules, in order, each to remove. A task pane, as in Excel. */
function ManageRules() {
  const editor = useEditor();
  const rules = editor.workbook.conditionalRules(editor.sheet);
  return (
    <div className="x-pane-list">
      <button
        type="button"
        className="x-pane-primary"
        onClick={() => openDialog((close) => <NewRule close={close} />)}
      >
        New Rule
      </button>
      {rules.length === 0 ? <p className="x-pane-empty">No rules on this sheet.</p> : null}
      <div className="ribbon-list" role="group" aria-label="Rules on this sheet">
        {rules.map((rule) => (
          <button
            type="button"
            key={rule.id}
            onClick={() =>
              editor.apply({ type: 'removeConditionalRule', sheet: editor.sheet, id: rule.id })
            }
          >
            Remove {readable(rule.effect.type)} rule
          </button>
        ))}
      </div>
    </div>
  );
}

const BARS: [string, string][] = [
  ['Blue Data Bar', '#638ec6'],
  ['Green Data Bar', '#63be7b'],
  ['Red Data Bar', '#f8696b'],
  ['Orange Data Bar', '#ffb628'],
  ['Light Blue Data Bar', '#008aef'],
  ['Purple Data Bar', '#d6007b'],
];

const SCALES: [string, string[]][] = [
  ['Green - Yellow - Red Color Scale', ['#63be7b', '#ffeb84', '#f8696b']],
  ['Red - Yellow - Green Color Scale', ['#f8696b', '#ffeb84', '#63be7b']],
  ['Green - White - Red Color Scale', ['#63be7b', '#fcfcff', '#f8696b']],
  ['Red - White - Green Color Scale', ['#f8696b', '#fcfcff', '#63be7b']],
  ['Blue - White - Red Color Scale', ['#5a8ac6', '#fcfcff', '#f8696b']],
  ['Red - White - Blue Color Scale', ['#f8696b', '#fcfcff', '#5a8ac6']],
  ['White - Red Color Scale', ['#fcfcff', '#f8696b']],
  ['Red - White Color Scale', ['#f8696b', '#fcfcff']],
  ['Green - White Color Scale', ['#63be7b', '#fcfcff']],
  ['White - Green Color Scale', ['#fcfcff', '#63be7b']],
  ['Green - Yellow Color Scale', ['#63be7b', '#ffef9c']],
  ['Yellow - Green Color Scale', ['#ffef9c', '#63be7b']],
];

const ICON_SETS: [IconSet, string, number][] = [
  ['threeArrows', '3 Arrows (Colored)', 3],
  ['threeArrowsGray', '3 Arrows (Gray)', 3],
  ['threeTriangles', '3 Triangles', 3],
  ['fourArrows', '4 Arrows (Colored)', 4],
  ['fiveArrows', '5 Arrows (Colored)', 5],
  ['threeTrafficLights', '3 Traffic Lights (Unrimmed)', 3],
  ['threeTrafficLightsRimmed', '3 Traffic Lights (Rimmed)', 3],
  ['threeSigns', '3 Signs', 3],
  ['fourTrafficLights', '4 Traffic Lights', 4],
  ['threeSymbolsCircled', '3 Symbols (Circled)', 3],
  ['threeSymbols', '3 Symbols (Uncircled)', 3],
  ['threeFlags', '3 Flags', 3],
  ['threeStars', '3 Stars', 3],
  ['fourRatings', '4 Ratings', 4],
  ['fiveQuarters', '5 Quarters', 5],
  ['fiveRatings', '5 Ratings', 5],
  ['fiveBoxes', '5 Boxes', 5],
];

const thresholds = (n: number) =>
  Array.from({ length: n - 1 }, (_, i) => Math.round(((i + 1) * 100) / n));

export function conditionalEntries(editor: Editor): MenuEntry[] {
  const { sheet } = editor;
  return [
    { type: 'heading', label: 'Conditional Formatting' },
    {
      label: 'Highlight Cell Rules',
      icon: 'cf-highlight',
      submenu: () => [
        { label: 'Greater Than...', icon: 'cf-greater', run: open('greaterThan') },
        { label: 'Less Than...', icon: 'cf-less', run: open('lessThan') },
        { label: 'Between...', icon: 'cf-between', run: open('between') },
        { label: 'Equal To...', icon: 'cf-equal', run: open('equalTo') },
        { label: 'Text that Contains...', icon: 'cf-text', run: open('textContains') },
        { label: 'A Date Occurring...', icon: 'cf-date', run: open('dateOccurring') },
        { label: 'Duplicate Values...', icon: 'cf-duplicate', run: open('duplicate') },
        { type: 'divider' },
        { label: 'More Rules...', run: () => openDialog((close) => <NewRule close={close} />) },
      ],
    },
    {
      label: 'Top/Bottom Rules',
      icon: 'cf-top-bottom',
      submenu: () => [
        { label: 'Top 10 Items...', icon: 'cf-top', run: open('top') },
        { label: 'Top 10%...', icon: 'cf-top-percent', run: open('topPercent') },
        { label: 'Bottom 10 Items...', icon: 'cf-bottom', run: open('bottom') },
        { label: 'Bottom 10%...', icon: 'cf-bottom-percent', run: open('bottomPercent') },
        { label: 'Above Average...', icon: 'cf-above', run: open('aboveAverage') },
        { label: 'Below Average...', icon: 'cf-below', run: open('belowAverage') },
        { type: 'divider' },
        { label: 'More Rules...', run: () => openDialog((close) => <NewRule close={close} />) },
      ],
    },
    { type: 'divider' },
    {
      label: 'Data Bars',
      icon: 'cf-data-bars',
      submenu: () => [
        { type: 'heading', label: 'Gradient Fill' },
        {
          type: 'custom',
          label: 'Data Bars',
          render: () => (
            <Tiles
              label="Gradient Fill"
              items={BARS}
              columns={3}
              name={([name]) => name}
              onPick={([, color]) => addRule(editor, { type: 'dataBar', color })}
              render={([, color]) => (
                <span className="x-bar-tile">
                  {[90, 60, 30].map((w) => (
                    <span
                      key={w}
                      style={{ width: `${w}%`, background: `linear-gradient(90deg, ${color}, #fff)` }}
                    />
                  ))}
                </span>
              )}
            />
          ),
        },
      ],
    },
    {
      label: 'Color Scales',
      icon: 'cf-color-scales',
      submenu: () => [
        {
          type: 'custom',
          label: 'Color Scales',
          render: () => (
            <Tiles
              label="Color Scales"
              items={SCALES}
              columns={4}
              name={([name]) => name}
              onPick={([, colors]) =>
                addRule(editor, {
                  type: 'colorScale',
                  stops: colors.map((color, i) => ({
                    percent: Math.round((i * 100) / (colors.length - 1)),
                    color,
                  })),
                })
              }
              render={([, colors]) => (
                <span
                  className="x-scale-tile"
                  style={{ background: `linear-gradient(180deg, ${colors.join(', ')})` }}
                />
              )}
            />
          ),
        },
      ],
    },
    {
      label: 'Icon Sets',
      icon: 'cf-icon-sets',
      submenu: () =>
        ICON_SETS.map(([set, name, n]) => ({
          label: name,
          run: () =>
            addRule(editor, { type: 'icons', set, thresholds: thresholds(n), reverse: false }),
        })),
    },
    { type: 'divider' },
    {
      label: 'New Rule',
      icon: 'cf-new-rule',
      run: () => openDialog((close) => <NewRule close={close} />),
    },
    {
      label: 'Clear Rules',
      icon: 'cf-clear',
      submenu: () => [
        {
          label: 'Clear Rules from Selected Cells',
          run: () => {
            editor.apply({ type: 'clearConditionalRules', sheet, ranges: editor.ranges });
            editor.focusGrid();
          },
        },
        {
          label: 'Clear Rules from Entire Sheet',
          run: () => {
            editor.apply({ type: 'clearConditionalRules', sheet });
            editor.focusGrid();
          },
        },
      ],
    },
    {
      label: 'Manage Rules',
      icon: 'cf-manage',
      run: () =>
        openPane({ id: 'conditional-formatting', title: 'Conditional Formatting', render: () => <ManageRules /> }),
    },
  ];
}
