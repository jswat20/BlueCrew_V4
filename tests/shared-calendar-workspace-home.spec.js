import { test, expect } from "./fixtures/supabase-auth.fixture.js";

const A = "ec005c00-0000-4000-8000-000000000001";
const B = "ec005c00-0000-4000-8000-000000000002";

// Synthetic records from the accepted EP-005C direct REST response.
const recorded = JSON.parse(`{"sources":[{"state":"ready","domain":"league","records":[{"title":"League game","status":"scheduled","gameDate":"2026-03-08","gameTime":"02:30:00","workspaceId":"ec005c00-0000-4000-8000-000000000001","sourceDomain":"league","venueTimeZone":"America/New_York","sourceRecordId":"ec005c00-0000-4000-8000-000000000035","sourceRecordType":"game"}]},{"state":"ready","domain":"tournament","records":[{"title":"Tournament game","status":"scheduled","gameDate":"2026-11-01","gameTime":"01:30:00","workspaceId":"ec005c00-0000-4000-8000-000000000001","sourceDomain":"tournament","venueTimeZone":"America/New_York","sourceRecordId":"ec005c00-0000-4000-8000-000000000038","sourceRecordType":"game"},{"title":"Tournament game","status":"scheduled","gameDate":"2026-11-02","gameTime":"09:30:00","workspaceId":"ec005c00-0000-4000-8000-000000000001","sourceDomain":"tournament","venueTimeZone":"America/New_York","sourceRecordId":"ec005c00-0000-4000-8000-000000000039","sourceRecordType":"game"}]}],"workspaceId":"ec005c00-0000-4000-8000-000000000001"}`);

function workspace(id, role = "administrator") {
  const name = id === A ? "Synthetic Workspace A" : "Synthetic Workspace B";
  const profile = {
    id: "fixture-profile-" + id, auth_user_id: "fixture-calendar-admin", organization_id: id,
    role, status: "approved", first_name: "Synthetic", last_name: "Calendar",
    email: "calendar@example.test", communication_preferences: {}
  };
  return {
    organization_id: id, organization_name: name, organization_timezone: "America/New_York",
    organization_slug: id === A ? "calendar-a" : "calendar-b", membership_id: "fixture-membership-" + id,
    profile_id: profile.id, role_code: role, membership_status: "approved",
    enabled_modules: ["league", "tournament", "facility"], profile, crewId: null
  };
}

function scenario(activeWorkspaceId = A, role = "administrator") {
  const first = workspace(A, role);
  return {
    initialSession: true, activeWorkspaceId, workspaces: [first, workspace(B, role)],
    profile: first.profile,
    organization: { id: A, name: first.organization_name, slug: "calendar-a", timezone: "America/New_York", settings: {} }
  };
}

test.use({ supabaseScenario: scenario() });

test.beforeEach(async ({ page }) => {
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5501" ? route.continue() : route.abort();
  });
  await page.addInitScript(envelope => {
    const copy = value => JSON.parse(JSON.stringify(value));
    const control = { calls: [], plan: null, pending: [], delivered: 0 };
    function decorate(fixture) {
      const previous = fixture.client.rpc.bind(fixture.client);
      fixture.client.rpc = async (name, args) => {
        if (name !== "get_authorized_shared_calendar") return previous(name, args);
        control.calls.push(copy(args));
        const plan = control.plan;
        control.plan = null;
        if (plan?.hold) return new Promise(resolve => control.pending.push(resolve));
        if (plan?.error) return { data: null, error: copy(plan.error) };
        if (plan?.data) return { data: copy(plan.data), error: null };
        const data = copy(envelope);
        data.workspaceId = args.p_workspace_id;
        for (const source of data.sources) {
          for (const row of source.records) row.workspaceId = args.p_workspace_id;
        }
        return { data, error: null };
      };
      return fixture;
    }
    let fixture = window.__supabaseFixture;
    if (fixture) fixture = decorate(fixture);
    Object.defineProperty(window, "__supabaseFixture", {
      configurable: true,
      get: () => fixture,
      set: next => { fixture = decorate(next); }
    });
    window.__calendarFixture = control;
  }, recorded);
});

