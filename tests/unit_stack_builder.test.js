// What this file does: Verifies Milestone 3B createElementNS SVG icons, 0%-100% SSE progress rings, Ask Your Stack UI, Blast-Radius warnings, Palette Extractor, and 1-click SHA-256 restore.
// What happens if deleted: Milestone 3B UI, SSE stream parsing, and DOM/accessibility regression checks will not run in node --test.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createGrexIcon, createProgressRing, SVG_NS, updateProgressRing } from "../public/groxy/icons.js";
import * as assetIcons from "../assets/icons.js";
import {
  GROXY_VERSION,
  STACK_BUILDER_VERSION,
  StackBuilderError,
  auditStackBuilderUi,
  mountStackBuilderStudio,
  parseSseFrames,
  validateBuildPlanInput,
  validateStackQuestionInput,
} from "../public/groxy/stack-builder.js";
import * as assetStackBuilder from "../assets/stack-builder.js";
import { auditDom, createDomDocument } from "./helpers/dom-shim.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

test("Milestone 3B modules export matching APIs and plain-English file headers", () => {
  assert.equal(GROXY_VERSION, "1.8.0");
  assert.equal(STACK_BUILDER_VERSION, "1.10.0");
  assert.equal(assetIcons.SVG_NS, SVG_NS);
  assert.equal(typeof assetStackBuilder.mountStackBuilderStudio, "function");

  for (const rel of [
    "public/groxy/icons.js",
    "assets/icons.js",
    "public/groxy/stack-builder.js",
    "assets/stack-builder.js",
    "scripts/grab_mcp_http_bridge.py",
  ]) {
    const content = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    assert.ok(content.includes("What this file does:"), `${rel} must include What this file does header`);
    assert.ok(content.includes("What happens if deleted:"), `${rel} must include What happens if deleted header`);
    assert.equal(/\beval\s*\(/.test(content), false, `${rel} must never call eval()`);
    assert.equal(/\.innerHTML\s*=/.test(content), false, `${rel} must never assign innerHTML`);
    assert.equal(/\.style\./.test(content), false, `${rel} must never mutate element.style.*`);
  }
});

test("createGrexIcon & createProgressRing use createElementNS SVG and setAttribute cleanly", () => {
  const { doc } = createDomDocument();
  const icon = createGrexIcon("shield", { doc, label: "Security Shield" });
  assert.equal(icon.namespaceURI, SVG_NS);
  assert.equal(icon.tagName, "svg");
  assert.equal(icon.getAttribute("role"), "img");
  assert.equal(icon.getAttribute("aria-label"), "Security Shield");
  assert.equal(icon.children[0].namespaceURI, SVG_NS);
  assert.equal(icon.hasAttribute("style"), false);

  const ring = createProgressRing({ doc, id: "ring-test", percent: 0 });
  assert.equal(ring.namespaceURI, SVG_NS);
  assert.equal(ring.getAttribute("role"), "progressbar");
  assert.equal(ring.getAttribute("aria-valuenow"), "0");
  const initialOffset = Number(ring.querySelector(".grex-ring-fill").getAttribute("stroke-dashoffset"));
  assert.ok(initialOffset > 300);

  updateProgressRing(ring, 55);
  assert.equal(ring.getAttribute("aria-valuenow"), "55");
  assert.equal(ring.querySelector(".grex-ring-text").textContent, "55%");

  updateProgressRing(ring, 100);
  assert.equal(ring.getAttribute("aria-valuenow"), "100");
  assert.equal(ring.querySelector(".grex-ring-fill").getAttribute("stroke-dashoffset"), "0.00");
  assert.equal(ring.querySelector(".grex-ring-text").textContent, "100%");
});

test("parseSseFrames & input validators enforce deterministic bounds", () => {
  assert.throws(() => validateStackQuestionInput("  "), (e) => e instanceof StackBuilderError && e.status === 400);
  assert.throws(() => validateBuildPlanInput({}), (e) => e instanceof StackBuilderError && e.status === 400);

  const rawSse = [
    'id: 1\nevent: progress\ndata: {"percent":"0","stage":"stack_inspect","label":"Inspecting"}',
    'id: 2\nevent: progress\ndata: {"percent":"55","stage":"sandbox_dry_run","label":"Dry-run"}',
    'id: final\nevent: complete\ndata: {"percent":"100","stage":"complete","label":"Done"}',
  ].join("\n\n") + "\n\n";
  const frames = parseSseFrames(rawSse);
  assert.equal(frames.length, 3);
  assert.equal(frames[0].event, "progress");
  assert.equal(frames[0].data.percent, "0");
  assert.equal(frames[2].event, "complete");
  assert.equal(frames[2].data.percent, "100");
});

test("mountStackBuilderStudio enforces zero <div>, zero innerHTML, zero inline style, and end-to-end UI workflows", async () => {
  const { doc, root } = createDomDocument({ csrfToken: "csrf-m3b" });

  let blockedMode = false;
  let highRiskMode = false;
  let driftOnce = true;

  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    if (url === "/api/grex/stack/ask") {
      assert.equal(init.headers["X-CSRF-Token"], "csrf-m3b");
      return new Response(
        JSON.stringify({
          ok: true,
          mcp_source: "grab_mcp_stdio",
          question_answer: {
            domain: "subscriptions",
            verdict: "Not Built",
            present_capabilities: ["Existing commerce tables"],
            missing_layers: ["Recurring billing tables", "Subscription routes"],
            recommended_plan: ["Add paired .up.sql and .down.sql migration."],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url === "/api/grex/stack/plan") {
      if (blockedMode) {
        return new Response(
          JSON.stringify({
            ok: true,
            build_id: "bld_m3_blocked",
            status: "blocked",
            severity: "Blocked",
            apply_eligible: false,
            approval_token: "",
            blast_radius_report: {
              severity: "Blocked",
              affected_files: ["views/bad.grab.html"],
              feature_loss_warnings: ["Forbidden <div> wrapper found; divCount must be 0."],
              rollback_plan: "Blocked",
              plain_english_summary: "Blocked: 1 warning flagged.",
            },
            dry_run_report: {
              ok: false,
              checks: [{ name: "dom_and_wcag", passed: false, summary: "divCount must be 0." }],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      const sev = highRiskMode ? "High-Risk" : "Safe";
      return new Response(
        JSON.stringify({
          ok: true,
          build_id: "bld_m3_001",
          status: "staged",
          severity: sev,
          apply_eligible: true,
          approval_token: "btok_m3_secret",
          payload_sha256: "abc123",
          blast_radius_report: {
            severity: sev,
            affected_files: ["migrations/010_subscriptions.up.sql", "migrations/010_subscriptions.down.sql"],
            feature_loss_warnings: highRiskMode ? ["Destructive column alteration flagged."] : [],
            rollback_plan: "Pre-mutation SHA-256 snapshot plus rollback.down.sql.",
            plain_english_summary: `${sev}: 2 files verified cleanly.`,
          },
          dry_run_report: {
            ok: true,
            checks: [{ name: "grab_check_and_format", passed: true, summary: "Verified cleanly." }],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url === "/api/grex/build/apply") {
      assert.equal(body.build_id, "bld_m3_001");
      assert.equal(body.approval_token, "btok_m3_secret");
      return new Response(
        JSON.stringify({
          ok: true,
          build_id: "bld_m3_001",
          status: "applied",
          snapshot: { snapshot_id: "snap_1700000000_abcd", summary: "Pre-mutation", files: [{ rel_path: "migrations/010_subscriptions.up.sql" }], has_down_sql: true },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.startsWith("/api/grex/build/stream")) {
      const sse = [
        'id: 1\nevent: progress\ndata: {"percent":"0","stage":"stack_inspect","label":"Inspecting 4-Layer Stack Graph"}',
        'id: 4\nevent: progress\ndata: {"percent":"55","stage":"sandbox_dry_run","label":"Sandbox Passed"}',
        'id: 7\nevent: complete\ndata: {"percent":"100","stage":"verified_complete","label":"Verified Complete"}',
      ].join("\n\n") + "\n\n";
      return new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    if (url === "/api/grex/brand/extract-palette") {
      return new Response(
        JSON.stringify({
          ok: true,
          written: Boolean(body.write),
          target: "public/grex/tokens.css",
          snapshot: body.write ? { snapshot_id: "snap_1700000001_beef" } : null,
          palette: {
            target_level: body.target_aaa ? "AAA" : "AA",
            all_aa_pass: true,
            all_aaa_pass: Boolean(body.target_aaa),
            light: { primary: "#047857", background: "#f8fafc", text: "#0f172a" },
            dark: { primary: "#34d399", background: "#0f172a", text: "#f8fafc" },
            tokens_css: ":root { --color-primary: #047857; }",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url === "/api/grex/snapshots") {
      return new Response(
        JSON.stringify({
          ok: true,
          snapshots: [
            { snapshot_id: "snap_1700000000_abcd", summary: "Subscription build", files: [{ rel_path: "migrations/010_subscriptions.up.sql" }], has_down_sql: true },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url === "/api/grex/snapshots/restore") {
      if (driftOnce && !body.force_overwrite_human_edits) {
        driftOnce = false;
        return new Response(
          JSON.stringify({ ok: false, drift_detected: true, drifted_files: ["migrations/010_subscriptions.up.sql"], message: "Manual edits detected." }),
          { status: 409, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ ok: true, restored: true, post_check_ok: true, message: "Restored snap_1700000000_abcd." }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response("{}", { status: 404 });
  };

  const studio = mountStackBuilderStudio({ root, document: doc, csrfToken: "csrf-m3b", fetchFn: mockFetch });

  // Audit initial DOM & house standards
  const domAudit = auditDom(root, doc);
  assert.equal(domAudit.divCount, 0);
  assert.equal(domAudit.innerHTMLWriteCount, 0);
  assert.equal(domAudit.inlineStyleCount, 0);
  assert.equal(domAudit.headingOrderOk, true);
  assert.deepEqual(domAudit.unlabeledControls, []);
  const m3Audit = auditStackBuilderUi(root, doc);
  assert.equal(m3Audit.inlineStyleCount, 0);
  assert.equal(m3Audit.hasProgressRing, true);
  assert.equal(m3Audit.progressValue, "0");

  // 1. Ask Your Stack
  const askRes = await studio.askStack("Is my system built for subscription handling?");
  assert.equal(askRes.question_answer.verdict, "Not Built");
  assert.ok(root.querySelector("#grex-stack-answer-card").textContent.includes("Recurring billing tables"));

  // Click "Stage Fix Plan" populates prompt
  root.querySelector("#grex-stack-stage-fix-btn").dispatchEvent({ type: "click" });
  assert.ok(root.querySelector("#grex-stack-prompt").value.includes("subscriptions"));

  // 2. Blocked proposal keeps Apply button disabled
  blockedMode = true;
  await studio.planBuild({ prompt: "bad", target_slot: "home" });
  assert.equal(root.querySelector("#grex-stack-apply-btn").disabled, true);
  assert.ok(root.querySelector("#grex-blast-warnings").textContent.includes("divCount must be 0"));

  // 3. High-Risk proposal requires explicit checkbox before enabling Apply
  blockedMode = false;
  highRiskMode = true;
  await studio.planBuild({ prompt: "risky", target_slot: "home" });
  assert.equal(root.querySelector("#grex-stack-apply-btn").disabled, true);
  const riskChk = root.querySelector("#grex-risk-ack");
  riskChk.checked = true;
  riskChk.dispatchEvent({ type: "change" });
  assert.equal(root.querySelector("#grex-stack-apply-btn").disabled, false);

  // 4. Approve & stream 0% -> 100% progress ring via setAttribute
  const applyRes = await studio.applyBuild();
  assert.equal(applyRes.status, "applied");
  assert.equal(root.querySelector("#grex-build-ring").getAttribute("aria-valuenow"), "100");
  assert.equal(root.querySelector("#grex-build-ring").querySelector(".grex-ring-text").textContent, "100%");

  // 5. Palette extraction
  studio.setImageBase64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
  const palRes = await studio.runPaletteExtract({ write: true });
  assert.equal(palRes.written, true);
  assert.ok(root.querySelector("#grex-palette-output").textContent.includes("snap_1700000001_beef"));

  // 6. 1-Click SHA-256 Restore (drift 409 -> Force Restore 200)
  const driftRes = await studio.restoreSnapshot("snap_1700000000_abcd", false);
  assert.equal(driftRes.drift_detected, true);
  assert.ok(root.querySelector('[data-snapshot-force-restore="snap_1700000000_abcd"]'));
  const restored = await studio.restoreSnapshot("snap_1700000000_abcd", true);
  assert.equal(restored.restored, true);

  // Final DOM check after all dynamic updates
  const finalAudit = auditDom(root, doc);
  assert.equal(finalAudit.divCount, 0);
  assert.equal(finalAudit.innerHTMLWriteCount, 0);
  assert.equal(finalAudit.inlineStyleCount, 0);

  studio.dispose();
});
