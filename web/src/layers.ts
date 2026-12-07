// Map layers that can be switched on and off: a button under the zoom controls opens a small card
// of switches. The choice is kept in localStorage; without one, each group has its default.
import type * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import { icon } from "./route/icons.ts";

const STORAGE_KEY = "potka:layers";

/** A switchable group: every style layer drawn from these source layers. */
const GROUPS = [
  // Off by default: the bands compete with the trail grades and the planned route.
  { key: "routes", label: "Hiking routes", detail: "Marked routes in their network colour, with route numbers", sourceLayers: ["hiking_route"], on: false },
];

type Shown = Record<string, boolean>;
type Group = (typeof GROUPS)[number];

const isShown = (shown: Shown, g: Group) => shown[g.key] ?? g.on;
const inGroup = (layer: { "source-layer"?: string }, g: Group) => g.sourceLayers.includes(layer["source-layer"] ?? "");

/**
 * Hides the switched-off groups in the style before the map is made, so they never flash on
 * screen while it loads.
 */
export function applyLayerChoices(style: StyleSpecification): StyleSpecification {
  const shown = load();
  for (const g of GROUPS) {
    if (isShown(shown, g)) continue;
    for (const layer of style.layers) {
      if ("source-layer" in layer && inGroup(layer, g)) layer.layout = { ...layer.layout, visibility: "none" } as typeof layer.layout;
    }
  }
  return style;
}

export class LayersControl implements maplibregl.IControl {
  private map?: maplibregl.Map;
  private container?: HTMLElement;
  private card?: HTMLElement;
  private shown: Shown = load();
  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.isOpen()) this.toggle(false);
  };
  private onOutside = (e: PointerEvent) => {
    if (this.isOpen() && !this.card!.contains(e.target as Node) && !this.container!.contains(e.target as Node)) this.toggle(false);
  };

  onAdd(map: maplibregl.Map): HTMLElement {
    this.map = map;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "potka-layers-btn";
    button.title = "Map layers";
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = icon("layers", 20);
    button.addEventListener("click", () => this.toggle());
    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl maplibregl-ctrl-group";
    this.container.append(button);

    const card = document.createElement("div");
    card.className = "potka-card potka-layers";
    card.hidden = true;
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Map layers");
    card.innerHTML = GROUPS.map((g) => `
      <label class="potka-switch">
        <input type="checkbox" data-group="${g.key}"><span></span>
        <div><b>${g.label}</b><small>${g.detail}</small></div>
      </label>`).join("");
    for (const input of card.querySelectorAll<HTMLInputElement>("[data-group]")) {
      input.checked = isShown(this.shown, GROUPS.find((g) => g.key === input.dataset.group)!);
      input.addEventListener("change", () => {
        this.shown[input.dataset.group!] = input.checked;
        save(this.shown);
        this.apply();
      });
    }
    for (const ev of ["mousedown", "dblclick", "wheel", "contextmenu"]) card.addEventListener(ev, (e) => e.stopPropagation());
    document.body.append(card);
    this.card = card;
    document.addEventListener("keydown", this.onKey);
    document.addEventListener("pointerdown", this.onOutside);
    return this.container;
  }

  onRemove(): void {
    this.container?.remove();
    this.card?.remove();
    document.removeEventListener("keydown", this.onKey);
    document.removeEventListener("pointerdown", this.onOutside);
  }

  isOpen(): boolean {
    return !!this.card && !this.card.hidden;
  }

  toggle(open = !this.isOpen()): void {
    if (!this.card || !this.container) return;
    if (open) {
      // Beside the button, its top level with the button's.
      const r = this.container.getBoundingClientRect();
      this.card.style.top = `${r.top}px`;
      this.card.style.right = `${window.innerWidth - r.left + 8}px`;
    }
    this.card.hidden = !open;
    this.container.querySelector("button")?.setAttribute("aria-expanded", String(open));
  }

  private apply(): void {
    const map = this.map;
    if (!map) return;
    for (const g of GROUPS) {
      const visibility = isShown(this.shown, g) ? "visible" : "none";
      for (const layer of map.getStyle().layers) {
        if ("source-layer" in layer && inGroup(layer, g)) map.setLayoutProperty(layer.id, "visibility", visibility);
      }
    }
  }
}

function load(): Shown {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Shown;
  } catch {
    return {};
  }
}

function save(shown: Shown): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(shown));
  } catch {
    // Storage full or disabled: the choice lasts until reload.
  }
}
