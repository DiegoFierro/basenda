import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseSkill, introduce, isDue, qualityOf, review, stageOf } from "../assets/ts/srs";
import { editDistance, gradeWrite, hint, options, proximityCheck, shuffle } from "../assets/ts/grade";
import { buildLessonUnit, getLevelForDeck } from "../assets/ts/lessons";
import { generateCertId } from "../assets/ts/certificate";
import { advanceMatch, advancePresent, answer, buildReview, buildStudy, current, difficult, isDone, progress, type Session } from "../assets/ts/session";
import { completion, forecast, history, practice, dayKey, skillsPerformance, intervalDistribution } from "../assets/ts/stats";
import { DAY, type Activity, type Srs } from "../assets/ts/types";

const C = { id: "fr:1", slug: "fr", pos: 1, deck: 1 };
const T0 = Date.UTC(2026, 10, 6, 12, 0, 0);

/* ---------------- repetición espaciada ---------------- */
test("alta: sin errores vuelve mañana; con errores, antes", () => {
  assert.equal(introduce(C, 0, T0).due, T0 + DAY);
  assert.equal(introduce(C, 2, T0).due, T0 + DAY / 2);
  const hard = introduce(C, 4, T0); assert.equal(hard.interval, 0); assert.equal(hard.due, T0 + DAY / 6); assert.ok(hard.ease < 2.5 && hard.ease >= 2.1);
});
test("secuencia de aciertos: el intervalo crece en cada repaso", () => {
  let s = introduce(C, 0, T0); const seen: number[] = [s.interval]; let now = T0;
  for (let i = 0; i < 5; i++) { now = s.due; s = review(s, 4, "quiz", now); seen.push(s.interval); }
  assert.equal(seen[0], 1); assert.equal(seen[1], 3, "el 2.º acierto programa 3 días");
  for (let i = 2; i < seen.length; i++) assert.ok(seen[i] > seen[i - 1], seen.join(","));
});
test("el segundo repaso acertado programa 3 días y el primero 1", () => {
  const s0 = { ...introduce(C, 0, T0), reps: 0, interval: 0 };
  const a = review(s0, 4, "quiz", T0); assert.equal(a.interval, 1);
  const b = review(a, 4, "quiz", T0 + DAY); assert.equal(b.interval, 3);
});
test("un fallo reinicia: intervalo 0, una caída más y menos facilidad (mínimo 1,3)", () => {
  const ok = review(review(introduce(C, 0, T0), 4, "write", T0 + DAY), 4, "write", T0 + 2 * DAY);
  const bad = review(ok, 1, "write", T0 + 5 * DAY);
  assert.equal(bad.interval, 0); assert.equal(bad.reps, 0); assert.equal(bad.lapses, 1); assert.ok(bad.ease < ok.ease); assert.equal(bad.due, T0 + 5 * DAY + 600_000);
  let s = bad; for (let i = 0; i < 20; i++) s = review(s, 1, "quiz", T0); assert.equal(s.ease, 1.3);
});
test("la facilidad sube con aciertos rápidos y baja con ayuda", () => {
  const s = { ...introduce(C, 0, T0), reps: 3, interval: 10 };
  assert.ok(review(s, 5, "write", T0).ease > s.ease); assert.equal(review(s, 4, "write", T0).ease, s.ease); assert.ok(review(s, 3, "write", T0).ease < s.ease);
});
test("la facilidad no baja de 1,3 ni con muchos aciertos difíciles seguidos", () => {
  let s = { ...introduce(C, 0, T0), reps: 3, interval: 10 };
  for (let i = 0; i < 40; i++) s = review(s, 3, "write", T0 + i * DAY);
  assert.equal(s.ease, 1.3);
});
test("la facilidad no pasa de 3,5 aunque todos los repasos sean rápidos", () => {
  let s = { ...introduce(C, 0, T0), reps: 3, interval: 10 };
  for (let i = 0; i < 40; i++) s = review(s, 5, "write", T0 + i * DAY);
  assert.equal(s.ease, 3.5);
});
test("difícil crece menos que bien y bien menos que fácil", () => {
  const s = { ...introduce(C, 0, T0), reps: 3, interval: 10, last: T0 };
  const i3 = review(s, 3, "quiz", T0 + 10 * DAY).interval, i4 = review(s, 4, "quiz", T0 + 10 * DAY).interval, i5 = review(s, 5, "write", T0 + 10 * DAY).interval;
  assert.ok(i3 < i4 && i4 < i5, [i3, i4, i5].join(","));
});
test("el intervalo nunca pasa de un año y la dispersión es estable", () => {
  let s = { ...introduce(C, 0, T0), reps: 9, interval: 300, ease: 3 };
  s = review(s, 5, "write", T0 + 300 * DAY); assert.ok(s.interval <= 365);
  const a = review({ ...s, interval: 20, reps: 4 }, 4, "quiz", T0), b = review({ ...s, interval: 20, reps: 4 }, 4, "quiz", T0); assert.equal(a.interval, b.interval);
});
test("un repaso muy tardío cuenta algo más, con tope", () => {
  const s = { ...introduce(C, 0, T0), reps: 3, interval: 10, last: T0, ease: 2.5 };
  const onTime = review(s, 4, "quiz", T0 + 10 * DAY).interval, late = review(s, 4, "quiz", T0 + 40 * DAY).interval;
  assert.ok(late > onTime && late <= onTime * 2.05, `${onTime} ${late}`);
});
test("calidad: reconocer no pasa de 4; escribir rápido es 5; ayuda es 3; fallo es 1", () => {
  assert.equal(qualityOf(true, false, 500, "quiz"), 4); assert.equal(qualityOf(true, false, 500, "listen"), 4); assert.equal(qualityOf(true, false, 5000, "write"), 5);
  assert.equal(qualityOf(true, false, 20000, "write"), 4); assert.equal(qualityOf(true, true, 500, "write"), 3); assert.equal(qualityOf(false, false, 500, "write"), 1);
});
test("etapas: nueva, aprendiendo, joven, madura, suspendida", () => {
  const s = introduce(C, 0, T0);
  assert.equal(stageOf(undefined), "new"); assert.equal(stageOf({ ...s, interval: 0 }), "learning"); assert.equal(stageOf({ ...s, interval: 5 }), "young");
  assert.equal(stageOf({ ...s, interval: 21 }), "mature"); assert.equal(stageOf({ ...s, suspended: true }), "suspended");
});
test("vencimiento: una tarjeta suspendida no vence", () => {
  const s = introduce(C, 0, T0); assert.equal(isDue(s, T0 + DAY), true); assert.equal(isDue(s, T0 + DAY - 1), false); assert.equal(isDue({ ...s, suspended: true }, T0 + 9 * DAY), false);
});
test("elección de prueba: favorece la más débil y respeta las disponibles", () => {
  const s: Srs = { ...introduce(C, 0, T0), skills: { quiz: [20, 20], listen: [0, 10], write: [20, 20] } };
  let listen = 0; for (let i = 0; i < 200; i++) if (chooseSkill({ ...s, reps: i }, ["quiz", "listen", "write"], 1) === "listen") listen++;
  assert.ok(listen > 100, String(listen));
  for (let i = 0; i < 50; i++) assert.notEqual(chooseSkill({ ...s, reps: i }, ["quiz", "write"], 1), "listen");
});

