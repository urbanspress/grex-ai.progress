import test from "node:test";
import assert from "node:assert/strict";

import {
  assertAllowedNetworkUrl,
  buildGrabMcpRpcRequest,
  createGroxyMcpClient,
  createVisionClient,
  GRABLAB_MCP_TOOL_NAMES,
  GroxyMcpError,
} from "../public/groxy/mcp-client.js";

test("assertAllowedNetworkUrl enforces GRAB-E402 default-deny and SSRF metadata blocks", () => {
  const parsed = assertAllowedNetworkUrl("http://127.0.0.1:4100/api/mcp", ["127.0.0.1:4100"]);
  assert.equal(parsed.hostname, "127.0.0.1");

  assert.throws(
    () => assertAllowedNetworkUrl("http://169.254.169.254/latest/meta-data", ["169.254.169.254"]),
    (err) => err instanceof GroxyMcpError && err.code === "GRAB-E402"
  );

  assert.throws(
    () => assertAllowedNetworkUrl("https://evil.example.com/steal", ["127.0.0.1:4100"]),
    (err) => err instanceof GroxyMcpError && err.code === "GRAB-E402"
  );

  assert.throws(
    () => assertAllowedNetworkUrl("ftp://127.0.0.1/file", ["127.0.0.1"]),
    (err) => err instanceof GroxyMcpError && err.code === "GRAB-E310"
  );
});

test("createVisionClient uses loopback Ollama, falls back offline, and constrains BYOK through GRAB-E402", async () => {
  let calledUrl = "";
  const ollama = createVisionClient({
    fetchImpl: async (url) => {
      calledUrl = url;
      return new Response(JSON.stringify({ message: { content: JSON.stringify({ sections: ["hero", "pricing"], column_counts: { hero: 2, pricing: 3 }, raw_html: "<script>bad</script>" }) } }), { status: 200 });
    },
  });
  const result = await ollama.analyze({ provider: "ollama", screenshot_base64: "aW1hZ2U=" });
  assert.equal(calledUrl, "http://127.0.0.1:11434/api/chat");
  assert.equal(result.provider_used, "ollama");
  assert.deepEqual(result.descriptor.sections, ["hero", "pricing"]);
  assert.equal("raw_html" in result.descriptor, false);

  const offline = createVisionClient({ fetchImpl: async () => { throw new Error("offline"); } });
  assert.deepEqual(await offline.analyze({ provider: "ollama", screenshot_base64: "aW1hZ2U=" }), { provider_used: "deterministic", fallback_used: true, descriptor: null });
  await assert.rejects(offline.analyze({ provider: "ollama", screenshot_base64: "aW1hZ2U=", requireLive: true }), (error) => error.code === "GROXY-VISION-E004" && error.status === 503);
  await assert.rejects(ollama.analyze({ provider: "byok", endpoint: "http://127.0.0.1:11434/steal", allowNet: ["127.0.0.1:11434"], screenshot_base64: "aW1hZ2U=", apiKey: "secret" }), (error) => error.code === "GRAB-E402");
});

test("buildGrabMcpRpcRequest enforces read-only default and GRAB-E401 sensitive file blocks", () => {
  const req = buildGrabMcpRpcRequest("grab_check", { file: "src/groxy.grab" });
  assert.equal(req.jsonrpc, "2.0");
  assert.equal(req.method, "tools/call");
  assert.equal(req.params.name, "grab_check");

  assert.throws(
    () => buildGrabMcpRpcRequest("grab_check", { file: ".env" }),
    (err) => err instanceof GroxyMcpError && err.code === "GRAB-E401"
  );

  assert.throws(
    () => buildGrabMcpRpcRequest("grab_check", { file: "../secrets.key" }),
    (err) => err instanceof GroxyMcpError && err.code === "GRAB-E401"
  );

  assert.throws(
    () => buildGrabMcpRpcRequest("grab_scaffold", { kind: "route", target: "src/new.grab" }),
    (err) => err instanceof GroxyMcpError && err.code === "GRAB-E401"
  );

  const writeReq = buildGrabMcpRpcRequest(
    "grab_scaffold",
    { kind: "route", target: "src/new.grab" },
    { allowWrite: true }
  );
  assert.equal(writeReq.params.name, "grab_scaffold");
});

