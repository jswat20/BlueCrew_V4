"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const service = require("../js/services/platformConfigurationContractService.js");

function request(overrides = {}) {
  return {
    authorization: { isAuthorized: true, workspaceId: "workspace-1" },
    workspaceId: "workspace-1",
    key: "schedule.preference",
    purpose: "Prepare an authorized schedule configuration preview.",
    impact: { summary: "Resolution only; no records change." },
    ownership: { domain: "league", recordType: "schedule_configuration" },
    expectedVersion: 3,
    actualVersion: 3,
    layers: [
      { scope: "workspace", scopeId: "workspace-1", workspaceId: "workspace-1", version: 1, values: { "schedule.preference": "workspace" } },
      { scope: "product", scopeId: "league", workspaceId: "workspace-1", version: 2, values: { "schedule.preference": "product" } },
      { scope: "division", scopeId: "12u", workspaceId: "workspace-1", version: 3, values: { "schedule.preference": "division" } }
    ],
    ...overrides
  };
}

if (require.main === module) {
  test("resolves the most specific value with exact provenance", () => {
    const resolved = service.resolve(request());
    assert.equal(resolved.success, true);
    assert.equal(resolved.status, "resolved");
    assert.equal(resolved.value, "division");
    assert.deepEqual(resolved.provenance, { scope: "division", scopeId: "12u", workspaceId: "workspace-1", version: 3 });
  });

  test("falls back deterministically and reports unset", () => {
    const fallback = service.resolve(request({ layers: request().layers.slice(0, 2) }));
    assert.equal(fallback.value, "product");
    assert.equal(fallback.provenance.scope, "product");
    const unset = service.resolve(request({ key: "missing.key" }));
    assert.equal(unset.success, false);
    assert.equal(unset.status, "unset");
  });

  test("rejects same-precedence conflicts instead of selecting silently", () => {
    const layers = request().layers.concat({ scope: "resource", scopeId: "field-1", workspaceId: "workspace-1", values: { "schedule.preference": "resource" } });
    const conflict = service.resolve(request({ layers }));
    assert.equal(conflict.status, "conflict");
    assert.deepEqual(conflict.sources.map(source => source.scope), ["division", "resource"]);
  });

  test("preserves mandatory security and integrity constraints", () => {
    const immutableConstraints = { "schedule.preference": { value: "mandatory", source: { scope: "platform", scopeId: "integrity-policy" } } };
    const denied = service.resolve(request({ immutableConstraints }));
    assert.equal(denied.status, "immutable_override");
    const matching = request().layers.map(layer => ({ ...layer, values: { "schedule.preference": "mandatory" } }));
    const resolved = service.resolve(request({ layers: matching, immutableConstraints }));
    assert.equal(resolved.status, "resolved_immutable");
    assert.equal(resolved.value, "mandatory");
    assert.equal(resolved.immutable, true);
  });

  test("exposes unauthorized, cross-workspace, stale and unknown-scope failures", () => {
    assert.equal(service.resolve(request({ authorization: { isAuthorized: false, workspaceId: "workspace-1" } })).status, "unauthorized_input");
    assert.equal(service.resolve(request({ authorization: { isAuthorized: true, workspaceId: "workspace-2" } })).status, "cross_workspace_input");
    assert.equal(service.resolve(request({ actualVersion: 4 })).status, "stale_input");
    assert.equal(service.resolve(request({ layers: [{ scope: "officials", scopeId: "x", workspaceId: "workspace-1", values: {} }] })).status, "unknown_scope");
  });

  test("requires purpose, impact and ownership metadata", () => {
    assert.equal(service.resolve(request({ purpose: "" })).status, "invalid_metadata");
    assert.equal(service.resolve(request({ impact: null })).status, "invalid_metadata");
    assert.equal(service.resolve(request({ impact: {} })).status, "invalid_metadata");
    assert.equal(service.resolve(request({ ownership: null })).status, "invalid_metadata");
    assert.equal(service.resolve(request({ ownership: {} })).status, "invalid_metadata");
    const resolved = service.resolve(request());
    assert.deepEqual(resolved.impact, { summary: "Resolution only; no records change." });
    assert.deepEqual(resolved.ownership, { domain: "league", recordType: "schedule_configuration" });
  });

  test("does not mutate inputs or expose persistence and authorization mechanisms", () => {
    const input = request();
    const before = JSON.stringify(input);
    service.resolve(input);
    assert.equal(JSON.stringify(input), before);
    const source = fs.readFileSync(path.join(process.cwd(), "js/services/platformConfigurationContractService.js"), "utf8");
    assert.doesNotMatch(source, /supabase|localStorage|sessionStorage|fetch\s*\(|XMLHttpRequest|\.rpc\s*\(|insert\s*\(|update\s*\(|delete\s*\(/i);
  });

  test("returns explicit invalid input for non-serializable values", () => {
    const input = request();
    input.impact.circular = input;
    assert.equal(service.resolve(input).status, "invalid_input");
    assert.equal(service.resolve(request({ immutableConstraints: [] })).status, "invalid_input");
  });
}

module.exports = { request };
