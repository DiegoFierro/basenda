/* Sistema de Podcast independiente de los cursos (reproductor por serie y reproductor en curso con paneles laterales). */
import { go, type View } from "./app";
import { db } from "./db";
import { getSignedInProfileId, isUserSignedIn } from "./gdrive";
import { empty, h, icon, toast } from "./ui";

export interface PodcastChapter {
  timeSec: number;
  title: string;
}

export interface PodcastEpisode {
  slug: string;
  title: string;
  subtitle?: string;
  series: string;
  seriesDescription?: string;
  episodeNumber?: number;
  language?: string;
  durationSec?: number;
  publishedAt?: string;
  summary: string;
  notes?: string;
  transcript?: string;
  chapters?: PodcastChapter[];
  audioUrl: string;
}

interface PlayerState {
  episode: PodcastEpisode | null;
  queue: PodcastEpisode[];
  playing: boolean;
  paused: boolean;
  stageOpen: boolean;
  currentTime: number;
  duration: number;
  rate: number;
  volume: number;
  muted: boolean;
}

function loadSavedVolume(): number {
  try {
    const v = Number(localStorage.getItem("basenda:podcast:vol"));
    if (Number.isFinite(v) && v >= 0 && v <= 1) return v;
  } catch {}
  return 0.9;
}

const state: PlayerState = {
  episode: null,
  queue: [],
  playing: false,
  paused: false,
  stageOpen: false,
  currentTime: 0,
  duration: 0,
  rate: 1,
  volume: loadSavedVolume(),
  muted: false,
};

let audioEl: HTMLAudioElement | null = null;
const listeners = new Set<() => void>();
const timeListeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
const notifyTime = () => timeListeners.forEach((fn) => fn());

function syncBodyStageClass() {
  const active = Boolean(
    state.episode &&
      (state.playing || state.paused) &&
      state.stageOpen &&
      document.body.classList.contains("is-podcast-view")
  );
  document.body.classList.toggle("is-podcast-stage-open", active);
}