test("createGroxyMcpClient handles GrabLab CMS JSON-RPC, safety draft-only gating, and Theme Builder actor stamping", async () => {
  const recordedCalls = [];
  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    recordedCalls.push({ url, method: init.method || "GET", headers: init.headers || {}, body });

    if (url.endsWith("/api/mcp/tools")) {
      return new Response(
        JSON.stringify({ tools: GRABLAB_MCP_TOOL_NAMES.map((name) => ({ name })) }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.endsWith("/api/mcp") && body?.method === "tools/call") {
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            structuredContent: { ok: true, echoed: body.params },
            content: [{ type: "json", json: { ok: true, echoed: body.params } }],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (url.endsWith("/api/design-system.md")) {
      return new Response(
        `# GRAB-DESIGN-SYSTEM.md\n\n## 1. Design Tokens\n\n### Mode: \`light\`\n\n- \`--grex-bg-surface\`: \`#ffffff\`\n`,
        { status: 200, headers: { "Content-Type": "text/markdown" } }
      );
    }

    if (url.endsWith("/api/mcp/layout")) {
      if (body?.layout?.element === "div" || body?.tree?.tag === "div") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32602, message: "Wrapper <div> forbidden by Grex validation" },
          }),
          { status: 422, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ ok: true, command: "applyAiLayout", actor: body.actor }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };

  const client = createGroxyMcpClient({
    cmsBaseUrl: "http://127.0.0.1:4101",
    builderBaseUrl: "http://127.0.0.1:4102",
    allowNet: ["127.0.0.1:4101", "127.0.0.1:4102"],
    bearerToken: "mcp-secret",
    csrfToken: "csrf-123",
    fetchImpl: mockFetch,
  });

  const tools = await client.listGrabLabTools("rest");
  assert.equal(tools.length, 6);

  // Refuses status="published"
  await assert.rejects(
    () => client.createEntryDraft({ title: "Unsafe Auto Publish", status: "published" }),
    (err) => err instanceof GroxyMcpError && err.code === "GROXY-SAFE-001"
  );

  // Forces status="draft"
  const draftRes = await client.createEntryDraft({
    content_type_slug: "post",
    title: "Draft SEO Post",
    slug: "draft-seo-post",
  });
  assert.equal(draftRes.status_enforced, "draft");
  assert.equal(draftRes.echoed.arguments.status, "draft");

  // Refuses direct auto-publish calls
  await assert.rejects(
    () => client.callGrabLabTool("publish_entry", { entry_id: 1 }),
    (err) => err instanceof GroxyMcpError && err.code === "GROXY-SAFE-001"
  );

  // Theme Builder design system + actor: "groxy-ai" layout submission + -32602 error propagation
  const ds = await client.fetchDesignSystem();
  assert.equal(ds.contract.tokens_loaded, 1);

  const layoutOk = await client.submitCandidateLayout({
    slot: "home",
    tree: { element: "Container", tag: "main", children: [] },
  });
  assert.equal(layoutOk.actor, "groxy-ai");

  await assert.rejects(
    () =>
      client.submitCandidateLayout({
        slot: "home",
        tree: { element: "div", tag: "div", children: [] },
      }),
    (err) => err instanceof GroxyMcpError && err.status === 422 && err.mcpCode === -32602
  );
});

test("Milestone 3A/3B GRAB CLI MCP tools enforce GRAB-E401 confinement, read-only defaults, and JSON-RPC round-trips", async () => {
  const inspectReq = buildGrabMcpRpcRequest("grab_inspect_stack", { question: "Is my system built for subscription handling?" });
  assert.equal(inspectReq.params.name, "grab_inspect_stack");

  const dryVerifyReq = buildGrabMcpRpcRequest("grab_dry_run_verify", {
    action: "verify",
    proposed_files: [{ rel_path: "views/sub.grab.html", action: "create", content: "<main><h1>Sub</h1></main>" }],
  });
  assert.equal(dryVerifyReq.params.name, "grab_dry_run_verify");

  assert.throws(
    () => buildGrabMcpRpcRequest("grab_dry_run_verify", { action: "apply_with_snapshot", proposed_files: [] }),
    (err) => err instanceof GroxyMcpError && err.code === "GRAB-E401"
  );
  assert.throws(
    () => buildGrabMcpRpcRequest("grab_extract_palette", { image_path: "brand.png", write: true }),
    (err) => err instanceof GroxyMcpError && err.code === "GRAB-E401"
  );
  assert.throws(
    () => buildGrabMcpRpcRequest("grab_extract_palette", { image_path: "../.env" }),
    (err) => err instanceof GroxyMcpError && err.code === "GRAB-E401"
  );
  assert.throws(
    () => buildGrabMcpRpcRequest("grab_inspect_stack", { proposed_files: [{ rel_path: ".ssh/id_rsa", action: "create" }] }),
    (err) => err instanceof GroxyMcpError && err.code === "GRAB-E401"
  );

  const client = createGroxyMcpClient({
    grabMcpBridgeUrl: "http://127.0.0.1:4999",
    allowNet: ["127.0.0.1:4999"],
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body);
      const tool = body.params.name;
      const payload = tool === "grab_inspect_stack"
        ? { read_only: true, question_answer: { domain: "subscriptions", verdict: "Not Built" } }
        : tool === "grab_dry_run_verify"
          ? { ok: true, apply_eligible: true }
          : { written: false, palette: { all_aa_pass: true } };
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: JSON.stringify(payload) }], isError: false } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
  });

  const caps = client.getGrabCliMcpCapabilities().map((t) => t.name);
  assert.ok(caps.includes("grab_inspect_stack"));
  assert.ok(caps.includes("grab_dry_run_verify"));
  assert.ok(caps.includes("grab_extract_palette"));

  const stackOut = await client.inspectStack({ question: "Is my system built for subscription handling?" });
  assert.equal(stackOut.question_answer.domain, "subscriptions");
  const dryOut = await client.dryRunVerify({ action: "verify", proposed_files: [] });
  assert.equal(dryOut.apply_eligible, true);
  const palOut = await client.extractPalette({ image_base64: "iVBORw0KGgo=" });
  assert.equal(palOut.palette.all_aa_pass, true);
});