const preview = page => page.getByTestId("workspace-home-calendar");
const games = page => preview(page).getByRole("list", { name: "Calendar games" }).getByRole("listitem");
const calls = page => page.evaluate(() => window.__calendarFixture.calls);
const ordinaryCalls = page => page.evaluate(() => window.__supabaseFixture.calls);
const expected = { data: recorded, error: null };

async function ready(page) {
  await expect(games(page)).toHaveCount(3);
}

async function enter(page, plan) {
  await page.evaluate(plan => {
    window.__calendarFixture.plan = plan;
    renderPage("dashboard");
  }, plan);
  await expect(preview(page)).toBeHidden();
  await page.getByTestId("nav-dashboard").click();
}

async function pending(page) {
  await expect.poll(() => page.evaluate(() => window.__calendarFixture.pending.length)).toBe(1);
  await expect(preview(page).getByRole("status")).toHaveText("Loading calendar preview…");
}

async function release(page, reply) {
  await page.evaluate(async reply => {
    const control = window.__calendarFixture;
    control.pending.shift()(JSON.parse(JSON.stringify(reply)));
    // Let the promise and the component render callbacks complete.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    control.delivered += 1;
  }, reply);
}

async function switchTo(page, id) {
  await page.getByTestId("workspace-switcher-select").selectOption(id);
  await expect.poll(() => page.evaluate(() => loginService.getCurrentAccount()?.organizationId)).toBe(id);
  await expect(page.getByTestId("operations-dashboard")).toBeVisible();
  await expect(preview(page)).toBeHidden();
}

test("P0519-01 genuine authorized administrator Workspace Home", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await expect(page.locator("body")).toHaveAttribute("data-role", "administrator");
  await expect(page.getByTestId("operations-dashboard")).toBeVisible();
  await expect(preview(page).getByRole("heading", { name: "Calendar preview" })).toBeVisible();
});

test("P0519-02 one entitled origin domain has no other placeholder", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  for (const source of recorded.sources) {
    await page.evaluate(async domain => {
      const active = window.__supabaseFixture.settings.workspaces.find(workspace => workspace.organization_id === workspaceService.snapshot().activeWorkspace.organizationId);
      // Facilities keeps the existing Home entry available and is never a calendar source.
      active.enabled_modules = [domain, "facility"];
      await workspaceService.loadAuthorized();
    }, source.domain);
    await enter(page, { data: { workspaceId: A, sources: [source] } });
    await expect(games(page)).toHaveCount(source.records.length);
    const other = source.domain === "league" ? "Tournament" : "League";
    await expect(preview(page)).not.toContainText(other);
  }
});

test("P0519-03 both entitled domains render together", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await expect(preview(page).getByText("League: Ready", { exact: true })).toBeVisible();
  await expect(preview(page).getByText("Tournament: Ready", { exact: true })).toBeVisible();
});

test.describe("non-administrator boundary", () => {
  test("P0519-04 ineligible actors make no calendar request", async ({ supabaseAuthApp }) => {
    for (const role of ["league_viewer", "assigner", "umpire"]) {
      const { context, page } = await supabaseAuthApp.openContext(scenario(A, role));
      try {
        await expect.poll(() => page.evaluate(() => window.BlueCrew.test.initialized)).toBe(true);
        await expect(preview(page)).toBeHidden();
        expect((await ordinaryCalls(page)).filter(item => item.name === "get_authorized_shared_calendar")).toEqual([]);
      } finally {
        await context.close();
      }
    }
  });
});

