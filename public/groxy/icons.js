// What this file does: Provides a single-source createElementNS SVG icon factory and radial 0%-100% SVG progress ring for Grex AI Studio.
// What happens if deleted: Grex AI's Ask Your Stack, Blast-Radius Warning, and live 0%-100% SSE Build Stream UI cannot render SVG icons or progress rings.

export const GROXY_VERSION = "1.8.0";
export const SVG_NS = "http://www.w3.org/2000/svg";
export const PROGRESS_RING_RADIUS = 52;
export const PROGRESS_RING_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RING_RADIUS;

const ICON_PATHS = Object.freeze({
  stack: "M12 2L2 7l10 5 10-5-10-5zm-10 9l10 5 10-5M2 15l10 5 10-5",
  shield: "M12 2l8 4v6c0 5.25-3.4 9.74-8 11-4.6-1.26-8-5.75-8-11V6l8-4z",
  warn: "M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  check: "M20 6L9 17l-5-5",
  palette: "M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 0-4H12a2 2 0 0 1 0-4h4a5 5 0 0 0 0-10h-4z",
  restore: "M9 14L4 9l5-5m-5 5h11a5 5 0 1 1 0 10h-3",
  play: "M6 4l14 8-14 8V4z",
  lock: "M7 11V7a5 5 0 0 1 10 0v4m-9 0h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z",
  pulse: "M3 12h4l3-7 4 14 3-7h4",
  memory: "M12 3a7 7 0 0 0-7 7c0 2.7 1.5 5 3.7 6.2L9 19h6l.3-2.8C17.5 15 19 12.7 19 10a7 7 0 0 0-7-7zm-3 18h6",
});

/**
 * Create an accessible, currentColor SVG icon via document.createElementNS (zero raw SVG HTML strings).
 * @param {string} name
 * @param {{ doc?: Document, className?: string, label?: string }} [options]
 * @returns {SVGSVGElement}
 */
export function createGrexIcon(name, options = {}) {
  const doc = options.doc || globalThis.document;
  if (!doc || typeof doc.createElementNS !== "function") {
    throw new Error("A document implementing createElementNS is required.");
  }
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", options.className ? `grex-icon ${options.className}` : "grex-icon");
  if (options.label) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", String(options.label));
  } else {
    svg.setAttribute("aria-hidden", "true");
  }
  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("d", ICON_PATHS[name] || ICON_PATHS.stack);
  svg.appendChild(path);
  return svg;
}

function clampPercent(raw) {
  const n = Number.parseInt(String(raw ?? "0"), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  if (n > 100) return 100;
  return n;
}

/**
 * Create a radial 0%-100% SVG progress ring updated strictly via setAttribute (zero inline style="").
 * @param {{ doc?: Document, percent?: number | string, label?: string, id?: string }} [options]
 * @returns {SVGSVGElement}
 */
export function createProgressRing(options = {}) {
  const doc = options.doc || globalThis.document;
  if (!doc || typeof doc.createElementNS !== "function") {
    throw new Error("A document implementing createElementNS is required.");
  }
  const pct = clampPercent(options.percent);
  const circ = PROGRESS_RING_CIRCUMFERENCE.toFixed(2);
  const offset = (PROGRESS_RING_CIRCUMFERENCE * (1 - pct / 100)).toFixed(2);

  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 120 120");
  svg.setAttribute("width", "120");
  svg.setAttribute("height", "120");
  svg.setAttribute("class", "grex-progress-ring");
  svg.setAttribute("role", "progressbar");
  svg.setAttribute("aria-valuemin", "0");
  svg.setAttribute("aria-valuemax", "100");
  svg.setAttribute("aria-valuenow", String(pct));
  svg.setAttribute("aria-label", options.label || "Live build progress");
  if (options.id) {
    svg.setAttribute("id", String(options.id));
  }

  const track = doc.createElementNS(SVG_NS, "circle");
  track.setAttribute("class", "grex-ring-track");
  track.setAttribute("cx", "60");
  track.setAttribute("cy", "60");
  track.setAttribute("r", String(PROGRESS_RING_RADIUS));
  track.setAttribute("fill", "none");
  track.setAttribute("stroke-width", "10");
  svg.appendChild(track);

  const fill = doc.createElementNS(SVG_NS, "circle");
  fill.setAttribute("class", "grex-ring-fill");
  fill.setAttribute("cx", "60");
  fill.setAttribute("cy", "60");
  fill.setAttribute("r", String(PROGRESS_RING_RADIUS));
  fill.setAttribute("fill", "none");
  fill.setAttribute("stroke-width", "10");
  fill.setAttribute("stroke-linecap", "round");
  fill.setAttribute("stroke-dasharray", circ);
  fill.setAttribute("stroke-dashoffset", offset);
  fill.setAttribute("transform", "rotate(-90 60 60)");
  svg.appendChild(fill);

  const label = doc.createElementNS(SVG_NS, "text");
  label.setAttribute("class", "grex-ring-text");
  label.setAttribute("x", "60");
  label.setAttribute("y", "66");
  label.setAttribute("text-anchor", "middle");
  label.textContent = `${pct}%`;
  svg.appendChild(label);

  return svg;
}

/**
 * Update an existing createProgressRing SVG deterministically via setAttribute and textContent.
 * @param {SVGSVGElement} svg
 * @param {number | string} percent
 */
export function updateProgressRing(svg, percent) {
  if (!svg) return 0;
  const pct = clampPercent(percent);
  const offset = (PROGRESS_RING_CIRCUMFERENCE * (1 - pct / 100)).toFixed(2);
  svg.setAttribute("aria-valuenow", String(pct));
  const fill = svg.querySelector(".grex-ring-fill");
  if (fill) {
    fill.setAttribute("stroke-dashoffset", offset);
  }
  const txt = svg.querySelector(".grex-ring-text");
  if (txt) {
    txt.textContent = `${pct}%`;
  }
  return pct;
}
