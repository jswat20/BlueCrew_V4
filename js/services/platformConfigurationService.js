"use strict";

const platformConfigurationService = (() => {
  const SCOPE_MAP = Object.freeze({
    workspace: "workspace",
    product: "product",
    competition: "competition",
    division: "division",
    resource: "resource"
  });

  function activeWorkspaceId() {
    return String(workspaceService?.snapshot?.().activeWorkspace?.organizationId || "");
  }

  function plainObject(value) {
    return value && typeof value === "object" && !Array.isArray(value)
      ? JSON.parse(JSON.stringify(value))
      : {};
  }

  function normalizeLayer(row = {}) {
    return {
      workspaceId: activeWorkspaceId(),
      scope: SCOPE_MAP[row.scope_type] || "",
      scopeId: String(row.scope_id || ""),
      values: { [String(row.configuration_key || "")]: row.value },
      version: row.version ?? null,
      provenance: {
        revisionId: String(row.revision_id || ""),
        ownerRecordType: String(row.owner_record_type || ""),
        confirmedAt: row.confirmed_at || null
      }
    };
  }

  async function loadLayers(configurationKey) {
    const workspaceId = activeWorkspaceId();
    if (!workspaceId) return { success: false, status: "workspace_required", data: [] };
    const result = await supabaseSharedRepository.getPlatformConfigurationLayers(configurationKey);
    if (activeWorkspaceId() !== workspaceId) return { success: false, status: "workspace_changed", data: [] };
    if (result.error) return { success: false, status: "read_failed", message: result.error.message, data: [] };
    return { success: true, status: "loaded", data: (result.data || []).map(normalizeLayer) };
  }

  async function resolve(configurationKey, metadata = {}) {
    const loaded = await loadLayers(configurationKey);
    if (!loaded.success) return loaded;
    const workspaceId = activeWorkspaceId();
    let layers = loaded.data;
    // Product adapters supply applicable record identities; never invent precedence.
    if (metadata.applicableScopes !== undefined) {
      const scopes = metadata.applicableScopes;
      if (!Array.isArray(scopes) || scopes.some(item => !item ||
        !Object.prototype.hasOwnProperty.call(SCOPE_MAP, item.scope) ||
        item.scope === "workspace" || typeof item.scopeId !== "string" || !item.scopeId ||
        typeof item.ownerRecordType !== "string" || !item.ownerRecordType)) {
        return { success: false, status: "invalid_applicability" };
      }
      layers = layers.filter(layer => layer.scope === "workspace" || scopes.some(item =>
        item.scope === layer.scope && item.scopeId === layer.scopeId &&
        item.ownerRecordType === layer.provenance.ownerRecordType));
    }
    const resolved = platformConfigurationContractService.resolve({
      workspaceId,
      key: configurationKey,
      layers,
      authorization: { isAuthorized: true, workspaceId },
      purpose: String(metadata.purpose || "Read authoritative configuration"),
      impact: plainObject(metadata.impact || { mode: "read_only" }),
      ownership: plainObject(metadata.ownership || { domain: "platform_configuration" })
    });
    if (resolved.status === "resolved") {
      const winner = layers.find(layer => layer.scope === resolved.provenance.scope &&
        layer.scopeId === resolved.provenance.scopeId && layer.version === resolved.provenance.version);
      if (winner) return { ...resolved, provenance: { ...resolved.provenance, ...winner.provenance } };
    }
    return resolved;
  }

  async function prepare(input = {}) {
    const workspaceId = activeWorkspaceId();
    if (!workspaceId) return { success: false, status: "workspace_required" };
    const result = await supabaseSharedRepository.preparePlatformConfigurationChange(input);
    return result.error
      ? { success: false, status: "prepare_failed", message: result.error.message }
      : { success: true, status: "prepared", data: plainObject(result.data) };
  }

  async function confirm(changeRequestId, previewHash) {
    const workspaceId = activeWorkspaceId();
    if (!workspaceId) return { success: false, status: "workspace_required" };
    const result = await supabaseSharedRepository.confirmPlatformConfigurationChange(changeRequestId, previewHash);
    return result.error
      ? { success: false, status: "confirm_failed", message: result.error.message }
      : { success: true, status: "confirmed", data: plainObject(result.data) };
  }

  async function history(configurationKey) {
    const result = await supabaseSharedRepository.getPlatformConfigurationHistory(configurationKey);
    return result.error
      ? { success: false, status: "history_failed", message: result.error.message, data: [] }
      : { success: true, status: "loaded", data: (result.data || []).map(plainObject) };
  }

  return Object.freeze({ loadLayers, resolve, prepare, confirm, history });
})();

if (typeof module !== "undefined" && module.exports) module.exports = platformConfigurationService;