test("P0519-05 missing, ambiguous and transitioning scope cannot read", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  const { context, page: unselected } = await supabaseAuthApp.openContext(scenario(""));
  try {
    await expect(unselected.getByTestId("workspace-selection-page")).toBeVisible();
    expect((await ordinaryCalls(unselected)).filter(call => call.name === "get_authorized_shared_calendar")).toEqual([]);
  } finally {
    await context.close();
  }

  await page.evaluate(() => {
    const client = window.__supabaseFixture.client;
    const original = client.rpc.bind(client);
    client.rpc = (name, args) => name === "get_authorized_workspaces"
      ? new Promise(resolve => { window.__resolveAuthority = resolve; })
      : original(name, args);
    void workspaceService.loadAuthorized();
  });
  await expect(preview(page)).toBeHidden();
  await page.getByTestId("nav-dashboard").click();
  expect(await calls(page)).toHaveLength(1);
  await page.evaluate(() => window.__resolveAuthority({ data: [], error: null }));
  await page.getByTestId("nav-dashboard").click();
  await expect(preview(page)).toBeHidden();
  expect(await calls(page)).toHaveLength(1);
});

test("P0519-06 product landing keeps the dashboard and excludes preview", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await page.getByTestId("product-launcher-select").selectOption("league");
  await expect(page.locator("body")).toHaveAttribute("data-product-context", "league");
  await expect(page.getByTestId("operations-dashboard")).toBeVisible();
  await expect(preview(page)).toBeHidden();
  await page.getByTestId("nav-dashboard").click();
  await expect(preview(page)).toBeHidden();
  expect(await calls(page)).toHaveLength(1);
});

test("P0519-07 fallbacks, unrelated routes and unproven history do not activate", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await page.evaluate(() => {
    renderPage("dashboard", { home: true });
    navigateTo("schedule");
    window.dispatchEvent(new PopStateEvent("popstate", { state: { blueCrewPage: "dashboard", context: { home: true } } }));
  });
  await expect(page.getByTestId("operations-dashboard")).toBeVisible();
  await expect(preview(page)).toBeHidden();
  expect(await calls(page)).toHaveLength(1);
  await page.getByTestId("nav-dashboard").click();
  await ready(page);
});

test("P0519-08 exact narrow RPC asserts only active workspace", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  expect(await calls(page)).toEqual([{ p_workspace_id: A }]);
});

test("P0519-09 rerender reuses the current Home request", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await enter(page, { hold: true });
  await pending(page);
  await page.evaluate(() => renderPage(currentPage, currentPageContext));
  await pending(page);
  expect(await calls(page)).toHaveLength(2);
  await release(page, expected);
  await ready(page);
  await page.evaluate(() => renderPage(currentPage, currentPageContext));
  await ready(page);
  expect(await calls(page)).toHaveLength(2);
});

test("P0519-10 RPC failure uses no legacy fallback", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await enter(page, { hold: true });
  await pending(page);
  // Legacy dashboard setup is allowed to load its own data independently.
  await expect.poll(() => page.evaluate(() => workspaceSetupService.snapshot().status)).not.toBe("loading");
  const before = await ordinaryCalls(page);
  await release(page, { data: null, error: { message: "private refusal" } });
  await expect(preview(page).getByRole("status")).toHaveText("Calendar preview could not be loaded.");
  const added = (await ordinaryCalls(page)).slice(before.length);
  expect(added.filter(call => /games|schedule|assignments|claims|public_tournament/i.test(call.table || call.name || ""))).toEqual([]);
});

test("P0519-11 A to B retires pending A before entering B Home", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await enter(page, { hold: true });
  await pending(page);
  await switchTo(page, B);
  await page.getByTestId("nav-dashboard").click();
  await ready(page);
  expect((await calls(page)).at(-1)).toEqual({ p_workspace_id: B });
  await release(page, { data: { workspaceId: A, sources: [] }, error: null });
  await ready(page);
});

