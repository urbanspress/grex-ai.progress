// What this file does: Provides the Milestone 3B Ask Your Stack diagnostician, Blast-Radius & Feature-Loss warning card, 0%-100% SSE build progress stream, offline palette extractor, and 1-click SHA-256 snapshot restore UI.
// What happens if deleted: Grex AI loses its system-aware stack diagnostician, pre-apply blast-radius safety card, live SSE progress ring, palette extractor, and 1-click snapshot restore panel.

import { computed, effect, setSafeText, signal } from "./grex.js";
import { createGrexIcon, createProgressRing, updateProgressRing } from "./icons.js";

export const GROXY_VERSION = "1.8.0";
export const STACK_BUILDER_VERSION = "1.10.0";

export const SSE_BUILD_STAGES = Object.freeze([
  { percent: 0, stage: "stack_inspect", label: "Inspecting 4-Layer Stack Graph" },
  { percent: 15, stage: "synthesize_diff", label: "Synthesizing Candidate Diff" },
  { percent: 35, stage: "blast_radius", label: "Computing Blast-Radius & Feature-Loss Report" },
  { percent: 55, stage: "sandbox_dry_run", label: "Running Sandboxed Dry-Run (grab check + go test + DOM/WCAG)" },
  { percent: 75, stage: "snapshot_sha256", label: "Writing & Verifying Pre-Mutation SHA-256 Snapshot Bundle" },
  { percent: 90, stage: "atomic_apply", label: "Atomic File Apply & Maintenance Migration Handoff" },
  { percent: 100, stage: "verified_complete", label: "Post-Apply Verification & Cache Invalidation Complete" },
]);

export class StackBuilderError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = "StackBuilderError";
    this.code = code;
    this.status = status;
  }
}

export function validateStackQuestionInput(rawQuestion) {
  const q = String(rawQuestion ?? "").trim();
  if (!q) {
    throw new StackBuilderError("STACK_QUESTION_REQUIRED", "Enter a plain-English architecture question.", 400);
  }
  if (q.length > 2000) {
    throw new StackBuilderError("STACK_QUESTION_TOO_LONG", "Question must be 2000 characters or fewer.", 400);
  }
  return q;
}

export function validateBuildPlanInput(input = {}) {
  const prompt = String(input.prompt ?? "").trim();
  const proposed = Array.isArray(input.proposed_files) ? input.proposed_files : [];
  if (!prompt && proposed.length === 0) {
    throw new StackBuilderError("PLAN_INPUT_REQUIRED", "Provide a feature prompt or candidate files.", 400);
  }
  return {
    prompt,
    proposed_files: proposed,
    target_slot: String(input.target_slot || "home").trim() || "home",
  };
}

/**
 * Parse standard text/event-stream payloads deterministically into structured SSE frames.
 * @param {string} rawText
 * @returns {Array<{ id: string, event: string, data: any, rawData: string }>}
 */
export function parseSseFrames(rawText) {
  const normalized = String(rawText ?? "").replace(/\r\n?/g, "\n");
  const blocks = normalized.split("\n\n");
  const frames = [];
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    let id = "";
    let event = "message";
    const dataLines = [];
    for (const line of trimmed.split("\n")) {
      if (line.startsWith(":")) continue;
      const colonIdx = line.indexOf(":");
      const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
      let val = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
      if (val.startsWith(" ")) val = val.slice(1);
      if (field === "id") id = val;
      else if (field === "event") event = val || "message";
      else if (field === "data") dataLines.push(val);
    }
    const rawData = dataLines.join("\n");
    let data = rawData;
    if (rawData) {
      try {
        data = JSON.parse(rawData);
      } catch {
        data = rawData;
      }
    }
    frames.push({ id, event, data, rawData });
  }
  return frames;
}