/* ---------------- corrección ---------------- */
test("escritura: acepta cualquier variante, ignora mayúsculas y puntuación", () => {
  assert.equal(gradeWrite("Être capable!", ["pouvoir", "être capable"], true).verdict, "ok"); assert.equal(gradeWrite("  POUVOIR ", ["pouvoir"], true).verdict, "ok");
});
test("escritura: acentos mal puestos avisan en modo flexible y fallan en estricto", () => {
  assert.deepEqual(gradeWrite("deja", ["déjà"], true), { verdict: "accent", match: "déjà" }); assert.equal(gradeWrite("deja", ["déjà"], false).verdict, "bad");
});
test("escritura: vacío o distinto es fallo y no confunde letras parecidas", () => {
  assert.equal(gradeWrite("", ["a"], true).verdict, "bad"); assert.equal(gradeWrite("chat", ["chien"], true).verdict, "bad"); assert.equal(gradeWrite("ñu", ["nu"], true).verdict, "accent");
});
test("escritura: apóstrofos tipográficos y alfabetos no latinos", () => {
  assert.equal(gradeWrite("l’eau", ["l'eau"], false).verdict, "ok"); assert.equal(gradeWrite("事故", ["事故", "jiko"], false).verdict, "ok"); assert.equal(gradeWrite("jiko", ["事故", "jiko"], false).verdict, "ok");
});
test("pista: revela solo las primeras letras y conserva los espacios", () => { assert.equal(hint("chien"), "c _ _ _ _"); assert.equal(hint("être capable", 2), "ê t _ _   _ _ _ _ _ _ _"); });
test("opciones del quiz: 4 distintas, la correcta incluida, del mismo mazo primero", () => {
  const pool = Array.from({ length: 25 }, (_, i) => ({ id: "x:" + i, deck: i < 20 ? 1 : 2, t: "w" + i }));
  const o = options(pool[3], pool, (c) => c.t, 5);
  assert.equal(o.items.length, 4); assert.equal(new Set(o.items.map((c) => c.t)).size, 4); assert.equal(o.items[o.answer].id, "x:3"); assert.ok(o.items.every((c) => c.deck === 1));
});
test("opciones: sin repetidos aunque dos tarjetas tengan el mismo texto, y con mazos pequeños completa con otros", () => {
  const pool = [{ id: "a", deck: 1, t: "casa" }, { id: "b", deck: 1, t: "Casa" }, { id: "c", deck: 1, t: "perro" }, { id: "d", deck: 2, t: "gato" }, { id: "e", deck: 2, t: "sol" }];
  const o = options(pool[0], pool, (c) => c.t, 9); assert.equal(o.items.length, 4); assert.equal(new Set(o.items.map((c) => c.t.toLowerCase())).size, 4);
  assert.equal(options(pool[0], pool.slice(0, 2), (c) => c.t, 1).items.length, 1);
});
test("mezcla determinista", () => { assert.deepEqual(shuffle([1, 2, 3, 4, 5], 3), shuffle([1, 2, 3, 4, 5], 3)); assert.deepEqual([...shuffle([1, 2, 3, 4, 5], 3)].sort(), [1, 2, 3, 4, 5]); });

