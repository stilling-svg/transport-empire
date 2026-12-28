/**
 * Saved games in the browser's own database (IndexedDB), so they survive
 * closing Safari. One autosave plus three slots the player saves into, and an
 * autosave of its own for scenarios and daily challenges, so they never
 * replace the player's long game.
 */
import type { SaveSummary } from '../sim/save.ts';

export type SlotId = 'autosave' | 'challenge' | 'slot1' | 'slot2' | 'slot3';
export const SLOTS: readonly SlotId[] = ['autosave', 'challenge', 'slot1', 'slot2', 'slot3'];
export const SLOT_NAMES: Record<SlotId, string> = {
  autosave: 'Autosave',
  challenge: 'Challenge autosave',
  slot1: 'Slot 1',
  slot2: 'Slot 2',
  slot3: 'Slot 3',
};

interface SaveRecord {
  slot: SlotId;
  summary: SaveSummary;
  /** The save as JSON text. */
  data: string;
}

const DB_NAME = 'transport-empire';
const STORE = 'saves';
const SUMMARIES = 'summaries';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        // Big saves and their small summaries in separate stores, so the load
        // list does not have to read whole games.
        req.result.createObjectStore(STORE, { keyPath: 'slot' });
        req.result.createObjectStore(SUMMARIES);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => (dbPromise = null));
  }
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function writeSave(slot: SlotId, summary: SaveSummary, data: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE, SUMMARIES], 'readwrite');
  const record: SaveRecord = { slot, summary, data };
  tx.objectStore(STORE).put(record);
  tx.objectStore(SUMMARIES).put(summary, slot);
  await done(tx);
}

export async function readSave(slot: SlotId): Promise<{ summary: SaveSummary; data: string } | null> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const req = tx.objectStore(STORE).get(slot);
  await done(tx);
  const r = req.result as SaveRecord | undefined;
  return r ? { summary: r.summary, data: r.data } : null;
}

/** Summary of every slot (null when empty). */
export async function listSaves(): Promise<Map<SlotId, SaveSummary | null>> {
  const out = new Map<SlotId, SaveSummary | null>();
  try {
    const db = await openDb();
    const tx = db.transaction(SUMMARIES, 'readonly');
    const store = tx.objectStore(SUMMARIES);
    const reqs = SLOTS.map((s) => [s, store.get(s)] as const);
    await done(tx);
    for (const [s, r] of reqs) out.set(s, (r.result as SaveSummary | undefined) ?? null);
  } catch {
    for (const s of SLOTS) out.set(s, null);
  }
  return out;
}

export async function deleteSave(slot: SlotId): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE, SUMMARIES], 'readwrite');
  tx.objectStore(STORE).delete(slot);
  tx.objectStore(SUMMARIES).delete(slot);
  await done(tx);
}
