// <tps-timeline>: draws an organic branching timeline from JSON data.
// No dependencies and no build step. Load it with
//   <script type="module" src="js/tps-timeline.js"></script>
// Colours come from the kit's --tps-* custom properties, so themes, glow and
// scanline switches apply without a redraw. MIT licensed.
//
// Data goes in a <script type="application/json"> child, or in the `data`
// property. Time runs left to right; `at` and `length` are time units.
//   {
//     "label": "Sector 4C", "seed": "4c", "span": [0, 100],
//     "branches": [{ "id": "a", "from": "main", "at": 20, "length": 40,
//                    "state": "live" | "pruned", "side": "up" | "down",
//                    "label": "Branch A" }],
//     "events":   [{ "on": "a", "at": 50, "kind": "marker" | "nexus",
//                    "label": "Lunch 11:58" }]
//   }
// Attributes: height (px, default 240), seed, rails="off", animate="off".

const SVG_NS = "http://www.w3.org/2000/svg";

const STYLE = `
:host {
  display: block;
  color: var(--tps-phosphor, #ff9d00);
}
:host([hidden]) { display: none; }
svg {
  display: block;
  inline-size: 100%;
  overflow: visible;
}
path, line { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.grid { stroke: var(--tps-phosphor-faint, rgb(255 157 0 / 0.16)); stroke-width: 1; }
.rail {
  stroke: var(--tps-timeline-rail, var(--tps-alert, #ff3000));
  stroke-width: 2.5;
  filter: var(--tps-timeline-glow, none);
}
.main {
  stroke: var(--tps-timeline-main, var(--tps-on-desk, #ecdcbc));
  stroke-width: 4;
  filter: var(--tps-timeline-glow, none);
}
.live {
  stroke: var(--tps-timeline-branch, var(--tps-phosphor, #ff9d00));
  stroke-width: 1.75;
  filter: var(--tps-timeline-glow, none);
}
.pruned {
  stroke: var(--tps-timeline-pruned, var(--tps-phosphor-dim, rgb(255 157 0 / 0.7)));
  stroke-width: 1.5;
  stroke-dasharray: 2 5;
}
.marker {
  fill: var(--tps-phosphor-faint, rgb(255 157 0 / 0.16));
  stroke: var(--tps-phosphor-hi, #ffcc00);
  stroke-width: 1.5;
}
.nexus {
  fill: var(--tps-alert, #ff3000);
  stroke: var(--tps-screen, #0a0500);
  stroke-width: 1.5;
  transform-box: fill-box;
  transform-origin: center;
  animation: tps-timeline-pulse calc(var(--tps-beat, 500ms) * 4) ease-in-out infinite;
}
.label {
  fill: var(--tps-phosphor, #ff9d00);
  font-family: var(--tps-font-terminal, monospace);
  font-size: 16px;
  paint-order: stroke;
  stroke: var(--tps-screen, #0a0500);
  stroke-width: 5px;
  stroke-linejoin: round;
}
svg.draw {
  animation: tps-timeline-draw calc(var(--tps-beat, 500ms) * 4) var(--tps-ease-out, ease-out) both;
}
@keyframes tps-timeline-draw {
  from { clip-path: inset(-24px 100% -24px -24px); }
  to { clip-path: inset(-24px -24px -24px -24px); }
}
@keyframes tps-timeline-pulse {
  50% { transform: scale(1.5); }
}
@media (prefers-reduced-motion: reduce), print {
  svg.draw, .nexus { animation: none; }
}
`;

// FNV-1a hash of a string, then mulberry32: a small seeded generator, so the
// same data always gives the same drawing.
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function rng(seedText) {
  let a = hash(seedText);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smoothstep = (p) => p * p * (3 - 2 * p);

// Catmull-Rom through the points, written as cubic Béziers.
function smoothPath(pts) {
  const f = (n) => n.toFixed(1);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)},` +
      ` ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)},` +
      ` ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

function el(name, attrs, text) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
}