export function subscribePodcast(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const hPart = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (hPart > 0) return `${hPart}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export async function loadPodcastCatalog(): Promise<PodcastEpisode[]> {
  try {
    const res = await fetch("podcast/index.json", { cache: "no-store" });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export interface EpisodeUserState {
  timeSec: number;
  done: boolean;
}

function userKvKey(slug: string): string | null {
  const uid = getSignedInProfileId();
  if (!uid) return null;
  return `podcast:u:${uid}:${slug}`;
}

export async function getEpisodeState(slug: string): Promise<EpisodeUserState> {
  const key = userKvKey(slug);
  if (!key) return { timeSec: 0, done: false };
  const row = await (await db()).get<{ value: EpisodeUserState }>("kv", key);
  return row?.value ?? { timeSec: 0, done: false };
}

async function saveEpisodeState(slug: string, patch: Partial<EpisodeUserState>) {
  const key = userKvKey(slug);
  if (!key) return;
  const prev = await getEpisodeState(slug);
  await (await db()).put("kv", {
    key,
    value: { ...prev, ...patch, updated: Date.now() },
  });
}

export function playPrevInQueue() {
  if (!state.episode) return;
  if (audioEl && audioEl.currentTime > 4) {
    seekPodcast(0);
    return;
  }
  const idx = state.queue.findIndex((x) => x.slug === state.episode?.slug);
  if (idx > 0) {
    const prev = state.queue[idx - 1];
    toast(`Episodio anterior: ${prev.title}`);
    void startPodcastEpisode(prev, state.queue);
  } else {
    seekPodcast(0);
  }
}

export function playNextInQueue() {
  if (!state.episode) return;
  const playableQueue = state.queue.filter((x) => Boolean(x.audioUrl));
  if (!playableQueue.length) {
    stopPodcast();
    return;
  }
  const idx = playableQueue.findIndex((x) => x.slug === state.episode?.slug);
  if (idx >= 0 && idx + 1 < playableQueue.length) {
    const next = playableQueue[idx + 1];
    toast(`Siguiente episodio: ${next.title}`);
    void startPodcastEpisode(next, state.queue);
  } else {
    stopPodcast();
    toast("Reproducción finalizada");
  }
}

export function leaveStageKeepPlaying() {
  state.stageOpen = false;
  syncBodyStageClass();
  notify();
}

export function openPodcastStage() {
  if (state.episode && (state.playing || state.paused)) {
    state.stageOpen = true;
    syncBodyStageClass();
    notify();
  }
}

export async function startPodcastEpisode(ep: PodcastEpisode, queue: PodcastEpisode[] = [ep]) {
  if (!ep.audioUrl) {
    toast("Este episodio aún no tiene archivo de audio asignado en podcast/index.json");
    return;
  }

  if (audioEl) {
    audioEl.pause();
    audioEl = null;
  }

  const saved = isUserSignedIn() ? await getEpisodeState(ep.slug) : { timeSec: 0, done: false };
  const a = new Audio(ep.audioUrl);
  a.preload = "metadata";
  a.playbackRate = state.rate;
  a.volume = state.muted ? 0 : state.volume;

  const normalizedQueue = queue.some((x) => x.slug === ep.slug) ? queue : [ep, ...queue];

  state.episode = ep;
  state.queue = normalizedQueue;
  state.playing = true;
  state.paused = false;
  state.stageOpen = true;
  state.currentTime = saved.done ? 0 : saved.timeSec;
  state.duration = ep.durationSec ?? 0;
  syncBodyStageClass();

  let lastSavedSec = -1;
  a.onloadedmetadata = () => {
    if (Number.isFinite(a.duration) && a.duration > 0) state.duration = a.duration;
    if (isUserSignedIn() && !saved.done && saved.timeSec > 0 && saved.timeSec < a.duration) {
      a.currentTime = saved.timeSec;
    }
    notifyTime();
  };

  a.ontimeupdate = () => {
    state.currentTime = a.currentTime;
    if (Number.isFinite(a.duration) && a.duration > 0) state.duration = a.duration;
    const sec = Math.floor(a.currentTime);
    if (isUserSignedIn() && sec !== lastSavedSec && sec % 5 === 0) {
      lastSavedSec = sec;
      void saveEpisodeState(ep.slug, { timeSec: a.currentTime, done: false });
    }
    notifyTime();
  };

  a.onended = () => {
    if (isUserSignedIn()) {
      void saveEpisodeState(ep.slug, { timeSec: 0, done: true });
    }
    playNextInQueue();
  };

  audioEl = a;
  notify();
  await a.play().catch(() => {
    state.playing = false;
    notify();
    toast("No se pudo iniciar la reproducción del audio");
  });
}

export function togglePausePodcast() {
  if (!state.episode || !audioEl) return;
  if (audioEl.paused) {
    state.paused = false;
    state.playing = true;
    void audioEl.play();
  } else {
    state.paused = true;
    audioEl.pause();
  }
  notify();
}

export function seekPodcast(seconds: number) {
  if (!audioEl || !state.episode) return;
  const max = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : state.duration;
  const next = Math.max(0, Math.min(seconds, max || seconds));
  audioEl.currentTime = next;
  state.currentTime = next;
  if (isUserSignedIn()) {
    void saveEpisodeState(state.episode.slug, { timeSec: next, done: false });
  }
  notifyTime();
}

export function skipPodcast(deltaSec: number) {
  if (!audioEl) return;
  seekPodcast(audioEl.currentTime + deltaSec);
}

export function stopPodcast() {
  if (audioEl) {
    audioEl.pause();
    audioEl = null;
  }
  state.episode = null;
  state.playing = false;
  state.paused = false;
  state.stageOpen = false;
  state.currentTime = 0;
  state.duration = 0;
  syncBodyStageClass();
  notify();
}

export function interruptPodcastForStudy() {
  if (state.episode || state.playing || state.paused || audioEl) {
    stopPodcast();
  }
}

export function setPodcastRate(rate: number) {
  state.rate = rate;
  if (audioEl) audioEl.playbackRate = rate;
  notify();
}

export function setPodcastVolume(vol: number) {
  const clamped = Math.max(0, Math.min(1, vol));
  state.volume = clamped;
  state.muted = clamped === 0;
  if (audioEl) audioEl.volume = clamped;
  try { localStorage.setItem("basenda:podcast:vol", String(clamped)); } catch {}
  notify();
}

export function togglePodcastMute() {
  state.muted = !state.muted;
  if (audioEl) audioEl.volume = state.muted ? 0 : state.volume;
  notify();
}

function renderVolumeControl(): HTMLElement {
  const pct = state.muted ? 0 : Math.round(state.volume * 100);
  return h("div", { class: "row podcast-volume-wrap", style: "gap:var(--sp-2);align-items:center" },
    h("button", {
      type: "button",
      class: "iconbtn",
      title: state.muted ? "Activar volumen" : "Silenciar",
      "aria-label": state.muted ? "Activar volumen" : "Silenciar",
      onClick: () => togglePodcastMute(),
    }, icon(state.muted ? "mute" : "volume", 17)),
    h("input", {
      type: "range",
      min: 0,
      max: 100,
      value: pct,
      "aria-label": "Volumen general",
      style: "width:92px",
      onInput: (e: Event) => setPodcastVolume(Number((e.target as HTMLInputElement).value) / 100),
    }),
    h("span", { class: "muted", style: "font-size:var(--fs-xs);min-width:34px;font-variant-numeric:tabular-nums" }, `${pct}%`)
  );
}

export function createMiniPodcastBar(): HTMLElement {
  const bar = h("div", {
    class: "podcast-minibar",
    role: "region",
    "aria-label": "Reproducción activa de podcast",
    style: "display:none;align-items:center;justify-content:space-between;gap:var(--sp-3);padding:var(--sp-2) var(--sp-4);background:var(--c-surface);border-top:1px solid var(--c-border);font-size:var(--fs-sm);flex-wrap:wrap",
  });

  let miniStatusEl: HTMLElement | null = null;
  let miniScrubberEl: HTMLInputElement | null = null;
  let miniEpisodeRef: PodcastEpisode | null = null;

  const updateTimeOnly = () => {
    const ep = state.episode;
    if (!ep || !miniStatusEl || !miniScrubberEl) return;
    const dur = Math.max(1, state.duration || ep.durationSec || 1);
    const cur = Math.min(state.currentTime, dur);
    miniScrubberEl.max = String(Math.floor(dur));
    miniScrubberEl.value = String(Math.floor(cur));
    miniStatusEl.textContent = `${ep.series} · ${state.paused ? "En pausa" : "Reproduciendo"} · ${fmtTime(cur)} / ${fmtTime(dur)}`;
  };

  const render = () => {
    syncBodyStageClass();
    const ep = state.episode;
    const stageVisible = document.body.classList.contains("is-podcast-stage-open");
    if (!ep || (!state.playing && !state.paused) || stageVisible) {
      bar.style.display = "none";
      miniStatusEl = null;
      miniScrubberEl = null;
      miniEpisodeRef = null;
      return;
    }
    bar.style.display = "flex";
    const dur = Math.max(1, state.duration || ep.durationSec || 1);
    const cur = Math.min(state.currentTime, dur);

    if (miniEpisodeRef === ep && miniStatusEl && miniScrubberEl) {
      updateTimeOnly();
    }
    miniEpisodeRef = ep;
    miniStatusEl = h("div", { class: "muted", style: "font-size:var(--fs-xs)" },
      `${ep.series} · ${state.paused ? "En pausa" : "Reproduciendo"} · ${fmtTime(cur)} / ${fmtTime(dur)}`
    );
    miniScrubberEl = h("input", {
      type: "range",
      min: 0,
      max: Math.floor(dur),
      value: Math.floor(cur),
      "aria-label": "Posición del audio",
      style: "width:100%",
      onInput: (e: Event) => seekPodcast(Number((e.target as HTMLInputElement).value)),
    }) as HTMLInputElement;

    bar.replaceChildren(
      h("div", {
        style: "min-width:170px;flex:1 1 200px;cursor:pointer",
        onClick: () => {
          state.stageOpen = true;
          go("/podcast");
          notify();
        },
      },
        h("div", { style: "font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, ep.title),
        miniStatusEl
      ),
      h("div", { class: "row", style: "flex:2 1 220px;align-items:center;gap:var(--sp-2)" }, miniScrubberEl),
      h("div", { class: "row", style: "gap:var(--sp-1);flex-shrink:0;align-items:center" },
        h("button", {
          class: "iconbtn",
          type: "button",
          title: "Episodio anterior",
          "aria-label": "Episodio anterior",
          onClick: () => playPrevInQueue(),
        }, icon("prevTrack", 16)),
        h("button", {
          class: "btn btn-primary sm",
          type: "button",
          "aria-label": state.paused ? "Reanudar" : "Pausar",
          onClick: () => togglePausePodcast(),
        }, icon(state.paused ? "play" : "pause", 15)),
        h("button", {
          class: "iconbtn",
          type: "button",
          title: "Siguiente episodio",
          "aria-label": "Siguiente episodio",
          onClick: () => playNextInQueue(),
        }, icon("nextTrack", 16)),
        renderVolumeControl(),
        h("button", {
          class: "iconbtn",
          type: "button",
          title: "Cerrar reproductor y dejar de escuchar",
          "aria-label": "Cerrar reproductor y dejar de escuchar",
          onClick: () => stopPodcast(),
        }, icon("x", 16))
      )
    );
  };

  subscribePodcast(render);
  timeListeners.add(updateTimeOnly);
  window.addEventListener("hashchange", render);
  render();
  return bar;
}

export async function podcastView(): Promise<View> {
  const episodes = await loadPodcastCatalog();
  if (!episodes.length) {
    return {
      title: "Podcast",
      el: empty(
        "No hay episodios publicados todavía",
        "Añade episodios con su archivo de audio en static/podcast/index.json."
      ),
    };
  }

  let seriesFilter = "all";
  let query = "";
  const seriesNames = [...new Set(episodes.map((e) => e.series).filter(Boolean))];
  const host = h("div", { class: "stack podcast-layout", style: "gap:var(--sp-5)" });
  const signedIn = isUserSignedIn();
  const statesMap = new Map<string, EpisodeUserState>();
  if (signedIn) {
    await Promise.all(episodes.map(async (ep) => statesMap.set(ep.slug, await getEpisodeState(ep.slug))));
  }

  let stageScrubber: HTMLInputElement | null = null;
  let stageCurTimeEl: HTMLElement | null = null;
  let stageDurTimeEl: HTMLElement | null = null;

  const updateStageTime = () => {
    const ep = state.episode;
    if (!ep || !stageScrubber || !stageCurTimeEl || !stageDurTimeEl) return;
    const dur = Math.max(1, state.duration || ep.durationSec || 1);
    const cur = Math.min(state.currentTime, dur);
    stageScrubber.max = String(Math.floor(dur));
    stageScrubber.value = String(Math.floor(cur));
    stageCurTimeEl.textContent = fmtTime(cur);
    stageDurTimeEl.textContent = fmtTime(dur);
  };

  const renderActiveStage = (): HTMLElement | null => {
    const ep = state.episode;
    if (!ep || (!state.playing && !state.paused) || !state.stageOpen) {
      stageScrubber = null;
      stageCurTimeEl = null;
      stageDurTimeEl = null;
      return null;
    }

    const dur = Math.max(1, state.duration || ep.durationSec || 1);
    const cur = Math.min(state.currentTime, dur);
    const sameSeriesEpisodes = episodes.filter((item) => item.series === ep.series);
    const epSt = statesMap.get(ep.slug) ?? { timeSec: 0, done: false };
    stageScrubber = h("input", {
      class: "podcast-scrubber",
      type: "range",
      min: 0,
      max: Math.floor(dur),
      value: Math.floor(cur),
      "aria-label": "Posición del audio en reproducción",
      onInput: (e: Event) => seekPodcast(Number((e.target as HTMLInputElement).value)),
    }) as HTMLInputElement;
    stageCurTimeEl = h("span", null, fmtTime(cur));
    stageDurTimeEl = h("span", null, fmtTime(dur));

    const leftEpisodesPane = h("aside", { class: "podcast-side-pane stack", style: "gap:var(--sp-2)", "aria-label": "Episodios" },
      h("div", { class: "row between", style: "align-items:center;gap:var(--sp-1)" },
        h("strong", { style: "font-size:var(--fs-sm)" }, "Episodios"),
        h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, ep.series)
      ),
      h("div", { class: "stack", style: "gap:var(--sp-1)" },
        ...sameSeriesEpisodes.map((item, idx) => {
          const isCurrent = item.slug === ep.slug;
          const mins = item.durationSec ? `${Math.max(1, Math.round(item.durationSec / 60))} min` : null;
          return h("button", {
            type: "button",
            class: "podcast-side-ep" + (isCurrent ? " is-active" : ""),
            onClick: () => void startPodcastEpisode(item, sameSeriesEpisodes),
          },
            h("span", { class: "podcast-side-ep-num" }, String(item.episodeNumber ?? idx + 1)),
            h("span", { class: "stack", style: "gap:2px;flex:1;min-width:0;text-align:left" },
              h("strong", { style: "font-size:var(--fs-xs);overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, item.title),
              h("span", { class: "muted", style: "font-size:11px" }, mins ?? "Episodio")
            )
          );
        })
      )
    );

    const centerPlayerPane = h("section", { class: "podcast-center-player stack", style: "gap:var(--sp-4)", "aria-label": "Audio Reproduciéndose" },
      h("div", { class: "row between", style: "align-items:center;gap:var(--sp-2);flex-wrap:wrap" },
        h("div", { class: "row", style: "gap:var(--sp-2);align-items:center" },
          h("button", {
            type: "button",
            class: "btn btn-ghost sm",
            title: "Volver a series dejando la reproducción activa (Atajo: Esc)",
            "aria-label": "Volver a series dejando la reproducción activa",
            onClick: () => leaveStageKeepPlaying(),
          }, icon("arrowLeft", 15), "Atrás"),
          h("span", { class: "chip-s acc" }, "Audio Reproduciéndose")
        ),
        h("div", { class: "row", style: "gap:var(--sp-2);align-items:center" },
          h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, `${ep.series} · ${state.paused ? "En pausa" : "En curso"}`),
          h("button", {
            type: "button",
            class: "iconbtn",
            title: "Cerrar y detener reproducción",
            "aria-label": "Cerrar y detener reproducción",
            onClick: () => stopPodcast(),
          }, icon("x", 16))
        )
      ),
      h("div", { class: "podcast-hero-artwork", "aria-hidden": "true" },
        icon("ear", 38),
        h("div", { class: "stack", style: "gap:4px;min-width:0" },
          h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, ep.series),
          h("h2", { class: "h2", style: "margin:0;font-size:clamp(1.3rem, 2.5vw, 1.85rem)" }, ep.title),
          ep.language ? h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, ep.language) : null
        )
      ),
      h("div", { class: "stack", style: "gap:var(--sp-1)" },
        stageScrubber,
        h("div", { class: "row between muted", style: "font-size:var(--fs-xs);font-variant-numeric:tabular-nums" },
          stageCurTimeEl,
          stageDurTimeEl
        )
      ),
      h("div", { class: "row", style: "gap:var(--sp-2);justify-content:center;flex-wrap:wrap;align-items:center" },
        h("button", {
          type: "button",
          class: "btn btn-secondary sm",
          title: "Episodio anterior",
          "aria-label": "Episodio anterior",
          onClick: () => playPrevInQueue(),
        }, icon("prevTrack", 15), "Anterior"),
        h("button", {
          type: "button",
          class: "btn btn-secondary sm",
          onClick: () => skipPodcast(-15),
        }, "-15s"),
        h("button", {
          type: "button",
          class: "btn btn-primary",
          style: "min-width:140px;justify-content:center",
          onClick: () => togglePausePodcast(),
        }, icon(state.paused ? "play" : "pause", 18), state.paused ? "Reanudar" : "Pausar"),
        h("button", {
          type: "button",
          class: "btn btn-secondary sm",
          onClick: () => skipPodcast(30),
        }, "+30s"),
        h("button", {
          type: "button",
          class: "btn btn-secondary sm",
          title: "Siguiente episodio",
          "aria-label": "Siguiente episodio",
          onClick: () => playNextInQueue(),
        }, "Siguiente", icon("nextTrack", 15))
      ),
      h("div", { class: "row between", style: "gap:var(--sp-2);flex-wrap:wrap;align-items:center;padding-top:var(--sp-3);border-top:1px solid var(--c-border)" },
        renderVolumeControl(),
        h("div", { class: "row", style: "gap:var(--sp-2);align-items:center" },
          h("select", {
            class: "input",
            style: "width:auto;min-height:34px;padding:0 var(--sp-2);font-size:var(--fs-xs)",
            "aria-label": "Velocidad de reproducción",
            onChange: (e: Event) => setPodcastRate(Number((e.target as HTMLSelectElement).value)),
          }, ...[0.8, 1, 1.15, 1.3, 1.5, 2].map((r) =>
            h("option", { value: r, selected: state.rate === r }, `${r}x`)
          )),
          signedIn
            ? h("button", {
                type: "button",
                class: "btn sm " + (epSt.done ? "btn-secondary" : "btn-ghost"),
                onClick: async () => {
                  const nextDone = !epSt.done;
                  const nextState = { done: nextDone, timeSec: nextDone ? 0 : epSt.timeSec };
                  statesMap.set(ep.slug, nextState);
                  await saveEpisodeState(ep.slug, nextState);
                  toast(nextDone ? "Marcado como escuchado" : "Marcado como no escuchado");
                  renderPage();
                },
              }, icon("check", 14), epSt.done ? "Escuchado" : "Marcar escuchado")
            : null
        )
      )
    );

    const rightDetailsPane = h("aside", { class: "podcast-side-pane stack", style: "gap:var(--sp-3)", "aria-label": "Descripción del episodio y transcripción del audio" },
      h("strong", { style: "font-size:var(--fs-sm)" }, "Descripción del episodio y transcripción del audio"),
      ep.subtitle ? h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs)" }, ep.subtitle) : null,
      h("p", { style: "margin:0;font-size:var(--fs-sm);line-height:1.6" }, ep.summary),
      ep.notes ? h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs);line-height:1.6" }, ep.notes) : null,
      ep.chapters && ep.chapters.length
        ? h("div", { class: "stack", style: "gap:4px" },
            h("strong", { style: "font-size:var(--fs-xs)" }, "Capítulos"),
            ...ep.chapters.map((ch) =>
              h("button", {
                type: "button",
                class: "btn btn-ghost sm",
                style: "justify-content:flex-start;gap:var(--sp-2)",
                onClick: () => seekPodcast(ch.timeSec),
              }, h("span", { class: "chip-s" }, fmtTime(ch.timeSec)), h("span", null, ch.title))
            )
          )
        : null,
      h("div", { class: "podcast-transcript-box stack", style: "gap:var(--sp-1)" },
        h("strong", { style: "font-size:var(--fs-xs)" }, "Transcripción del audio"),
        h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs);line-height:1.65" },
          ep.transcript || "Transcripción pendiente para este episodio."
        )
      )
    );

    return h("div", { class: "podcast-active-stage" },
      leftEpisodesPane,
      centerPlayerPane,
      rightDetailsPane
    );
  };

  const renderPage = () => {
    syncBodyStageClass();

    const q = query.trim().toLowerCase();
    const visibleSeriesNames = seriesNames.filter((sName) => {
      if (seriesFilter !== "all" && sName !== seriesFilter) return false;
      if (!q) return true;
      const sEps = episodes.filter((e) => e.series === sName);
      const sDesc = sEps.find((e) => e.seriesDescription)?.seriesDescription ?? "";
      return (
        sName.toLowerCase().includes(q) ||
        sDesc.toLowerCase().includes(q) ||
        sEps.some(
          (ep) =>
            ep.title.toLowerCase().includes(q) ||
            ep.summary.toLowerCase().includes(q) ||
            (ep.subtitle ?? "").toLowerCase().includes(q)
        )
      );
    });

    const seriesCards = visibleSeriesNames.map((sName) => {
      const allInSeries = episodes.filter((e) => e.series === sName);
      const matchingInSeries = q
        ? allInSeries.filter(
            (ep) =>
              ep.title.toLowerCase().includes(q) ||
              ep.summary.toLowerCase().includes(q) ||
              (ep.subtitle ?? "").toLowerCase().includes(q) ||
              sName.toLowerCase().includes(q)
          )
        : allInSeries;

      const seriesDesc =
        allInSeries.find((e) => e.seriesDescription)?.seriesDescription ||
        allInSeries[0]?.summary ||
        "Serie de episodios de audio independientes.";

      const firstPlayable = allInSeries.find((e) => Boolean(e.audioUrl)) ?? allInSeries[0];
      const seriesPlaying = Boolean(
        state.episode &&
          state.episode.series === sName &&
          (state.playing || state.paused)
      );

      return h("article", { class: "card podcast-series-card stack", style: "gap:var(--sp-3)" },
        h("div", { class: "row between", style: "align-items:flex-start;gap:var(--sp-3);flex-wrap:wrap" },
          h("div", { class: "stack", style: "gap:var(--sp-1);flex:1;min-width:220px" },
            h("span", { class: "chip-s acc", style: "align-self:flex-start" }, "Serie de podcast"),
            h("h3", { class: "h3", style: "margin:0" }, sName),
            h("p", { class: "muted", style: "margin:0;font-size:var(--fs-sm);line-height:1.6" }, seriesDesc)
          ),
          h("button", {
            type: "button",
            class: "btn " + (seriesPlaying && !state.paused ? "btn-secondary" : "btn-primary"),
            onClick: () => {
              if (seriesPlaying) togglePausePodcast();
              else if (firstPlayable) void startPodcastEpisode(firstPlayable, allInSeries);
            },
          },
            icon(seriesPlaying && !state.paused ? "pause" : "play", 16),
            seriesPlaying && !state.paused ? "Pausar serie" : "Reproducir serie"
          )
        ),

        h("div", { class: "podcast-chapter-list stack", style: "gap:var(--sp-1)" },
          ...matchingInSeries.map((ep, idx) => {
            const st = statesMap.get(ep.slug) ?? { timeSec: 0, done: false };
            const isCurrent = state.episode?.slug === ep.slug && (state.playing || state.paused);
            const mins = ep.durationSec ? `${Math.max(1, Math.round(ep.durationSec / 60))} min` : null;

            return h("div", {
              class: "podcast-chapter-row" + (isCurrent ? " is-current" : ""),
            },
              h("button", {
                type: "button",
                class: "podcast-chapter-go",
                onClick: () => {
                  if (isCurrent) {
                    state.stageOpen = true;
                    syncBodyStageClass();
                    notify();
                  } else {
                    void startPodcastEpisode(ep, allInSeries);
                  }
                },
              },
                h("span", { class: "podcast-chapter-idx" }, String(ep.episodeNumber ?? idx + 1)),
                h("span", { class: "stack", style: "gap:2px;flex:1;min-width:0;text-align:left" },
                  h("strong", { style: "font-size:var(--fs-sm)" }, ep.title),
                  ep.subtitle ? h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, ep.subtitle) : null
                ),
                h("span", { class: "row", style: "gap:var(--sp-2);align-items:center;flex-shrink:0" },
                  mins ? h("span", { class: "muted", style: "font-size:var(--fs-xs)" }, mins) : null,
                  signedIn && st.done ? h("span", { class: "chip-s ok" }, "Escuchado") : null,
                  h("span", { class: "btn btn-ghost sm" }, icon(isCurrent && !state.paused ? "pause" : "play", 14), isCurrent && !state.paused ? "Pausar" : "Ir")
                )
              ),
              signedIn
                ? h("button", {
                    type: "button",
                    class: "btn sm " + (st.done ? "btn-secondary" : "btn-ghost"),
                    onClick: async (e: Event) => {
                      e.stopPropagation();
                      const nextDone = !st.done;
                      const nextState = { done: nextDone, timeSec: nextDone ? 0 : st.timeSec };
                      statesMap.set(ep.slug, nextState);
                      await saveEpisodeState(ep.slug, nextState);
                      toast(nextDone ? "Marcado como escuchado" : "Marcado como no escuchado");
                      renderPage();
                    },
                  }, icon("check", 14), st.done ? "Escuchado" : "Marcar escuchado")
                : null
            );
          })
        )
      );
    });

    const toolbarCard = h("section", { class: "card stack", style: "gap:var(--sp-3)" },
      h("div", { class: "row between", style: "align-items:center;flex-wrap:wrap;gap:var(--sp-2)" },
        h("h2", { class: "h2", style: "margin:0" }, "Podcast · Series y episodios"),
        renderVolumeControl()
      ),
      h("div", { class: "row", style: "gap:var(--sp-2);flex-wrap:wrap" },
        h("input", {
          class: "input grow",
          type: "search",
          value: query,
          placeholder: "Buscar serie o capítulo...",
          "aria-label": "Buscar serie o capítulo",
          onInput: (e: Event) => {
            query = (e.target as HTMLInputElement).value;
            renderPage();
          },
        }),
        h("select", {
          class: "input",
          style: "width:auto",
          "aria-label": "Filtrar por serie",
          onChange: (e: Event) => {
            seriesFilter = (e.target as HTMLSelectElement).value;
            renderPage();
          },
        },
          h("option", { value: "all", selected: seriesFilter === "all" }, "Todas las series"),
          ...seriesNames.map((s) => h("option", { value: s, selected: s === seriesFilter }, s))
        )
      ),
      !signedIn
        ? h("p", { class: "muted", style: "margin:0;font-size:var(--fs-xs)" },
            "Inicia sesión en tu cuenta para activar el marcado de episodios escuchados por usuario."
          )
        : null
    );

    const activeStage = renderActiveStage();
    host.replaceChildren(
      ...(activeStage ? [activeStage] : []),
      h("div", { class: "podcast-catalog-wrap stack", style: "gap:var(--sp-5)" },
        toolbarCard,
        ...(seriesCards.length ? seriesCards : [empty("Sin series o capítulos", "Prueba con otro término o filtro.")])
      )
    );
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!state.stageOpen || !(state.playing || state.paused)) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "Escape") {
      e.preventDefault();
      leaveStageKeepPlaying();
    } else if (e.key === " ") {
      e.preventDefault();
      togglePausePodcast();
    }
  };

  window.addEventListener("keydown", onKeyDown);
  const unsub = subscribePodcast(renderPage);
  timeListeners.add(updateStageTime);
  renderPage();
  return {
    title: "Podcast",
    el: host,
    cleanup: () => {
      unsub();
      timeListeners.delete(updateStageTime);
      window.removeEventListener("keydown", onKeyDown);
      document.body.classList.remove("is-podcast-stage-open");
    },
  };
}
