// Snapshots of past saves, per campaign and country. The storage is passed in:
// async {keys(prefix) → string[], get(key), put(key, value), delete(key)}.
import { dateOrder } from "./snapshot.js";

export const MAX_SNAPSHOTS = 200;

export const campaignKey = (s) => `${s.playthrough ?? "?"}|${s.tag}|`;
export const snapshotKey = (s) => campaignKey(s) + String(dateOrder(s.date)).padStart(9, "0");
const orderOf = (key) => Number(key.slice(key.lastIndexOf("|") + 1));

export function memoryStore() {
  const m = new Map();
  return {
    keys: async (p) => [...m.keys()].filter((k) => k.startsWith(p)),
    get: async (k) => m.get(k),
    put: async (k, v) => { m.set(k, v); },
    delete: async (k) => { m.delete(k); },
  };
}

/** Browser storage: one record per snapshot in its own database. */
export function idbStore(idb, name = "vic3-overseer-history") {
  const S = "snapshots";
  let db = null;
  const open = () => (db ??= new Promise((res, rej) => {
    const r = idb.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(S);
    r.onsuccess = () => res(r.result);
    r.onerror = r.onblocked = () => rej(r.error ?? new Error("storage blocked"));
  }));
  const run = async (mode, fn) => {
    const tx = (await open()).transaction(S, mode);
    return new Promise((res, rej) => {
      const req = fn(tx.objectStore(S));
      tx.oncomplete = () => res(req.result);
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
  };
  return {
    keys: (p) => run("readonly", (s) => s.getAllKeys(IDBKeyRange.bound(p, p + "\uffff"))),
    get: (k) => run("readonly", (s) => s.get(k)),
    put: (k, v) => run("readwrite", (s) => s.put(v, k)),
    delete: (k) => run("readwrite", (s) => s.delete(k)),
  };
}

/** `store`, until it fails once (blocked, full, private window): then memory for this visit. */
export function withFallback(store) {
  let cur = store ?? memoryStore();
  const call = (op) => async (...a) => {
    try {
      return await cur[op](...a);
    } catch (e) {
      if (cur !== store) throw e;
      cur = memoryStore();
      return cur[op](...a);
    }
  };
  return { keys: call("keys"), get: call("get"), put: call("put"), delete: call("delete"), persistent: () => store != null && cur === store };
}

export function createHistory(store, max = MAX_SNAPSHOTS) {
  const sorted = async (s) => (await store.keys(campaignKey(s))).sort((a, b) => orderOf(a) - orderOf(b));
  return {
    /** Keep a snapshot (same campaign, country and date: replaced), dropping the oldest above `max`. */
    async record(s) {
      const key = snapshotKey(s);
      await store.put(key, s);
      const keys = await sorted(s);
      for (const k of keys.filter((x) => x !== key).slice(0, Math.max(0, keys.length - max))) await store.delete(k);
    },
    /** Keys of the snapshots this one may be compared with, oldest first. */
    async before(s) {
      return (await sorted(s)).filter((k) => orderOf(k) < dateOrder(s.date));
    },
    get: (key) => store.get(key),
    /** Forget this campaign and country, except the snapshot itself. */
    async clear(s) {
      for (const k of await sorted(s)) if (k !== snapshotKey(s)) await store.delete(k);
    },
  };
}
/** "…|018571227" → "1857.12.27". */
export function dateOfKey(key) {
  const n = orderOf(key);
  return `${Math.floor(n / 10000)}.${Math.floor(n / 100) % 100}.${n % 100}`;
}