/* ---------------- sesiones ---------------- */
const ids20 = Array.from({ length: 20 }, (_, i) => "fr:" + (i + 1));
function play(s: Session, wrongFirst: (id: string, skill: string) => boolean = () => false, limit = 2000) {
  const asked: { id: string; skill: string }[] = []; const failed = new Set<string>(); let n = 0;
  while (!isDone(s) && n++ < limit) {
    const st = current(s);
    if (st.type === "present") { s = advancePresent(s); continue; }
    if (st.type === "match") { s = advanceMatch(s, { matched: st.ids.length, errors: {}, ms: 1000 }); continue; }
    if (st.type === "ask") { const k = st.item.id + st.item.skill; const bad = wrongFirst(st.item.id, st.item.skill) && !failed.has(k); if (bad) failed.add(k); asked.push(st.item); s = answer(s, !bad); }
  }
  return { s, asked };
}
test("estudio de un mazo: por cada lote de 5, presentación, pruebas y unir parejas; al final repaso del mazo", () => {
  const s = buildStudy("fr", 1, ids20, ["quiz", "listen", "write"], T0);
  assert.equal(s.rounds.filter((r) => r.kind === "present").length, 4);
  assert.equal(s.rounds.filter((r) => r.kind === "match").length, 4);
  assert.equal(s.rounds.filter((r) => r.kind === "test" && r.skill === "quiz").length, 4); assert.equal(s.rounds.filter((r) => r.kind === "test" && r.skill === "listen").length, 4);
  assert.equal(s.rounds.filter((r) => r.kind === "test" && r.skill === "write").length, 4); assert.equal(s.total, 20 * 3 + 20 + 20);
  const { s: end, asked } = play(s); assert.equal(asked.length, 80);
  for (const skill of ["quiz", "listen", "write"]) assert.ok(ids20.every((id) => asked.some((a) => a.id === id && a.skill === skill)), skill);
  assert.equal(progress(end), 1);
});
test("el orden respeta: presentar lote → quiz → audición → unir parejas → escritura → siguiente lote", () => {
  const s = buildStudy("fr", 1, ids20, ["quiz", "listen", "write"], T0); const kinds = s.rounds.slice(0, 6).map((r) => (r.kind === "present" ? "P" : r.kind === "match" ? "M" : r.skill[0]));
  assert.deepEqual(kinds, ["P", "q", "l", "M", "w", "P"]);
});
test("sin voz no hay audición: el estudio sigue siendo completable", () => {
  const s = buildStudy("fr", 1, ids20, ["quiz", "write"], T0); assert.ok(!s.rounds.some((r) => r.kind === "test" && (r.skill === "listen" || r.items.some((i) => i.skill === "listen"))));
  assert.equal(play(s).asked.length, 60);
});
test("una respuesta fallida vuelve al final de su ronda hasta acertar, y no se repite seguida", () => {
  const s0 = buildStudy("fr", 1, ids20, ["quiz", "write"], T0);
  const { s, asked } = play(s0, (id, skill) => id === "fr:2" && skill === "quiz");
  assert.ok(asked.filter((a) => a.id === "fr:2" && a.skill === "quiz").length >= 2); assert.deepEqual(difficult(s), ["fr:2"]); assert.equal(s.errors["fr:2"], 1);
  for (let i = 1; i < asked.length; i++) if (asked[i].id === asked[i - 1].id && asked[i].skill === asked[i - 1].skill) assert.fail("misma pregunta seguida");
});
test("la barra de progreso no retrocede aunque haya fallos", () => {
  let s = buildStudy("fr", 1, ids20, ["quiz", "write"], T0), last = 0, n = 0;
  while (!isDone(s) && n++ < 500) {
    const st = current(s);
    if (st.type === "present") { s = advancePresent(s); continue; }
    if (st.type === "match") { s = advanceMatch(s, { matched: st.ids.length, errors: {}, ms: 500 }); assert.ok(progress(s) >= last); last = progress(s); continue; }
    if (st.type !== "ask") break;
    const bad = n % 7 === 0 && s.errors[st.item.id] === undefined;
    s = answer(s, !bad); assert.ok(progress(s) >= last); last = progress(s);
  }
  assert.ok(isDone(s));
});
test("la sesión se puede guardar y restaurar a mitad", () => {
  let s = buildStudy("fr", 1, ids20, ["quiz", "listen", "write"], T0); s = advancePresent(s); s = answer(s, true); s = answer(s, false);
  const r: Session = JSON.parse(JSON.stringify(s)); assert.deepEqual(current(r), current(s)); assert.equal(play(r).asked.length, play(s).asked.length);
});
test("primer intento: solo cuenta la primera respuesta de cada pregunta", () => {
  let s = buildStudy("fr", 1, ids20, ["quiz"], T0); s = advancePresent(s); const it = (current(s) as any).item;
  s = answer(s, false); const again = (current(s) as any).item; assert.notEqual(again.id, it.id);
  assert.equal(s.firstTry[it.id + "|quiz"], false);
});
test("mazos pequeños: un último mazo de 3 tarjetas también se estudia", () => {
  const s = buildStudy("fr", 3, ["fr:41", "fr:42", "fr:43"], ["quiz", "write"], T0); assert.equal(s.rounds.filter((r) => r.kind === "present").length, 1); assert.equal(play(s).asked.length, 3 * 2 + 3);
});
test("repaso: una sola ronda y las falladas vuelven", () => {
  const s0 = buildReview("review", "fr", [{ id: "fr:1", skill: "write" }, { id: "fr:2", skill: "quiz" }], T0);
  const { asked } = play(s0, (id) => id === "fr:1"); assert.equal(asked.length, 3);
});
test("repaso vacío termina enseguida", () => { assert.ok(isDone(buildReview("review", "fr", [], T0))); });

