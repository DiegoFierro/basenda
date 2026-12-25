/* Gráficos SVG sencillos y accesibles (sin librerías). Los colores salen de los tokens por CSS. */
import { h } from "./ui";

const NS = "http://www.w3.org/2000/svg";
const el = (tag: string, attrs: Record<string, string | number> = {}, ...kids: (Node | string)[]) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  for (const c of kids) e.append(c instanceof Node ? c : document.createTextNode(c));
  return e;
};
export const shortDay = (d: string) => { const [, m, day] = String(d ?? "").split("-"); return `${+day}/${+m}`; };

export interface ChartOpts { title: string; summary: string; labels: string[]; values: number[]; format?: (n: number) => string; height?: number; kind?: "bar" | "line" }

/** Barras o línea sobre un eje común. `summary` es el texto que leen los lectores de pantalla. */
export function chart(o: ChartOpts): HTMLElement {
  const W = 380, H = o.height ?? 170, padL = 4, padB = 22, padT = 8, n = o.values.length;
  const max = Math.max(1, ...o.values), fmt = o.format ?? ((v: number) => String(v));
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": `${o.title}. ${o.summary}` }) as SVGSVGElement;
  const plotH = H - padB - padT, bw = (W - padL) / n;
  svg.append(el("line", { x1: padL, x2: W, y1: H - padB, y2: H - padB, class: "axis" }));
  if (o.kind === "line") {
    const pts = o.values.map((v, i) => [padL + bw * (i + 0.5), padT + plotH * (1 - v / max)]);
    svg.append(el("path", { d: `M${padL + bw / 2},${H - padB} ` + pts.map((p) => `L${p[0]},${p[1]}`).join(" ") + ` L${pts[n - 1][0]},${H - padB} Z`, class: "area" }));
    svg.append(el("path", { d: pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" "), class: "line" }));
    pts.forEach((p, i) => svg.append(el("circle", { cx: p[0], cy: p[1], r: 3.5, class: "dot" }, el("title", {}, `${o.labels[i]}: ${fmt(o.values[i])}`))));
  } else {
    o.values.forEach((v, i) => {
      const bh = v === 0 ? 0 : Math.max(2, plotH * (v / max));
      svg.append(el("rect", { x: padL + bw * i + bw * 0.12, y: H - padB - bh, width: bw * 0.76, height: bh, rx: 2, class: "bar" }, el("title", {}, `${o.labels[i]}: ${fmt(v)}`)));
    });
  }
  const step = Math.max(1, Math.ceil(n / 6));
  o.labels.forEach((l, i) => { if (i % step === 0 || i === n - 1) svg.append(el("text", { x: padL + bw * (i + 0.5), y: H - 6, class: "tick", "text-anchor": i === 0 ? "start" : i === n - 1 ? "end" : "middle" }, l)); });
  return h("figure", { class: "chart-wrap" }, h("figcaption", null, h("strong", null, o.title), h("span", { class: "muted" }, ` máx. ${fmt(max)}`)), svg as unknown as Node);
}

export interface Seg { label: string; value: number; cls: string }
/** Barra apilada con leyenda y valores (sin depender solo del color). */
export function stacked(title: string, parts: Seg[]): HTMLElement {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return h("figure", { class: "chart-wrap" },
    h("figcaption", null, h("strong", null, title)),
    h("div", { class: "stack-bar", role: "img", "aria-label": `${title}: ` + parts.map((p) => `${p.label} ${p.value}`).join(", ") }, ...parts.filter((p) => p.value > 0).map((p) => h("i", { class: p.cls, style: `width:${(p.value / total) * 100}%`, title: `${p.label}: ${p.value}` }))),
    h("ul", { class: "legend" }, ...parts.map((p) => h("li", null, h("i", { class: p.cls }), `${p.label} `, h("b", null, String(p.value))))));
}

export function heatmap(days: { day: string; n: number }[]): HTMLElement {
  const by = new Map(days.map((d) => [d.day, d.n]));
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const start = new Date(today); start.setDate(start.getDate() - (11 * 7 + today.getDay()));
  const g = h("div", { class: "heat", role: "img", "aria-label": "Práctica de las últimas 12 semanas" });
  for (let i = 0; i < 84; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const n = d > today ? 0 : by.get(key) ?? 0;
    g.append(h("i", { class: n >= 40 ? "l3" : n >= 15 ? "l2" : n >= 1 ? "l1" : "", title: `${d.toLocaleDateString("es")}: ${n} pruebas` }));
  }
  return h("div", { class: "heat-wrap" }, g);
}
