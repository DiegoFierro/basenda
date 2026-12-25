import { db } from "./db";
import type {
  WikiBacklinkItem,
  WikiCategory,
  WikiEntry,
  WikiIndexItem,
  WikiRelatedGroup,
} from "./wiki-types";

const OFFLINE_SLUGS_KEY = "wiki:offline:slugs";
const OFFLINE_ENTRY_PREFIX = "wiki:offline:entry:";

let indexCache: WikiIndexItem[] | null = null;
const entryCache = new Map<string, WikiEntry>();
let allEntriesCache: WikiEntry[] | null = null;

function entryKey(slug: string): string {
  return `${OFFLINE_ENTRY_PREFIX}${slug.trim().toLowerCase()}`;
}

export async function listSavedOfflineSlugs(): Promise<string[]> {
  try {
    const rec = await (await db()).get<{ key: string; value: string[] }>("kv", OFFLINE_SLUGS_KEY);
    return Array.isArray(rec?.value) ? rec.value.map((s) => s.toLowerCase()) : [];
  } catch {
    return [];
  }
}

async function setSavedOfflineSlugs(slugs: string[]): Promise<void> {
  const unique = [...new Set(slugs.map((s) => s.trim().toLowerCase()).filter(Boolean))].sort();
  await (await db()).put("kv", {
    key: OFFLINE_SLUGS_KEY,
    value: unique,
    updated_at: Date.now(),
  });
}

export async function isSavedForOffline(slug: string): Promise<boolean> {
  const saved = await listSavedOfflineSlugs();
  return saved.includes(slug.trim().toLowerCase());
}

export async function saveEntriesForOffline(slugs: string[]): Promise<string[]> {
  const targets = [...new Set(slugs.map((s) => s.trim().toLowerCase()).filter(Boolean))];
  if (!targets.length) return listSavedOfflineSlugs();

  const current = new Set(await listSavedOfflineSlugs());
  const d = await db();

  for (const slug of targets) {
    const res = await fetch(`wiki/entries/${encodeURIComponent(slug)}.json`, {
      cache: "no-store",
    });
    if (!res.ok) continue;
    const data = (await res.json()) as WikiEntry;
    if (!data || !data.slug) continue;

    await d.put("kv", {
      key: entryKey(slug),
      value: data,
      updated_at: Date.now(),
    });
    entryCache.set(slug, data);
    current.add(slug);
  }

  await setSavedOfflineSlugs([...current]);
  return listSavedOfflineSlugs();
}

export async function removeEntriesFromOffline(slugs: string[]): Promise<string[]> {
  const targets = new Set(slugs.map((s) => s.trim().toLowerCase()).filter(Boolean));
  if (!targets.size) return listSavedOfflineSlugs();

  const current = await listSavedOfflineSlugs();
  const remaining = current.filter((s) => !targets.has(s));
  const d = await db();

  for (const slug of targets) {
    await d.del("kv", entryKey(slug));
    entryCache.delete(slug);
  }
  allEntriesCache = null;

  await setSavedOfflineSlugs(remaining);
  return listSavedOfflineSlugs();
}

export async function loadWikiIndex(): Promise<WikiIndexItem[]> {
  if (indexCache) return indexCache;
  try {
    const res = await fetch("wiki/index.json", { cache: "no-store" });
    if (!res.ok) return [];
    const data = (await res.json()) as WikiIndexItem[];
    indexCache = Array.isArray(data) ? data : [];
    return indexCache;
  } catch {
    return [];
  }
}

export async function loadWikiEntry(slug: string): Promise<WikiEntry | undefined> {
  const key = slug.trim().toLowerCase();
  if (!key) return undefined;

  try {
    const res = await fetch(`wiki/entries/${encodeURIComponent(key)}.json`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as WikiEntry;
      if (data && data.slug) {
        entryCache.set(key, data);
        if (await isSavedForOffline(key)) {
          await (await db()).put("kv", {
            key: entryKey(key),
            value: data,
            updated_at: Date.now(),
          });
        }
        return data;
      }
    }
  } catch {
    // Sin conexión o error de red
  }

  if (await isSavedForOffline(key)) {
    const stored = await (await db()).get<{ key: string; value: WikiEntry }>("kv", entryKey(key));
    if (stored?.value) {
      entryCache.set(key, stored.value);
      return stored.value;
    }
  }

  return undefined;
}

export async function loadAllWikiEntries(): Promise<WikiEntry[]> {
  if (allEntriesCache) return allEntriesCache;
  const idx = await loadWikiIndex();
  const loaded = await Promise.all(idx.map((item) => entryCache.get(item.slug.trim().toLowerCase()) ?? loadWikiEntry(item.slug)));
  allEntriesCache = loaded.filter((x): x is WikiEntry => Boolean(x));
  return allEntriesCache;
}

export function sortWikiByUpdatedDesc<T extends { updatedAt: string; publishedAt: string }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) =>
    (b.updatedAt || b.publishedAt).localeCompare(a.updatedAt || a.publishedAt)
  );
}

