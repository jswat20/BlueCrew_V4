const platformProductContextService = (() => {
  const STORAGE_PREFIX = "slate.product-context.";
  const catalog = Object.freeze([
    Object.freeze({ id: "league", moduleCode: "league", label: "League Management", shortLabel: "League", landingPage: "dashboard" }),
    Object.freeze({ id: "officials", moduleCode: "umpire", label: "Officials Management", shortLabel: "Officials", landingPage: "dashboard" }),
    Object.freeze({ id: "tournament", moduleCode: "tournament", label: "Tournament Management", shortLabel: "Tournament", landingPage: "dashboard" }),
    Object.freeze({ id: "facility", moduleCode: "facility", label: "Facility Scheduling", shortLabel: "Facilities", landingPage: "dashboard" })
  ]);
  let state = emptyState();

  function emptyState() {
    return { contextType: null, workspaceId: "", availableProducts: [], activeProduct: null, selectionRequired: false, unavailable: true };
  }

  function storageKey(workspaceId) {
    return `${STORAGE_PREFIX}${String(workspaceId || "")}`;
  }

  function enabledProducts(workspace) {
    const enabled = new Set(Array.isArray(workspace?.enabledModules) ? workspace.enabledModules : []);
    return catalog.filter(product => enabled.has(product.moduleCode));
  }

  function readPreference(workspaceId) {
    try { return window.localStorage.getItem(storageKey(workspaceId)) || ""; }
    catch (_) { return ""; }
  }

  function writePreference(workspaceId, productId) {
    try { window.localStorage.setItem(storageKey(workspaceId), productId); }
    catch (_) { /* Preference storage is optional; authorization never depends on it. */ }
  }

  function removePreference(workspaceId) {
    try { window.localStorage.removeItem(storageKey(workspaceId)); }
    catch (_) { /* Preference storage is optional; authorization never depends on it. */ }
  }

  function publish() {
    if (typeof document !== "undefined" && document.body) {
      if (state.activeProduct?.id) document.body.dataset.productContext = state.activeProduct.id;
      else delete document.body.dataset.productContext;
    }
    if (typeof renderProductLauncher === "function") renderProductLauncher();
  }

  function reconcile(workspace = null) {
    if (!workspace?.organizationId) {
      state = emptyState();
      publish();
      return snapshot();
    }
    const availableProducts = enabledProducts(workspace);
    const preferredId = readPreference(workspace.organizationId);
    const preferred = availableProducts.find(product => product.id === preferredId) || null;
    if (preferredId && !preferred) removePreference(workspace.organizationId);
    const existing = state.workspaceId === String(workspace.organizationId)
      ? availableProducts.find(product => product.id === state.activeProduct?.id) || null
      : null;
    const activeProduct = preferred || existing || (availableProducts.length === 1 ? availableProducts[0] : null);
    state = {
      contextType: "organizational",
      workspaceId: String(workspace.organizationId),
      availableProducts,
      activeProduct,
      selectionRequired: availableProducts.length > 1 && !activeProduct,
      unavailable: availableProducts.length === 0
    };
    publish();
    return snapshot();
  }

  function select(productId) {
    const workspace = typeof workspaceService !== "undefined" ? workspaceService.snapshot().activeWorkspace : null;
    const refreshed = reconcile(workspace);
    const selected = refreshed.availableProducts.find(product => product.id === String(productId)) || null;
    if (!selected || String(workspace?.organizationId || "") !== refreshed.workspaceId) {
      return { success: false, message: "Product access is not enabled for this workspace.", data: snapshot() };
    }
    state = { ...state, activeProduct: selected, selectionRequired: false };
    writePreference(state.workspaceId, selected.id);
    publish();
    return { success: true, message: `${selected.label} selected.`, data: snapshot() };
  }

  function clear() {
    state = emptyState();
    publish();
  }

  function landingIntent() {
    if (state.unavailable) return { kind: "unavailable", page: "dashboard", productId: "" };
    if (state.activeProduct) return { kind: "product-overview", page: state.activeProduct.landingPage, productId: state.activeProduct.id };
    return { kind: "workspace-home", page: "dashboard", productId: "" };
  }

  function snapshot() {
    return {
      contextType: state.contextType,
      workspaceId: state.workspaceId,
      availableProducts: state.availableProducts.map(product => ({ ...product })),
      activeProduct: state.activeProduct ? { ...state.activeProduct } : null,
      selectionRequired: state.selectionRequired,
      unavailable: state.unavailable
    };
  }

  return { catalog: () => catalog.map(product => ({ ...product })), reconcile, select, clear, landingIntent, snapshot };
})();
