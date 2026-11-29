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

  function isSupportedScalar(value) {
    return value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
  }

  function isSupportedValue(value, ancestors = new Set()) {
    if (isSupportedScalar(value)) return true;
    if (!value || typeof value !== "object" || ancestors.has(value)) return false;
    ancestors.add(value);
    let valid = true;
    if (Array.isArray(value)) {
      const descriptors = Object.getOwnPropertyDescriptors(value);
      const ownKeys = Reflect.ownKeys(value);
      valid = ownKeys.length === value.length + 1
        && ownKeys.every(key => key === "length" || (typeof key === "string" && /^(0|[1-9]\d*)$/.test(key) && Number(key) < value.length))
        && Array.from({ length: value.length }, (_, index) => String(index)).every(key => {
          const descriptor = descriptors[key];
          return descriptor?.enumerable === true
            && Object.prototype.hasOwnProperty.call(descriptor, "value")
            && isSupportedValue(descriptor.value, ancestors);
        });
    } else {
      const prototype = Object.getPrototypeOf(value);
      const names = Object.keys(value);
      const ownKeys = Reflect.ownKeys(value);
      const descriptors = Object.getOwnPropertyDescriptors(value);
      valid = (prototype === Object.prototype || prototype === null)
        && ownKeys.length === names.length
        && names.every(name => descriptors[name]?.enumerable === true && Object.prototype.hasOwnProperty.call(descriptors[name], "value") && isSupportedValue(descriptors[name].value, ancestors));
    }
    ancestors.delete(value);
    return valid;
  }

  function clone(value) {
    if (isSupportedScalar(value)) return value;
    if (Array.isArray(value)) return value.map(clone);
    const output = {};
    for (const key of Object.keys(value)) {
      Object.defineProperty(output, key, { value: clone(value[key]), enumerable: true, writable: true, configurable: true });
    }
    return output;
  }

  function structuralEqual(left, right) {
    if (isSupportedScalar(left) || isSupportedScalar(right)) return Object.is(left, right);
    if (Array.isArray(left) || Array.isArray(right)) {
      return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => structuralEqual(item, right[index]));
    }
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    return leftKeys.length === rightKeys.length
      && leftKeys.every((key, index) => key === rightKeys[index] && structuralEqual(left[key], right[key]));
  }

  function deepFreeze(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
    Object.values(value).forEach(deepFreeze);
    return Object.freeze(value);
  }

  function result(status, details = {}) {
    return deepFreeze({ success: status === STATUS.RESOLVED || status === STATUS.RESOLVED_IMMUTABLE, status, ...details });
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
    if (input.authorization?.isAuthorized !== true) return result(STATUS.UNAUTHORIZED_INPUT, { reason: "already_authorized_input_required" });
    if (typeof input.workspaceId !== "string" || !input.workspaceId.trim() || input.authorization.workspaceId !== input.workspaceId) {
      return result(STATUS.CROSS_WORKSPACE_INPUT, { reason: "authorized_workspace_mismatch" });
    }
    if (typeof input.key !== "string" || !input.key.trim() || !Array.isArray(input.layers)) {
      return result(STATUS.INVALID_INPUT, { reason: "key_and_layers_required" });
    }
    if (typeof input.purpose !== "string" || !input.purpose.trim()
      || !input.impact || typeof input.impact !== "object" || Array.isArray(input.impact) || Object.keys(input.impact).length === 0 || !isSupportedValue(input.impact)
      || !input.ownership || typeof input.ownership !== "object" || Array.isArray(input.ownership) || Object.keys(input.ownership).length === 0 || !isSupportedValue(input.ownership)) {
      return result(STATUS.INVALID_METADATA, { reason: "purpose_impact_and_ownership_required" });
    }
    if (input.immutableConstraints !== undefined && (!input.immutableConstraints || typeof input.immutableConstraints !== "object" || Array.isArray(input.immutableConstraints) || !isSupportedValue(input.immutableConstraints))) {
      return result(STATUS.INVALID_INPUT, { reason: "immutable_constraints_object_required" });
    }
    if ((input.expectedVersion !== undefined && !isSupportedScalar(input.expectedVersion)) || (input.actualVersion !== undefined && !isSupportedScalar(input.actualVersion))) {
      return result(STATUS.INVALID_INPUT, { reason: "scalar_configuration_versions_required" });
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
      const scopeDescriptor = layer && typeof layer === "object" ? Object.getOwnPropertyDescriptor(layer, "scope") : null;
      const scope = scopeDescriptor && Object.prototype.hasOwnProperty.call(scopeDescriptor, "value") ? scopeDescriptor.value : undefined;
      if (typeof scope !== "string" || !Object.prototype.hasOwnProperty.call(SCOPE_RANK, scope)) {
        return result(STATUS.UNKNOWN_SCOPE, {
          key,
          reason: "recognized_string_scope_required",
          layerIndex: index,
          scope: typeof scope === "string" ? scope : null,
          scopeType: scope === null ? "null" : typeof scope
        });
      }
      if (layer.workspaceId !== input.workspaceId) {
        return result(STATUS.CROSS_WORKSPACE_INPUT, { key, reason: "layer_workspace_mismatch", layerIndex: index });
      }
      if (!layer.scopeId || typeof layer.scopeId !== "string" || !layer.values || typeof layer.values !== "object" || Array.isArray(layer.values)) {
        return result(STATUS.INVALID_INPUT, { key, reason: "layer_scope_id_and_values_required", layerIndex: index });
      }
      if (!isSupportedValue(layer.values) || (layer.version !== undefined && !isSupportedScalar(layer.version))) {
        return result(STATUS.INVALID_INPUT, { key, reason: "json_safe_layer_values_and_scalar_version_required", layerIndex: index });
      }
      if (Object.prototype.hasOwnProperty.call(layer.values, key) && layer.values[key] !== undefined) {
        candidates.push({
          rank: SCOPE_RANK[scope],
          value: clone(layer.values[key]),
          source: { scope, scopeId: layer.scopeId, workspaceId: layer.workspaceId, version: layer.version ?? null }
        });
      }
    }

    const hasImmutable = Boolean(input.immutableConstraints) && Object.prototype.hasOwnProperty.call(input.immutableConstraints, key);
    const immutable = hasImmutable ? input.immutableConstraints[key] : undefined;
    if (hasImmutable) {
      if (!immutable || typeof immutable !== "object"
        || !Object.prototype.hasOwnProperty.call(immutable, "value")
        || !Object.prototype.hasOwnProperty.call(immutable, "source")
        || !immutable.source) {
        return result(STATUS.INVALID_INPUT, { key, reason: "immutable_constraint_value_and_source_required" });
      }
      if (!isSupportedValue(immutable.value) || !isSupportedValue(immutable.source)) {
        return result(STATUS.INVALID_INPUT, { key, reason: "json_safe_immutable_value_and_source_required" });
      }
      const attempted = candidates.find(candidate => !structuralEqual(candidate.value, immutable.value));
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
