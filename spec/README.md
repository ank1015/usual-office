# The spec

What the product does, said from outside: what a person (or an agent) sees and does. It says
nothing of how the code does it. People own it; agents implement it.

## What is here

| Folder        | What it is                                                                   |
| ------------- | ---------------------------------------------------------------------------- |
| `sheets/` …   | Requirements, one file per part of the product, each requirement with an ID. |
| `mocks/`      | The UI, as static HTML and CSS that opens in a browser: what it looks like.  |
| `acceptance/` | The executable spec: browser tests, each named by the requirement it proves. |

## A requirement

```markdown
### SHEETS-TABS-002: Adding a sheet

The "Add sheet" button adds a sheet after the last, named `Sheet<N>` with the smallest N no
sheet has, and opens it.
```

- Its ID is `<PART>-<AREA>-<NNN>`, and never changes or is reused.
- It says what can be seen and done, and what happens, in words a test can check.
- What it leaves out is not asked for: an implementation may do as it sees fit there, and says
  what it decided.

## The mock

`mocks/<area>.html`: plain HTML and CSS, no script, opened by itself in a browser. It shows
what the UI looks like and what each control is called: **the roles and names in the mock are
the ones the acceptance tests find things by**, so a button the mock calls "Add sheet" is found
as `getByRole('button', { name: 'Add sheet' })`.

## The acceptance tests

`acceptance/<area>.spec.ts`: Playwright tests of the built app, run by `pnpm check:full` (the
`spec` project in `playwright.config.ts`). Each test's title starts with the ID of the
requirement it proves: `test('[SHEETS-TABS-002] the Add sheet button adds Sheet2 and opens it')`.

They are written with the requirement, before anything implements it, so they fail until it
is done. They find things only by role and name, and wait only for conditions.

## Changing the spec

A spec change is one branch: the requirements, the mock and the acceptance tests together, in
its first commits. The factory implements it on the same branch, and the two merge together.
**Nothing but a spec change changes `spec/`**: the implementation never does.