// Resolve the raw data into a model with a y(t) function per branch.
// Vertical layout is in pixels of the fixed height; horizontal layout is in
// time units, so the drawing keeps its shape at any width.
function buildModel(data, height, seedOverride) {
  const warn = (msg) => console.warn(`<tps-timeline>: ${msg}`);
  const label = typeof data.label === "string" ? data.label : "";
  const seed = String(seedOverride ?? data.seed ?? label ?? "");
  const rawBranches = Array.isArray(data.branches) ? data.branches : [];
  const rawEvents = Array.isArray(data.events) ? data.events : [];

  const times = [];
  for (const b of rawBranches) {
    if (Number.isFinite(b.at)) times.push(b.at, b.at + (Number(b.length) || 0));
  }
  for (const e of rawEvents) if (Number.isFinite(e.at)) times.push(e.at);
  let [s0, s1] = Array.isArray(data.span) && data.span.length === 2
    ? data.span.map(Number)
    : [Math.min(0, ...times), Math.max(1, ...times)];
  if (!(s1 > s0)) s1 = s0 + 1;
  const spanLen = s1 - s0;

  const mid = height / 2;
  const railTop = height * 0.14;
  const railBottom = height * 0.86;

  // Main line: two or three slow sine waves with seeded phases.
  const r = rng(`${seed}/main`);
  const waves = [
    [0.6, 1.1 + r() * 0.7, r() * Math.PI * 2],
    [0.3, 2.3 + r() * 0.9, r() * Math.PI * 2],
    [0.1, 4 + r() * 1.2, r() * Math.PI * 2],
  ];
  const amp = height * 0.08;
  const main = {
    id: "main", name: "main line", depth: 0, side: 0, start: s0, end: s1,
    y: (t) => {
      const u = (t - s0) / spanLen;
      return mid + amp * waves.reduce((sum, [w, f, ph]) => sum + w * Math.sin(Math.PI * 2 * f * u + ph), 0);
    },
  };

  const byId = new Map();
  for (const b of rawBranches) {
    if (b && b.id != null && b.id !== "main") {
      if (byId.has(String(b.id))) warn(`duplicate branch id "${b.id}"; using the first.`);
      else byId.set(String(b.id), b);
    } else warn("a branch has no id, or uses the reserved id \"main\"; skipped.");
  }

  const resolved = new Map([["main", main]]);
  const visiting = new Set();

  function resolve(id) {
    if (resolved.has(id)) return resolved.get(id);
    const b = byId.get(id);
    if (!b) return null;
    if (visiting.has(id)) {
      warn(`branch "${id}" is part of a parent loop; attached to the main line.`);
      return main;
    }
    visiting.add(id);
    let parent = resolve(String(b.from ?? "main"));
    if (!parent) {
      warn(`branch "${id}" names unknown parent "${b.from}"; attached to the main line.`);
      parent = main;
    }
    visiting.delete(id);

    let at = Number(b.at);
    if (!Number.isFinite(at)) at = parent.start;
    if (at < parent.start || at > parent.end) {
      warn(`branch "${id}" forks at ${at}, outside its parent's range; clamped.`);
      at = clamp(at, parent.start, parent.end);
    }
    const length = Math.max(Number(b.length) || spanLen * 0.2, spanLen * 0.01);
    let state = b.state ?? "live";
    if (state !== "live" && state !== "pruned") {
      warn(`branch "${id}" has unknown state "${state}"; drawn as live.`);
      state = "live";
    }

    const br = rng(`${seed}/${id}`);
    const depth = parent.depth + 1;
    let side = b.side === "up" ? -1 : b.side === "down" ? 1 : 0;
    if (!side) side = parent.side || (br() < 0.5 ? -1 : 1);
    const reach = (depth === 1 ? 0.16 + br() * 0.18 : 0.08 + br() * 0.12) * height *
      Math.sqrt(Math.min(1, length / (spanLen * 0.25)));
    const wobbleAmp = height * (0.008 + br() * 0.014);
    const wobbleFreq = 1 + br() * 1.5;
    const wobblePhase = br() * Math.PI * 2;
    const end = at + length;

    const node = {
      id, name: typeof b.label === "string" && b.label ? b.label : id,
      state, depth, side, start: at, end, parent,
      y: (t) => {
        const p = clamp((t - at) / length, 0, 1);
        const base = parent.y(clamp(t, parent.start, parent.end));
        const wobble = wobbleAmp * Math.sin(Math.PI * p) * Math.sin(Math.PI * 2 * wobbleFreq * p + wobblePhase);
        return clamp(base + side * reach * smoothstep(p) + wobble, 6, height - 6);
      },
    };
    resolved.set(id, node);
    return node;
  }

  const branches = [];
  for (const id of byId.keys()) branches.push(resolve(id));

  const events = [];
  for (const e of rawEvents) {
    const on = resolved.get(String(e.on ?? "main"));
    if (!on) {
      warn(`an event names unknown branch "${e.on}"; skipped.`);
      continue;
    }
    let at = Number(e.at);
    if (!Number.isFinite(at) || at < on.start || at > on.end) {
      warn(`an event at ${e.at} lies outside branch "${on.id}"; clamped.`);
      at = clamp(Number.isFinite(at) ? at : on.start, on.start, on.end);
    }
    const kind = e.kind === "nexus" ? "nexus" : "marker";
    const name = typeof e.label === "string" && e.label ? e.label
      : kind === "nexus" ? "branching event" : "marker";
    events.push({ at, kind, name, label: e.label, on });
  }

  return { label, s0, s1, spanLen, height, mid, railTop, railBottom, main, branches, events };
}

function summarize(model) {
  const live = model.branches.filter((b) => b.state === "live").length;
  const pruned = model.branches.length - live;
  const n = model.branches.length;
  let text = `${model.label || "Timeline"}: main line with ${n} ${n === 1 ? "branch" : "branches"}`;
  if (n) text += `, ${live} live and ${pruned} pruned`;
  text += ".";
  if (model.events.length) {
    text += " Events: " + model.events.map((e) => `${e.name} on ${e.on.name}`).join("; ") + ".";
  }
  return text;
}

