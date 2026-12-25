import { go, type View } from "./app";
import { chart, heatmap, shortDay, stacked } from "./charts";
import { courseName } from "./courses";
import { courseTabs, infoPane } from "./course";
import { decksOf, getActivity, getUnifiedCards, getDecks, getSrs, listCourses } from "./store";
import { completion, formatDuration, forecast, history, intervalDistribution, practice, skillsPerformance } from "./stats";
import { empty, h } from "./ui";
import type { Activity, Srs } from "./types";

let range: 30 | 90 = 30;

/** Estadísticas de completitud y de práctica a lo largo del tiempo. */
export async function statsView(slug?: string): Promise<View> {
  const { items } = await listCourses();
  const allMine = items.filter((c) => c.downloaded);
  const mine = allMine.filter((c) => !slug || c.slug === slug);
  if (!mine.length) return { title: "Estadísticas", back: slug ? `/c/${slug}` : "/", el: empty("Aún no hay estadísticas", "Descarga un curso y completa tu primer mazo.", h("a", { class: "btn btn-primary", href: "#/" }, "Ir al inicio")) };
  const now = Date.now();
  const per = await Promise.all(mine.map(async (c) => {
    const [cards, decks, srs] = [await getUnifiedCards(c.slug), await getDecks(c.slug), [...(await getSrs(c.slug)).values()]];
    const perDeck: Record<number, number> = {}; for (const [d, l] of decksOf(cards)) perDeck[d] = l.length;
    return { c, comp: completion(perDeck, [...decks.values()], srs), srs };
  }));
  const activity: Activity[] = slug ? await getActivity(slug) : await getActivity();
  const allSrs: Srs[] = per.flatMap((p) => p.srs);
  const pr = practice(activity, now);
  const totalCorrect = activity.reduce((a, x) => a + x.correct, 0);
  const sum = per.reduce((a, p) => ({ decks: a.decks + p.comp.decksTotal, done: a.done + p.comp.decksDone, cards: a.cards + p.comp.cardsTotal, learned: a.learned + p.comp.cardsLearned, mature: a.mature + p.comp.stages.mature, stages: { new: a.stages.new + p.comp.stages.new, learning: a.stages.learning + p.comp.stages.learning, young: a.stages.young + p.comp.stages.young, mature: a.stages.mature + p.comp.stages.mature, suspended: a.stages.suspended + p.comp.stages.suspended } }), { decks: 0, done: 0, cards: 0, learned: 0, mature: 0, stages: { new: 0, learning: 0, young: 0, mature: 0, suspended: 0 } });
  const stat = (v: string | number, l: string) => h("div", { class: "stat" }, h("b", null, String(v)), h("span", null, l));
  const bar = (label: string, ratio: number, text: string, color = "var(--c-success)") => h("div", { class: "stack", style: "gap:var(--sp-1)" }, h("div", { class: "row between" }, h("span", null, label), h("span", { class: "muted" }, text)), h("div", { class: "progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": ratio, "aria-label": label }, h("i", { style: `width:${ratio}%;background:${color}` })));

  const coursePicker = !slug && allMine.length > 1
    ? h("div", { class: "row between", style: "align-items:center" },
        h("span", { class: "muted", style: "font-size:var(--fs-sm)" }, "Filtrar por curso:"),
        h("select", { class: "input", "aria-label": "Seleccionar curso", style: "max-width:260px", onChange: (e: Event) => {
          const val = (e.target as HTMLSelectElement).value;
          go(val ? `/c/${val}/stats` : "/stats");
        } },
          h("option", { value: "", selected: !slug }, "Todos los cursos"),
          ...allMine.map((c) => h("option", { value: c.slug, selected: c.slug === slug }, courseName(c)))))
    : null;

  const completionCard = h("section", { class: "card stack", "aria-labelledby": "h-comp" }, h("h2", { class: "h2", id: "h-comp" }, "Completitud"),
    bar("Mazos completados", sum.decks ? Math.round((sum.done / sum.decks) * 100) : 0, `${sum.done} de ${sum.decks}`),
    bar("Tarjetas aprendidas", sum.cards ? Math.round((sum.learned / sum.cards) * 100) : 0, `${sum.learned} de ${sum.cards}`),
    bar("Tarjetas dominadas (intervalo de 21 días o más)", sum.cards ? Math.round((sum.mature / sum.cards) * 100) : 0, `${sum.mature} de ${sum.cards}`),
    stacked("Estado de las tarjetas", [{ label: "Nuevas", value: sum.stages.new, cls: "s-new" }, { label: "Aprendiendo", value: sum.stages.learning, cls: "s-learning" }, { label: "Recientes", value: sum.stages.young, cls: "s-young" }, { label: "Dominadas", value: sum.stages.mature, cls: "s-mature" }, { label: "Suspendidas", value: sum.stages.suspended, cls: "s-suspended" }]),
    !slug && per.length > 1 ? h("div", { class: "stack" }, h("strong", null, "Por curso"), ...per.map((p) => h("a", { href: `#/c/${p.c.slug}/stats`, style: "text-decoration:none;color:inherit" }, bar(courseName(p.c), p.comp.cardsTotal ? Math.round((p.comp.cardsLearned / p.comp.cardsTotal) * 100) : 0, `${p.comp.decksDone}/${p.comp.decksTotal} mazos · ${p.comp.cardsLearned}/${p.comp.cardsTotal} tarjetas`)))) : null);

  const skills = skillsPerformance(allSrs);
  const skillsHaveData = skills.some((s) => s.total > 0);
  const skillsCard = skillsHaveData
    ? h("section", { class: "card stack", "aria-labelledby": "h-skills" },
        h("h2", { class: "h2", id: "h-skills" }, "Rendimiento por habilidad"),
        h("p", { class: "muted", style: "margin:0;font-size:var(--fs-sm)" }, "Aciertos acumulados en el primer intento de cada tipo de prueba."),
        ...skills.map((s) => bar(s.label, s.pct, s.total ? `${s.correct}/${s.total} aciertos` : "Sin intentos aún", s.pct >= 80 ? "var(--c-success)" : s.pct >= 50 ? "var(--c-accent)" : "var(--c-warning)")))
    : null;

  const intervals = intervalDistribution(allSrs);
  const intervalsCard = allSrs.length > 0
    ? h("section", { class: "card stack", "aria-labelledby": "h-inter" },
        h("h2", { class: "h2", id: "h-inter" }, "Maduración de la memoria"),
        h("p", { class: "muted", style: "margin:0;font-size:var(--fs-sm)" }, "Distribución del tiempo entre repasos según el algoritmo de repetición espaciada."),
        h("div", { class: "stats" },
          ...intervals.map((g) => h("div", { class: "stat" }, h("b", null, String(g.count)), h("span", null, g.label), h("span", { class: "muted", style: "font-size:11px" }, g.hint)))))
    : null;

  const f = forecast(allSrs, now, 14);
  const heatEl = heatmap(activity.map((a) => ({ day: a.day, n: a.tests })));
  const practiceCard = h("section", { class: "card stack", "aria-labelledby": "h-prac" });
  const drawPracticeCard = () => {
    const hist = history(activity, now, range);
    const labels = hist.map((p) => shortDay(p.day));
    const rangeSeg = h("div", { class: "seg", role: "tablist", "aria-label": "Periodo", style: "max-width:260px" },
      ...([30, 90] as const).map((r) => h("button", { role: "tab", type: "button", "aria-selected": String(range === r), onClick: () => { if (range !== r) { range = r; drawPracticeCard(); } } }, `${r} días`)));
    practiceCard.replaceChildren(
      h("div", { class: "row between" }, h("h2", { class: "h2", id: "h-prac" }, "Práctica en el tiempo"), rangeSeg),
      h("div", { class: "stats" }, stat(pr.daysPracticed, "Días practicados"), stat(pr.currentStreak, "Días seguidos"), stat(pr.bestStreak, "Mejor racha de días"), stat(formatDuration(pr.seconds), "Tiempo total"), stat(pr.tests, "Pruebas realizadas"), stat(pr.retention === null ? "–" : `${totalCorrect}/${pr.reviews}`, "Aciertos en repasos")),
      h("div", { class: "grid2" },
        chart({ title: "Pruebas por día", labels, values: hist.map((p) => p.tests), summary: `${hist.reduce((a, p) => a + p.tests, 0)} pruebas en ${range} días.` }),
        chart({ title: "Minutos por día", labels, values: hist.map((p) => Math.round(p.seconds / 60)), format: (n) => `${n} min`, summary: `${Math.round(hist.reduce((a, p) => a + p.seconds, 0) / 60)} minutos en ${range} días.` }),
        chart({ title: "Tarjetas aprendidas (acumulado)", labels, values: hist.map((p) => p.cumulative), kind: "line", summary: `${hist[hist.length - 1].cumulative} tarjetas aprendidas en total.` }),
        chart({ title: "Repasos que vencen (próximos 14 días)", labels: f.map((_, i) => (i === 0 ? "hoy" : `+${i}`)), values: f, summary: `${f.reduce((a, b) => a + b, 0)} repasos en las próximas dos semanas.` })),
      h("figure", { class: "chart-wrap" }, h("figcaption", null, h("strong", null, "Constancia (12 semanas)")), heatEl)
    );
  };
  drawPracticeCard();

  const host = h("div", { class: "stack" }, ...(coursePicker ? [coursePicker] : []), completionCard, ...(skillsCard ? [skillsCard] : []), ...(intervalsCard ? [intervalsCard] : []), practiceCard);
  return { title: slug ? `${courseName(mine[0])} · estadísticas` : "Estadísticas", back: slug ? `/c/${slug}` : "/", info: slug ? await infoPane(slug) : null, el: host };
}
