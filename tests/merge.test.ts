import { test } from "node:test";
import assert from "node:assert/strict";
import { activityToRow, chunk, deckToRow, mergeActivity, noteToRow, remoteWins, rowToActivity, rowToDeck, rowToNote, rowToSrs, sameActivity, srsToRow, wipedByReset } from "../assets/ts/merge";
import { introduce } from "../assets/ts/srs";
import type { Activity, DeckState, Note, Srs } from "../assets/ts/types";

const S: Srs = { ...introduce({ id: "fr:7", slug: "fr", pos: 7, deck: 1 }, 1, 1_700_000_000_000), interval: 3.5, reps: 2, lapses: 1, suspended: true, skills: { quiz: [3, 4], listen: [0, 0], match: [0, 0], write: [2, 5] }, updated: 1_700_000_200_000 };

test("tarjeta: ida y vuelta sin pérdida", () => {
  const row = srsToRow(S, "u1");
  assert.equal(row.pos, 7); assert.equal(row.interval_days, 3.5); assert.equal(row.user_id, "u1"); assert.equal(typeof row.skills, "object");
  assert.deepEqual(rowToSrs(row), S);
});
test("tarjeta: la identidad es curso:posición aunque el curso lleve guion", () => {
  assert.equal(rowToSrs({ ...srsToRow({ ...S, slug: "hns-sr", id: "hns-sr:7" }, "u"), }).id, "hns-sr:7");
});
test("tarjeta: tolera habilidades ausentes en filas antiguas", () => {
  const r = rowToSrs({ ...srsToRow(S, "u"), skills: {} }); assert.deepEqual(r.skills, { quiz: [0, 0], listen: [0, 0], match: [0, 0], write: [0, 0] });
});
test("última escritura gana", () => {
  assert.equal(remoteWins(undefined, 5), true); assert.equal(remoteWins(10, 5), false); assert.equal(remoteWins(10, 10), false, "un empate conserva lo local"); assert.equal(remoteWins(10, 11), true);
});
test("reinicio: descarta filas anteriores o iguales, conserva las posteriores", () => {
  assert.equal(wipedByReset(100, 100), true); assert.equal(wipedByReset(99, 100), true); assert.equal(wipedByReset(101, 100), false); assert.equal(wipedByReset(1, undefined), false);
});
test("mazos: ida y vuelta con y sin completar", () => {
  const d: DeckState = { id: "fr:1", slug: "fr", deck: 1, started: 1000, completed: 2000, updated: 3000 };
  assert.deepEqual(rowToDeck(deckToRow(d, "u")), d);
  const open: DeckState = { id: "fr:2", slug: "fr", deck: 2, started: 5000, updated: 6000 }; const r = deckToRow(open, "u"); assert.equal(r.completed_at, null); assert.deepEqual(rowToDeck(r), open);
});
test("notas: ida y vuelta, borrado lógico y recorte de tamaño", () => {
  const n: Note = { id: "fr:3", slug: "fr", pos: 3, text: "x".repeat(600), deleted: true, updated: 1000 };
  const row = noteToRow(n, "u"); assert.equal(row.text.length, 500); assert.equal(rowToNote(row).deleted, true);
});
const A: Activity = { id: "fr:2026-11-06", slug: "fr", day: "2026-11-06", reviews: 5, correct: 4, tests: 20, seconds: 120.4, learned: 5, updated: 1000 };
test("actividad: ida y vuelta; los aciertos nunca superan los repasos; los segundos son enteros y acotados", () => {
  const row = activityToRow({ ...A, correct: 9, seconds: 99999.6 }, "u"); assert.equal(row.correct, 5); assert.equal(row.seconds, 86400);
  assert.equal(activityToRow(A, "u").seconds, 120); assert.equal(rowToActivity(activityToRow(A, "u")).id, "fr:2026-11-06");
});
test("actividad: dos dispositivos el mismo día se fusionan con el máximo", () => {
  const m = mergeActivity(A, { ...A, reviews: 9, correct: 3, tests: 10, seconds: 500, learned: 0, updated: 2000 });
  assert.deepEqual([m.reviews, m.correct, m.tests, m.seconds, m.learned, m.updated], [9, 4, 20, 500, 5, 2000]);
  assert.equal(mergeActivity(undefined, A), A);
});
test("actividad: detecta si hubo cambios", () => { assert.equal(sameActivity(A, { ...A, updated: 5 }), true); assert.equal(sameActivity(A, { ...A, tests: 21 }), false); });
test("lotes", () => { assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]); assert.deepEqual(chunk([], 3), []); });
