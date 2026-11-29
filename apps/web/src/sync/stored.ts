// A spreadsheet that is on a server (`SheetFile.server`): this browser is a device of its order
// (`device.ts`), kept in IndexedDB (`saveSynced`) so that it opens, and can be changed, offline,
// and what it changed is sent when it is back. The connection is the server's transport, when
// the app has one (`setServerTransport`); without it the device works offline.

import type { Envelope, Op, Workbook } from '@usual-office/core';
import type { Placed, Transport } from '@usual-office/core/protocol';

import { saveSynced, type SheetFile } from '../storage.ts';
import { DeviceCopy, type Keeper } from './device.ts';
import type { Sync, SyncPort, SyncState } from './session.ts';

/** How many placed changes are kept after the saved copy before it is renewed. */
const RENEW_PLACED = 500;

type ServerTransport = (file: { id: string; server: { file: string } }) => Transport | undefined;

let makeTransport: ServerTransport | undefined;

/** How the app connects to the server for a file: the server's WebSocket transport. */
export function setServerTransport(make: ServerTransport | undefined): void {
  makeTransport = make;
}

export class ServerSession implements Sync, Keeper {
  readonly #file: SheetFile & { server: { file: string } };
  #confirmed: Workbook | undefined;
  #keeps: boolean;
  #device: DeviceCopy | undefined;
  #transport: Transport | undefined;
  #state: SyncState = { role: 'device', saving: false, failed: false, update: false };
  #listeners = new Set<() => void>();
  #saves = Promise.resolve();
  #saving = 0;
  /** Placed changes not saved yet: a failed save's are saved with the next. */
  #unsaved: Placed[] = [];
  #sinceCopy: number;

  /**
   * `confirmed` is the workbook the file's saved copy and placed changes make. `keeps`: this
   * tab keeps the file's copy (the one that holds the file's lock); others only edit.
   */
  constructor(file: SheetFile & { server: { file: string } }, confirmed: Workbook, keeps: boolean) {
    this.#file = file;
    this.#confirmed = confirmed;
    this.#keeps = keeps;
    this.#sinceCopy = (file.lastSeq ?? file.seq ?? 0) - (file.seq ?? 0);
  }

  get state(): SyncState {
    return this.#state;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  attach(port: SyncPort): () => void {
    const confirmed = this.#confirmed;
    if (confirmed !== undefined) {
      this.#confirmed = undefined;
      const device = new DeviceCopy({
        file: this.#file.server.file,
        confirmed,
        seq: this.#file.lastSeq ?? this.#file.seq ?? 0,
        view: port.view,
        pending: this.#file.pending ?? [],
        shown: port.shown,
        ...(this.#keeps ? { keeper: this } : {}),
      });
      this.#device = device;
      device.subscribe(() => this.#set({ update: device.status.stopped === 'update' }));
      const transport = makeTransport?.({ id: this.#file.id, server: this.#file.server });
      if (transport !== undefined) {
        this.#transport = transport;
        device.connect(transport);
      }
    }
    return () => undefined;
  }

  made(envelope: Envelope, reverse: Op[]): void {
    this.#device?.made(envelope, reverse);
  }

  placedHere(): void {
    // The server holds the order.
  }

  saved(): void {
    // The device keeps itself (`keep`).
  }

  keep(device: DeviceCopy, placed: Placed[], whole: boolean): void {
    this.#unsaved.push(...placed);
    this.#sinceCopy += placed.length;
    const renew = whole || this.#sinceCopy >= RENEW_PLACED;
    const copy = renew ? { content: device.confirmedFile(), seq: device.seq } : undefined;
    if (renew) this.#sinceCopy = 0;
    const pending = device.pending;
    this.#saving += 1;
    this.#set({ saving: true });
    this.#saves = this.#saves.then(async () => {
      const writing = this.#unsaved.slice();
      try {
        await saveSynced(this.#file.id, {
          placed: writing,
          pending,
          ...(copy === undefined ? {} : { copy }),
        });
        this.#unsaved.splice(0, writing.length);
        this.#saving -= 1;
        this.#set({ saving: this.#saving > 0, failed: false });
      } catch {
        // Shown as not saved; the next change saves these again, with its own.
        this.#saving -= 1;
        this.#set({ saving: this.#saving > 0, failed: true });
      }
    });
  }

  async leave(): Promise<void> {
    await this.#saves;
    this.#device?.dispose();
    this.#device = undefined;
    this.#transport?.close();
    this.#confirmed?.free();
  }

  #set(next: Partial<SyncState>): void {
    const state = { ...this.#state, ...next };
    if (
      state.saving === this.#state.saving &&
      state.failed === this.#state.failed &&
      state.update === this.#state.update
    ) {
      return;
    }
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }
}
