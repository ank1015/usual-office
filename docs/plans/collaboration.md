# Plan: from one browser to shared workbooks, accounts and agents

How the suite gets from today (files only in the browser, one person) to workbooks shared live
between people and agents, as decided in [0009](../decisions/0009-collaboration.md). Four
phases. Each ends with the app shipped and working as before for someone who never signs in.

## Today

- The engine changes a workbook only by operations (120 of them) and is read through about 50
  queries; their types are generated from the Rust code (`packages/core`).
- The editor undoes by keeping whole copies of the workbook, and saves the whole file after
  every change. The clock is read on the device at each change.
- Files, their names and Version History are in IndexedDB. There is no server, no account, and
  the engine runs only in the browser.

## Phase 1: changes, not copies (in the browser, no server)

The groundwork every later phase stands on. Nothing changes for the person using the app.

- **The envelope.** Every change the editor makes is one envelope: its operations, an ID, the
  device and its count, the time it was made, who made it (on this device: "you"), and the
  engine's version. The engine applies an envelope with its time, never the device's clock.
- **Applying gives back its reverse.** `apply` returns the operations that undo it, and which
  sheets, ranges and objects it changed (so the grid redraws only those).
- **Undo from reverses.** Undo and redo apply reverse operations; no copy of the workbook is
  kept for them. Restoring a version is an operation.
- **Saving changes.** IndexedDB keeps, per file, a saved copy and the changes made since; the
  copy is renewed now and then (a new database version, upgraded from v4). Version History
  is read from that list.
- **The engine outside the browser.** `packages/core` loads in Node (and so in a Worker) from
  the same wasm, with tests there.
- **For agents later:** reads by address (`A1:D20`: values, formulas, formats), a short summary
  of a sheet, and a JSON Schema of every operation, generated from the Rust types.
- **Checked by:** two copies of a workbook given the same envelopes in the same order end the
  same, file and values, in a test over random changes; undo after every operation gives back
  the workbook before it.

## Phase 2: changes from many copies at once (engine and editor, still no server)

What makes changes made at the same time on different copies end the same everywhere.

- **Moving a change past another.** One engine function moves an operation past a structural
  one: rows, columns or cells inserted, deleted or moved; a sheet removed, moved or duplicated;
  tables resized. Every operation names what it touches, so one function covers all 120. A
  change whose target is gone (a row someone deleted) is dropped. Built:
  `Workbook::transform(op, past)` (`transform` in `packages/core`), with its rules (ties, what
  shrinks and what is split) in [0011](../decisions/0011-moving-a-change-past-another.md).
- **A device's copy.** The confirmed workbook (changes the order has placed) and the pending
  ones on top: received changes go on the confirmed copy, pending ones are moved past them and
  applied again. Undo moves its reverse past others' changes the same way.
- **A stand-in server** in tests and between tabs: two tabs of the same file, on one device,
  edit it live through a `BroadcastChannel`. This is the first time two people (two tabs)
  edit one file.
- **Versions of the engine.** An envelope from a newer engine than a device knows is not
  applied; the device updates first. The server will refuse envelopes from engines older than
  it accepts.
- **Whole objects.** Charts, pivots, pictures and components are replaced whole: the later
  change wins. Changes to their single properties come later, if needed.
- **Checked by:** a randomised test where many copies make random changes at once, through the
  stand-in server, with delays and some copies offline: every copy ends the same as the server.
  It runs in the full check, and longer every night.

## Phase 3: the server, accounts, backup and live editing

- **The server.** A Cloudflare Worker, with one Durable Object per workbook: it runs the same
  engine, puts envelopes in order, refuses what the engine refuses, keeps the list of changes
  and a copy now and then in its SQLite storage, and sends changes to the devices connected
  over WebSockets. Version History comes from the list.
- **Accounts.** Sign in with an email and a one-time code (sent through Cloudflare). Accounts,
  files, who may open what, and links are in D1. Signed out, the app is unchanged. Built first:
  the Worker with its API, the D1 tables, signing in and out, and the account in the top bar
  ([0010](../decisions/0010-server.md); what to set up on Cloudflare: [docs/server.md](../server.md)).
- **Backup.** On signing in, files in the browser go to the account (each device asks once
  which). From then on each is a copy of the server's, kept offline as now; changes made
  offline are sent when the device is back.
- **Sharing.** The Share dialog: invite by email (an account), or a link that views or edits,
  opened without an account under a typed name. The owner can stop either.
- **Live.** Others' cursors and selections, by name and color; comments credited to accounts
  or names; who changed a cell, in its history.
- **Limits.** Size of a file and of a change, changes per second, storage per account.
- **Checked by:** browser tests with two browsers and the real Worker running locally
  (`wrangler dev`): live edits, an offline device catching up, a link without an account, a
  signed-out app with no network.

## Phase 4: agents, through MCP

- **The MCP endpoint**, on the same Worker (MCP's streamable HTTP). Its tools:
  - files and sheets: list, open, create;
  - read: a range by address (values, formulas, formats), a sheet's summary, find;
  - change: apply operations (described by the schema of phase 1), and set a block of values
    from rows, as a shortcut;
  - see: a range, a chart or a sheet as an image (Cloudflare's Browser Rendering running the
    app's own drawing).
- **Signing an agent in.** The agent acts for a person and has no account. Either the person
  adds the endpoint to Claude (Claude's connectors, or `claude mcp add` in Claude Code), signs
  in with their code and allows it (OAuth, with Cloudflare's OAuth provider for Workers); it
  then reaches what the person can. Or the owner makes an agent link for one file in the Share
  dialog (view or edit), which works in any MCP client.
- **An agent as a collaborator.** It joins the workbook like a device: its changes go through
  the same order, are credited to it and the person ("Claude, for Sam"), and are seen live
  with its own cursor. The person can undo them, or stop its access.
- **Checked by:** tests that drive the endpoint as an MCP client: an agent and a person editing
  at once end the same; an agent without access is refused; refused changes say why.

## Open questions

- Is a link that edits without an account allowed for every file, or only when the owner turns
  it on? (Planned: off until turned on.)
- Should an agent link be able to create files, or only open the one it was made for?
- How much storage an account has, and what happens when it is full.