/* ---------------- estadísticas ---------------- */
test("completitud por mazo, tarjetas aprendidas y etapas", () => {
  const per = { 1: 20, 2: 20, 3: 10 }; const mk = (pos: number, interval: number): Srs => ({ ...introduce({ ...C, id: "fr:" + pos, pos }, 0, T0), interval });
  const srs = [mk(1, 30), mk(2, 5), mk(3, 0.5), ...Array.from({ length: 17 }, (_, i) => mk(4 + i, 2))];
  const c = completion(per, [{ id: "fr:1", slug: "fr", deck: 1, completed: T0, updated: T0 }, { id: "fr:2", slug: "fr", deck: 2, updated: T0 }], srs);
  assert.deepEqual([c.decksTotal, c.decksDone, c.cardsTotal, c.cardsLearned, c.pctLearned], [3, 1, 50, 20, 40]); assert.deepEqual(c.stages, { new: 30, learning: 1, young: 18, mature: 1, suspended: 0 });
});
test("completitud: ignora mazos que ya no existen y no pasa de 100 %", () => {
  const c = completion({ 1: 5 }, [{ id: "x", slug: "fr", deck: 9, completed: 1, updated: 1 }], []); assert.equal(c.decksDone, 0); assert.equal(c.pctLearned, 0);
});
test("previsión: las vencidas cuentan hoy y lo lejano queda fuera", () => {
  const mk = (pos: number, due: number): Srs => ({ ...introduce({ ...C, id: "fr:" + pos, pos }, 0, T0), due });
  const f = forecast([mk(1, T0 - 3 * DAY), mk(2, T0), mk(3, T0 + 2 * DAY), mk(4, T0 + 40 * DAY), { ...mk(5, T0), suspended: true }], T0, 14);
  assert.equal(f[0], 2); assert.equal(f[2], 1); assert.equal(f.reduce((a, b) => a + b, 0), 3); assert.equal(f.length, 14);
});
const act = (day: string, reviews: number, correct: number, learned = 0, seconds = 60): Activity => ({ id: "fr:" + day, slug: "fr", day, reviews, correct, tests: reviews, seconds, learned, updated: 0 });
test("historia: rellena con ceros y acumula lo aprendido", () => {
  const now = new Date(2026, 10, 6, 12).getTime();
  const h = history([act("2026-11-04", 10, 8, 5), act("2026-11-06", 20, 15, 5), act("2026-10-01", 1, 1, 10)], now, 5);
  assert.equal(h.length, 5); assert.deepEqual(h.map((p) => p.reviews), [0, 0, 10, 0, 20]); assert.deepEqual(h.map((p) => p.cumulative), [10, 10, 15, 15, 20]); assert.equal(h[4].day, "2026-11-06");
});
test("historia: varias cursos el mismo día se suman", () => {
  const now = new Date(2026, 10, 6, 12).getTime(); const h = history([act("2026-11-06", 10, 8), { ...act("2026-11-06", 5, 5), slug: "de", id: "de:x" }], now, 2);
  assert.equal(h[1].reviews, 15);
});
test("práctica: días practicados, racha actual y mejor, y retención", () => {
  const now = new Date(2026, 10, 6, 12).getTime();
  const p = practice([act("2026-11-06", 10, 9), act("2026-11-05", 10, 8), act("2026-11-04", 10, 7), act("2026-11-01", 5, 5), act("2026-10-31", 5, 5)], now);
  assert.equal(p.daysPracticed, 5); assert.equal(p.currentStreak, 3); assert.equal(p.bestStreak, 3); assert.equal(p.retention, Math.round((34 / 40) * 100));
});
test("práctica: la racha sobrevive si hoy aún no se ha estudiado, pero no si faltó ayer", () => {
  const now = new Date(2026, 10, 6, 12).getTime();
  assert.equal(practice([act("2026-11-05", 3, 3), act("2026-11-04", 3, 3)], now).currentStreak, 2); assert.equal(practice([act("2026-11-04", 3, 3)], now).currentStreak, 0);
  assert.equal(practice([], now).retention, null);
});
test("clave de día en hora local", () => { assert.equal(dayKey(new Date(2026, 0, 5, 23, 59).getTime()), "2026-01-05"); });
test("habilidades: acumula aciertos e intentos y calcula porcentaje", () => {
  const srs1: Srs = { ...introduce(C, 0, T0), skills: { quiz: [8, 10], listen: [5, 5], write: [3, 6] } };
  const srs2: Srs = { ...introduce({ ...C, id: "fr:2", pos: 2 }, 0, T0), skills: { quiz: [2, 2], listen: [1, 5], write: [0, 0] } };
  const res = skillsPerformance([srs1, srs2]);
  assert.equal(res[0].pct, 83); // 10/12
  assert.equal(res[1].pct, 60); // 6/10
  assert.equal(res[2].pct, 50); // 3/6
});
test("distribución de intervalos: agrupa tarjetas activas", () => {
  const mk = (pos: number, interval: number, suspended = false): Srs => ({ ...introduce({ ...C, id: "fr:" + pos, pos }, 0, T0), interval, suspended });
  const list = [mk(1, 0), mk(2, 2), mk(3, 10), mk(4, 25), mk(5, 50), mk(6, 1, true)];
  const dist = intervalDistribution(list);
  assert.equal(dist[0].count, 1); // 0 días
  assert.equal(dist[1].count, 1); // 1-3 días
  assert.equal(dist[2].count, 1); // 4-20 días
  assert.equal(dist[3].count, 2); // 21+ días
});