function el(doc, tag, attrs = {}, text = "") {
  if (String(tag).toLowerCase() === "div") {
    throw new Error("Wrapper <div> elements are strictly forbidden in Grex AI.");
  }
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "style") {
      throw new Error("Inline style=\"\" attributes are strictly forbidden in Grex AI.");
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

function bytesToBase64(bytes) {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function severityCssClass(severity) {
  const s = String(severity || "").toLowerCase();
  if (s === "safe") return "grex-severity-safe";
  if (s === "caution") return "grex-severity-caution";
  if (s === "high-risk") return "grex-severity-high-risk";
  return "grex-severity-blocked";
}

function renderStringList(doc, ulNode, items, emptyText) {
  clearEl(ulNode);
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) {
    ulNode.appendChild(el(doc, "li", { class: "groxy-muted" }, emptyText));
    return;
  }
  for (const item of list) {
    ulNode.appendChild(el(doc, "li", {}, String(item)));
  }
}

/**
 * Audit the mounted Milestone 3B UI subtree for house-standard compliance.
 */
export function auditStackBuilderUi(root, doc) {
  const all = [root, ...(typeof root._collectDescendants === "function" ? root._collectDescendants([]) : Array.from(root.querySelectorAll("*")))];
  let inlineStyleCount = 0;
  for (const node of all) {
    if (typeof node.hasAttribute === "function" && node.hasAttribute("style")) {
      inlineStyleCount += 1;
    }
  }
  const ring = root.querySelector("#grex-build-ring");
  return {
    divCount: root.querySelectorAll("div").length,
    innerHTMLWriteCount: doc ? doc["innerHTMLWriteCount"] : 0,
    inlineStyleCount,
    hasProgressRing: Boolean(ring && ring.getAttribute("role") === "progressbar"),
    progressValue: ring ? ring.getAttribute("aria-valuenow") : null,
  };
}

/**
 * Mount the Milestone 3B Ask Your Stack, Blast-Radius Warning, 0%-100% SSE Stream,
 * Brand Palette Extractor, and 1-Click SHA-256 Snapshot Restore studio into `root`.
 */
export function mountStackBuilderStudio({
  root,
  document: doc = globalThis.document,
  csrfToken = "",
  fetchFn = globalThis.fetch,
  eventSourceFactory = null,
} = {}) {
  if (!root || !doc) {
    throw new TypeError("mountStackBuilderStudio requires root and document.");
  }

  const stackAnswerSig = signal(null);
  const stackErrSig = signal("");
  const stagedPlanSig = signal(null);
  const planErrSig = signal("");
  const riskAckSig = signal(false);
  const buildProgressSig = signal({ percent: 0, status: "idle", label: "Ready to stage a verified build.", stage: "idle" });
  const paletteResultSig = signal(null);
  const paletteErrSig = signal("");
  const snapshotsSig = signal([]);
  const snapshotStatusSig = signal(null);
  const selectedImageBase64Sig = signal("");

  const studio = el(doc, "section", {
    id: "grex-stack-builder-studio",
    class: "groxy-card grex-stack-studio",
    "aria-labelledby": "grex-stack-heading",
  });

  const header = el(doc, "header", { class: "grex-stack-header" });
  const h2 = el(doc, "h2", { id: "grex-stack-heading", class: "grex-heading-icon" });
  h2.appendChild(createGrexIcon("stack", { doc, className: "grex-icon-inline" }));
  h2.appendChild(doc.createTextNode(" Ask Your Stack, Blast-Radius Gate & Safe Live Builder"));
  header.appendChild(h2);
  header.appendChild(
    el(
      doc,
      "p",
      { class: "groxy-muted" },
      "Read-only 4-layer stack diagnostics, mandatory plain-English blast-radius warnings, isolated sandbox dry-runs, live 0%->100% SSE streaming, offline WCAG palette extraction, and 1-click SHA-256 snapshot restore."
    )
  );
  studio.appendChild(header);

  // --- 1. Ask Your Stack Panel ---
  const askSection = el(doc, "section", { class: "groxy-card", "aria-labelledby": "grex-ask-heading" });
  const askH3 = el(doc, "h3", { id: "grex-ask-heading", class: "grex-heading-icon" });
  askH3.appendChild(createGrexIcon("shield", { doc, className: "grex-icon-inline" }));
  askH3.appendChild(doc.createTextNode(" 1. \"Ask Your Stack\" Multi-Layer Diagnostician (Read-Only)"));
  askSection.appendChild(askH3);

  const askForm = el(doc, "form", { id: "grex-stack-ask-form" });
  const askField = el(doc, "p", { class: "groxy-field" });
  askField.appendChild(el(doc, "label", { for: "grex-stack-question" }, "Ask a plain-English question about your live stack"));
  const askInput = el(doc, "input", {
    id: "grex-stack-question",
    name: "question",
    type: "text",
    placeholder: "Is my system built for subscription handling?",
    value: "Is my system built for subscription handling?",
  });
  askField.appendChild(askInput);
  askForm.appendChild(askField);

  const presetRow = el(doc, "p", { class: "groxy-actions" });
  for (const [labelText, questionText] of [
    ["Check Subscriptions", "Is my system built for subscription handling?"],
    ["Check Commerce Math", "Is my commerce schema exact-math ready?"],
    ["Check Auth Security", "Is my system built for secure authentication?"],
  ]) {
    const qBtn = el(doc, "button", { type: "button", class: "groxy-btn groxy-btn-secondary" }, labelText);
    qBtn.addEventListener("click", () => {
      askInput.value = questionText;
    });
    presetRow.appendChild(qBtn);
  }
  const askSubmitBtn = el(doc, "button", { id: "grex-stack-ask-btn", type: "submit", class: "groxy-btn" }, "Inspect Stack (Read-Only)");
  presetRow.appendChild(askSubmitBtn);
  askForm.appendChild(presetRow);
  askSection.appendChild(askForm);

  const askErrEl = el(doc, "p", { id: "grex-stack-ask-error", role: "alert", class: "groxy-muted" });
  askSection.appendChild(askErrEl);
  const askOutput = el(doc, "article", { id: "grex-stack-answer-card", class: "grex-blast-card", "aria-live": "polite" });
  askSection.appendChild(askOutput);
  studio.appendChild(askSection);

  // --- 2. Mandatory Blast-Radius & Feature-Loss Warning Card ---
  const planSection = el(doc, "section", { class: "groxy-card", "aria-labelledby": "grex-plan-heading" });
  const planH3 = el(doc, "h3", { id: "grex-plan-heading", class: "grex-heading-icon" });
  planH3.appendChild(createGrexIcon("warn", { doc, className: "grex-icon-inline" }));
  planH3.appendChild(doc.createTextNode(" 2. Blast-Radius Warning & Sandboxed Dry-Run Gate"));
  planSection.appendChild(planH3);

  const planForm = el(doc, "form", { id: "grex-stack-plan-form" });
  const promptField = el(doc, "p", { class: "groxy-field" });
  promptField.appendChild(el(doc, "label", { for: "grex-stack-prompt" }, "Describe what you want Grex AI to build or fix"));
  const promptInput = el(doc, "textarea", {
    id: "grex-stack-prompt",
    name: "prompt",
    rows: "3",
    placeholder: "Add recurring membership plans and a semantic subscriber portal",
  });
  promptField.appendChild(promptInput);
  planForm.appendChild(promptField);

  const slotField = el(doc, "p", { class: "groxy-field" });
  slotField.appendChild(el(doc, "label", { for: "grex-stack-slot" }, "Target Builder / Workspace Slot"));
  const slotSelect = el(doc, "select", { id: "grex-stack-slot", name: "target_slot" });
  for (const slotVal of ["home", "single", "archive", "part:header", "part:footer"]) {
    slotSelect.appendChild(el(doc, "option", { value: slotVal }, slotVal));
  }
  slotField.appendChild(slotSelect);
  planForm.appendChild(slotField);

  const planActions = el(doc, "p", { class: "groxy-actions" });
  const planBtn = el(doc, "button", { id: "grex-stack-plan-btn", type: "submit", class: "groxy-btn" }, "Analyze Blast-Radius & Run Sandbox Dry-Run");
  planActions.appendChild(planBtn);
  planForm.appendChild(planActions);
  planSection.appendChild(planForm);

  const planErrEl = el(doc, "p", { id: "grex-stack-plan-error", role: "alert", class: "groxy-muted" });
  planSection.appendChild(planErrEl);

  const blastCard = el(doc, "article", { id: "grex-blast-radius-card", class: "grex-blast-card", "aria-live": "polite" });
  planSection.appendChild(blastCard);

  const riskRow = el(doc, "p", { id: "grex-risk-ack-row", class: "groxy-toggle-row" });
  const riskChk = el(doc, "input", { id: "grex-risk-ack", type: "checkbox" });
  riskChk.addEventListener("change", () => riskAckSig.set(Boolean(riskChk.checked)));
  riskRow.appendChild(riskChk);
  riskRow.appendChild(el(doc, "label", { for: "grex-risk-ack" }, "I reviewed the High-Risk blast-radius warnings and want to proceed behind a SHA-256 snapshot."));
  riskRow.hidden = true;
  planSection.appendChild(riskRow);

  const applyRow = el(doc, "p", { class: "groxy-actions" });
  const applyBtn = el(doc, "button", { id: "grex-stack-apply-btn", type: "button", class: "groxy-btn groxy-btn-approve" }, "Approve & Stream Live Build");
  applyBtn.disabled = true;
  applyRow.appendChild(applyBtn);
  planSection.appendChild(applyRow);
  studio.appendChild(planSection);

  // --- 3. Live 0% -> 100% SSE Stream, Brand Palette Extractor & 1-Click SHA-256 Restore ---
  const opsGrid = el(doc, "section", { class: "groxy-grid-2", "aria-label": "Build Progress, Palette Extractor, and Snapshot Restore" });

  // 3A. Live SSE Stream Card
  const streamCard = el(doc, "article", { class: "groxy-card", "aria-labelledby": "grex-stream-heading" });
  const streamH3 = el(doc, "h3", { id: "grex-stream-heading", class: "grex-heading-icon" });
  streamH3.appendChild(createGrexIcon("play", { doc, className: "grex-icon-inline" }));
  streamH3.appendChild(doc.createTextNode(" 3. Live 0% -> 100% SSE Build Stream"));
  streamCard.appendChild(streamH3);

  const ringWrap = el(doc, "figure", { class: "grex-ring-wrap" });
  const ringSvg = createProgressRing({ doc, id: "grex-build-ring", percent: 0, label: "Live Grex AI build progress" });
  ringWrap.appendChild(ringSvg);
  const ringCaption = el(doc, "figcaption", { id: "grex-build-stage-label", class: "groxy-muted" }, "Ready to stage a verified build.");
  ringWrap.appendChild(ringCaption);
  streamCard.appendChild(ringWrap);

  const stageList = el(doc, "ol", { id: "grex-build-stages", class: "grex-stage-list" });
  streamCard.appendChild(stageList);
  opsGrid.appendChild(streamCard);

  // 3B. Offline Brand Palette Extractor + 1-Click SHA-256 Snapshot Restore Card
  const toolsCard = el(doc, "article", { class: "groxy-card", "aria-labelledby": "grex-palette-heading" });
  const palH3 = el(doc, "h3", { id: "grex-palette-heading", class: "grex-heading-icon" });
  palH3.appendChild(createGrexIcon("palette", { doc, className: "grex-icon-inline" }));
  palH3.appendChild(doc.createTextNode(" 4. Brand Palette Extractor & 1-Click SHA-256 Restore"));
  toolsCard.appendChild(palH3);

  const palForm = el(doc, "form", { id: "grex-palette-form" });
  const fileField = el(doc, "p", { class: "groxy-field" });
  fileField.appendChild(el(doc, "label", { for: "grex-palette-file" }, "Upload UI Screenshot (PNG, JPEG, or WebP)"));
  const palFileInput = el(doc, "input", {
    id: "grex-palette-file",
    type: "file",
    accept: "image/png,image/jpeg,image/webp",
  });
  fileField.appendChild(palFileInput);
  palForm.appendChild(fileField);

  const aaaRow = el(doc, "p", { class: "groxy-toggle-row" });
  const aaaChk = el(doc, "input", { id: "grex-palette-aaa", type: "checkbox" });
  aaaRow.appendChild(aaaChk);
  aaaRow.appendChild(el(doc, "label", { for: "grex-palette-aaa" }, "Target strict WCAG AAA (>= 7.0:1) contrast tokens"));
  palForm.appendChild(aaaRow);

  const palBtns = el(doc, "p", { class: "groxy-actions" });
  const palPreviewBtn = el(doc, "button", { id: "grex-palette-btn", type: "submit", class: "groxy-btn" }, "Extract WCAG Palette");
  const palApplyBtn = el(doc, "button", { id: "grex-palette-apply-btn", type: "button", class: "groxy-btn groxy-btn-secondary" }, "Write tokens.css (Snapshot Protected)");
  palBtns.appendChild(palPreviewBtn);
  palBtns.appendChild(palApplyBtn);
  palForm.appendChild(palBtns);
  toolsCard.appendChild(palForm);

  const palErrEl = el(doc, "p", { id: "grex-palette-error", role: "alert", class: "groxy-muted" });
  toolsCard.appendChild(palErrEl);
  const palOut = el(doc, "pre", { id: "grex-palette-output", class: "groxy-diff-value", "aria-live": "polite" });
  toolsCard.appendChild(palOut);

  const snapHeader = el(doc, "h4", { id: "grex-snapshots-heading", class: "grex-heading-icon" });
  snapHeader.appendChild(createGrexIcon("restore", { doc, className: "grex-icon-inline" }));
  snapHeader.appendChild(doc.createTextNode(" Pre-Mutation SHA-256 Snapshots"));
  toolsCard.appendChild(snapHeader);

  const snapActions = el(doc, "p", { class: "groxy-actions" });
  const refreshSnapsBtn = el(doc, "button", { id: "grex-snapshots-refresh-btn", type: "button", class: "groxy-btn groxy-btn-secondary" }, "Refresh SHA-256 Snapshots");
  snapActions.appendChild(refreshSnapsBtn);
  toolsCard.appendChild(snapActions);

  const snapStatusEl = el(doc, "p", { id: "grex-snapshot-status", role: "status", "aria-live": "polite", class: "groxy-muted" });
  toolsCard.appendChild(snapStatusEl);
  const snapList = el(doc, "ul", { id: "grex-snapshots-list", class: "grex-snapshot-list" });
  toolsCard.appendChild(snapList);

  opsGrid.appendChild(toolsCard);
  studio.appendChild(opsGrid);
  root.appendChild(studio);

  // --- Effects ---
  const disposeAsk = effect(() => {
    const err = stackErrSig.get();
    setSafeText(askErrEl, err);
    askErrEl.className = err ? "groxy-alert-danger" : "groxy-muted";
    const ans = stackAnswerSig.get();
    clearEl(askOutput);
    if (!ans) {
      askOutput.appendChild(el(doc, "p", { class: "groxy-muted" }, "Run a read-only stack inspection to view ready layers, missing tables/routes, and fix steps."));
      return;
    }
    const qa = ans.question_answer || ans;
    const verdict = qa.verdict || "Partial";
    const badgeCls = verdict === "Ready" ? "groxy-status-pill groxy-status-pass" : verdict === "Partial" ? "groxy-status-pill groxy-status-warning" : "groxy-status-pill groxy-status-error";
    const topP = el(doc, "p", {});
    topP.appendChild(el(doc, "span", { class: badgeCls }, `Verdict: ${verdict}`));
    topP.appendChild(doc.createTextNode(` Domain: ${qa.domain || "overall_stack"} (${ans.mcp_source || "grab_inspect_stack"})`));
    askOutput.appendChild(topP);

    askOutput.appendChild(el(doc, "h4", {}, "Present Capabilities"));
    const presUl = el(doc, "ul", {});
    renderStringList(doc, presUl, qa.present_capabilities, "None detected for this domain yet.");
    askOutput.appendChild(presUl);

    askOutput.appendChild(el(doc, "h4", {}, "Missing Layers"));
    const missUl = el(doc, "ul", {});
    renderStringList(doc, missUl, qa.missing_layers, "Zero missing layers.");
    askOutput.appendChild(missUl);

    askOutput.appendChild(el(doc, "h4", {}, "Recommended Fix Plan"));
    const recUl = el(doc, "ul", {});
    renderStringList(doc, recUl, qa.recommended_plan, "Stack ready.");
    askOutput.appendChild(recUl);

    const stageBtn = el(doc, "button", { id: "grex-stack-stage-fix-btn", type: "button", class: "groxy-btn groxy-btn-secondary" }, "Stage Fix Plan in Blast-Radius Gate ->");
    stageBtn.addEventListener("click", () => {
      promptInput.value = `Fix missing ${qa.domain || "stack"} layers: ${(qa.missing_layers || []).join("; ") || "add semantic portal and paired migration"}`;
      promptInput.focus?.();
    });
    askOutput.appendChild(stageBtn);
  });

  const canApplyComputed = computed(() => {
    const plan = stagedPlanSig.get();
    if (!plan || !plan.apply_eligible || !plan.approval_token) return false;
    if (plan.severity === "High-Risk" && !riskAckSig.get()) return false;
    return true;
  });

  const disposePlan = effect(() => {
    const err = planErrSig.get();
    setSafeText(planErrEl, err);
    planErrEl.className = err ? "groxy-alert-danger" : "groxy-muted";

    const plan = stagedPlanSig.get();
    applyBtn.disabled = !canApplyComputed.get();
    clearEl(blastCard);
    if (!plan) {
      riskRow.hidden = true;
      blastCard.appendChild(el(doc, "p", { class: "groxy-muted" }, "No build staged yet. Every AI build or fix must pass Blast-Radius + Sandbox Dry-Run checks before execution."));
      return;
    }

    const br = plan.blast_radius_report || {};
    const sev = plan.severity || br.severity || "Caution";
    riskRow.hidden = sev !== "High-Risk";

    const badge = el(doc, "p", {});
    badge.appendChild(el(doc, "span", { class: `groxy-status-pill ${severityCssClass(sev)}` }, `Severity: ${sev}`));
    badge.appendChild(doc.createTextNode(` Apply Eligible: ${plan.apply_eligible ? "Yes" : "Blocked"} | Build ID: ${plan.build_id || ""}`));
    blastCard.appendChild(badge);
    blastCard.appendChild(el(doc, "p", {}, br.plain_english_summary || ""));

    blastCard.appendChild(el(doc, "h4", {}, "Affected Files & Tables"));
    const filesUl = el(doc, "ul", { id: "grex-blast-files" });
    renderStringList(doc, filesUl, br.affected_files, "No files touched.");
    blastCard.appendChild(filesUl);

    blastCard.appendChild(el(doc, "h4", {}, "Feature-Loss & Regression Warnings"));
    const warnUl = el(doc, "ul", { id: "grex-blast-warnings" });
    renderStringList(doc, warnUl, br.feature_loss_warnings, "Zero regression or feature-loss warnings detected.");
    blastCard.appendChild(warnUl);

    blastCard.appendChild(el(doc, "h4", {}, "Sandbox Dry-Run Checks (grab_dry_run_verify)"));
    const checksUl = el(doc, "ul", { id: "grex-dryrun-checks" });
    const checks = plan.dry_run_report?.checks || [];
    if (checks.length === 0) {
      checksUl.appendChild(el(doc, "li", { class: "groxy-muted" }, "Pending sandbox checks."));
    } else {
      for (const chk of checks) {
        const prefix = chk.skipped ? "[SKIP]" : chk.passed ? "[PASS]" : "[FAIL]";
        checksUl.appendChild(el(doc, "li", {}, `${prefix} ${chk.name}: ${chk.summary}`));
      }
    }
    blastCard.appendChild(checksUl);
    blastCard.appendChild(el(doc, "p", { class: "groxy-muted" }, `Rollback Plan: ${br.rollback_plan || "SHA-256 pre-mutation snapshot"}`));
  });

  const disposeProgress = effect(() => {
    const st = buildProgressSig.get();
    const pct = updateProgressRing(ringSvg, st.percent);
    setSafeText(ringCaption, `${pct}% — ${st.label || ""}`);
    clearEl(stageList);
    for (const stage of SSE_BUILD_STAGES) {
      const cls = pct >= stage.percent && st.status !== "idle"
        ? (pct === stage.percent && pct < 100 ? "grex-stage-active" : "grex-stage-done")
        : "grex-stage-pending";
      stageList.appendChild(el(doc, "li", { class: cls }, `${stage.percent}% — ${stage.label}`));
    }
  });

  const disposePalette = effect(() => {
    const err = paletteErrSig.get();
    setSafeText(palErrEl, err);
    palErrEl.className = err ? "groxy-alert-danger" : "groxy-muted";
    const pal = paletteResultSig.get();
    if (!pal) {
      setSafeText(palOut, "");
      return;
    }
    const pObj = pal.palette || pal;
    const summaryLines = [
      `Target: ${pObj.target_level || "AA"} | AA Pass: ${pObj.all_aa_pass ? "Yes" : "No"} | AAA Pass: ${pObj.all_aaa_pass ? "Yes" : "No"}`,
      `Light: primary=${pObj.light?.primary || ""} bg=${pObj.light?.background || ""} text=${pObj.light?.text || ""}`,
      `Dark:  primary=${pObj.dark?.primary || ""} bg=${pObj.dark?.background || ""} text=${pObj.dark?.text || ""}`,
      pal.written ? `Written to ${pal.target} (Snapshot: ${pal.snapshot?.snapshot_id || ""})` : "Preview only (click Write tokens.css to save behind SHA-256 snapshot).",
      "",
      pObj.tokens_css || "",
    ];
    setSafeText(palOut, summaryLines.join("\n"));
  });

  const disposeSnapshots = effect(() => {
    const status = snapshotStatusSig.get();
    if (!status) {
      setSafeText(snapStatusEl, "");
      snapStatusEl.className = "groxy-muted";
    } else {
      setSafeText(snapStatusEl, status.message || "");
      snapStatusEl.className = status.ok ? "groxy-alert-pass" : "groxy-alert-danger";
    }

    const snaps = snapshotsSig.get() || [];
    clearEl(snapList);
    if (snaps.length === 0) {
      snapList.appendChild(el(doc, "li", { class: "groxy-muted" }, "No pre-mutation SHA-256 snapshots recorded yet."));
      return;
    }
    for (const snap of snaps) {
      const li = el(doc, "li", { class: "groxy-digest-item" });
      const fileCnt = Array.isArray(snap.files) ? snap.files.length : 0;
      li.appendChild(
        el(
          doc,
          "p",
          {},
          `${snap.snapshot_id} — ${snap.summary || "Pre-mutation snapshot"} (${fileCnt} file(s), .down.sql: ${snap.has_down_sql ? "Yes" : "No"})`
        )
      );
      const restoreBtn = el(
        doc,
        "button",
        { type: "button", class: "groxy-btn groxy-btn-secondary", "data-snapshot-restore": snap.snapshot_id },
        "Restore Pre-Mutation SHA-256 Snapshot"
      );
      restoreBtn.addEventListener("click", () => void restoreSnapshot(snap.snapshot_id, false));
      li.appendChild(restoreBtn);
      if (status?.driftSnapshotId === snap.snapshot_id) {
        const forceBtn = el(
          doc,
          "button",
          { type: "button", class: "groxy-btn groxy-btn-approve", "data-snapshot-force-restore": snap.snapshot_id },
          "Confirm Force Restore Over Manual Edits"
        );
        forceBtn.addEventListener("click", () => void restoreSnapshot(snap.snapshot_id, true));
        li.appendChild(forceBtn);
      }
      snapList.appendChild(li);
    }
  });

  // --- API Actions ---
  async function askStack(questionOverride) {
    try {
      const question = validateStackQuestionInput(questionOverride ?? askInput.value);
      stackErrSig.set("");
      if (typeof fetchFn !== "function") throw new StackBuilderError("NO_FETCH", "Fetch API unavailable.", 500);
      const resp = await fetchFn("/api/grex/stack/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify({ question }),
      });
      const data = await resp.json();
      if (!resp.ok || data.ok === false) {
        throw new StackBuilderError(data.code || "STACK_ASK_FAILED", data.error || `HTTP ${resp.status}`, resp.status);
      }
      stackAnswerSig.set(data);
      return data;
    } catch (err) {
      stackErrSig.set(err.message);
      return null;
    }
  }

  async function planBuild(overrideInput) {
    try {
      const body = validateBuildPlanInput(
        overrideInput || { prompt: promptInput.value, target_slot: slotSelect.value }
      );
      planErrSig.set("");
      riskAckSig.set(false);
      riskChk.checked = false;
      buildProgressSig.set({ percent: 15, status: "planning", label: "Computing Blast-Radius & Sandbox Dry-Run...", stage: "blast_radius" });
      if (typeof fetchFn !== "function") throw new StackBuilderError("NO_FETCH", "Fetch API unavailable.", 500);
      const resp = await fetchFn("/api/grex/stack/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify(body),
      });
      const data = await resp.json();
      if (!resp.ok || data.ok === false) {
        throw new StackBuilderError(data.code || "PLAN_FAILED", data.error || `HTTP ${resp.status}`, resp.status);
      }
      stagedPlanSig.set(data);
      buildProgressSig.set({
        percent: data.apply_eligible ? 55 : 35,
        status: data.status || "staged",
        label: data.apply_eligible ? "Sandbox Dry-Run Passed — Awaiting Human Approval" : "Blocked by Blast-Radius or Dry-Run Gate",
        stage: data.apply_eligible ? "sandbox_dry_run" : "blast_radius",
      });
      return data;
    } catch (err) {
      planErrSig.set(err.message);
      return null;
    }
  }

  async function streamBuildProgress(buildId) {
    const streamUrl = `/api/grex/build/stream?build_id=${encodeURIComponent(buildId)}`;
    if (typeof eventSourceFactory === "function") {
      return await new Promise((resolve) => {
        const es = eventSourceFactory(streamUrl);
        const onFrame = (ev) => {
          try {
            const payload = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
            buildProgressSig.set({
              percent: Number.parseInt(String(payload.percent ?? "0"), 10),
              status: payload.status || "applying",
              label: payload.label || "",
              stage: payload.stage || "",
            });
          } catch {
            // Ignore malformed SSE comment/ping frames
          }
        };
        es.addEventListener("progress", onFrame);
        es.addEventListener("complete", (ev) => {
          onFrame(ev);
          es.close?.();
          resolve(true);
        });
        es.addEventListener("blocked", (ev) => {
          onFrame(ev);
          es.close?.();
          resolve(false);
        });
      });
    }
    if (typeof fetchFn !== "function") return false;
    const resp = await fetchFn(streamUrl, { method: "GET", headers: { Accept: "text/event-stream" } });
    const rawSse = await resp.text();
    const frames = parseSseFrames(rawSse);
    for (const frame of frames) {
      if (frame.data && typeof frame.data === "object") {
        buildProgressSig.set({
          percent: Number.parseInt(String(frame.data.percent ?? "0"), 10),
          status: frame.data.status || "applying",
          label: frame.data.label || "",
          stage: frame.data.stage || "",
        });
      }
    }
    return resp.ok;
  }

  async function applyBuild() {
    const plan = stagedPlanSig.peek();
    if (!plan || !plan.apply_eligible || !plan.approval_token) {
      planErrSig.set("Stage an eligible build plan before approving.");
      return null;
    }
    try {
      planErrSig.set("");
      buildProgressSig.set({ percent: 75, status: "applying", label: "Writing Pre-Mutation SHA-256 Snapshot...", stage: "snapshot_sha256" });
      const resp = await fetchFn("/api/grex/build/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify({
          build_id: plan.build_id,
          approval_token: plan.approval_token,
          payload_sha256: plan.payload_sha256,
          risk_acknowledged: Boolean(riskAckSig.peek()),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || data.ok === false) {
        throw new StackBuilderError(data.code || "APPLY_FAILED", data.error || `HTTP ${resp.status}`, resp.status);
      }
      await streamBuildProgress(plan.build_id);
      stagedPlanSig.set({ ...plan, status: "applied", approval_token: "" });
      await refreshSnapshots();
      return data;
    } catch (err) {
      planErrSig.set(err.message);
      return null;
    }
  }

  async function runPaletteExtract({ write = false, imageBase64Override = "" } = {}) {
    try {
      paletteErrSig.set("");
      const b64 = imageBase64Override || selectedImageBase64Sig.peek();
      if (!b64) {
        throw new StackBuilderError("PALETTE_IMAGE_REQUIRED", "Select a PNG, JPEG, or WebP screenshot first.", 400);
      }
      const resp = await fetchFn("/api/grex/brand/extract-palette", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify({
          image_base64: b64,
          target_aaa: Boolean(aaaChk.checked),
          write: Boolean(write),
          target: "public/grex/tokens.css",
        }),
      });
      const data = await resp.json();
      if (!resp.ok || data.ok === false) {
        throw new StackBuilderError(data.code || "PALETTE_FAILED", data.error || `HTTP ${resp.status}`, resp.status);
      }
      paletteResultSig.set(data);
      if (write) await refreshSnapshots();
      return data;
    } catch (err) {
      paletteErrSig.set(err.message);
      return null;
    }
  }

  async function refreshSnapshots() {
    if (typeof fetchFn !== "function") return [];
    try {
      const resp = await fetchFn("/api/grex/snapshots", { method: "GET" });
      const data = await resp.json();
      if (resp.ok && Array.isArray(data.snapshots)) {
        snapshotsSig.set(data.snapshots);
        return data.snapshots;
      }
    } catch {
      // Preserve current state if server offline
    }
    return [];
  }

  async function restoreSnapshot(snapshotId, forceOverwrite = false) {
    try {
      const resp = await fetchFn("/api/grex/snapshots/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": readCsrf(doc, csrfToken) },
        body: JSON.stringify({
          snapshot_id: snapshotId,
          force_overwrite_human_edits: Boolean(forceOverwrite),
        }),
      });
      const data = await resp.json();
      if (resp.status === 409 && data.drift_detected) {
        snapshotStatusSig.set({
          ok: false,
          driftSnapshotId: snapshotId,
          message: data.message || "Manual edits detected after snapshot. Confirm force restore to overwrite.",
        });
        return data;
      }
      if (!resp.ok || data.ok === false) {
        throw new StackBuilderError(data.code || "RESTORE_FAILED", data.error || `HTTP ${resp.status}`, resp.status);
      }
      snapshotStatusSig.set({ ok: true, message: data.message || `Restored ${snapshotId}.` });
      await refreshSnapshots();
      return data;
    } catch (err) {
      snapshotStatusSig.set({ ok: false, message: err.message });
      return null;
    }
  }

  askForm.addEventListener("submit", (e) => {
    e.preventDefault();
    void askStack();
  });
  planForm.addEventListener("submit", (e) => {
    e.preventDefault();
    void planBuild();
  });
  applyBtn.addEventListener("click", () => void applyBuild());
  palForm.addEventListener("submit", (e) => {
    e.preventDefault();
    void runPaletteExtract({ write: false });
  });
  palApplyBtn.addEventListener("click", () => void runPaletteExtract({ write: true }));
  refreshSnapsBtn.addEventListener("click", () => void refreshSnapshots());
  palFileInput.addEventListener("change", async () => {
    const file = palFileInput.files?.[0];
    if (!file || typeof file.arrayBuffer !== "function") return;
    const buf = await file.arrayBuffer();
    selectedImageBase64Sig.set(bytesToBase64(new Uint8Array(buf)));
  });

  return {
    section: studio,
    askStack,
    planBuild,
    applyBuild,
    streamBuildProgress,
    runPaletteExtract,
    refreshSnapshots,
    restoreSnapshot,
    setImageBase64(b64) {
      selectedImageBase64Sig.set(String(b64 || ""));
    },
    getState() {
      return {
        stackAnswer: stackAnswerSig.peek(),
        stagedPlan: stagedPlanSig.peek(),
        buildProgress: buildProgressSig.peek(),
        paletteResult: paletteResultSig.peek(),
        snapshots: snapshotsSig.peek(),
      };
    },
    dispose() {
      disposeAsk();
      disposePlan();
      disposeProgress();
      disposePalette();
      disposeSnapshots();
      studio.parentNode?.removeChild(studio);
    },
  };
}
