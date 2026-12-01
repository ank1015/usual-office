// A workbook's room: one Durable Object per file on the server, which puts its changes in one
// order (decision 0009, the protocol in packages/core/src/protocol.ts). It runs the same engine
// as the devices: a change is placed only if the engine applies it to the workbook as the order
// has it, and then sent to every device connected.
//
// Kept in the object's SQLite storage: the changes, numbered from 1 (`seq`), and a copy of the
// workbook (a snapshot) at 0 and every SNAPSHOT_CHANGES or SNAPSHOT_BYTES of changes, which are
// the file's versions; and what each change did, its history (history.ts). The workbook itself is in memory only while the room is awake, built from
// the latest snapshot and the changes after it when it is first needed. The connections use the
// WebSocket hibernation API, so a room with devices connected and nothing happening is put
// away; each connection's identity and state are kept with it (its attachment).

import { CoreError, type Envelope, type Summary, Workbook } from '@usual-office/core';
import type { ClientMessage, Placed, ServerMessage } from '@usual-office/core/protocol';
import { DurableObject } from 'cloudflare:workers';

import type { Env } from '../env.ts';
import { compareVersions, loadEngine, OLDEST_ENGINE, serverEngine } from './engine.ts';
import { History, HISTORY_TABLES, type HistoryQuery, type HistoryStep } from './history.ts';
import { type Audience, authorOf, IDENTITY_HEADER, type Identity, type Role } from './identity.ts';
import {
  CHANGE_BURST,
  CHANGES_PER_SECOND,
  MAX_CHANGE_BYTES,
  MAX_WORKBOOK_BYTES,
  MEASURE_EVERY,
  type RoomRefusal,
  SNAPSHOT_BYTES,
  SNAPSHOT_CHANGES,
  WELCOME_CHANGES,
} from './limits.ts';

/** Why a room closes a connection. */
export const CLOSE = {
  /** A message that is not the protocol's, or a change before `hello`. */
  protocol: 1008,
  /** The device's engine is newer than the server's (it is being deployed): try again soon. */
  tryLater: 1013,
  /** Sent `denied` first: the device may not have the file. Not to be tried again. */
  denied: 4003,
  /** The device's copy is ahead of the order (it is of another file): connect again afresh. */
  outOfSync: 4009,
} as const;

/** A snapshot is kept in parts, each well under SQLite's 2 MB a row in a Durable Object. */
const PART_CHARS = 512 * 1024;

/** How often the file's `updated_at` in D1 is moved on, at most, while it is being changed. */
const TOUCH_EVERY_MS = 60_000;

/** What a connection keeps with it, across hibernation. */
type Connection = {
  identity: Identity;
  /** Said `hello` (to this file). */
  helloed: boolean;
  /** Said `hello` and was welcomed: it is sent every change placed from then on. */
  ready: boolean;
  /** Its engine is one the room accepts. */
  engineOk: boolean;
  /** Changes it may send at once (a token bucket), as of `at`. */
  tokens: number;
  at: number;
};

export type Version = { seq: number; at: number; size: number };

/** What placing a change came to: its place in the order, or why it was refused. */
export type Placement =
  { placed: true; seq: number } | { placed: false; code: string; message: string };

export type Created =
  | { ok: true; size: number }
  | { ok: false; code: 'invalid_file' | 'too_large' | 'exists'; message: string };

const encoder = new TextEncoder();

