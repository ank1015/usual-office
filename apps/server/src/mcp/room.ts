// The agents' workbooks in their rooms: the Durable Object per file of Phase 3 (being built
// beside this, `WorkbookRoom`, bound as `ROOMS`), which keeps the file's one order of changes and
// sends each to every connected device. An agent's change goes through the same order as a
// device's, so it is seen live, credited and undoable like anyone's.
//
// What this needs from the room, as RPC methods on its stub (`AgentRoom` below):
//
// - `snapshot()`: the workbook as the order has placed it, its file (`Workbook.toJson`) at its
//   `seq`. The tools read it in this Worker's engine.
// - `applyAsAgent(envelope)`: the envelope placed at the head of the order, as a device's change
//   based on the head is (no `stale`: the agent read the workbook just before): applied by the
//   engine, numbered, kept, and sent as `change` to every device; or refused, with the engine's
//   code and message. Access is checked here, before (D1); the room trusts its Worker.
// - `create(fileId, content, changes)`: as the files API makes a room for a new file.
// - `applyAsAgent(envelope, agent)`, with the agent (its ID, its author): once placed, where it
//   wrote is sent to every device as a `peer` (its cursor).
// - `agentPresence(agent)`: where the agent's tools read, sent to every device as a `peer`, until
//   it has made no tool call for a minute.
//
// Until the room has them (no `ROOMS` binding, or not these methods), the tools say workbooks
// on the server aren't available yet.

import { type Envelope, Workbook } from '@usual-office/core';

import type { Env } from '../env.ts';
import {
  type Agent,
  type AgentPresence,
  MAX_SINCE,
  type Submitted,
  type WorkbookStore,
} from './access.ts';

/** The room's methods this needs. */
export interface AgentRoom {
  snapshot(): Promise<{ seq: number; file: string }>;
  changesSince(seq: number, most: number): Promise<Envelope[]>;
  applyAsAgent(envelope: Envelope, agent: Agent): Promise<Submitted>;
  create(fileId: string, content: string, changes: Envelope[]): Promise<unknown>;
  agentPresence(agent: AgentPresence): Promise<void>;
}

type Rooms = { idFromName(name: string): DurableObjectId; get(id: DurableObjectId): unknown };

export class RoomsUnavailable extends Error {
  constructor() {
    super("Workbooks on the server aren't available yet.");
    this.name = 'RoomsUnavailable';
  }
}

export function roomStore(env: Env): WorkbookStore {
  // Read without naming the room's class, which this module does not depend on.
  const rooms = (env as { ROOMS?: Rooms }).ROOMS;
  const room = (file: string): AgentRoom => {
    if (rooms === undefined) throw new RoomsUnavailable();
    return rooms.get(rooms.idFromName(file)) as AgentRoom;
  };
  return {
    async create(file) {
      using workbook = Workbook.create();
      await room(file).create(file, workbook.toJson(), []);
    },
    async read(file, look) {
      const { file: content, seq } = await room(file).snapshot();
      using workbook = Workbook.fromJson(content);
      return look(workbook, seq);
    },
    since: (file, version) => room(file).changesSince(version, MAX_SINCE),
    submit: (file, envelope, agent) => room(file).applyAsAgent(envelope, agent),
    presence: (file, agent) => room(file).agentPresence(agent),
  };
}