const filterMetaCache = new WeakMap<WikiIndexItem, { hay: string; first: string }>();
const getFilterMeta = (item: WikiIndexItem) => {
  let meta = filterMetaCache.get(item);
  if (!meta) {
    meta = {
      first: (item.title.trim()[0] ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase(),
      hay: [item.title, item.subtitle ?? "", item.summary, item.author, item.tags.join(" "), item.category].join(" ").toLowerCase(),
    };
    filterMetaCache.set(item, meta);
  }
  return meta;
};

export function filterWikiItems(
  items: WikiIndexItem[],
  opts: { query?: string; category?: WikiCategory | "all"; letter?: string }
): WikiIndexItem[] {
  const q = (opts.query ?? "").trim().toLowerCase();
  const cat = opts.category ?? "all";
  const letter = (opts.letter ?? "").trim().toUpperCase();

  return items.filter((item) => {
    if (cat !== "all" && item.category !== cat) return false;
    if (!letter && !q) return true;
    const meta = getFilterMeta(item);
    if (letter && meta.first !== letter) return false;
    return !q || meta.hay.includes(q);
  });
}

const internalSlugsCache = new WeakMap<WikiEntry, string[]>();
export function extractInternalSlugs(entry: WikiEntry): string[] {
  const cached = internalSlugsCache.get(entry);
  if (cached) return cached;
  const slugs = new Set<string>();
  const pattern = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
  for (const sec of entry.sections ?? []) {
    for (const para of sec.body ?? []) {
      for (const m of para.matchAll(pattern)) {
        const target = m[1].trim().toLowerCase();
        if (target && target !== entry.slug.toLowerCase()) slugs.add(target);
      }
    }
  }
  const rel = entry.related;
  if (rel) {
    for (const s of [
      ...(rel.languages ?? []),
      ...(rel.territories ?? []),
      ...(rel.concepts ?? []),
      ...(rel.articles ?? []),
    ]) {
      const clean = s.trim().toLowerCase();
      if (clean && clean !== entry.slug.toLowerCase()) slugs.add(clean);
    }
  }
  const result = [...slugs];
  internalSlugsCache.set(entry, result);
  return result;
}

export function resolveGroupedRelated(
  entry: WikiEntry,
  allEntries: WikiEntry[]
): Record<"languages" | "territories" | "concepts" | "articles", WikiIndexItem[]> {
  const bySlug = new Map<string, WikiIndexItem>();
  for (const e of allEntries) {
    bySlug.set(e.slug.toLowerCase(), {
      slug: e.slug,
      title: e.title,
      subtitle: e.subtitle,
      category: e.category,
      summary: e.summary,
      tags: e.tags,
      author: e.author,
      publishedAt: e.publishedAt,
      updatedAt: e.updatedAt,
    });
  }

  const buckets: Record<"languages" | "territories" | "concepts" | "articles", Set<string>> = {
    languages: new Set(entry.related?.languages ?? []),
    territories: new Set(entry.related?.territories ?? []),
    concepts: new Set(entry.related?.concepts ?? []),
    articles: new Set(entry.related?.articles ?? []),
  };

  for (const s of extractInternalSlugs(entry)) {
    const target = bySlug.get(s);
    if (!target) continue;
    if (target.category === "languages") buckets.languages.add(target.slug);
    else if (target.category === "territories") buckets.territories.add(target.slug);
    else if (target.category === "concepts") buckets.concepts.add(target.slug);
    else buckets.articles.add(target.slug);
  }

  const mapList = (set: Set<string>) =>
    [...set]
      .filter((s) => s !== entry.slug)
      .map((s) => bySlug.get(s.toLowerCase()))
      .filter((x): x is WikiIndexItem => Boolean(x));

  return {
    languages: mapList(buckets.languages),
    territories: mapList(buckets.territories),
    concepts: mapList(buckets.concepts),
    articles: mapList(buckets.articles),
  };
}

export function computeBacklinks(targetSlug: string, allEntries: WikiEntry[]): WikiBacklinkItem[] {
  const target = targetSlug.trim().toLowerCase();
  const results: WikiBacklinkItem[] = [];
  for (const e of allEntries) {
    if (e.slug.toLowerCase() === target) continue;
    if (extractInternalSlugs(e).includes(target)) {
      results.push({
        slug: e.slug,
        title: e.title,
        category: e.category,
        updatedAt: e.updatedAt,
      });
    }
  }
  return results;
}

export type InlineSegment =
  | { type: "text"; value: string }
  | { type: "wiki"; slug: string; label?: string };

export function parseInlineWikiLinks(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  const regex = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
  let lastIndex = 0;
  for (const m of text.matchAll(regex)) {
    const idx = m.index ?? 0;
    if (idx > lastIndex) segments.push({ type: "text", value: text.slice(lastIndex, idx) });
    segments.push({
      type: "wiki",
      slug: m[1].trim().toLowerCase(),
      label: m[2]?.trim() || undefined,
    });
    lastIndex = idx + m[0].length;
  }
  if (lastIndex < text.length) segments.push({ type: "text", value: text.slice(lastIndex) });
  return segments.length ? segments : [{ type: "text", value: text }];
}

export type { WikiRelatedGroup };