// What this file does: Provides the Milestone 4A 6-Pillar int64 0-100 Health Scorecard, Leased Background Audit Scheduler & Ticker, Preview & Fix staging, and Continuous grex_site_memory UI.
// What happens if deleted: Grex AI Studio loses its 0-100 Health & Readiness Scorecard, leased scheduler ticker UI, and persistent Site Memory controls.

import { effect, setSafeText, signal } from "./grex.js";
import { createGrexIcon, createProgressRing, updateProgressRing } from "./icons.js";

export const GROXY_VERSION = "1.8.0";
export const HEALTH_MEMORY_VERSION = "1.11.0";

export const SIX_PILLARS = Object.freeze([
  { key: "semantic_html", label: "1. Semantic HTML & Zero-div Purity", max: 20 },
  { key: "accessibility", label: "2. Accessibility & Contrast", max: 20 },
  { key: "database_money", label: "3. Database & Money Integrity", max: 15 },
  { key: "security", label: "4. Security & Auth Posture", max: 15 },
  { key: "asset_speed", label: "5. Asset & Route Speed", max: 15 },
  { key: "seo_brand", label: "6. SEO, Brand Voice & Content", max: 15 },
]);

export const MEMORY_CATEGORIES = Object.freeze([
  "brand_voice",
  "forbidden_terms",
  "visual_rules",
  "content_pillars",
  "architecture_decisions",
  "operator_preferences",
  "tokens_palette",
  "content_structures",
  "audit_decisions",
]);

export class HealthMemoryError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = "HealthMemoryError";
    this.code = code;
    this.status = status;
  }
}

export function scoreToGradeInt64(rawScore) {
  const s = Number.parseInt(String(rawScore ?? "0"), 10);
  if (!Number.isInteger(s) || s < 0) return "F";
  if (s >= 95) return "A+";
  if (s >= 90) return "A";
  if (s >= 80) return "B";
  if (s >= 70) return "C";
  if (s >= 60) return "D";
  return "F";
}

export function validateMemoryInput(input = {}) {
  const category = String(input.category ?? "").trim().toLowerCase();
  if (!MEMORY_CATEGORIES.includes(category)) {
    throw new HealthMemoryError("MEMORY_INVALID_CATEGORY", "Choose a valid grex_site_memory category.", 400);
  }
  const memoryKey = String(input.memory_key ?? "").trim();
  if (!memoryKey || memoryKey.length > 128) {
    throw new HealthMemoryError("MEMORY_INVALID_KEY", "memory_key must be 1 to 128 characters.", 400);
  }
  const summaryText = String(input.summary_text ?? "").trim();
  if (!summaryText || summaryText.length > 2000) {
    throw new HealthMemoryError("MEMORY_INVALID_SUMMARY", "summary_text must be 1 to 2000 characters.", 400);
  }
  const rawConf = input.confidence_bps ?? 9000;
  const confStr = String(rawConf).trim();
  if (!/^\d+$/.test(confStr)) {
    throw new HealthMemoryError("INVALID_CONFIDENCE_BPS", "confidence_bps must be an exact integer (0..10000), never a float.", 422);
  }
  const confBps = Number.parseInt(confStr, 10);
  if (confBps < 0 || confBps > 10000) {
    throw new HealthMemoryError("INVALID_CONFIDENCE_BPS", "confidence_bps must be between 0 and 10000.", 422);
  }
  return {
    category,
    memory_key: memoryKey,
    summary_text: summaryText,
    confidence_bps: confBps,
    is_pinned: Boolean(input.is_pinned),
  };
}

function el(doc, tag, attrs = {}, text = "") {
  if (String(tag).toLowerCase() === "div") {
    throw new Error("Wrapper <div> elements are strictly forbidden in Grex AI.");
  }
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "style") {
      throw new Error('Inline style="" attributes are strictly forbidden in Grex AI.');
    }
    if (v !== undefined && v !== null) {
      node.setAttribute(k, String(v));
    }
  }
  if (text !== undefined && text !== null && text !== "") {
    setSafeText(node, String(text));
  }
  return node;
}