test("P0519-12 first A result cannot appear after A to B to A", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await enter(page, { hold: true });
  await pending(page);
  await switchTo(page, B);
  await switchTo(page, A);
  await page.getByTestId("nav-dashboard").click();
  await ready(page);
  await release(page, { data: { workspaceId: A, sources: [] }, error: null });
  await ready(page);
  expect((await calls(page)).map(call => call.p_workspace_id)).toEqual([A, A, A]);
});

test("P0519-13 sign-out retires pending preview", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await enter(page, { hold: true });
  await pending(page);
  await page.evaluate(() => {
    const client = window.__supabaseFixture.client;
    const original = client.rpc.bind(client);
    client.rpc = async (name, args) => {
      if (name === "clear_active_workspace") {
        await new Promise(resolve => { window.__finishCalendarLogout = resolve; });
      }
      return original(name, args);
    };
  });
  await page.getByTestId("nav-logout").click();
  await expect.poll(() => page.evaluate(() => typeof window.__finishCalendarLogout)).toBe("function");
  await expect(preview(page)).toBeHidden();
  await page.getByTestId("nav-dashboard").click();
  await expect(preview(page)).toBeHidden();
  expect(await calls(page)).toHaveLength(2);
  await release(page, expected);
  await expect(preview(page)).toBeHidden();
  await page.evaluate(() => window.__finishCalendarLogout());
  await expect(page.locator("body")).toHaveAttribute("data-page", "login");
  await expect(preview(page)).toBeHidden();
});

test("P0519-14 removed route prevents stale success or error repaint", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  for (const reply of [expected, { data: null, error: { message: "private route error" } }]) {
    await enter(page, { hold: true });
    await pending(page);
    await page.evaluate(() => navigateTo("schedule"));
    await expect(preview(page)).toBeHidden();
    await release(page, reply);
    await expect(preview(page)).toBeHidden();
    await expect(page.locator("body")).not.toContainText("private route error");
  }
});

test("P0519-15 rejects another workspace envelope or embedded record", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  const foreignRecord = structuredClone(recorded);
  foreignRecord.sources[0].records[0].workspaceId = B;
  for (const data of [{ ...recorded, workspaceId: B }, foreignRecord]) {
    await enter(page, { data });
    await expect(preview(page).getByRole("status")).toHaveText("Calendar preview could not be loaded.");
    await expect(games(page)).toHaveCount(0);
  }
});

test("P0519-16 stale errors and superseded authority cannot resurrect data", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await enter(page, { hold: true });
  await pending(page);
  await page.evaluate(otherWorkspace => {
    const client = window.__supabaseFixture.client;
    const original = client.rpc.bind(client);
    client.rpc = (name, args) => {
      if (name === "get_authorized_workspaces") {
        return new Promise(resolve => { window.__releaseCalendarAuthority = resolve; });
      }
      if (name === "select_active_workspace" && args.p_organization_id === otherWorkspace) {
        return Promise.resolve({ error: { message: "denied" } });
      }
      return original(name, args);
    };
    window.__calendarReload = workspaceService.loadAuthorized();
  }, B);
  await expect.poll(() => page.evaluate(() => typeof window.__releaseCalendarAuthority)).toBe("function");
  await expect(preview(page)).toBeHidden();
  const states = await page.evaluate(async id => {
    const failure = await workspaceService.select(id);
    window.__releaseCalendarAuthority({ data: [], error: null });
    const superseded = await window.__calendarReload;
    return [failure.success, superseded.success, workspaceService.calendarScope().workspace];
  }, B);
  expect(states).toEqual([false, false, null]);
  await release(page, { data: null, error: { message: "late authority error" } });
  await expect(preview(page)).toBeHidden();
});

test("P0519-17 loading differs from an unavailable source", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await enter(page, { hold: true });
  await pending(page);
  await release(page, { data: { workspaceId: A, sources: [{ domain: "league", state: "unavailable" }] } });
  await expect(preview(page).getByRole("status")).toHaveText("Some calendar sources are unavailable.");
  await expect(preview(page)).toContainText("League: Unavailable");
  await expect(games(page)).toHaveCount(0);
});

