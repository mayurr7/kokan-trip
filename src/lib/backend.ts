import type { Id, Member, Snapshot, TableName, Tables, Trip } from './types'

/** network: safe to retry. rejected: the server said no; message is readable. auth: must join again. */
export class BackendError extends Error {
  constructor(public kind: 'network' | 'rejected' | 'auth', message: string) { super(message); this.name = 'BackendError' }
}
export type JoinResult = { ok: true; member_id: Id } | { ok: false; message: string }

export interface Backend {
  demo: boolean
  /** Member id this device is signed in as, or null. */
  session(): Promise<Id | null>
  /** Names to choose from. Throws `rejected` if the trip code is wrong. */
  listMembers(code: string): Promise<Member[]>
  /** First join sets the member's 4-digit PIN; later joins must match it. */
  join(code: string, memberId: Id, pin: string): Promise<JoinResult>
  leave(): Promise<void>
  loadAll(): Promise<Snapshot>
  /** Repeating an insert with the same id succeeds without changing the row. */
  insert<T extends TableName>(table: T, row: Tables[T]): Promise<void>
  update<T extends TableName>(table: T, id: Id, patch: Partial<Tables[T]>): Promise<void>
  remove(table: TableName, id: Id): Promise<void>
  updateTrip(patch: Partial<Trip>): Promise<void>
  setVote(placeId: Id, on: boolean): Promise<void>
  /** Admin only. */
  resetPin(memberId: Id): Promise<void>
  /** Path must begin with the current member's id. Throws if a file cannot be saved. */
  uploadFile(path: string, file: Blob): Promise<void>
  removeFiles(paths: string[]): Promise<void>
  /** Temporary URLs keyed by path. Missing files are left out. */
  fileUrls(paths: string[]): Promise<Record<string, string>>
  storageUsed(): Promise<number>
  /** Calls back whenever anything changes. Returns unsubscribe. */
  subscribe(onChange: () => void): () => void
}