function clearEl(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function readCsrf(doc, fallback = "") {
  if (fallback) return fallback;
  const meta = doc?.querySelector?.('meta[name="groxy-csrf"]');
  return meta ? String(meta.getAttribute("content") || "") : "";
}

/**
 * Audit the mounted Milestone 4A Health Scorecard & Memory subtree for house-standard compliance.
 */
export function auditHealthMemoryUi(root, doc) {
  const all = [root, ...(typeof root._collectDescendants === "function" ? root._collectDescendants([]) : Array.from(root.querySelectorAll("*")))];
  let inlineStyleCount = 0;
  for (const node of all) {
    if (typeof node.hasAttribute === "function" && node.hasAttribute("style")) {
      inlineStyleCount += 1;
    }
  }
  const ring = root.querySelector("#grex-health-ring");
  const pillarBars = root.querySelectorAll("progress.grex-pillar-progress");
  return {
    divCount: root.querySelectorAll("div").length,
    innerHTMLWriteCount: doc ? doc["innerHTMLWriteCount"] : 0,
    inlineStyleCount,
    hasScoreRing: Boolean(ring && ring.getAttribute("role") === "progressbar"),
    scoreRingValue: ring ? ring.getAttribute("aria-valuenow") : null,
    pillarProgressCount: pillarBars.length,
  };
}

/**
 * Mount the Milestone 4A 6-Pillar Health Scorecard, Leased Audit Scheduler,
 * Preview & Fix Bridge, and Persistent grex_site_memory studio into `root`.
 */
export function mountHealthMemoryStudio({
  root,
  document: doc = globalThis.document,
  csrfToken = "",
  fetchFn = globalThis.fetch,
  intervalFn = globalThis.setInterval,
  clearIntervalFn = globalThis.clearInterval,
  tickIntervalMs = 60000,
} = {}) {
  if (!root || !doc) {
    throw new TypeError("mountHealthMemoryStudio requires root and document.");
  }

  const latestAuditSig = signal(null);
  const historyRunsSig = signal([]);
  const schedulesSig = signal([]);
  const stagedFixSig = signal(null);
  const memoriesSig = signal([]);
  const auditErrSig = signal("");
  const memoryErrSig = signal("");
  const tickerRunningSig = signal(false);
  let tickerHandle = null;

  const studio = el(doc, "section", {
    id: "grex-health-memory-studio",
    class: "groxy-card grex-health-studio",
    "aria-labelledby": "grex-health-heading",
  });

  const header = el(doc, "header", { class: "grex-stack-header" });
  const h2 = el(doc, "h2", { id: "grex-health-heading", class: "grex-heading-icon" });
  h2.appendChild(createGrexIcon("pulse", { doc, className: "grex-icon-inline" }));
  h2.appendChild(doc.createTextNode(" 6-Pillar Site Health Scorecard, Leased Scheduler & Site Memory"));
  header.appendChild(h2);
  header.appendChild(
    el(
      doc,
      "p",
      { class: "groxy-muted" },
      "Exact int64 0-100 health grading across 6 pillars, single-winner leased background audits, one-click Preview & Fix staging, and persistent grex_site_memory."
    )
  );
  studio.appendChild(header);

  // --- 1. Health Scorecard & Leased Scheduler Panel ---
  const scoreSection = el(doc, "section", { class: "groxy-card", "aria-labelledby": "grex-scorecard-heading" });
  const scoreH3 = el(doc, "h3", { id: "grex-scorecard-heading" }, "1. 0-100 Site Health & Readiness Scorecard");
  scoreSection.appendChild(scoreH3);

  const schedControls = el(doc, "form", { id: "grex-audit-run-form" });
  const schedFields = el(doc, "fieldset", { class: "groxy-fieldset" });
  schedFields.appendChild(el(doc, "legend", {}, "Leased Audit Trigger & Background Ticker"));

  const cadP = el(doc, "p", { class: "groxy-field" });
  cadP.appendChild(el(doc, "label", { for: "grex-audit-cadence" }, "Audit Cadence"));
  const cadenceSel = el(doc, "select", { id: "grex-audit-cadence", name: "cadence" });
  for (const [val, lbl] of [
    ["daily", "Daily (86400s)"],
    ["weekly", "Weekly (604800s)"],
    ["on_publish_debounced", "On Publish Debounced (60s)"],
    ["manual", "Manual On-Demand"],
  ]) {
    cadenceSel.appendChild(el(doc, "option", { value: val }, lbl));
  }
  cadP.appendChild(cadenceSel);
  schedFields.appendChild(cadP);

  const workerP = el(doc, "p", { class: "groxy-field" });
  workerP.appendChild(el(doc, "label", { for: "grex-audit-worker" }, "Worker ID"));
  const workerInput = el(doc, "input", { id: "grex-audit-worker", name: "worker_id", type: "text", value: "studio-worker-1" });
  workerP.appendChild(workerInput);
  schedFields.appendChild(workerP);

  schedControls.appendChild(schedFields);

  const btnRow = el(doc, "p", { class: "groxy-actions" });
  const runBtn = el(doc, "button", { id: "grex-audit-run-btn", type: "submit", class: "groxy-btn" }, "Run Leased Audit");
  const refreshAuditBtn = el(doc, "button", { id: "grex-audit-refresh-btn", type: "button", class: "groxy-btn groxy-btn-secondary" }, "Load Latest & History");
  const tickerBtn = el(doc, "button", { id: "grex-audit-ticker-btn", type: "button", class: "groxy-btn groxy-btn-secondary" }, "Start Background Ticker");
  btnRow.appendChild(runBtn);
  btnRow.appendChild(refreshAuditBtn);
  btnRow.appendChild(tickerBtn);
  schedControls.appendChild(btnRow);
  scoreSection.appendChild(schedControls);

  const auditErrBox = el(doc, "p", { id: "grex-audit-error", class: "groxy-error", role: "alert" });
  scoreSection.appendChild(auditErrBox);

  const ringFigure = el(doc, "figure", { class: "grex-ring-wrap" });
  const healthRing = createProgressRing({ doc, id: "grex-health-ring", percent: 0, label: "Site Health Score (0-100)" });
  const ringCaption = el(doc, "figcaption", { id: "grex-health-summary", class: "groxy-muted" }, "No audit executed yet.");
  ringFigure.appendChild(healthRing);
  ringFigure.appendChild(ringCaption);
  scoreSection.appendChild(ringFigure);

  const pillarGrid = el(doc, "ul", { id: "grex-pillar-list", class: "grex-pillar-grid" });
  scoreSection.appendChild(pillarGrid);

  const findingsHeading = el(doc, "h4", {}, "Actionable Findings & One-Click Preview & Fix");
  scoreSection.appendChild(findingsHeading);
  const findingsList = el(doc, "ul", { id: "grex-health-findings-list", class: "grex-snapshot-list" });
  scoreSection.appendChild(findingsList);

  const stagedFixCard = el(doc, "article", { id: "grex-staged-fix-card", class: "grex-blast-card" });
  scoreSection.appendChild(stagedFixCard);

  const historyHeading = el(doc, "h4", {}, "Recent Audit Runs");
  scoreSection.appendChild(historyHeading);
  const historyList = el(doc, "ul", { id: "grex-audit-history-list", class: "grex-snapshot-list" });
  scoreSection.appendChild(historyList);

  studio.appendChild(scoreSection);

  // --- 2. Persistent Site Memory (grex_site_memory) Panel ---
  const memSection = el(doc, "section", { class: "groxy-card", "aria-labelledby": "grex-memory-heading" });
  const memH3 = el(doc, "h3", { id: "grex-memory-heading", class: "grex-heading-icon" });
  memH3.appendChild(createGrexIcon("memory", { doc, className: "grex-icon-inline" }));
  memH3.appendChild(doc.createTextNode(" 2. Persistent Brand & Content Memory (grex_site_memory)"));
  memSection.appendChild(memH3);

  const memForm = el(doc, "form", { id: "grex-memory-form" });
  const memFieldset = el(doc, "fieldset", { class: "groxy-fieldset" });
  memFieldset.appendChild(el(doc, "legend", {}, "Record Brand Voice, Palette, Structure, or Audit Decision"));

  const catP = el(doc, "p", { class: "groxy-field" });
  catP.appendChild(el(doc, "label", { for: "grex-mem-category" }, "Memory Category"));
  const catSel = el(doc, "select", { id: "grex-mem-category", name: "category" });
  for (const cat of MEMORY_CATEGORIES) {
    catSel.appendChild(el(doc, "option", { value: cat }, cat));
  }
  catP.appendChild(catSel);
  memFieldset.appendChild(catP);

  const keyP = el(doc, "p", { class: "groxy-field" });
  keyP.appendChild(el(doc, "label", { for: "grex-mem-key" }, "Memory Key"));
  const keyInput = el(doc, "input", { id: "grex-mem-key", name: "memory_key", type: "text", placeholder: "primary_brand_voice" });
  keyP.appendChild(keyInput);
  memFieldset.appendChild(keyP);

  const sumP = el(doc, "p", { class: "groxy-field" });
  sumP.appendChild(el(doc, "label", { for: "grex-mem-summary" }, "Summary Rule"));
  const sumInput = el(doc, "textarea", { id: "grex-mem-summary", name: "summary_text", rows: "2", placeholder: "Direct plain-English tone; avoid generic hype buzzwords." });
  sumP.appendChild(sumInput);
  memFieldset.appendChild(sumP);

  const confP = el(doc, "p", { class: "groxy-field" });
  confP.appendChild(el(doc, "label", { for: "grex-mem-confidence" }, "Confidence (Basis Points 0..10000)"));
  const confInput = el(doc, "input", { id: "grex-mem-confidence", name: "confidence_bps", type: "number", min: "0", max: "10000", step: "1", value: "9500" });
  confP.appendChild(confInput);
  memFieldset.appendChild(confP);

  const pinP = el(doc, "p", { class: "groxy-field" });
  const pinChk = el(doc, "input", { id: "grex-mem-pinned", name: "is_pinned", type: "checkbox", checked: "checked" });
  pinP.appendChild(pinChk);
  pinP.appendChild(el(doc, "label", { for: "grex-mem-pinned" }, "Pin memory rule across future audits"));
  memFieldset.appendChild(pinP);

  memForm.appendChild(memFieldset);

  const memBtns = el(doc, "p", { class: "groxy-actions" });
  const saveMemBtn = el(doc, "button", { id: "grex-mem-save-btn", type: "submit", class: "groxy-btn" }, "Save Site Memory");
  const syncMemBtn = el(doc, "button", { id: "grex-mem-sync-btn", type: "button", class: "groxy-btn groxy-btn-secondary" }, "Sync From Workspace");
  memBtns.appendChild(saveMemBtn);
  memBtns.appendChild(syncMemBtn);
  memForm.appendChild(memBtns);
  memSection.appendChild(memForm);

  const memErrBox = el(doc, "p", { id: "grex-memory-error", class: "groxy-error", role: "alert" });
  memSection.appendChild(memErrBox);

  const memList = el(doc, "ul", { id: "grex-memory-list", class: "grex-snapshot-list" });
  memSection.appendChild(memList);

  studio.appendChild(memSection);
  root.appendChild(studio);

  // --- Reactive Renders ---
  const disposeAuditEffect = effect(() => {
    setSafeText(auditErrBox, auditErrSig.get() || "");
    const run = latestAuditSig.get();
    if (!run) {
      updateProgressRing(healthRing, 0);
      setSafeText(ringCaption, "Run a scheduled audit to compute your 6-pillar 0-100 scorecard.");
      clearEl(pillarGrid);
      for (const p of SIX_PILLARS) {
        const li = el(doc, "li", { class: "grex-pillar-item" });
        li.appendChild(el(doc, "strong", {}, p.label));
        li.appendChild(el(doc, "progress", { class: "grex-pillar-progress", max: String(p.max), value: "0" }));
        li.appendChild(el(doc, "span", { class: "groxy-muted" }, `0 / ${p.max}`));
        pillarGrid.appendChild(li);
      }
      clearEl(findingsList);
      findingsList.appendChild(el(doc, "li", { class: "groxy-muted" }, "No findings loaded yet."));
    } else {
      updateProgressRing(healthRing, run.total_score);
      setSafeText(
        ringCaption,
        `Score: ${run.total_score}/100 (Grade ${run.grade}, Delta ${run.delta_score >= 0 ? "+" : ""}${run.delta_score}) — Fence #${run.fence_token} by ${run.worker_id}`
      );
      clearEl(pillarGrid);
      const pillars = Array.isArray(run.pillar_scores) ? run.pillar_scores : [];
      for (const p of pillars) {
        const li = el(doc, "li", { class: "grex-pillar-item" });
        li.appendChild(el(doc, "strong", {}, p.label));
        li.appendChild(el(doc, "progress", { class: "grex-pillar-progress", max: String(p.max_score), value: String(p.score) }));
        li.appendChild(el(doc, "span", {}, `${p.score} / ${p.max_score}`));
        pillarGrid.appendChild(li);
      }
      clearEl(findingsList);
      const fList = Array.isArray(run.findings) ? run.findings : [];
      if (fList.length === 0) {
        findingsList.appendChild(el(doc, "li", { class: "grex-severity-safe" }, "All 6 pillars passed with zero open findings."));
      } else {
        for (const f of fList) {
          const li = el(doc, "li", { class: "grex-finding-item" });
          li.appendChild(el(doc, "strong", {}, `[${String(f.severity || "info").toUpperCase()}] ${f.pillar}: `));
          li.appendChild(el(doc, "span", {}, `${f.plain_english_summary} (+${f.estimated_score_gain} pts) `));
          if (f.fixable) {
            const fixBtn = el(
              doc,
              "button",
              { type: "button", class: "groxy-btn groxy-btn-secondary", "data-preview-fix-id": f.finding_id },
              "Preview & Fix"
            );
            fixBtn.addEventListener("click", () => {
              void previewFindingFix(f.finding_id);
            });
            li.appendChild(fixBtn);
          }
          findingsList.appendChild(li);
        }
      }
    }

    clearEl(historyList);
    const runs = historyRunsSig.get();
    if (!runs || runs.length === 0) {
      historyList.appendChild(el(doc, "li", { class: "groxy-muted" }, "No audit runs recorded yet."));
    } else {
      for (const r of runs) {
        historyList.appendChild(
          el(doc, "li", {}, `${r.audit_id} — ${r.total_score}/100 (${r.grade}) | fence=${r.fence_token} | trigger=${r.trigger_kind}`)
        );
      }
    }
  });

  const disposeFixEffect = effect(() => {
    clearEl(stagedFixCard);
    const staged = stagedFixSig.get();
    if (!staged) {
      stagedFixCard.appendChild(el(doc, "p", { class: "groxy-muted" }, "Click Preview & Fix on any finding to stage a Milestone 3B sandbox-verified fix."));
      return;
    }
    stagedFixCard.appendChild(
      el(
        doc,
        "p",
        {},
        `Staged Fix ${staged.build_id} (${staged.severity}) — Projected Score: ${staged.current_total_score} -> ${staged.projected_total_score} (${staged.projected_grade})`
      )
    );
    if (staged.apply_eligible && staged.approval_token) {
      const applyFixBtn = el(
        doc,
        "button",
        { id: "grex-apply-staged-fix-btn", type: "button", class: "groxy-btn" },
        "Approve & Apply Fix"
      );
      applyFixBtn.addEventListener("click", () => {
        void applyStagedFindingFix();
      });
      stagedFixCard.appendChild(applyFixBtn);
    }
  });

  const disposeMemEffect = effect(() => {
    setSafeText(memErrBox, memoryErrSig.get() || "");
    clearEl(memList);
    const mems = memoriesSig.get();
    if (!mems || mems.length === 0) {
      memList.appendChild(el(doc, "li", { class: "groxy-muted" }, "No grex_site_memory entries stored yet."));
      return;
    }
    for (const m of mems) {
      const li = el(doc, "li", { class: "grex-memory-item" });
      li.appendChild(
        el(doc, "strong", {}, `[${m.category}] ${m.memory_key}${m.is_pinned ? " [PINNED]" : ""} (${m.confidence_bps} bps): `)
      );
      li.appendChild(el(doc, "span", {}, `${m.summary_text} `));
      const pinToggleBtn = el(
        doc,
        "button",
        { type: "button", class: "groxy-btn groxy-btn-secondary", "data-pin-memory": m.memory_id },
        m.is_pinned ? "Unpin" : "Pin"
      );
      pinToggleBtn.addEventListener("click", () => void togglePinMemory(m.memory_id, !m.is_pinned));
      const delBtn = el(
        doc,
        "button",
        { type: "button", class: "groxy-btn groxy-btn-secondary", "data-delete-memory": m.memory_id },
        "Delete"
      );
      delBtn.addEventListener("click", () => void deleteMemory(m.memory_id));
      li.appendChild(pinToggleBtn);
      li.appendChild(delBtn);
      memList.appendChild(li);
    }
  });

  const disposeTickerEffect = effect(() => {
    setSafeText(tickerBtn, tickerRunningSig.get() ? "Stop Background Ticker" : "Start Background Ticker");
  });

  // --- API Actions ---
  async function runScheduledAudit(options = {}) {
    try {
      auditErrSig.set("");
      const resp = await fetchFn("/api/grex/audits/run-scheduled", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify({
          schedule_id: options.schedule_id || "default-daily",
          cadence: options.cadence || cadenceSel.value || "daily",
          worker_id: options.worker_id || workerInput.value || "studio-worker-1",
          due_only: Boolean(options.due_only),
          ticker_poll: Boolean(options.ticker_poll),
          force: options.force !== undefined ? Boolean(options.force) : !options.due_only,
          audit_target: options.audit_target,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || data.ok === false) {
        throw new HealthMemoryError(data.code || "AUDIT_FAILED", data.error || `HTTP ${resp.status}`, resp.status);
      }
      if (data.audit) {
        latestAuditSig.set(data.audit);
      }
      if (data.schedule) {
        schedulesSig.set([data.schedule]);
      }
      await refreshAudits();
      return data;
    } catch (err) {
      auditErrSig.set(err.message);
      return null;
    }
  }

  async function refreshAudits() {
    if (typeof fetchFn !== "function") return null;
    try {
      const [latResp, histResp] = await Promise.all([
        fetchFn("/api/grex/audits/latest", { method: "GET" }),
        fetchFn("/api/grex/audits/history?limit=15", { method: "GET" }),
      ]);
      const latData = await latResp.json();
      const histData = await histResp.json();
      if (latResp.ok && latData.audit) {
        latestAuditSig.set(latData.audit);
      }
      if (latResp.ok && Array.isArray(latData.schedules)) {
        schedulesSig.set(latData.schedules);
      }
      if (histResp.ok && Array.isArray(histData.runs)) {
        historyRunsSig.set(histData.runs);
      }
      return latData;
    } catch {
      return null;
    }
  }

  async function previewFindingFix(findingId) {
    try {
      auditErrSig.set("");
      const resp = await fetchFn(`/api/grex/audits/findings/${encodeURIComponent(findingId)}/preview-fix`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify({}),
      });
      const data = await resp.json();
      if (!resp.ok || data.ok === false) {
        throw new HealthMemoryError(data.code || "PREVIEW_FIX_FAILED", data.error || `HTTP ${resp.status}`, resp.status);
      }
      stagedFixSig.set(data);
      return data;
    } catch (err) {
      auditErrSig.set(err.message);
      return null;
    }
  }

  async function applyStagedFindingFix() {
    const staged = stagedFixSig.peek();
    if (!staged || !staged.build_id || !staged.approval_token) return null;
    try {
      auditErrSig.set("");
      const resp = await fetchFn("/api/grex/build/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify({
          build_id: staged.build_id,
          approval_token: staged.approval_token,
          payload_sha256: staged.payload_sha256,
          risk_acknowledged: Boolean(staged.requires_risk_acknowledgement),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || data.ok === false) {
        throw new HealthMemoryError(data.code || "APPLY_FIX_FAILED", data.error || `HTTP ${resp.status}`, resp.status);
      }
      stagedFixSig.set({ ...staged, status: "applied", approval_token: "" });
      return data;
    } catch (err) {
      auditErrSig.set(err.message);
      return null;
    }
  }

  async function refreshMemories() {
    if (typeof fetchFn !== "function") return [];
    try {
      const resp = await fetchFn("/api/grex/memory", { method: "GET" });
      const data = await resp.json();
      if (resp.ok && Array.isArray(data.memories)) {
        memoriesSig.set(data.memories);
        return data.memories;
      }
    } catch {
      // Ignore offline errors
    }
    return [];
  }

  async function saveMemory(overrideInput = null) {
    try {
      memoryErrSig.set("");
      const validated = validateMemoryInput(
        overrideInput || {
          category: catSel.value,
          memory_key: keyInput.value,
          summary_text: sumInput.value,
          confidence_bps: confInput.value,
          is_pinned: pinChk.checked,
        }
      );
      const resp = await fetchFn("/api/grex/memory", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify(validated),
      });
      const data = await resp.json();
      if (!resp.ok || data.ok === false) {
        throw new HealthMemoryError(data.code || "MEMORY_SAVE_FAILED", data.error || `HTTP ${resp.status}`, resp.status);
      }
      await refreshMemories();
      return data;
    } catch (err) {
      memoryErrSig.set(err.message);
      return null;
    }
  }

  async function syncMemories() {
    try {
      memoryErrSig.set("");
      const resp = await fetchFn("/api/grex/memory/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify({}),
      });
      const data = await resp.json();
      if (!resp.ok || data.ok === false) {
        throw new HealthMemoryError(data.code || "MEMORY_SYNC_FAILED", data.error || `HTTP ${resp.status}`, resp.status);
      }
      if (Array.isArray(data.memories)) {
        memoriesSig.set(data.memories);
      }
      return data;
    } catch (err) {
      memoryErrSig.set(err.message);
      return null;
    }
  }

  async function togglePinMemory(memoryId, isPinned) {
    try {
      const resp = await fetchFn(`/api/grex/memory/${encodeURIComponent(memoryId)}/pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify({ is_pinned: Boolean(isPinned) }),
      });
      if (resp.ok) {
        await refreshMemories();
      }
    } catch (err) {
      memoryErrSig.set(err.message);
    }
  }

  async function deleteMemory(memoryId) {
    try {
      const resp = await fetchFn(`/api/grex/memory/${encodeURIComponent(memoryId)}`, {
        method: "DELETE",
        headers: { "X-CSRF-Token": readCsrf(doc, csrfToken) },
      });
      if (resp.ok) {
        await refreshMemories();
      }
    } catch (err) {
      memoryErrSig.set(err.message);
    }
  }

  function startTicker(customMs = tickIntervalMs) {
    stopTicker();
    tickerRunningSig.set(true);
    tickerHandle = intervalFn(() => {
      void runScheduledAudit({ due_only: true, ticker_poll: true, force: false });
    }, Math.max(50, Number(customMs) || 60000));
  }

  function stopTicker() {
    if (tickerHandle !== null) {
      clearIntervalFn(tickerHandle);
      tickerHandle = null;
    }
    tickerRunningSig.set(false);
  }

  schedControls.addEventListener("submit", (e) => {
    e.preventDefault();
    void runScheduledAudit({ force: true });
  });
  refreshAuditBtn.addEventListener("click", () => {
    void refreshAudits();
    void refreshMemories();
  });
  tickerBtn.addEventListener("click", () => {
    if (tickerRunningSig.peek()) {
      stopTicker();
    } else {
      startTicker();
    }
  });
  memForm.addEventListener("submit", (e) => {
    e.preventDefault();
    void saveMemory();
  });
  syncMemBtn.addEventListener("click", () => {
    void syncMemories();
  });

  return {
    section: studio,
    runScheduledAudit,
    refreshAudits,
    previewFindingFix,
    applyStagedFindingFix,
    refreshMemories,
    saveMemory,
    syncMemories,
    togglePinMemory,
    deleteMemory,
    startTicker,
    stopTicker,
    getState() {
      return {
        latestAudit: latestAuditSig.peek(),
        historyRuns: historyRunsSig.peek(),
        schedules: schedulesSig.peek(),
        stagedFix: stagedFixSig.peek(),
        memories: memoriesSig.peek(),
        tickerRunning: tickerRunningSig.peek(),
      };
    },
    dispose() {
      stopTicker();
      disposeAuditEffect();
      disposeFixEffect();
      disposeMemEffect();
      disposeTickerEffect();
      studio.parentNode?.removeChild(studio);
    },
  };
}
