"use strict";

const platformConfigurationContractService = (() => {
  const SCOPE_RANK = Object.freeze({
    workspace: 0,
    product: 1,
    competition: 1,
    division: 2,
    resource: 2
  });

  const STATUS = Object.freeze({
    RESOLVED: "resolved",
    RESOLVED_IMMUTABLE: "resolved_immutable",
    UNSET: "unset",
    INVALID_INPUT: "invalid_input",
    INVALID_METADATA: "invalid_metadata",
    UNAUTHORIZED_INPUT: "unauthorized_input",
    CROSS_WORKSPACE_INPUT: "cross_workspace_input",
    STALE_INPUT: "stale_input",
    UNKNOWN_SCOPE: "unknown_scope",
    CONFLICT: "conflict",
    IMMUTABLE_OVERRIDE: "immutable_override"
  });

  function clone(value) {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value));
  }

  function result(status, details = {}) {
    return Object.freeze({ success: status === STATUS.RESOLVED || status === STATUS.RESOLVED_IMMUTABLE, status, ...details });
  }

  function metadata(input) {
    return {
      purpose: input.purpose.trim(),
      impact: clone(input.impact),
      ownership: clone(input.ownership)
    };
  }

  function validate(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return result(STATUS.INVALID_INPUT, { reason: "input_object_required" });
    try { JSON.stringify(input); }
    catch (_) { return result(STATUS.INVALID_INPUT, { reason: "json_safe_input_required" }); }
    if (input.authorization?.isAuthorized !== true) return result(STATUS.UNAUTHORIZED_INPUT, { reason: "already_authorized_input_required" });
    if (typeof input.workspaceId !== "string" || !input.workspaceId.trim() || input.authorization.workspaceId !== input.workspaceId) {
      return result(STATUS.CROSS_WORKSPACE_INPUT, { reason: "authorized_workspace_mismatch" });
    }
    if (typeof input.key !== "string" || !input.key.trim() || !Array.isArray(input.layers)) {
      return result(STATUS.INVALID_INPUT, { reason: "key_and_layers_required" });
    }
    if (typeof input.purpose !== "string" || !input.purpose.trim()
      || !input.impact || typeof input.impact !== "object" || Array.isArray(input.impact) || Object.keys(input.impact).length === 0
      || !input.ownership || typeof input.ownership !== "object" || Array.isArray(input.ownership) || Object.keys(input.ownership).length === 0) {
      return result(STATUS.INVALID_METADATA, { reason: "purpose_impact_and_ownership_required" });
    }
    if (input.immutableConstraints !== undefined && (!input.immutableConstraints || typeof input.immutableConstraints !== "object" || Array.isArray(input.immutableConstraints))) {
      return result(STATUS.INVALID_INPUT, { reason: "immutable_constraints_object_required" });
    }
    if (input.expectedVersion !== undefined && input.actualVersion !== undefined && input.expectedVersion !== input.actualVersion) {
      return result(STATUS.STALE_INPUT, { reason: "configuration_version_mismatch", expectedVersion: input.expectedVersion, actualVersion: input.actualVersion });
    }
    return null;
  }

  function resolve(input) {
    const invalid = validate(input);
    if (invalid) return invalid;

    const key = input.key.trim();
    const candidates = [];
    for (let index = 0; index < input.layers.length; index += 1) {
      const layer = input.layers[index];
      if (!layer || typeof layer !== "object" || !Object.prototype.hasOwnProperty.call(SCOPE_RANK, layer.scope)) {
        return result(STATUS.UNKNOWN_SCOPE, { key, reason: "recognized_scope_required", layerIndex: index, scope: layer?.scope ?? null });
      }
      if (layer.workspaceId !== input.workspaceId) {
        return result(STATUS.CROSS_WORKSPACE_INPUT, { key, reason: "layer_workspace_mismatch", layerIndex: index });
      }
      if (!layer.scopeId || typeof layer.scopeId !== "string" || !layer.values || typeof layer.values !== "object" || Array.isArray(layer.values)) {
        return result(STATUS.INVALID_INPUT, { key, reason: "layer_scope_id_and_values_required", layerIndex: index });
      }
      if (Object.prototype.hasOwnProperty.call(layer.values, key) && layer.values[key] !== undefined) {
        candidates.push({
          rank: SCOPE_RANK[layer.scope],
          value: clone(layer.values[key]),
          source: { scope: layer.scope, scopeId: layer.scopeId, workspaceId: layer.workspaceId, version: layer.version ?? null }
        });
      }
    }

    const immutable = input.immutableConstraints?.[key];
    if (immutable !== undefined) {
      if (!immutable || typeof immutable !== "object" || !("value" in immutable) || !immutable.source) {
        return result(STATUS.INVALID_INPUT, { key, reason: "immutable_constraint_value_and_source_required" });
      }
      const attempted = candidates.find(candidate => JSON.stringify(candidate.value) !== JSON.stringify(immutable.value));
      if (attempted) {
        return result(STATUS.IMMUTABLE_OVERRIDE, {
          key,
          reason: "mandatory_security_or_integrity_constraint",
          immutableSource: clone(immutable.source),
          attemptedSource: attempted.source,
          ...metadata(input)
        });
      }
      return result(STATUS.RESOLVED_IMMUTABLE, {
        key,
        value: clone(immutable.value),
        provenance: clone(immutable.source),
        immutable: true,
        ...metadata(input)
      });
    }

    if (candidates.length === 0) return result(STATUS.UNSET, { key, reason: "no_applicable_value", ...metadata(input) });
    const highestRank = Math.max(...candidates.map(candidate => candidate.rank));
    const winners = candidates.filter(candidate => candidate.rank === highestRank);
    if (winners.length !== 1) {
      return result(STATUS.CONFLICT, { key, reason: "multiple_values_at_same_precedence", sources: winners.map(winner => winner.source), ...metadata(input) });
    }
    return result(STATUS.RESOLVED, {
      key,
      value: winners[0].value,
      provenance: winners[0].source,
      immutable: false,
      ...metadata(input)
    });
  }

  return Object.freeze({ STATUS, scopeRank: () => ({ ...SCOPE_RANK }), resolve });
})();

if (typeof module !== "undefined" && module.exports) module.exports = platformConfigurationContractService;
