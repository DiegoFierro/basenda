/* Almacenamiento local: catálogo compartido + progreso aislado por perfil en IndexedDB (con respaldo en memoria). */
import { DEFAULT_PROFILE_ID, getActiveProfileId } from "./profiles";

const SHARED_DB_NAME = "frasario_shared";
const PROFILE_DB_PREFIX = "frasario_profile_";
const LEGACY_DB_NAME = "frasario";

const PROFILE_STORES: Record<string, { keyPath: string; index?: string }> = {
  srs: { keyPath: "id", index: "slug" },
  decks: { keyPath: "id", index: "slug" },
  notes: { keyPath: "id", index: "slug" },
  activity: { keyPath: "id", index: "slug" },
  kv: { keyPath: "key" },
};

const SHARED_STORES: Record<string, { keyPath: string; index?: string }> = {
  courses: { keyPath: "slug" },
  cards: { keyPath: "id", index: "slug" },
  kv: { keyPath: "key" },
};

const ALL_STORES: Record<string, { keyPath: string; index?: string }> = {
  ...SHARED_STORES,
  ...PROFILE_STORES,
};

export interface Backend {
  get<T>(store: string, key: string): Promise<T | undefined>;
  put(store: string, value: object): Promise<void>;
  putMany(store: string, values: object[]): Promise<void>;
  del(store: string, key: string): Promise<void>;
  bySlug<T>(store: string, slug: string): Promise<T[]>;
  delBySlug(store: string, slug: string): Promise<void>;
  all<T>(store: string): Promise<T[]>;
  clear(store: string): Promise<void>;
}

class Mem implements Backend {
  private s: Record<string, Map<string, any>> = {};
  private m(store: string) { return (this.s[store] ??= new Map()); }
  async get<T>(store: string, key: string) { return this.m(store).get(key) as T | undefined; }
  async put(store: string, v: any) { this.m(store).set(v[ALL_STORES[store].keyPath], v); }
  async putMany(store: string, vs: any[]) { vs.forEach((v) => this.m(store).set(v[ALL_STORES[store].keyPath], v)); }
  async del(store: string, key: string) { this.m(store).delete(key); }
  async bySlug<T>(store: string, slug: string) { return [...this.m(store).values()].filter((v) => v.slug === slug) as T[]; }
  async delBySlug(store: string, slug: string) { [...this.m(store).entries()].forEach(([k, v]) => v.slug === slug && this.m(store).delete(k)); }
  async all<T>(store: string) { return [...this.m(store).values()] as T[]; }
  async clear(store: string) { this.m(store).clear(); }
}

