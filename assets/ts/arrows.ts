/** Flechas del teclado: mueven el foco al elemento más cercano en esa dirección. */
const FOCUSABLE = 'a[href],button:not(:disabled),input:not([type="hidden"]):not(:disabled),select,textarea,summary,[tabindex]:not([tabindex="-1"])';
const DIRS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const visible = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

/** Los campos conservan las flechas que les sirven para escribir o cambiar el valor. */
function keeps(el: Element, key: string): boolean {
  const vertical = key === "ArrowUp" || key === "ArrowDown";
  if (el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable) return true;
  if (el instanceof HTMLSelectElement) return vertical;
  if (!(el instanceof HTMLInputElement)) return false;
  if (el.type === "range" || el.type === "radio") return true;
  if (el.type === "number") return true;
  if (el.type === "checkbox" || vertical) return false;
  const edge = key === "ArrowLeft" ? 0 : el.value.length;
  return el.selectionStart !== edge || el.selectionEnd !== edge;
}

export function initArrows(): void {
  window.addEventListener("keydown", (e) => {
    const dir = DIRS[e.key];
    if (!dir || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && keeps(active, e.key)) return;
    const dialogs = document.querySelectorAll<HTMLDialogElement>("dialog[open]");
    const scope: ParentNode = dialogs.length ? dialogs[dialogs.length - 1] : document.body;
    const items = [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el !== active && visible(el) && !el.matches(".skip-link, .skip"));
    let target: HTMLElement | undefined;
    if (!active || active === document.body || !scope.contains(active)) {
      target = items.find((el) => el.closest(".pane-main .content, dialog")) ?? items[0];
    } else {
      const from = active.getBoundingClientRect();
      const [dx, dy] = dir;
      let best = Infinity;
      for (const el of items) {
        const to = el.getBoundingClientRect();
        // distancia en la dirección pulsada y desvío lateral
        const ahead = dx ? (dx > 0 ? to.left - from.right : from.left - to.right) : (dy > 0 ? to.top - from.bottom : from.top - to.bottom);
        if (ahead < -4) continue;
        const gap = dx ? Math.max(0, to.top - from.bottom, from.top - to.bottom) : Math.max(0, to.left - from.right, from.left - to.right);
        const off = dx ? Math.abs(to.top + to.height / 2 - from.top - from.height / 2) : Math.abs(to.left + to.width / 2 - from.left - from.width / 2);
        // arriba y abajo no saltan de columna ni al botón flotante
        const jump = (dy && el.closest(".pane-list") !== active.closest(".pane-list")) || el.closest(".fab-stack") !== active.closest(".fab-stack") ? 5000 : 0;
        const score = Math.max(0, ahead) + gap * 3 + off * 0.3 + jump;
        if (score < best) { best = score; target = el; }
      }
    }
    if (!target) return;
    e.preventDefault();
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}
