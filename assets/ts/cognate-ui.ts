/* Interfaz de cognados: muestra únicamente cognados y falsos amigos en referencia al español. */
import { h } from "./ui";
import type { Card } from "./types";
import { analyzeCard, buildPeerIndex, spellingDiff, type EsTier, type PeerIndex } from "./cognates";

export interface CognateContext { slug: string; peers: PeerIndex }

const EMPTY_PEERS: PeerIndex = buildPeerIndex([]);

/** Contexto simplificado: solo referencia al español (sin cruzar otros idiomas para evitar sobrecarga visual). */
export async function loadCognateContext(slug: string): Promise<CognateContext> {
  return { slug, peers: EMPTY_PEERS };
}

const ES_LABEL: Record<EsTier, string> = {
  same: "Igual que en español",
  close: "Casi igual al español",
  related: "Se parece al español",
};

const pill = (mod: string, text: string, title?: string) =>
  h("span", { class: `cognate-pill cognate-pill--${mod}`, title }, text);

/** `reveal` muestra las palabras (al aprender y al corregir). Sin él, solo etiquetas que no delatan la respuesta. */
export function renderCognateSupport(card: Card, ctx: CognateContext, reveal: boolean): HTMLElement | null {
  const info = analyzeCard(card, ctx.slug, ctx.peers);
  if (!info || (!info.falseFriend && !info.es)) return null;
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

  return h("div", { class: "cog-support" }, ...nodes);
}
