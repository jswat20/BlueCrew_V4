"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const migrationPath = fs.readdirSync(path.join(root, "supabase/migrations"))
  .find(name => name.endsWith("_ep004b_authoritative_configuration.sql"));
const migration = fs.readFileSync(path.join(root, "supabase/migrations", migrationPath), "utf8");
const repository = fs.readFileSync(path.join(root, "js/repositories/supabaseSharedRepository.js"), "utf8");
const serviceSource = fs.readFileSync(path.join(root, "js/services/platformConfigurationService.js"), "utf8");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");

test("EP-004B migration is additive, RLS protected, and public RPCs are invokers", () => {
  for (const table of ["platform_configuration_key_definitions", "organization_configuration_change_requests", "organization_configuration_revisions"]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`, "i"));
  }
  assert.match(migration, /organization_configuration_requests_update_admin[\s\S]*using \([\s\S]*with check \(/i);
  assert.match(migration, /organization_configuration_revisions_update_admin[\s\S]*using \([\s\S]*with check \(/i);
  assert.match(migration, /security invoker/g);
  assert.doesNotMatch(migration, /create or replace function public\.[\s\S]{0,900}security definer/i);
  assert.match(migration, /revoke all on public\.platform_configuration_key_definitions[\s\S]*from public, anon, authenticated/i);
});

test("EP-004B commands preserve history, concurrency, tenant scope, and audit", () => {
  for (const token of [
    "configuration_revisions_are_append_only", "configuration_stale_version",
    "configuration_scope_not_authorized", "configuration_preview_hash_mismatch",
    "configuration_key_immutable", "pg_advisory_xact_lock", "workspace_audit_events"
  ]) assert.ok(migration.includes(token), `missing ${token}`);
  assert.match(migration, /case when v_revision\.is_clear then 'configuration\.cleared' else 'configuration\.set' end/);
  assert.match(migration, /if v_request\.status = 'confirmed'[\s\S]*return v_revision/i);
});

test("EP-004B contains no operational or communication mutations", () => {
  const mutationTargets = ["games", "game_assignments", "assignment_claims", "field_reservations", "notifications", "messages", "communication_events"];
  for (const table of mutationTargets) {
    assert.doesNotMatch(migration, new RegExp(`(?:insert\\s+into|update|delete\\s+from)\\s+public\\.${table}\\b`, "i"));
  }
});

test("repository exposes only the accepted read, prepare, and confirm RPC adapters", () => {
  for (const rpc of ["get_platform_configuration_layers", "get_platform_configuration_history", "prepare_platform_configuration_change", "confirm_platform_configuration_change"]) {
    assert.ok(repository.includes(`db.rpc("${rpc}"`));
  }
});

test("service returns plain data and delegates authoritative operations", async () => {
  const calls = [];
  const context = {
    module: { exports: {} },
    workspaceService: { snapshot: () => ({ activeWorkspace: { organizationId: "workspace-a" } }) },
    platformConfigurationContractService: { resolve: input => ({ success: true, input }) },
    supabaseSharedRepository: {
      getPlatformConfigurationLayers: async key => ({ data: [{ configuration_key: key, scope_type: "workspace", scope_id: "workspace-a", owner_record_type: "organization", value: { compact: true }, version: 1, revision_id: "revision-1", confirmed_at: "2026-11-29T00:00:00Z" }], error: null }),
      preparePlatformConfigurationChange: async input => { calls.push(["prepare", input]); return { data: { id: "request-1" }, error: null }; },
      confirmPlatformConfigurationChange: async (...args) => { calls.push(["confirm", ...args]); return { data: { id: "revision-1" }, error: null }; },
      getPlatformConfigurationHistory: async () => ({ data: [], error: null })
    }
  };
  vm.runInNewContext(serviceSource, context);
  const service = context.module.exports;
  const resolved = await service.resolve("ui.compact", { impact: { mode: "read" }, ownership: { domain: "workspace" } });
  assert.equal(resolved.success, true);
  assert.equal(resolved.input.layers[0].workspaceId, "workspace-a");
  assert.deepEqual(JSON.parse(JSON.stringify(resolved.input.layers[0].values)), { "ui.compact": { compact: true } });
  assert.equal((await service.prepare({ clientRequestId: "request-1" })).status, "prepared");
  assert.equal((await service.confirm("request-1", "hash")).status, "confirmed");
  assert.deepEqual(calls.map(item => item[0]), ["prepare", "confirm"]);
});

test("index loads EP-004B after repository and EP-004A", () => {
  const repositoryIndex = index.indexOf("js/repositories/supabaseSharedRepository.js");
  const contractIndex = index.indexOf("js/services/platformConfigurationContractService.js");
  const persistenceIndex = index.indexOf("js/services/platformConfigurationService.js");
  assert.ok(repositoryIndex >= 0 && contractIndex > repositoryIndex && persistenceIndex > contractIndex);
});

test("EP-004A accepted files remain unchanged", () => {
  const hashes = {
    "docs/v2/EP004_CONFIGURATION_CONTRACT.md": "147aeb810b996031aa78f9231d3ff4980d51f782f4abf7cb04689249c0126b88",
    "js/services/platformConfigurationContractService.js": "1d7712c98c4e69c0c95280fb7a7a794e13793e1227320c3eee0627902080aad0",
    "tests/platform-configuration-contract.spec.js": "71ef4c630a4db8ac2559bca21463c46e258c83710e89b64800ee965642e28830"
  };
  const crypto = require("node:crypto");
  for (const [file, expected] of Object.entries(hashes)) {
    const actual = crypto.createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex");
    assert.equal(actual, expected, file);
  }
});

 test("explicit applicability preserves accepted ranks and exact revision provenance", async () => {
  const context = { module: { exports: {} }, workspaceService: { snapshot: () => ({ activeWorkspace: { organizationId: "w" } }) }, supabaseSharedRepository: { getPlatformConfigurationLayers: async () => ({ data: [
    {configuration_key:"k",scope_type:"workspace",scope_id:"w",owner_record_type:"organization",value:10,version:1,revision_id:"r0"},
    {configuration_key:"k",scope_type:"division",scope_id:"a",owner_record_type:"league_division",value:20,version:1,revision_id:"r1"},
    {configuration_key:"k",scope_type:"division",scope_id:"b",owner_record_type:"league_division",value:30,version:1,revision_id:"r2"}
  ] }) } };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root,"js/services/platformConfigurationContractService.js"),"utf8"),context);
  vm.runInContext(serviceSource,context);
  const result = await vm.runInContext(`(async()=>{ const s=module.exports; return [await s.resolve("k"),await s.resolve("k",{applicableScopes:[{scope:"division",scopeId:"a",ownerRecordType:"league_division"}]}),await s.resolve("k",{applicableScopes:[]}),await s.resolve("k",{applicableScopes:null})]; })()`,context);
  assert.equal(result[0].status,"conflict"); assert.equal(result[1].value,20); assert.equal(result[1].provenance.revisionId,"r1"); assert.equal(result[2].value,10); assert.equal(result[3].status,"invalid_applicability");
});