test("P0519-18 confirmed empty differs from no entitled sources", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await enter(page, { data: { workspaceId: A, sources: [{ domain: "league", state: "empty" }] } });
  await expect(preview(page).getByRole("status")).toHaveText("No published games.");
  await enter(page, { data: { workspaceId: A, sources: [] } });
  await expect(preview(page).getByRole("status")).toHaveText("No calendar sources are available to this workspace.");
});

test("P0519-19 ready records survive another source being unavailable", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await enter(page, { data: { workspaceId: A, sources: [recorded.sources[0], { domain: "tournament", state: "unavailable" }] } });
  await expect(games(page)).toHaveCount(1);
  await expect(games(page).first()).toContainText("League game");
  await expect(preview(page)).toContainText("Tournament: Unavailable");
});

test("P0519-20 displays accepted published League and Tournament fixtures", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await expect(games(page)).toHaveText([
    "League game, 2026-03-08 02:30:00 (America/New_York)",
    "Tournament game, 2026-11-01 01:30:00 (America/New_York)",
    "Tournament game, 2026-11-02 09:30:00 (America/New_York)"
  ]);
});

test("P0519-21 preserves civil gap and fold and rejects missing time", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await expect(games(page).nth(0)).toContainText("2026-03-08 02:30:00 (America/New_York)");
  await expect(games(page).nth(1)).toContainText("2026-11-01 01:30:00 (America/New_York)");
  const missing = structuredClone(recorded);
  missing.sources[0].records[0].gameTime = null;
  await enter(page, { data: missing });
  await expect(preview(page).getByRole("status")).toHaveText("Calendar preview could not be loaded.");
  await expect(games(page)).toHaveCount(0);
});

test("P0519-22 deterministic browser ordering and stable domain identity", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  const before = await games(page).allTextContents();
  const shuffled = structuredClone(recorded);
  shuffled.sources.reverse();
  shuffled.sources[0].records.reverse();
  await enter(page, { data: shuffled });
  await expect(games(page)).toHaveText(before);
  // Same record identifier may exist in two different authoritative domains.
  shuffled.sources[1].records[0].sourceRecordId = shuffled.sources[0].records[0].sourceRecordId;
  const ids = await page.evaluate(async ({ workspaceId, shuffled }) => {
    const original = (await sharedCalendarAdapterForHome(workspaceId)).events.map(item => item.eventId);
    window.__calendarFixture.plan = { data: shuffled };
    const output = await sharedCalendarAdapterForHome(workspaceId);
    return { original, merged: output.events.map(item => item.eventId) };
  }, { workspaceId: A, shuffled });
  expect(new Set(ids.merged).size).toBe(3);
  expect(ids.merged.slice(1)).toEqual(ids.original.slice(1));
});

test("P0519-23 renders only fixed domain titles", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  expect((await games(page).allTextContents()).map(line => line.split(",")[0])).toEqual([
    "League game", "Tournament game", "Tournament game"
  ]);
  const renamed = structuredClone(recorded);
  renamed.sources[0].records[0].title = "Unapproved title";
  await enter(page, { data: renamed });
  await expect(preview(page)).not.toContainText("Unapproved title");
  await expect(games(page)).toHaveCount(0);
});

test("P0519-24 unsafe text and server error detail are excluded", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  const hostile = structuredClone(recorded);
  hostile.sources[0].records[0].title = '<img src=x onerror="window.bad=true">';
  await enter(page, { data: hostile });
  await expect(preview(page).getByRole("status")).toHaveText("Calendar preview could not be loaded.");
  await expect(preview(page).locator("img")).toHaveCount(0);
  expect(await page.evaluate(() => window.bad)).toBeUndefined();
  await enter(page, { error: { message: "<private>foreign record</private>" } });
  await expect(preview(page).getByRole("status")).toHaveText("Calendar preview could not be loaded.");
  await expect(preview(page)).not.toContainText("foreign record");
});

