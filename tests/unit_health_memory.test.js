// What this file does: Verifies Milestone 4A 6-pillar int64 0-100 scorecard math, reversible migrations, leased scheduler ticker, Preview & Fix bridge, and persistent grex_site_memory UI.
// What happens if deleted: Milestone 4A DOM/WCAG, migration reversibility, ticker, and site memory regression checks will not run in node --test.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  GROXY_VERSION,
  HEALTH_MEMORY_VERSION,
  HealthMemoryError,
  SIX_PILLARS,
  auditHealthMemoryUi,
  mountHealthMemoryStudio,
  scoreToGradeInt64,
  validateMemoryInput,
} from "../public/groxy/health-memory.js";
import * as assetHealthMemory from "../assets/health-memory.js";
import { createGrexIcon } from "../public/groxy/icons.js";
import { auditDom, createDomDocument } from "./helpers/dom-shim.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

test("Milestone 4A files include plain-English headers, zero banned DOM patterns, and reversible migrations", () => {
  assert.equal(GROXY_VERSION, "1.8.0");
  assert.equal(HEALTH_MEMORY_VERSION, "1.11.0");
  assert.equal(typeof assetHealthMemory.mountHealthMemoryStudio, "function");

  for (const rel of [
    "public/groxy/health-memory.js",
    "assets/health-memory.js",
    "scripts/audit_scheduler_ticker.py",
    "migrations/007_nextgen_health_memory_postgres.grab",
    "migrations/007_nextgen_health_memory_postgres.down.sql",
    "migrations/007_nextgen_health_memory_sqlite.down.sql",
  ]) {
    const content = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    assert.ok(content.includes("What this file does:"), `${rel} must include What this file does header`);
    assert.ok(content.includes("What happens if deleted:"), `${rel} must include What happens if deleted header`);
    assert.equal(/\beval\s*\(/.test(content), false, `${rel} must never call eval()`);
    assert.equal(/\.innerHTML\s*=/.test(content), false, `${rel} must never assign innerHTML`);
    assert.equal(/\.style\./.test(content), false, `${rel} must never mutate element.style.*`);
  }

  const pgMig = fs.readFileSync(path.join(REPO_ROOT, "migrations", "007_nextgen_health_memory_postgres.grab"), "utf8");
  assert.equal(/varchar\s*\(/i.test(pgMig), false, "007 migration must never use VARCHAR(n)");
  assert.ok(pgMig.includes("grex_audit_schedules"));
  assert.ok(pgMig.includes("grex_audit_runs"));
  assert.ok(pgMig.includes("grex_site_memory"));

  const pgDown = fs.readFileSync(path.join(REPO_ROOT, "migrations", "007_nextgen_health_memory_postgres.down.sql"), "utf8");
  assert.ok(pgDown.includes("DROP TABLE IF EXISTS grex_site_memory"));
  assert.ok(pgDown.includes("DROP TABLE IF EXISTS grex_audit_runs"));
  assert.ok(pgDown.includes("DROP TABLE IF EXISTS grex_audit_schedules"));
});

test("6-pillar int64 weights sum to 100 and memory validators reject floats (422)", () => {
  const maxSum = SIX_PILLARS.reduce((acc, p) => acc + p.max, 0);
  assert.equal(maxSum, 100);
  assert.equal(scoreToGradeInt64(95), "A+");
  assert.equal(scoreToGradeInt64(90), "A");
  assert.equal(scoreToGradeInt64(80), "B");
  assert.equal(scoreToGradeInt64(70), "C");
  assert.equal(scoreToGradeInt64(60), "D");
  assert.equal(scoreToGradeInt64(59), "F");

  assert.throws(
    () => validateMemoryInput({ category: "brand_voice", memory_key: "tone", summary_text: "Clear", confidence_bps: 95.5 }),
    (err) => err instanceof HealthMemoryError && err.status === 422
  );
  const valid = validateMemoryInput({
    category: "brand_voice",
    memory_key: "tone",
    summary_text: "Direct plain-English writing.",
    confidence_bps: "9500",
    is_pinned: true,
  });
  assert.equal(valid.confidence_bps, 9500);
  assert.equal(valid.is_pinned, true);
});

test("mountHealthMemoryStudio enforces zero <div>, zero innerHTML, zero inline style, ticker, Preview & Fix, and site memory", async () => {
  const { doc, root } = createDomDocument({ csrfToken: "csrf-m4a" });

  const iconPulse = createGrexIcon("pulse", { doc, label: "Health Pulse" });
  assert.equal(iconPulse.getAttribute("aria-label"), "Health Pulse");
  const iconMem = createGrexIcon("memory", { doc, label: "Site Memory" });
  assert.equal(iconMem.getAttribute("aria-label"), "Site Memory");

  let intervals = [];
  let cleared = [];
  const fakeInterval = (fn, ms) => {
    const id = intervals.length + 1;
    intervals.push({ id, fn, ms });
    return id;
  };
  const fakeClearInterval = (id) => {
    cleared.push(id);
  };

  let auditRuns = [];
  let memories = [];

  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    if (url === "/api/grex/audits/run-scheduled") {
      assert.equal(init.headers["X-CSRF-Token"], "csrf-m4a");
      const run = {
        audit_id: `aud_00${auditRuns.length + 1}`,
        schedule_id: "default-daily",
        trigger_kind: body.ticker_poll ? "ticker" : "scheduled",
        worker_id: body.worker_id || "studio-worker-1",
        fence_token: auditRuns.length + 1,
        total_score: 85,
        grade: "B",
        delta_score: auditRuns.length === 0 ? 0 : -15,
        pillar_scores: [
          { key: "semantic_html", label: "1. Semantic HTML & Zero-div Purity", score: 10, max_score: 20 },
          { key: "accessibility", label: "2. Accessibility & Contrast", score: 20, max_score: 20 },
          { key: "database_money", label: "3. Database & Money Integrity", score: 15, max_score: 15 },
          { key: "security", label: "4. Security & Auth Posture", score: 15, max_score: 15 },
          { key: "asset_speed", label: "5. Asset & Route Speed", score: 15, max_score: 15 },
          { key: "seo_brand", label: "6. SEO, Brand Voice & Content", score: 10, max_score: 15 },
        ],
        findings: [
          {
            finding_id: "fnd_div_001",
            pillar: "semantic_html",
            severity: "critical",
            plain_english_summary: "Wrapper <div> detected in sample view.",
            fixable: true,
            estimated_score_gain: 10,
          },
        ],
      };
      auditRuns.unshift(run);
      return new Response(JSON.stringify({ ok: true, ran: true, audit: run, schedule: { schedule_id: "default-daily" } }), { status: 201 });
    }
    if (url === "/api/grex/audits/latest") {
      return new Response(JSON.stringify({ ok: true, has_audit: auditRuns.length > 0, audit: auditRuns[0] || null, schedules: [] }), { status: 200 });
    }
    if (url.startsWith("/api/grex/audits/history")) {
      return new Response(JSON.stringify({ ok: true, runs: auditRuns, schedules: [] }), { status: 200 });
    }
    if (url === "/api/grex/audits/findings/fnd_div_001/preview-fix") {
      return new Response(
        JSON.stringify({
          ok: true,
          finding_id: "fnd_div_001",
          build_id: "bld_m3_fix01",
          severity: "Safe",
          apply_eligible: true,
          approval_token: "btok_m3_fix",
          payload_sha256: "deadbeef",
          current_total_score: 85,
          projected_total_score: 95,
          projected_grade: "A+",
        }),
        { status: 200 }
      );
    }
    if (url === "/api/grex/build/apply") {
      assert.equal(body.build_id, "bld_m3_fix01");
      assert.equal(body.approval_token, "btok_m3_fix");
      return new Response(JSON.stringify({ ok: true, status: "applied", snapshot: { snapshot_id: "snap_1700_fix" } }), { status: 201 });
    }
    if (url === "/api/grex/memory" && (!init.method || init.method === "GET")) {
      return new Response(JSON.stringify({ ok: true, memories }), { status: 200 });
    }
    if (url === "/api/grex/memory" && init.method === "POST") {
      const mem = { memory_id: "mem_001", ...body };
      memories = [mem];
      return new Response(JSON.stringify({ ok: true, memory: mem }), { status: 201 });
    }
    if (url === "/api/grex/memory/sync") {
      memories = [{ memory_id: "mem_sync_1", category: "tokens_palette", memory_key: "groxy_css_tokens", summary_text: "Tokens synced.", confidence_bps: 9800, is_pinned: true }];
      return new Response(JSON.stringify({ ok: true, synced_count: 1, memories }), { status: 200 });
    }
    if (url === "/api/grex/memory/mem_sync_1/pin") {
      memories[0].is_pinned = Boolean(body.is_pinned);
      return new Response(JSON.stringify({ ok: true, memory: memories[0] }), { status: 200 });
    }
    if (url === "/api/grex/memory/mem_sync_1" && init.method === "DELETE") {
      memories = [];
      return new Response(JSON.stringify({ ok: true, deleted: true }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };

  const studio = mountHealthMemoryStudio({
    root,
    document: doc,
    csrfToken: "csrf-m4a",
    fetchFn: mockFetch,
    intervalFn: fakeInterval,
    clearIntervalFn: fakeClearInterval,
    tickIntervalMs: 5000,
  });

  const initialAudit = auditDom(root, doc);
  assert.equal(initialAudit.divCount, 0);
  assert.equal(initialAudit.innerHTMLWriteCount, 0);
  assert.equal(initialAudit.inlineStyleCount, 0);
  assert.equal(initialAudit.headingOrderOk, true);
  assert.deepEqual(initialAudit.unlabeledControls, []);

  const m4Audit = auditHealthMemoryUi(root, doc);
  assert.equal(m4Audit.hasScoreRing, true);
  assert.equal(m4Audit.pillarProgressCount, 6);
  assert.equal(m4Audit.inlineStyleCount, 0);

  // Run scheduled audit
  const runRes = await studio.runScheduledAudit();
  assert.equal(runRes.audit.total_score, 85);
  assert.equal(root.querySelector("#grex-health-ring").getAttribute("aria-valuenow"), "85");
  assert.ok(root.querySelector("#grex-health-findings-list").textContent.includes("fnd_div_001") === false);
  assert.ok(root.querySelector('[data-preview-fix-id="fnd_div_001"]'));

  // Preview & Fix -> Apply Fix
  const staged = await studio.previewFindingFix("fnd_div_001");
  assert.equal(staged.projected_total_score, 95);
  assert.ok(root.querySelector("#grex-staged-fix-card").textContent.includes("85 -> 95 (A+)"));
  const applied = await studio.applyStagedFindingFix();
  assert.equal(applied.status, "applied");

  // Start & trigger background ticker
  studio.startTicker(250);
  assert.equal(intervals.length, 1);
  assert.equal(studio.getState().tickerRunning, true);
  await intervals[0].fn();
  assert.equal(auditRuns.length, 2);
  studio.stopTicker();
  assert.equal(cleared.length, 1);
  assert.equal(studio.getState().tickerRunning, false);

  // Site memory save, sync, pin, delete
  await studio.saveMemory({
    category: "brand_voice",
    memory_key: "plain_english",
    summary_text: "Explain changes clearly without jargon.",
    confidence_bps: 9600,
    is_pinned: true,
  });
  assert.ok(root.querySelector("#grex-memory-list").textContent.includes("plain_english"));

  await studio.syncMemories();
  assert.ok(root.querySelector('[data-pin-memory="mem_sync_1"]'));
  await studio.togglePinMemory("mem_sync_1", false);
  assert.equal(memories[0].is_pinned, false);
  await studio.deleteMemory("mem_sync_1");
  assert.equal(memories.length, 0);

  const finalAudit = auditDom(root, doc);
  assert.equal(finalAudit.divCount, 0);
  assert.equal(finalAudit.innerHTMLWriteCount, 0);
  assert.equal(finalAudit.inlineStyleCount, 0);

  studio.dispose();
});
