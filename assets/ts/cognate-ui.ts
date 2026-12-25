/* Interfaz de cognados: carga las palabras que ya estudias en otros cursos y pinta las pistas. */
import { h } from "./ui";
import { langName } from "./app";
import { allSrs, getUnifiedCards } from "./store";
import type { Card } from "./types";
import { analyzeCard, buildPeerIndex, spellingDiff, type EsTier, type PeerIndex, type PeerKind } from "./cognates";

export interface CognateContext { slug: string; peers: PeerIndex }

/** Palabras de otros cursos con tarjetas ya aprendidas (con estado SRS), para cruzarlas con la actual. */
export async function loadCognateContext(slug: string): Promise<CognateContext> {
  const learned = new Map<string, Set<string>>();
  try {
    for (const r of await allSrs()) {
      if (r.slug === slug || r.suspended) continue;
      (learned.get(r.slug) ?? learned.set(r.slug, new Set()).get(r.slug)!).add(r.id);
    }
  } catch { /* sin datos de otros cursos */ }
  const pool: { slug: string; src: string[]; tgt: string[] }[] = [];
  for (const [peer, ids] of learned) {
    try {
      for (const c of await getUnifiedCards(peer)) if (ids.has(c.id)) pool.push({ slug: peer, src: c.src, tgt: c.tgt });
    } catch { /* curso sin descargar */ }
  }
  return { slug, peers: buildPeerIndex(pool) };
}

const ES_LABEL: Record<EsTier, string> = { same: "Igual que en español", close: "Casi igual al español", related: "Se parece al español" };
const PEER_LABEL: Record<PeerKind, string> = { exact: "Igual en", shift: "Parecida en", script: "Misma palabra en" };

const pill = (mod: string, text: string, title?: string) => h("span", { class: `cognate-pill cognate-pill--${mod}`, title }, text);

/** `reveal` muestra las palabras (al aprender y al corregir). Sin él, solo etiquetas que no delatan la respuesta. */
export function renderCognateSupport(card: Card, ctx: CognateContext, reveal: boolean): HTMLElement | null {
  const info = analyzeCard(card, ctx.slug, ctx.peers);
  if (!info) return null;
  const nodes: (HTMLElement | string)[] = [];

  if (info.falseFriend) {
    nodes.push(pill("warn", "⚠ Falso amigo", "Se parece a una palabra española, pero significa otra cosa"));
    if (reveal) {
      const g = card.src[0] ?? "";
      nodes.push(h("span", { class: "cog-note" }, info.falseFriend.identical
        ? `Existe en español, pero aquí significa «${g}».`
        : `Se parece a «${info.falseFriend.lookalike}», pero significa «${g}».`));
    }
  }

  const es = info.es;
  if (es) {
    nodes.push(pill("es", ES_LABEL[es.tier], "Cognado con el español"));
    if (reveal && es.tier !== "same") {
      nodes.push(es.romanized
        ? h("span", { class: "cog-diff" }, h("span", { class: "cog-diff-src" }, es.esWord), " ≈ ", h("span", { lang: card.slug }, es.tgtWord), ` (${es.romanized})`)
        : h("span", { class: "cog-diff", title: "Letras que cambian respecto al español" },
          h("span", { class: "cog-diff-src" }, es.esWord), " → ",
          h("span", { lang: card.slug }, ...spellingDiff(es.esWord, es.tgtWord).map((p) => (p.changed ? h("mark", { class: "cog-diff-chg" }, p.text) : p.text)))));
    }
  }

  const peer = info.peer;
  if (peer) {
    const lang = langName(peer.slug);
    nodes.push(pill(peer.kind, `${PEER_LABEL[peer.kind]} ${lang}`, `Palabra relacionada que ya estudiaste en ${lang}`));
    if (reveal) nodes.push(h("span", { class: "cog-diff", lang: peer.slug }, peer.word));
  }

  return h("div", { class: "cog-support" }, ...nodes);
}
