function escapeProductLauncherHtml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

function renderProductLauncher() {
  const host = document.querySelector("[data-testid='product-launcher-host']");
  if (!host || typeof platformProductContextService === "undefined") return;
  const state = platformProductContextService.snapshot();
  if (!state.workspaceId || !loginService?.isLoggedIn?.()) {
    host.innerHTML = "";
    host.hidden = true;
    return;
  }
  host.hidden = false;
  if (state.unavailable) {
    host.innerHTML = `<div class="product-launcher product-launcher-unavailable" data-testid="product-launcher"><span class="product-launcher-label">Products</span><strong data-testid="product-unavailable">No products enabled</strong></div>`;
    return;
  }
  if (state.availableProducts.length === 1) {
    const product = state.availableProducts[0];
    host.innerHTML = `<div class="product-launcher product-launcher-single" data-testid="product-launcher"><span class="product-launcher-label">Product</span><strong data-testid="active-product-name">${escapeProductLauncherHtml(product.label)}</strong></div>`;
    return;
  }
  host.innerHTML = `<div class="product-launcher" data-testid="product-launcher">
    <label class="product-launcher-label" for="product-launcher-select">Product</label>
    <select id="product-launcher-select" data-testid="product-launcher-select" aria-label="Active product">
      <option value="" ${state.activeProduct ? "" : "selected"} disabled>Choose a product</option>
      ${state.availableProducts.map(product => `<option value="${escapeProductLauncherHtml(product.id)}" ${state.activeProduct?.id === product.id ? "selected" : ""}>${escapeProductLauncherHtml(product.label)}</option>`).join("")}
    </select>
  </div>`;
  host.querySelector("[data-testid='product-launcher-select']")?.addEventListener("change", event => selectProductFromUi(event.target.value));
}

function selectProductFromUi(productId) {
  const result = platformProductContextService.select(productId);
  if (!result.success) {
    toastService?.error?.(result.message);
    renderProductLauncher();
    return result;
  }
  const intent = platformProductContextService.landingIntent();
  window.history.replaceState({ blueCrewPage: intent.page, context: { productId: intent.productId } }, "", window.location.href);
  renderPage(intent.page, { productId: intent.productId });
  toastService?.success?.(result.message);
  return result;
}