/* ---------------- alertas de proximidad y distancia ---------------- */
test("distancia de edición y proximidad para autoverificación", () => {
  assert.equal(editDistance("bonjour", "bonjour"), 0);
  assert.equal(editDistance("bonjou", "bonjour"), 1);
  assert.equal(editDistance("bonjpour", "bonjour"), 1);
  assert.equal(editDistance("bonjor", "bonjour"), 1);

  // Proximity alerts
  assert.equal(proximityCheck("bonjour", ["bonjour"]).close, false); // Coincidencia exacta
  assert.equal(proximityCheck("b", ["bonjour"]).close, false); // Muy corto
  assert.equal(proximityCheck("bonjou", ["bonjour"]).close, true); // Falta 1 letra
  assert.equal(proximityCheck("bonjpour", ["bonjour"]).close, true); // Sobra 1 letra
  assert.equal(proximityCheck("creme", ["crème"]).close, true); // Falta acento
});

/* ---------------- progresión estricta de niveles A1-B2 ---------------- */
test("clasificación de mazos en los 4 niveles CEFR canónicos", () => {
  assert.equal(getLevelForDeck(1, 20), "A1");
  assert.equal(getLevelForDeck(5, 20), "A1");
  assert.equal(getLevelForDeck(6, 20), "A2");
  assert.equal(getLevelForDeck(10, 20), "A2");
  assert.equal(getLevelForDeck(11, 20), "B1");
  assert.equal(getLevelForDeck(15, 20), "B1");
  assert.equal(getLevelForDeck(16, 20), "B2");
  assert.equal(getLevelForDeck(20, 20), "B2");
});