class Idb implements Backend {
  constructor(private db: IDBDatabase, private defs: Record<string, { keyPath: string; index?: string }>) {}
  private run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(store, mode);
      let req: IDBRequest | void;
      try { req = fn(tx.objectStore(store)); } catch (e) { reject(e); return; }
      tx.oncomplete = () => resolve((req ? (req as IDBRequest).result : undefined) as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  get<T>(store: string, key: string) { return this.run<T | undefined>(store, "readonly", (s) => s.get(key)); }
  put(store: string, v: object) { return this.run<void>(store, "readwrite", (s) => { s.put(v); }); }
  putMany(store: string, vs: object[]) { return this.run<void>(store, "readwrite", (s) => { vs.forEach((v) => s.put(v)); }); }
  del(store: string, key: string) { return this.run<void>(store, "readwrite", (s) => { s.delete(key); }); }
  bySlug<T>(store: string, slug: string) { return this.run<T[]>(store, "readonly", (s) => s.index("slug").getAll(slug)); }
  delBySlug(store: string, slug: string) {
    return this.run<void>(store, "readwrite", (s) => {
      const r = s.index("slug").openKeyCursor(IDBKeyRange.only(slug));
      r.onsuccess = () => { const c = r.result; if (c) { s.delete(c.primaryKey); c.continue(); } };
    });
  }
  all<T>(store: string) { return this.run<T[]>(store, "readonly", (s) => s.getAll()); }
  clear(store: string) { return this.run<void>(store, "readwrite", (s) => { s.clear(); }); }
}

function openDb(name: string, version: number, defs: Record<string, { keyPath: string; index?: string }>): Promise<Backend> {
  return new Promise<Backend>((resolve) => {
    try {
      const req = indexedDB.open(name, version);
      req.onupgradeneeded = () => {
        for (const n of Array.from(req.result.objectStoreNames)) {
          if (!defs[n]) req.result.deleteObjectStore(n);
        }
        for (const [nameStore, d] of Object.entries(defs)) {
          if (!req.result.objectStoreNames.contains(nameStore)) {
            const st = req.result.createObjectStore(nameStore, { keyPath: d.keyPath });
            if (d.index) st.createIndex(d.index, d.index);
          }
        }
      };
      req.onsuccess = () => resolve(new Idb(req.result, defs));
      req.onerror = () => resolve(new Mem());
      req.onblocked = () => resolve(new Mem());
    } catch { resolve(new Mem()); }
  });
}

function openExistingIdb(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") {
        const req = indexedDB.open(name);
        req.onupgradeneeded = () => {
          try { req.transaction?.abort(); } catch {}
          resolve(null);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        return;
      }
      indexedDB.databases().then((dbs) => {
        if (!dbs.some((x) => x.name === name)) return resolve(null);
        const req = indexedDB.open(name);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      }).catch(() => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

let migrationDone = false;
let migrationPromise: Promise<void> | null = null;

async function migrateLegacyIfNeeded(): Promise<void> {
  if (migrationDone) return;
  if (!migrationPromise) {
    migrationPromise = (async () => {
      const legacy = await openExistingIdb(LEGACY_DB_NAME);
      if (!legacy) { migrationDone = true; return; }
      try {
        const sharedBackend = await getSharedDb();
        const defaultProfileBackend = await getProfileDb(DEFAULT_PROFILE_ID);
        const names = Array.from(legacy.objectStoreNames);
        const readAll = (store: string): Promise<any[]> => new Promise((res) => {
          if (!names.includes(store)) return res([]);
          const tx = legacy.transaction(store, "readonly");
          const req = tx.objectStore(store).getAll();
          req.onsuccess = () => res(req.result ?? []);
          req.onerror = () => res([]);
        });

        const existingSharedCourses = await sharedBackend.all("courses");
        if (!existingSharedCourses.length && names.includes("courses")) {
          const courses = await readAll("courses");
          if (courses.length) await sharedBackend.putMany("courses", courses);
        }
        const existingSharedCards = await sharedBackend.all("cards");
        if (!existingSharedCards.length && names.includes("cards")) {
          const cards = await readAll("cards");
          if (cards.length) await sharedBackend.putMany("cards", cards);
        }
        if (names.includes("kv")) {
          const kvRows = await readAll("kv");
          const idxRow = kvRows.find((r) => r?.key === "index");
          if (idxRow && !(await sharedBackend.get("kv", "index"))) {
            await sharedBackend.put("kv", idxRow);
          }
          const personalKeys = kvRows.filter((r) => r && r.key !== "index");
          if (personalKeys.length) {
            const existingSettings = await defaultProfileBackend.get("kv", "settings");
            if (!existingSettings) await defaultProfileBackend.putMany("kv", personalKeys);
          }
        }
        for (const s of ["srs", "decks", "notes", "activity"]) {
          if (names.includes(s)) {
            const current = await defaultProfileBackend.all(s);
            if (!current.length) {
              const rows = await readAll(s);
              if (rows.length) await defaultProfileBackend.putMany(s, rows);
            }
          }
        }
        legacy.close();
      } catch {
        // ignorar error de migración
      } finally {
        migrationDone = true;
      }
    })();
  }
  return migrationPromise;
}

let sharedPromise: Promise<Backend> | null = null;
const profilePromises = new Map<string, Promise<Backend>>();

function getSharedDb(): Promise<Backend> {
  sharedPromise ??= openDb(SHARED_DB_NAME, 1, SHARED_STORES);
  return sharedPromise;
}

function getProfileDb(profileId: string): Promise<Backend> {
  const safeId = (profileId || DEFAULT_PROFILE_ID).replace(/[^a-zA-Z0-9_-]/g, "_");
  let p = profilePromises.get(safeId);
  if (!p) {
    p = openDb(`${PROFILE_DB_PREFIX}${safeId}`, 1, PROFILE_STORES);
    profilePromises.set(safeId, p);
  }
  return p;
}

class RoutedBackend implements Backend {
  private async target(store: string): Promise<Backend> {
    if (!migrationDone) await migrateLegacyIfNeeded();
    if (store === "courses" || store === "cards" || store === "kv") return getSharedDb();
    return getProfileDb(getActiveProfileId());
  }

  async get<T>(store: string, key: string): Promise<T | undefined> {
    if (!migrationDone) await migrateLegacyIfNeeded();
    if (store === "kv" && key !== "index") return (await getProfileDb(getActiveProfileId())).get<T>("kv", key);
    return (await this.target(store)).get<T>(store, key);
  }

  async put(store: string, value: object): Promise<void> {
    if (!migrationDone) await migrateLegacyIfNeeded();
    if (store === "kv" && (value as any)?.key !== "index") return (await getProfileDb(getActiveProfileId())).put("kv", value);
    return (await this.target(store)).put(store, value);
  }

  async putMany(store: string, values: object[]): Promise<void> {
    if (!migrationDone) await migrateLegacyIfNeeded();
    if (store === "kv") {
      const sharedItems = values.filter((v: any) => v?.key === "index");
      const profItems = values.filter((v: any) => v?.key !== "index");
      if (sharedItems.length) await (await getSharedDb()).putMany("kv", sharedItems);
      if (profItems.length) await (await getProfileDb(getActiveProfileId())).putMany("kv", profItems);
      return;
    }
    return (await this.target(store)).putMany(store, values);
  }

  async del(store: string, key: string): Promise<void> {
    if (!migrationDone) await migrateLegacyIfNeeded();
    if (store === "kv" && key !== "index") return (await getProfileDb(getActiveProfileId())).del("kv", key);
    return (await this.target(store)).del(store, key);
  }

  async bySlug<T>(store: string, slug: string): Promise<T[]> {
    return (await this.target(store)).bySlug<T>(store, slug);
  }

  async delBySlug(store: string, slug: string): Promise<void> {
    return (await this.target(store)).delBySlug(store, slug);
  }

  async all<T>(store: string): Promise<T[]> {
    if (!migrationDone) await migrateLegacyIfNeeded();
    if (store === "kv") {
      const [profAll, idx] = await Promise.all([
        (await getProfileDb(getActiveProfileId())).all<any>("kv"),
        (await getSharedDb()).get<any>("kv", "index"),
      ]);
      return (idx ? [...profAll, idx] : profAll) as T[];
    }
    return (await this.target(store)).all<T>(store);
  }

  async clear(store: string): Promise<void> {
    if (!migrationDone) await migrateLegacyIfNeeded();
    if (store === "kv") {
      await (await getProfileDb(getActiveProfileId())).clear("kv");
      return;
    }
    return (await this.target(store)).clear(store);
  }
}

let routed: Backend | null = null;
export function db(): Promise<Backend> {
  routed ??= new RoutedBackend();
  return Promise.resolve(routed);
}

export async function clearProfileProgressDb(profileId: string): Promise<void> {
  const b = await getProfileDb(profileId);
  for (const s of Object.keys(PROFILE_STORES)) {
    await b.clear(s);
  }
}

export async function deleteProfileDb(profileId: string): Promise<void> {
  if (!profileId || profileId === DEFAULT_PROFILE_ID) return;
  await clearProfileProgressDb(profileId);
  const safeId = profileId.replace(/[^a-zA-Z0-9_-]/g, "_");
  profilePromises.delete(safeId);
  try {
    if (typeof indexedDB !== "undefined") {
      indexedDB.deleteDatabase(`${PROFILE_DB_PREFIX}${safeId}`);
    }
  } catch {
    // ignorar
  }
}

export const STORE_NAMES = Object.keys(ALL_STORES);