test("P0519-25 rejects internal fields before render and emits no visible IDs", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await expect(preview(page)).not.toContainText(A);
  await expect(preview(page)).not.toContainText(recorded.sources[0].records[0].sourceRecordId);
  const overbroad = structuredClone(recorded);
  overbroad.sources[0].records[0].notes = "private note marker";
  await enter(page, { data: overbroad });
  await expect(preview(page).getByRole("status")).toHaveText("Calendar preview could not be loaded.");
  await expect(preview(page)).not.toContainText("private note marker");
  await expect(games(page)).toHaveCount(0);
});

test("P0519-26 desktop preview and existing dashboard are usable", async ({ page, supabaseAuthApp }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ready(page);
  await expect(page.locator(".dashboard-entry-grid")).toBeVisible();
  await expect(page.getByTestId("product-launcher-select")).toBeEnabled();
  await preview(page).screenshot({ path: testInfo.outputPath("workspace-home-desktop.png") });
});

test("P0519-27 mobile preview has no horizontal overflow", async ({ page, supabaseAuthApp }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await ready(page);
  const dimensions = await preview(page).evaluate(node => {
    const box = node.getBoundingClientRect();
    return { view: innerWidth, left: box.left, right: box.right, across: node.scrollWidth, width: node.clientWidth };
  });
  expect(dimensions.left).toBeGreaterThanOrEqual(0);
  expect(dimensions.right).toBeLessThanOrEqual(dimensions.view);
  expect(dimensions.across).toBeLessThanOrEqual(dimensions.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await preview(page).screenshot({ path: testInfo.outputPath("workspace-home-mobile.png") });
});

test("P0519-28 accessible heading, persistent live status and no forced focus", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await enter(page, { hold: true });
  await pending(page);
  await expect(preview(page).getByRole("heading", { level: 2 })).toHaveText("Calendar preview");
  const status = await preview(page).getByRole("status").elementHandle();
  await page.getByTestId("nav-dashboard").focus();
  await release(page, expected);
  await expect(page.getByTestId("nav-dashboard")).toBeFocused();
  expect(await status.evaluate(node => node.isConnected && node.textContent.includes("Showing 3"))).toBe(true);
  await expect(games(page)).toHaveCount(3);
});

test("P0519-29 existing dashboard and side-effect boundaries on error", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  const before = await ordinaryCalls(page);
  const storage = await page.evaluate(() => Object.entries(localStorage).sort());
  await enter(page, { error: { message: "denied" } });
  await expect(preview(page).getByRole("status")).toHaveText("Calendar preview could not be loaded.");
  await expect(page.locator(".dashboard-entry-grid")).toBeVisible();
  expect(await page.evaluate(() => Object.entries(localStorage).sort())).toEqual(storage);
  const added = (await ordinaryCalls(page)).slice(before.length);
  expect(added.filter(call => /insert|update|delete|notify|publish|assign|claim/i.test(call.operation) ||
    (call.operation === "rpc" && !/^get_/.test(call.name)))).toEqual([]);
});

test("P0519-30 classic scripts coexist and reject malformed JSON shapes", async ({ page, supabaseAuthApp }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await ready(page);
  expect(await page.evaluate(() => ({
    projection: typeof window.takeSharedCalendarProjectionForHome,
    adapter: typeof window.sharedCalendarAdapterForHome,
    projectionRegistration: takeSharedCalendarProjectionForHome()
  }))).toEqual({ projection: "undefined", adapter: "undefined", projectionRegistration: undefined });
  for (const sources of [{ league: [] }, [null], [{ domain: "league", state: "ready", records: [] }]]) {
    await enter(page, { data: { workspaceId: A, sources } });
    await expect(preview(page).getByRole("status")).toHaveText("Calendar preview could not be loaded.");
  }
  expect(errors).toEqual([]);
});
