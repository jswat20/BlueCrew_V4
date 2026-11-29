import fs from "node:fs";
import path from "node:path";
import { test, expect } from "./fixtures/supabase-auth.fixture.js";

const root = process.cwd();
const administrator = {
  id: "profile-product-admin", auth_user_id: "auth-product-admin", organization_id: "organization-products",
  first_name: "Product", last_name: "Administrator", email: "products@example.test", phone: "",
  role: "administrator", status: "approved", communication_preferences: {}
};

function workspace(id, modules) {
  return {
    organization_id: id, organization_name: `${id} workspace`, organization_slug: id,
    organization_timezone: "America/New_York", membership_id: `membership-${id}`,
    profile_id: administrator.id, membership_status: "approved", role_code: "administrator",
    enabled_modules: modules, profile: { ...administrator, organization_id: id }, crewId: null
  };
}

test("keeps the product selector non-authoritative and free of entitlement mutation APIs", () => {
  const source = fs.readFileSync(path.join(root, "js/services/platformProductContextService.js"), "utf8");
  expect(source).not.toMatch(/supabase|enableWorkspaceModule|enabled_modules\s*=|rpc\s*\(/i);
  expect(source).toContain('moduleCode: "umpire"');
  expect(source).toContain('id: "officials"');
});

test.describe("organizational product context", () => {
  test.use({
    supabaseScenario: {
      initialSession: true,
      profile: administrator,
      workspaces: [workspace("organization-products", ["facility", "tournament", "umpire", "league"])],
      activeWorkspaceId: "organization-products"
    }
  });

  test("presents enabled products in fixed canonical order and persists a valid preference", async ({ supabaseAuthApp }) => {
    const { page } = supabaseAuthApp;
    const selector = page.getByTestId("product-launcher-select");
    await expect(selector).toBeVisible();
    await expect(selector.locator("option")).toHaveText([
      "Choose a product", "League Management", "Officials Management", "Tournament Management", "Facility Scheduling"
    ]);
    await selector.selectOption("tournament");
    await expect(page.locator("body")).toHaveAttribute("data-product-context", "tournament");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("slate.product-context.organization-products"))).toBe("tournament");
    await page.reload();
    await expect(page.getByTestId("product-launcher-select")).toHaveValue("tournament");
    await expect(page.locator("body")).toHaveAttribute("data-product-context", "tournament");
  });

  test("resolves all 16 organizational entitlement states without inventing products", async ({ supabaseAuthApp }) => {
    const { page } = supabaseAuthApp;
    const states = await page.evaluate(() => {
      const modules = ["league", "umpire", "tournament", "facility"];
      const results = Array.from({ length: 16 }, (_, mask) => {
        const enabledModules = modules.filter((_, index) => mask & (1 << index));
        const snapshot = platformProductContextService.reconcile({ organizationId: `combination-${mask}`, enabledModules });
        return {
          mask,
          contextType: snapshot.contextType,
          ids: snapshot.availableProducts.map(product => product.id),
          unavailable: snapshot.unavailable,
          intent: platformProductContextService.landingIntent().kind
        };
      });
      platformProductContextService.reconcile({ organizationId: "combination-zero", enabledModules: [] });
      return results;
    });
    expect(states).toHaveLength(16);
    expect(states[0]).toMatchObject({ contextType: "organizational", ids: [], unavailable: true, intent: "unavailable" });
    expect(states[15]).toMatchObject({ ids: ["league", "officials", "tournament", "facility"], unavailable: false, intent: "workspace-home" });
    for (const state of states.slice(1)) expect(state.ids.length).toBeGreaterThan(0);
    await expect(page.getByTestId("product-unavailable")).toHaveText("No products enabled");
  });

  test("rejects unknown and disabled product selections without changing context", async ({ supabaseAuthApp }) => {
    const { page } = supabaseAuthApp;
    const result = await page.evaluate(() => platformProductContextService.select("billing"));
    expect(result.success).toBe(false);
    expect(result.data.activeProduct).toBeNull();
    await expect(page.locator("body")).not.toHaveAttribute("data-product-context", /.+/);
  });

  test("recovers an invalid deep-link product context to the safe dashboard", async ({ supabaseAuthApp }) => {
    const { page } = supabaseAuthApp;
    await page.evaluate(() => renderPage("dashboard", { productId: "personal-officials-pro" }));
    await expect.poll(() => page.evaluate(() => window.BlueCrew.test.currentPage)).toBe("dashboard");
    expect(await page.evaluate(() => history.state)).toMatchObject({ blueCrewPage: "dashboard", context: {} });
    expect(await page.evaluate(() => platformProductContextService.snapshot().activeProduct)).toBeNull();
  });
});

test.describe("single-product and cross-workspace context", () => {
  const secondProfile = { ...administrator, id: "profile-second", organization_id: "organization-second" };
  const workspaces = [
    workspace("organization-first", ["league", "tournament"]),
    { ...workspace("organization-second", ["umpire"]), profile_id: secondProfile.id, profile: secondProfile }
  ];
  test.use({ supabaseScenario: { initialSession: true, profile: administrator, workspaces, activeWorkspaceId: "" } });

  test("auto-selects a sole product and clears the previous workspace product", async ({ supabaseAuthApp }) => {
    const { page } = supabaseAuthApp;
    await page.getByTestId("workspace-option").filter({ hasText: "organization-first workspace" }).click();
    await page.getByTestId("product-launcher-select").selectOption("tournament");
    await expect(page.locator("body")).toHaveAttribute("data-product-context", "tournament");
    await page.getByTestId("workspace-switcher-select").selectOption("organization-second");
    await expect(page.getByTestId("active-product-name")).toHaveText("Officials Management");
    await expect(page.locator("body")).toHaveAttribute("data-product-context", "officials");
    const context = await page.evaluate(() => platformProductContextService.snapshot());
    expect(context.contextType).toBe("organizational");
    expect(context.workspaceId).toBe("organization-second");
    expect(context.availableProducts.map(product => product.id)).toEqual(["officials"]);
    expect(await page.evaluate(() => platformProductContextService.landingIntent().kind)).toBe("product-overview");
  });

  test("ignores a remembered product that is not enabled in the selected workspace", async ({ supabaseAuthApp }) => {
    const { page } = supabaseAuthApp;
    await page.evaluate(() => localStorage.setItem("slate.product-context.organization-second", "tournament"));
    await page.getByTestId("workspace-option").filter({ hasText: "organization-second workspace" }).click();
    await expect(page.getByTestId("active-product-name")).toHaveText("Officials Management");
    await expect(page.locator("body")).toHaveAttribute("data-product-context", "officials");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("slate.product-context.organization-second"))).toBeNull();
  });
});
