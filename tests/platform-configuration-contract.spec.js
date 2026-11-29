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
    assert.doesNotMatch(source, /supabase|supabaseSharedRepository|localStorage|sessionStorage|fetch\s*\(|XMLHttpRequest|\.rpc\s*\(/i);
  });

  test("returns explicit invalid input for non-serializable values", () => {
    const input = request();
    input.impact.circular = input;
    assert.equal(service.resolve(input).status, "invalid_metadata");
    assert.equal(service.resolve(request({ immutableConstraints: [] })).status, "invalid_input");
  });

  test("rejects lossy JSON values while accepting valid nested JSON and explicit unset", () => {
    for (const value of [NaN, Infinity, -Infinity, () => true]) {
      assert.equal(service.resolve(request({ impact: { value } })).status, "invalid_metadata");
    }
    assert.equal(service.resolve(request({ impact: { nested: { value: undefined } } })).status, "invalid_metadata");
    const sparse = []; sparse[1] = "value";
    assert.equal(service.resolve(request({ impact: { sparse } })).status, "invalid_metadata");
    const valid = service.resolve(request({ impact: { nested: { values: [null, true, 4, "safe"] } } }));
    assert.equal(valid.status, "resolved");
    const layers = request().layers.map(layer => ({ ...layer, values: {} }));
    assert.equal(service.resolve(request({ layers })).status, "unset");
    layers[0].values["schedule.preference"] = undefined;
    assert.equal(service.resolve(request({ layers })).status, "invalid_input");
  });

  test("compares supported objects structurally and preserves array ordering", () => {
    const immutableConstraints = { "schedule.preference": { value: { alpha: 1, beta: [2, 3] }, source: { scope: "platform", scopeId: "integrity-policy" } } };
    const reordered = [{ scope: "workspace", scopeId: "workspace-1", workspaceId: "workspace-1", values: { "schedule.preference": { beta: [2, 3], alpha: 1 } } }];
    assert.equal(service.resolve(request({ layers: reordered, immutableConstraints })).status, "resolved_immutable");
    const changed = [{ ...reordered[0], values: { "schedule.preference": { beta: [3, 2], alpha: 1 } } }];
    assert.equal(service.resolve(request({ layers: changed, immutableConstraints })).status, "immutable_override");
  });

  test("ignores inherited immutable keys and honors explicitly owned keys", () => {
    const inheritedNameLayers = [{ scope: "workspace", scopeId: "workspace-1", workspaceId: "workspace-1", values: { toString: "customer" } }];
    const inheritedName = service.resolve(request({ key: "toString", layers: inheritedNameLayers, immutableConstraints: {} }));
    assert.equal(inheritedName.status, "resolved");
    assert.equal(inheritedName.value, "customer");
    const inherited = Object.create({ "schedule.preference": { value: "mandatory", source: { scope: "platform", scopeId: "inherited" } } });
    assert.equal(service.resolve(request({ immutableConstraints: inherited })).status, "invalid_input");
    const safeInherited = Object.create(null);
    Object.defineProperty(safeInherited, "toString", { value: { value: "mandatory", source: { scope: "platform", scopeId: "owned" } }, enumerable: true });
    const layers = [{ scope: "workspace", scopeId: "workspace-1", workspaceId: "workspace-1", values: { toString: "mandatory" } }];
    assert.equal(service.resolve(request({ key: "toString", layers, immutableConstraints: safeInherited })).status, "resolved_immutable");
  });

  test("constrains versions to scalars and isolates success and failure results", () => {
    assert.equal(service.resolve(request({ actualVersion: { number: 3 } })).status, "invalid_input");
    const layers = request().layers;
    layers[2].version = { number: 3 };
    assert.equal(service.resolve(request({ layers })).status, "invalid_input");
    const input = request({ impact: { nested: { message: "original" } }, ownership: { domain: "league", nested: { owner: "original" } } });
    const success = service.resolve(input);
    input.impact.nested.message = "changed";
    input.ownership.nested.owner = "changed";
    assert.equal(success.impact.nested.message, "original");
    assert.equal(success.ownership.nested.owner, "original");
    assert.equal(Object.isFrozen(success.impact.nested), true);
    const constraints = { "schedule.preference": { value: "mandatory", source: { scope: "platform", nested: { owner: "original" } } } };
    const failure = service.resolve(request({ immutableConstraints: constraints }));
    constraints["schedule.preference"].source.nested.owner = "changed";
    assert.equal(failure.immutableSource.nested.owner, "original");
    assert.equal(Object.isFrozen(failure.immutableSource.nested), true);
  });

  test("resolves workspace-only, competition-level and resource-level values", () => {
    const workspaceOnly = [{ scope: "workspace", scopeId: "workspace-1", workspaceId: "workspace-1", values: { "schedule.preference": "workspace" } }];
    assert.equal(service.resolve(request({ layers: workspaceOnly })).provenance.scope, "workspace");
    const competition = workspaceOnly.concat({ scope: "competition", scopeId: "league-1", workspaceId: "workspace-1", values: { "schedule.preference": "competition" } });
    assert.equal(service.resolve(request({ layers: competition })).provenance.scope, "competition");
    const resource = competition.concat({ scope: "resource", scopeId: "field-1", workspaceId: "workspace-1", values: { "schedule.preference": "resource" } });
    assert.equal(service.resolve(request({ layers: resource })).provenance.scope, "resource");
  });

  test("rejects a cross-workspace layer directly", () => {
    const layers = request().layers.map(layer => ({ ...layer }));
    layers[1].workspaceId = "workspace-2";
    const denied = service.resolve(request({ layers }));
    assert.equal(denied.status, "cross_workspace_input");
    assert.equal(denied.layerIndex, 1);
  });

  test("isolates nested returned configuration values", () => {
    const nested = { settings: { days: ["Monday", "Tuesday"] } };
    const layers = [{ scope: "workspace", scopeId: "workspace-1", workspaceId: "workspace-1", values: { "schedule.preference": nested } }];
    const resolved = service.resolve(request({ layers }));
    nested.settings.days[0] = "Changed";
    assert.deepEqual(resolved.value, { settings: { days: ["Monday", "Tuesday"] } });
    assert.equal(Object.isFrozen(resolved.value.settings.days), true);
  });

  test("validates exact dense array descriptors without invoking accessors", () => {
    let reads = 0;
    const accessor = [];
    Object.defineProperty(accessor, "0", { enumerable: true, get() { reads += 1; return "unsafe"; } });
    accessor.length = 1;
    const accessorLayers = [{ scope: "workspace", scopeId: "workspace-1", workspaceId: "workspace-1", values: { "schedule.preference": accessor } }];
    assert.equal(service.resolve(request({ layers: accessorLayers })).status, "invalid_input");
    assert.equal(reads, 0);

    const sparseWithExtra = [];
    sparseWithExtra.length = 2;
    sparseWithExtra[1] = "value";
    sparseWithExtra.extra = "not-an-index";
    const sparseLayers = [{ scope: "workspace", scopeId: "workspace-1", workspaceId: "workspace-1", values: { "schedule.preference": sparseWithExtra } }];
    assert.equal(service.resolve(request({ layers: sparseLayers })).status, "invalid_input");

    const hidden = ["value"];
    Object.defineProperty(hidden, "hidden", { value: true, enumerable: false });
    const hiddenLayers = [{ scope: "workspace", scopeId: "workspace-1", workspaceId: "workspace-1", values: { "schedule.preference": hidden } }];
    assert.equal(service.resolve(request({ layers: hiddenLayers })).status, "invalid_input");
  });

  test("requires primitive string scopes and keeps caller references out of failures", () => {
    let coercions = 0;
    const callerScope = { toString() { coercions += 1; return "workspace"; }, nested: { value: "caller" } };
    const layers = [{ scope: callerScope, scopeId: "workspace-1", workspaceId: "workspace-1", values: {} }];
    const failure = service.resolve(request({ layers }));
    assert.equal(failure.status, "unknown_scope");
    assert.equal(failure.scope, null);
    assert.equal(failure.scopeType, "object");
    assert.equal(coercions, 0);
    assert.equal(Object.isFrozen(callerScope), false);
    assert.equal(Object.isFrozen(callerScope.nested), false);
    callerScope.nested.value = "changed";
    assert.equal(callerScope.nested.value, "changed");

    const boxed = [{ scope: new String("workspace"), scopeId: "workspace-1", workspaceId: "workspace-1", values: {} }];
    assert.equal(service.resolve(request({ layers: boxed })).status, "unknown_scope");
  });
}

module.exports = { request };