/* ---------------- unidad de lección y banco cloze ---------------- */
test("generación de unidad de lección y frases de práctica cloze", () => {
  const dummyCards = [
    { id: "fr:1", slug: "fr", pos: 1, deck: 1, src: ["hola"], tgt: ["bonjour"], en: "hello" },
    { id: "fr:2", slug: "fr", pos: 2, deck: 1, src: ["gracias"], tgt: ["merci"], en: "thank you" },
    { id: "fr:3", slug: "fr", pos: 3, deck: 1, src: ["por favor"], tgt: ["s'il vous plaît"], en: "please" },
  ];
  const unit = buildLessonUnit("fr", 1, dummyCards, 10, {
    title: "Saludos",
    level: "A1",
    paragraphs: ["En París se dice [[bonjour|hola]].", "También [[merci|gracias]]."],
    cloze: [{ sentence: "___, Pierre!", answer: "bonjour", translation: "¡Hola, Pierre!" }],
  });
  assert.ok(unit);
  assert.equal(unit.level, "A1");
  assert.equal(unit.paragraphs.length, 2);
  assert.equal(unit.cloze.length, 1);
  assert.equal(unit.cloze[0].blank, "bonjour");
  assert.equal(unit.cloze[0].card?.id, "fr:1");
});

/* ---------------- certificados y credenciales ---------------- */
test("emisión de credenciales con hash verificable", () => {
  const id1 = generateCertId("fr", "Juan Pérez");
  const id2 = generateCertId("fr", "Juan Pérez");
  const id3 = generateCertId("en", "Juan Pérez");
  assert.ok(id1.startsWith("FR-"));
  assert.equal(id1, id2); // Determinista
  assert.notEqual(id1, id3); // Depende del curso
});