class TpsTimeline extends HTMLElement {
  static observedAttributes = ["height", "seed", "rails", "animate"];

  #data = null;
  #dataSetByProperty = false;
  #summary = "";
  #svg;
  #drawn = false;
  #ownsLabel = false;
  #width = 0;
  #frame = 0;
  #resizeObserver = null;
  #mutationObserver = null;

  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLE;
    this.#svg = el("svg", { "aria-hidden": "true", focusable: "false" });
    root.append(style, this.#svg);
  }

  get data() {
    return this.#data ?? this.#readChild();
  }

  set data(value) {
    this.#data = value;
    this.#dataSetByProperty = true;
    this.#schedule();
  }

  get summary() {
    return this.#summary;
  }

  connectedCallback() {
    if (!this.hasAttribute("role")) this.setAttribute("role", "img");
    if (!this.hasAttribute("aria-label")) this.#ownsLabel = true;
    this.#resizeObserver ??= new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w !== this.#width) {
        this.#width = w;
        this.#schedule();
      }
    });
    this.#resizeObserver.observe(this);
    this.#mutationObserver ??= new MutationObserver(() => {
      if (!this.#dataSetByProperty) this.#schedule();
    });
    this.#mutationObserver.observe(this, { childList: true, subtree: true, characterData: true });
    this.#schedule();
  }

  disconnectedCallback() {
    this.#resizeObserver?.disconnect();
    this.#mutationObserver?.disconnect();
    cancelAnimationFrame(this.#frame);
  }

  attributeChangedCallback() {
    this.#schedule();
  }

  #readChild() {
    const script = this.querySelector(':scope > script[type="application/json"]');
    if (!script) return {};
    try {
      return JSON.parse(script.textContent);
    } catch (err) {
      console.warn(`<tps-timeline>: the JSON data could not be read (${err.message}).`);
      return {};
    }
  }

  #schedule() {
    if (!this.isConnected) return;
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#render());
  }

  #render() {
    const width = Math.max(300, this.#width || Math.round(this.getBoundingClientRect().width));
    if (!width) return;
    const height = Math.max(80, Number(this.getAttribute("height")) || 240);
    const data = this.#dataSetByProperty ? (this.#data ?? {}) : this.#readChild();
    const model = buildModel(data && typeof data === "object" ? data : {}, height, this.getAttribute("seed") ?? undefined);

    this.#summary = summarize(model);
    if (this.#ownsLabel) this.setAttribute("aria-label", this.#summary);

    const pad = 12;
    const xOf = (t) => pad + ((t - model.s0) / model.spanLen) * (width - pad * 2);
    const trace = (b) => {
      const steps = Math.max(8, Math.round(((b.end - b.start) / model.spanLen) * 64));
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const t = b.start + ((b.end - b.start) * i) / steps;
        pts.push([xOf(t), b.y(t)]);
      }
      return smoothPath(pts);
    };

    const svg = this.#svg;
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    const nodes = [];

    for (let i = 1; i < 6; i++) {
      const y = model.railTop + ((model.railBottom - model.railTop) * i) / 6;
      nodes.push(el("line", { class: "grid", x1: 0, x2: width, y1: y.toFixed(1), y2: y.toFixed(1) }));
    }
    if (this.getAttribute("rails") !== "off") {
      for (const y of [model.railTop, model.railBottom]) {
        nodes.push(el("line", { class: "rail", x1: 0, x2: width, y1: y.toFixed(1), y2: y.toFixed(1) }));
      }
    }

    // Deeper branches first, so parents draw over their children.
    const ordered = [...model.branches].sort((a, b) =>
      (a.state === b.state ? 0 : a.state === "pruned" ? -1 : 1) || b.depth - a.depth);
    for (const b of ordered) nodes.push(el("path", { class: b.state, d: trace(b) }));
    nodes.push(el("path", { class: "main", d: trace(model.main) }));

    for (const e of model.events) {
      const x = xOf(e.at);
      const y = e.on.y(e.at);
      if (e.kind === "nexus") {
        nodes.push(el("path", { class: "nexus", d: `M${x} ${y - 7} L${x + 7} ${y} L${x} ${y + 7} L${x - 7} ${y} Z` }));
      } else {
        nodes.push(el("rect", { class: "marker", x: x - 5, y: y - 5, width: 10, height: 10 }));
      }
      if (e.label) {
        const above = y < model.mid;
        const anchor = x > width * 0.7 ? "end" : "start";
        nodes.push(el("text", {
          class: "label",
          x: (x + (anchor === "end" ? -10 : 10)).toFixed(1),
          y: (y + (above ? -10 : 22)).toFixed(1),
          "text-anchor": anchor,
        }, e.label));
      }
    }

    svg.replaceChildren(...nodes);

    if (!this.#drawn) {
      this.#drawn = true;
      if (this.getAttribute("animate") !== "off") svg.classList.add("draw");
    }
  }
}

if (!customElements.get("tps-timeline")) customElements.define("tps-timeline", TpsTimeline);

export { TpsTimeline };