function roleIn(role: Role): 'edit' | 'view' {
  return role === 'view' ? 'view' : 'edit';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(n: unknown): boolean {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

/** A message from a device, if it is one of the protocol's. */
function parse(text: string): ClientMessage | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  if (
    value['type'] === 'hello' &&
    typeof value['file'] === 'string' &&
    isCount(value['seq']) &&
    typeof value['engine'] === 'string'
  ) {
    return value as ClientMessage;
  }
  if (
    value['type'] === 'submit' &&
    isCount(value['base']) &&
    isRecord(value['envelope']) &&
    typeof value['envelope']['id'] === 'string'
  ) {
    return value as ClientMessage;
  }
  return undefined;
}

export class WorkbookRoom extends DurableObject<Env> {
  #sql: SqlStorage;
  /** The workbook at `head`, while the room is awake and it has been needed. */
  #workbook: Workbook | undefined;
  /** The last change placed (0: none yet). */
  #head = 0;
  /** Changes, and their bytes, since the latest snapshot. */
  #sinceSnapshot = { changes: 0, bytes: 0 };
  /** Changes since the workbook's size was last measured, and that size. */
  #unmeasured = 0;
  #size = 0;
  #touched = 0;
  readonly #history: History;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#sql = ctx.storage.sql;
    this.#sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS changes (
        seq INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        envelope TEXT NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS snapshots (
        seq INTEGER PRIMARY KEY,
        at INTEGER NOT NULL,
        size INTEGER NOT NULL,
        parts INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS snapshot_parts (
        seq INTEGER NOT NULL,
        part INTEGER NOT NULL,
        text TEXT NOT NULL,
        PRIMARY KEY (seq, part)
      );
      ${HISTORY_TABLES}
    `);
    this.#history = new History(this.#sql, (seq) => this.#snapshotFile(seq));
    this.#readHead();
  }

  #readHead() {
    const row = this.#sql
      .exec<{ head: number | null; snapshot: number | null }>(
        `SELECT (SELECT MAX(seq) FROM changes) AS head, (SELECT MAX(seq) FROM snapshots) AS snapshot`,
      )
      .one();
    const snapshot = row.snapshot ?? 0;
    this.#head = Math.max(row.head ?? 0, snapshot);
    const since = this.#sql
      .exec<{ changes: number; bytes: number | null }>(
        'SELECT COUNT(*) AS changes, SUM(LENGTH(envelope)) AS bytes FROM changes WHERE seq > ?',
        snapshot,
      )
      .one();
    this.#sinceSnapshot = { changes: since.changes, bytes: since.bytes ?? 0 };
  }

  #fileId(): string | undefined {
    return this.#sql
      .exec<{ value: string }>("SELECT value FROM meta WHERE key = 'file'")
      .toArray()[0]?.value;
  }

  // ---- Called by the Worker (RPC) ----

  /**
   * Starts the room from a workbook's file and the changes made to it after (a device's backup):
   * the snapshot at 0 is the file with them applied. Refused when the file does not open, a
   * change is refused, or the workbook is larger than a room keeps.
   */
  create(fileId: string, content: string, changes: Envelope[]): Created {
    if (this.#fileId() !== undefined) {
      return { ok: false, code: 'exists', message: 'This room already has a workbook.' };
    }
    loadEngine();
    let workbook: Workbook;
    try {
      workbook = Workbook.fromJson(content);
    } catch (error) {
      if (!(error instanceof CoreError)) throw error;
      return { ok: false, code: 'invalid_file', message: error.message };
    }
    try {
      for (const envelope of changes) workbook.applyEnvelope(envelope);
      const file = workbook.toJson();
      if (file.length > MAX_WORKBOOK_BYTES) {
        return { ok: false, code: 'too_large', message: 'The workbook is too large.' };
      }
      this.ctx.storage.transactionSync(() => {
        this.#sql.exec("INSERT INTO meta (key, value) VALUES ('file', ?)", fileId);
        this.#keepSnapshot(0, file);
      });
      this.#readHead();
      this.#workbook = workbook;
      this.#size = file.length;
      return { ok: true, size: file.length };
    } catch (error) {
      workbook.free();
      if (!(error instanceof CoreError)) throw error;
      return { ok: false, code: 'invalid_file', message: error.message };
    }
  }

  /** The kept copies of the workbook, newest first: its versions. */
  versions(): Version[] {
    return this.#sql
      .exec<Version>('SELECT seq, at, size FROM snapshots ORDER BY seq DESC')
      .toArray();
  }

  /** The workbook's file at a version, or undefined when there is none at `seq`. */
  version(seq: number): { seq: number; at: number; file: string } | undefined {
    const row = this.#sql
      .exec<{ at: number }>('SELECT at FROM snapshots WHERE seq = ?', seq)
      .toArray()[0];
    return row === undefined ? undefined : { seq, at: row.at, file: this.#snapshotFile(seq) };
  }

  /**
   * A page of the file's history, newest first; or `pending` when it worked out what older
   * changes did first, and is to be asked again (each call does a bounded part of that).
   */
  history(query: HistoryQuery): HistoryStep {
    if (this.#fileId() === undefined) return { page: { head: 0, entries: [], more: false } };
    loadEngine();
    return this.#history.page(query, this.#head);
  }

  /** The change last placed. */
  head(): number {
    return this.#head;
  }

  /** The workbook's file as the order has it now (at `head`): what an agent reads. */
  snapshot(): { seq: number; file: string } {
    return { seq: this.#head, file: this.#loaded().toJson() };
  }

  /**
   * Places an agent's change (phase 4's MCP endpoint, which has checked its access and set its
   * author) at the head, as a device's on the head is, and sends it to every device. Too large
   * a change is refused as a device's is.
   */
  applyAsAgent(envelope: Envelope): Placement {
    if (this.#fileId() === undefined) {
      return { placed: false, code: 'no_file', message: 'This room has no workbook.' };
    }
    if (encoder.encode(JSON.stringify(envelope)).length > MAX_CHANGE_BYTES) {
      return {
        placed: false,
        code: 'change_too_large' satisfies RoomRefusal,
        message: 'This change is too large.',
      };
    }
    const placed = this.#sql
      .exec<{ seq: number }>('SELECT seq FROM changes WHERE id = ?', envelope.id)
      .toArray()[0];
    return placed === undefined ? this.#place(envelope) : { placed: true, seq: placed.seq };
  }

  /**
   * What some connections may now do: `null` closes them (`denied`), else they are told their
   * new role (`joined`).
   */
  setAccess(audience: Audience, role: Role | null): void {
    for (const ws of this.ctx.getWebSockets()) {
      const connection = this.#connection(ws);
      if (connection === undefined) continue;
      const { identity } = connection;
      const matches =
        'account' in audience
          ? identity.kind === 'account' && identity.accountId === audience.account
          : identity.kind === 'guest';
      if (!matches) continue;
      if (role === null) {
        this.#deny(ws, 'no_access');
        continue;
      }
      identity.role = role;
      ws.serializeAttachment(connection);
      if (connection.ready) {
        this.#send(ws, { type: 'joined', author: authorOf(identity), role: roleIn(role) });
      }
    }
  }

  /** The file was deleted: its devices are told, and everything the room kept goes. */
  async destroy(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) this.#deny(ws, 'no_access');
    this.#workbook?.free();
    this.#workbook = undefined;
    await this.ctx.storage.deleteAll();
  }

  // ---- Connections ----

  override fetch(request: Request): Response {
    const identity = JSON.parse(request.headers.get(IDENTITY_HEADER) ?? 'null') as Identity | null;
    if (identity === null || request.headers.get('Upgrade') !== 'websocket') {
      return new Response(null, { status: 400 });
    }
    const pair = new WebSocketPair();
    const connection: Connection = {
      identity,
      helloed: false,
      ready: false,
      engineOk: false,
      tokens: CHANGE_BURST,
      at: Date.now(),
    };
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment(connection);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): void {
    const connection = this.#connection(ws);
    if (connection === undefined) return;
    const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
    const message = parse(text);
    if (message === undefined) {
      ws.close(CLOSE.protocol, 'Not a message of the protocol');
      return;
    }
    if (message.type === 'hello') this.#hello(ws, connection, message);
    // Presence is not passed on yet.
    else if (message.type === 'presence') return;
    else this.#submit(ws, connection, message, encoder.encode(text).length);
  }

  override webSocketClose(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      // Closed already.
    }
    // The last device gone: the workbook's memory goes too (it is built again when needed).
    const open = this.ctx.getWebSockets().filter((other) => other !== ws);
    if (open.length === 0) {
      this.#workbook?.free();
      this.#workbook = undefined;
    }
  }

  #connection(ws: WebSocket): Connection | undefined {
    return (ws.deserializeAttachment() as Connection | null) ?? undefined;
  }

  #send(ws: WebSocket, message: ServerMessage) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // The connection is closing: it is told nothing more.
    }
  }

  #deny(ws: WebSocket, reason: 'no_access' | 'view_only') {
    this.#send(ws, { type: 'denied', reason });
    if (reason === 'no_access') {
      try {
        ws.close(CLOSE.denied, 'No access');
      } catch {
        // Closed already.
      }
    }
  }

  #hello(
    ws: WebSocket,
    connection: Connection,
    hello: { file: string; seq: number; engine: string },
  ) {
    const file = this.#fileId();
    if (file === undefined || hello.file !== file) {
      this.#deny(ws, 'no_access');
      return;
    }
    connection.helloed = true;
    const server = serverEngine();
    if (compareVersions(hello.engine, OLDEST_ENGINE) < 0) {
      connection.engineOk = false;
      ws.serializeAttachment(connection);
      this.#send(ws, { type: 'update', engine: server });
      return;
    }
    if (compareVersions(hello.engine, server) > 0) {
      ws.close(CLOSE.tryLater, 'The server is being updated');
      return;
    }
    connection.engineOk = true;
    connection.ready = true;
    ws.serializeAttachment(connection);
    this.#send(ws, {
      type: 'joined',
      author: authorOf(connection.identity),
      role: roleIn(connection.identity.role),
    });
    this.#send(ws, this.#welcome(hello.seq));
  }

  #welcome(seq: number): ServerMessage {
    const head = this.#head;
    if (seq > 0 && seq <= head && head - seq <= WELCOME_CHANGES) {
      return { type: 'welcome', head, changes: this.#changesAfter(seq) };
    }
    const snapshot = this.#sql
      .exec<{ seq: number }>('SELECT MAX(seq) AS seq FROM snapshots')
      .one().seq;
    return {
      type: 'welcome',
      head,
      snapshot: { seq: snapshot, file: this.#snapshotFile(snapshot) },
      changes: this.#changesAfter(snapshot),
    };
  }

  #changesAfter(seq: number): Placed[] {
    return this.#sql
      .exec<{ seq: number; envelope: string }>(
        'SELECT seq, envelope FROM changes WHERE seq > ? ORDER BY seq',
        seq,
      )
      .toArray()
      .map((row) => ({ seq: row.seq, envelope: JSON.parse(row.envelope) as Envelope }));
  }

  #submit(
    ws: WebSocket,
    connection: Connection,
    { envelope, base }: { envelope: Envelope; base: number },
    bytes: number,
  ) {
    if (!connection.ready) {
      // Answered `update` to its hello, it updates before sending again; with no hello, it is
      // not the protocol.
      if (connection.helloed) this.#send(ws, { type: 'update', engine: serverEngine() });
      else ws.close(CLOSE.protocol, 'A change before hello');
      return;
    }
    if (connection.identity.role === 'view') {
      this.#deny(ws, 'view_only');
      return;
    }
    const id = envelope.id;
    const refuse = (code: RoomRefusal, message: string) =>
      this.#send(ws, { type: 'refused', id, code, message });
    if (bytes > MAX_CHANGE_BYTES) {
      refuse('change_too_large', 'This change is too large.');
      return;
    }
    // The bucket fills at CHANGES_PER_SECOND, up to CHANGE_BURST.
    const now = Date.now();
    connection.tokens = Math.min(
      CHANGE_BURST,
      connection.tokens + ((now - connection.at) / 1000) * CHANGES_PER_SECOND,
    );
    connection.at = now;
    if (connection.tokens < 1) {
      ws.serializeAttachment(connection);
      refuse('too_many_changes', 'Too many changes at once.');
      return;
    }
    connection.tokens -= 1;
    ws.serializeAttachment(connection);

    // Sent again (its answer was lost): it was placed once, and is answered as it was.
    const placed = this.#sql
      .exec<{ seq: number }>('SELECT seq FROM changes WHERE id = ?', id)
      .toArray()[0];
    if (placed !== undefined) {
      this.#send(ws, { type: 'ack', id, seq: placed.seq });
      return;
    }
    if (base < this.#head) {
      this.#send(ws, { type: 'stale', id, head: this.#head });
      return;
    }
    if (base > this.#head) {
      ws.close(CLOSE.outOfSync, 'The copy is ahead of the order');
      return;
    }

    const result = this.#place({ ...envelope, author: authorOf(connection.identity) }, ws);
    this.#send(
      ws,
      result.placed
        ? { type: 'ack', id, seq: result.seq }
        : { type: 'refused', id, code: result.code, message: result.message },
    );
  }

  /**
   * Places a change at the head: applied by the engine, kept, and sent as `change` to every
   * device said hello but `from` (which is answered by its caller). Refused, nothing changes.
   */
  #place(credited: Envelope, from?: WebSocket): Placement {
    const workbook = this.#loaded();
    let summary: Summary;
    try {
      summary = workbook.applyEnvelopeSummarized(credited).summary;
    } catch (error) {
      if (error instanceof CoreError) {
        return { placed: false, code: error.code, message: error.message };
      }
      // The engine failed (not a refusal): the workbook in memory may not be what the order
      // says, so it is built again from storage.
      this.#forget();
      return {
        placed: false,
        code: 'engine_error',
        message: 'The server could not apply this change.',
      };
    }
    let file: string | undefined;
    this.#unmeasured++;
    if (this.#unmeasured >= MEASURE_EVERY || this.#size > MAX_WORKBOOK_BYTES / 2) {
      file = workbook.toJson();
      this.#size = file.length;
      this.#unmeasured = 0;
      if (file.length > MAX_WORKBOOK_BYTES) {
        // Not placed: the workbook is built again without it.
        this.#forget();
        return {
          placed: false,
          code: 'workbook_too_large' satisfies RoomRefusal,
          message: 'The workbook would be too large.',
        };
      }
    }

    const now = Date.now();
    const seq = this.#head + 1;
    const text = JSON.stringify(credited);
    this.#sql.exec(
      'INSERT INTO changes (seq, id, envelope, at) VALUES (?, ?, ?, ?)',
      seq,
      credited.id,
      text,
      now,
    );
    this.#history.keep(seq, credited, now, summary);
    this.#head = seq;
    this.#sinceSnapshot.changes++;
    this.#sinceSnapshot.bytes += text.length;
    const change = JSON.stringify({
      type: 'change',
      placed: { seq, envelope: credited },
    } satisfies ServerMessage);
    for (const other of this.ctx.getWebSockets()) {
      if (other === from || this.#connection(other)?.ready !== true) continue;
      try {
        other.send(change);
      } catch {
        // Closing: it catches up when it connects again.
      }
    }

    if (
      this.#sinceSnapshot.changes >= SNAPSHOT_CHANGES ||
      this.#sinceSnapshot.bytes >= SNAPSHOT_BYTES
    ) {
      file ??= workbook.toJson();
      this.#size = file.length;
      this.#unmeasured = 0;
      this.#keepSnapshot(seq, file);
      this.#sinceSnapshot = { changes: 0, bytes: 0 };
    }
    this.#touch(now);
    return { placed: true, seq };
  }

  /** The workbook at `head`: in memory, or built from the latest snapshot and the changes after. */
  #loaded(): Workbook {
    if (this.#workbook !== undefined) return this.#workbook;
    loadEngine();
    const snapshot = this.#sql
      .exec<{ seq: number }>('SELECT MAX(seq) AS seq FROM snapshots')
      .one().seq;
    const workbook = Workbook.fromJson(this.#snapshotFile(snapshot));
    for (const { envelope } of this.#changesAfter(snapshot)) workbook.applyEnvelope(envelope);
    this.#workbook = workbook;
    this.#unmeasured = MEASURE_EVERY;
    return workbook;
  }

  #forget() {
    this.#workbook?.free();
    this.#workbook = undefined;
  }

  #keepSnapshot(seq: number, file: string) {
    const parts = Math.max(1, Math.ceil(file.length / PART_CHARS));
    this.#sql.exec(
      'INSERT INTO snapshots (seq, at, size, parts) VALUES (?, ?, ?, ?)',
      seq,
      Date.now(),
      encoder.encode(file).length,
      parts,
    );
    for (let part = 0; part < parts; part++) {
      this.#sql.exec(
        'INSERT INTO snapshot_parts (seq, part, text) VALUES (?, ?, ?)',
        seq,
        part,
        file.slice(part * PART_CHARS, (part + 1) * PART_CHARS),
      );
    }
  }

  #snapshotFile(seq: number): string {
    return this.#sql
      .exec<{ text: string }>('SELECT text FROM snapshot_parts WHERE seq = ? ORDER BY part', seq)
      .toArray()
      .map((row) => row.text)
      .join('');
  }

  /** Moves the file's `updated_at` on in D1, at most once a minute. */
  #touch(now: number) {
    if (now - this.#touched < TOUCH_EVERY_MS || this.env.DB === undefined) return;
    this.#touched = now;
    const file = this.#fileId();
    if (file === undefined) return;
    this.ctx.waitUntil(
      this.env.DB.prepare('UPDATE files SET updated_at = ?1 WHERE id = ?2').bind(now, file).run(),
    );
  }
}
