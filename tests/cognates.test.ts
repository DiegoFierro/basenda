import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeCard, buildPeerIndex, coreOf, detectFalseFriend, detectSpanishCognate, findPeerMatch, romanize, skeleton, spellingDiff } from "../assets/ts/cognates";

const card = (src: string, tgt: string) => ({ src: [src], tgt: [tgt] });

test("núcleo léxico: quita artículos, elisiones y paréntesis", () => {
  assert.equal(coreOf("la dirección"), "dirección");
  assert.equal(coreOf("l'adresse"), "adresse");
  assert.equal(coreOf("the address"), "address");
  assert.equal(coreOf("η αστρονομία"), "αστρονομία");
  assert.equal(coreOf("hola (saludo)"), "hola");
});

test("cognados con el español en varios idiomas", () => {
  for (const [es, tgt] of [["aceptar", "accept"], ["la música", "la musique"], ["el teléfono", "telephone"], ["la nación", "nation"], ["el problema", "Problem"], ["la universidad", "university"], ["el centro", "центр"], ["el teatro", "το θέατρο"]]) {
    assert.ok(detectSpanishCognate(card(es, tgt)), `${es} ~ ${tgt}`);
  }
});

test("no marca palabras sin relación ni demasiado cortas", () => {
  for (const [es, tgt] of [["casa", "house"], ["perro", "dog"], ["agua", "water"], ["sí", "oui"], ["y", "and"], ["comer", "eat"]]) {
    assert.equal(detectSpanishCognate(card(es, tgt)), null, `${es} / ${tgt}`);
  }
});

test("niveles: igual, casi igual y parecida", () => {
  assert.equal(detectSpanishCognate(card("el hotel", "hotel"))!.tier, "same");
  assert.equal(detectSpanishCognate(card("el teléfono", "telephone"))!.tier, "close");
  assert.equal(detectSpanishCognate(card("el volcán", "vulkán"))!.tier, "related");
});

test("usa la mejor variante entre varias glosas y traducciones", () => {
  const r = detectSpanishCognate({ src: ["el brazo", "el planeta"], tgt: ["limb", "planet"] });
  assert.equal(r?.esWord, "planeta");
});

test("cirílico y griego se romanizan", () => {
  assert.equal(romanize("Университет"), "universitet");
  assert.equal(detectSpanishCognate(card("la historia", "история"))!.romanized, "istoriya");
  assert.equal(skeleton("история"), skeleton("historia"));
});

test("falsos amigos solo en su curso y con la palabra exacta", () => {
  assert.deepEqual(detectFalseFriend("en", card("avergonzado", "embarrassed")), { lookalike: "embarazada", identical: false });
  assert.equal(detectFalseFriend("pt", card("ancho", "largo"))?.identical, true);
  assert.equal(detectFalseFriend("fr", card("avergonzado", "embarrassed")), null);
  const info = analyzeCard(card("avergonzado", "embarrassed"), "en", new Map());
  assert.ok(info?.falseFriend && !info.es);
});

test("palabras ya aprendidas en otros cursos", () => {
  const peers = buildPeerIndex([
    { slug: "it", src: ["la dirección"], tgt: ["l'indirizzo"] },
    { slug: "fr", src: ["la dirección"], tgt: ["l'adresse"] },
    { slug: "ru", src: ["el centro"], tgt: ["центр"] },
  ]);
  assert.equal(findPeerMatch(card("la dirección", "o endereço"), "pt", peers)?.slug, undefined, "endereço no se parece");
  const m = findPeerMatch(card("la dirección", "address"), "en", peers);
  assert.equal(m?.slug, "fr");
  assert.equal(findPeerMatch(card("el centro", "centro"), "it", peers)?.kind, "script");
  assert.equal(findPeerMatch(card("el centro", "центр"), "ru", peers), null, "no se compara con el propio curso");
  assert.equal(findPeerMatch(card("la casa", "house"), "en", peers), null);
});

test("diff ortográfico marca solo las letras que cambian", () => {
  const txt = (p: { text: string; changed: boolean }[]) => p.map((x) => (x.changed ? `[${x.text}]` : x.text)).join("");
  assert.equal(txt(spellingDiff("aceptar", "accept")), "ac[c]ept");
  assert.equal(txt(spellingDiff("teléfono", "telephone")), "tele[ph]on[e]");
  assert.equal(txt(spellingDiff("música", "musique")), "musi[que]");
});

test("criollo haitiano: el determinante pospuesto no cuenta", () => {
  assert.equal(coreOf("konvansyon an", "ht"), "konvansyon");
  assert.equal(coreOf("liv la", "ht"), "liv");
  assert.equal(coreOf("san an", "ht"), "san");
  assert.equal(coreOf("an", "ht"), "an", "una sola palabra se conserva");
  assert.equal(coreOf("konvansyon an"), "konvansyon an", "solo se aplica al curso ht");
  assert.equal(detectSpanishCognate(card("la inflación", "enflasyon an"), "ht")?.tgtWord, "enflasyon");
  assert.equal(detectSpanishCognate(card("la convención", "konvansyon an"), "ht")?.tier, "close");
});

test("falsos amigos añadidos", () => {
  assert.ok(detectFalseFriend("en", card("la cuerda", "rope")));
  assert.ok(detectFalseFriend("en", card("el alcalde", "the mayor")));
  assert.ok(detectFalseFriend("pt", card("listo", "pronto")));
  assert.ok(detectFalseFriend("fr", card("la espalda", "le dos")));
  assert.equal(detectFalseFriend("es", card("a", "rope")), null);
});
