import type { Workspace } from './model.ts';

const NAME = 'threadboard';
const VERSION = 2;
const STORE = 'workspaces';
const ACTIVE = 'active';
const RECOVERY = 'recovery';
const SNAPSHOTS = 'recovery-snapshots';
const CHECKPOINT_LIMIT = 10;

export type RecoveryReason = 'import' | 'delete' | 'delete-boards' | 'reset' | 'restore';
export type RecoveryEntry = {
  id: string;
  reason: RecoveryReason;
  label: string;
  createdAt: string;
  notes: number;
  boards: number;
  marks: number;
  boardIds?: string[];
};
type RecoveryRecord = RecoveryEntry & { order: number };

let opening: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
  if (opening) return opening;
  const attempt = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    let blocked = false;
    request.onupgradeneeded = () => {
      if (blocked) {
        request.transaction?.abort();
        return;
      }
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(RECOVERY)) db.createObjectStore(RECOVERY, { keyPath: 'order', autoIncrement: true });
      if (!db.objectStoreNames.contains(SNAPSHOTS)) db.createObjectStore(SNAPSHOTS);
    };
    request.onerror = () => reject(request.error ?? new Error('Unable to open workspace storage.'));
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Close other Threadboard tabs, then retry the workspace storage update.'));
    };
    request.onsuccess = () => {
      const connection = request.result;
      if (blocked) { connection.close(); return; }
      const reset = () => { if (opening === attempt) opening = undefined; };
      connection.onversionchange = () => { connection.close(); reset(); };
      connection.onclose = reset;
      resolve(connection);
    };
  });
  opening = attempt;
  void attempt.catch(() => { if (opening === attempt) opening = undefined; });
  return attempt;
}

function complete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Workspace transaction was aborted.'));
  });
}

async function read<T>(store: string, query: (objectStore: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  const transaction = db.transaction(store, 'readonly');
  const request = query(transaction.objectStore(store));
  await complete(transaction);
  return request.result;
}

async function write(stores: string[], queue: (transaction: IDBTransaction) => void): Promise<void> {
  const db = await database();
  const transaction = db.transaction(stores, 'readwrite');
  const finished = complete(transaction);
  try {
    queue(transaction);
  } catch (error) {
    if (transaction.error === null) {
      try { transaction.abort(); } catch { /* Already inactive. */ }
    }
    await finished.catch(() => undefined);
    throw error;
  }
  await finished;
}

export async function loadWorkspace(): Promise<Workspace | null> {
  return (await read(STORE, store => store.get(ACTIVE)) as Workspace | undefined) ?? null;
}

export async function saveWorkspace(workspace: Workspace): Promise<void> {
  // Take the snapshot before awaiting the database: callers may edit their live state meanwhile.
  const snapshot = structuredClone(workspace);
  await write([STORE], transaction => transaction.objectStore(STORE).put(snapshot, ACTIVE));
}

function recoveryEntry(reason: RecoveryReason, label: string, workspace: Workspace): RecoveryEntry {
  return {
    id: crypto.randomUUID(),
    reason,
    label: label.trim().slice(0, 240) || 'Workspace checkpoint',
    createdAt: new Date().toISOString(),
    notes: workspace.notes.length,
    boards: workspace.boards.length,
    marks: workspace.marks?.length ?? 0,
  };
}

function queueRecovery(transaction: IDBTransaction, entry: RecoveryEntry, snapshot: Workspace): void {
  const metadata = transaction.objectStore(RECOVERY);
  const snapshots = transaction.objectStore(SNAPSHOTS);
  metadata.add(entry);
  snapshots.add(snapshot, entry.id);
  const entries = metadata.getAll() as IDBRequest<RecoveryRecord[]>;
  // IndexedDB reads in primary-key order. Auto-increment keeps ordering stable across equal timestamps and tabs.
  entries.onsuccess = () => {
    const overflow = entries.result.length - CHECKPOINT_LIMIT;
    for (let i = 0; i < overflow; i++) {
      const expired = entries.result[i];
      metadata.delete(expired.order);
      snapshots.delete(expired.id);
    }
  };
}

export async function listRecovery(): Promise<RecoveryEntry[]> {
  const rows = await read(RECOVERY, store => store.getAll()) as RecoveryRecord[];
  return rows.reverse().map(({ order: _order, ...entry }) => entry);
}

export async function loadRecovery(id: string): Promise<Workspace | null> {
  return (await read(SNAPSHOTS, store => store.get(id)) as Workspace | undefined) ?? null;
}

export async function saveRecovery(reason: RecoveryReason, label: string, snapshot: Workspace): Promise<RecoveryEntry> {
  const entry = recoveryEntry(reason, label, snapshot);
  const previous = structuredClone(snapshot);
  await write([RECOVERY, SNAPSHOTS], transaction => queueRecovery(transaction, entry, previous));
  return entry;
}

export async function saveWithRecovery(next: Workspace, previous: Workspace, reason: RecoveryReason, label: string, onlyIfUnchanged = false, boardIds?: readonly string[]): Promise<boolean> {
  const entry = recoveryEntry(reason, label, previous);
  if (boardIds) entry.boardIds = [...boardIds];
  const checkpoint = structuredClone(previous), replacement = structuredClone(next);
  let updated = false;
  await write([STORE, RECOVERY, SNAPSHOTS], transaction => {
    const active = transaction.objectStore(STORE);
    const replace = () => {
      queueRecovery(transaction, entry, checkpoint);
      active.put(replacement, ACTIVE);
      updated = true;
    };
    if (!onlyIfUnchanged) { replace(); return; }
    const current = active.get(ACTIVE);
    current.onsuccess = () => {
      if (JSON.stringify(current.result) === JSON.stringify(checkpoint)) replace();
    };
  });
  return updated;
}
