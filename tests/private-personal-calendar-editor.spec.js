import { writeFile } from "node:fs/promises";
import { test, expect } from "./fixtures/supabase-auth.fixture.js";

const A = "05220000-0000-4000-8000-000000000001";
const B = "05220000-0000-4000-8000-000000000002";
const id = "05220000-0000-4000-8000-000000000003";
const otherId = "05220000-0000-4000-8000-000000000004";
const subject = "fixture-calendar-creator";
const allDay = { kind: "all_day", startDate: "2026-11-01", endDateExclusive: "2026-11-02" };
const event = { title: "Private fixture event", location: "Private fixture location", notes: "Private fixture notes", timing: allDay };
const row = { ...event, id, visibility: "private", revision: 1 };
const ok = data => ({ ok: true, data });
const fail = code => ({ ok: false, code });
const reply = data => ({ data, error: null });

function workspace(organizationId, role) {
  const profile = {
    id: "profile-" + organizationId, auth_user_id: subject, organization_id: organizationId,
    role, status: "approved", first_name: "Calendar", last_name: "Fixture",
    email: "creator@example.test", communication_preferences: {}
  };
  return {
    organization_id: organizationId, organization_name: organizationId === A ? "Calendar A" : "Calendar B",
    organization_slug: organizationId, organization_timezone: "America/New_York",
    membership_id: "member-" + organizationId, profile_id: profile.id,
    role_code: role, membership_status: "approved",
    enabled_modules: ["league", "facility"], profile, crewId: null
  };
}

function scenario(role = "assigner") {
  const first = workspace(A, role);
  return {
    initialSession: true, activeWorkspaceId: A, workspaces: [first, workspace(B, role)], profile: first.profile,
    organization: { id: A, name: first.organization_name, slug: A, timezone: "America/New_York", settings: {} }
  };
}

test.use({ supabaseScenario: scenario() });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 1, 12));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5501" ? route.continue() : route.abort();
  });
  await page.addInitScript(({ A, row, otherId }) => {
    const copy = value => JSON.parse(JSON.stringify(value));
    const reply = data => ({ data, error: null });
    const rpcNames = new Set(["personal_calendar_create", "personal_calendar_list", "personal_calendar_update", "personal_calendar_delete"]);
    const control = {
      calls: [], plans: [], pending: [], records: [row], operations: [], home: [],
      operationPlans: [], operationPending: [], unexpected: [], preferences: {}, preferenceCalls: [], preferencePlans: [], preferencePending: []
    };

    function decorate(fixture) {
      const client = fixture.client;
      const rpc = client.rpc.bind(client);
      const from = client.from.bind(client);
      client.from = table => {
        if (document.querySelector("[data-calendar-window]")) control.unexpected.push({ operation: "from", table });
        return from(table);
      };
      client.rpc = async (name, args) => {
        if (name === "get_authorized_shared_calendar") {
          if (!document.querySelector("[data-private-calendar]")) {
            control.home.push({ name, args: copy(args) });
            return { data: { workspaceId: args.p_workspace_id, sources: [] }, error: null };
          }
          control.operations.push({ name, args: copy(args) });
          const plan = control.operationPlans.shift();
          if (plan?.hold) return new Promise(resolve => control.operationPending.push(resolve));
          return copy(plan?.reply ?? { data: { workspaceId: args.p_workspace_id, sources: [] }, error: null });
        }
        if (name.endsWith("_calendar_presentation_preferences")) {
          control.preferenceCalls.push({ name, args: copy(args) });
          const plan = control.preferencePlans.shift();
          if (plan?.hold) return new Promise(resolve => control.preferencePending.push(resolve));
          if (plan) return copy(plan);
          const workspace = args.p_workspace_id;
          const prior = control.preferences[workspace] || null;
          if (name.startsWith("get_")) {
            return reply({ ok: true, status: prior ? "ok" : "absent", preference: copy(prior) });
          }
          const { field, value, expectedRevision } = args.p_change;
          if ((prior?.revision || 0) !== expectedRevision) {
            return reply({ ok: false, status: "revision_conflict", preference: null });
          }
          const preference = prior ? copy(prior) : { view: null, week_start_override: null, revision: 0 };
          preference[field === "lastView" ? "view" : "week_start_override"] = value;
          preference.revision++;
          control.preferences[workspace] = preference;
          return reply({ ok: true, status: "ok", preference: copy(preference) });
        }
        if (!rpcNames.has(name)) {
          if (document.querySelector("[data-calendar-window]")) control.unexpected.push({ operation: "rpc", name });
          return rpc(name, args);
        }
        control.calls.push({ name, args: copy(args) });
        const plan = control.plans.shift();
        if (plan?.hold) return new Promise(resolve => control.pending.push(resolve));
        if (plan?.reply) return copy(plan.reply);
        if (name === "personal_calendar_list") {
          return { data: { ok: true, data: copy(args.p_request.expectedWorkspaceId === A ? control.records : []) }, error: null };
        }
        const request = args.p_request;
        const data = name === "personal_calendar_delete" ? { id: request.id }
          : { ...request.event, id: request.id || otherId, visibility: "private", revision: request.expectedRevision ? request.expectedRevision + 1 : 1 };
        return { data: { ok: true, data }, error: null };
      };

      // Bridge the base fixture's single stored callback into SDK-like subscriptions.
      const subscribe = client.auth.onAuthStateChange.bind(client.auth);
      const callbacks = new Set();
      let installed = false;
      client.auth.onAuthStateChange = callback => {
        if (!installed) {
          subscribe((name, session) => {
            for (const listener of [...callbacks]) listener(name, session);
          });
          installed = true;
        }
        callbacks.add(callback);
        return { data: { subscription: { unsubscribe: () => callbacks.delete(callback) } } };
      };
      return fixture;
    }
    let fixture = window.__supabaseFixture;
    if (fixture) fixture = decorate(fixture);
    Object.defineProperty(window, "__supabaseFixture", {
      configurable: true, get: () => fixture, set: value => { fixture = decorate(value); }
    });
    window.__privateCalendarFixture = control;
  }, { A, row, otherId });
});

test.afterEach(async ({ page }, testInfo) => {
  const ledger = await page.evaluate(() => {
    const fixture = window.__privateCalendarFixture;
    return fixture && { calls: fixture.calls, operations: fixture.operations, home: fixture.home, preferences: fixture.preferenceCalls, unexpected: fixture.unexpected };
  });
  if (ledger) {
    await writeFile(testInfo.outputPath("private-calendar-rpc-ledger.json"),
      JSON.stringify({ scenario: testInfo.title.slice(0, 8), ...ledger }, null, 2) + "\n");
  }
});

const calendar = page => page.getByTestId("page-calendar");
const nav = page => page.getByTestId("nav-calendar");
const status = page => calendar(page).locator("[data-calendar-status]");
const editor = page => page.locator("[data-calendar-editor]");
const confirmation = page => page.locator("[data-calendar-delete]");
const createButton = page => calendar(page).getByRole("button", { name: "New personal event" });
const calls = page => page.evaluate(() => window.__privateCalendarFixture.calls);
const pending = (page, count = 1) => expect.poll(() => page.evaluate(() => window.__privateCalendarFixture.pending.length)).toBe(count);
const release = (page, response) => page.evaluate(response => window.__privateCalendarFixture.pending.shift()(response), response);
const enqueue = (page, plan) => page.evaluate(plan => window.__privateCalendarFixture.plans.push(plan), plan);

async function enter(page) {
  await expect(nav(page)).toBeVisible();
  await nav(page).click();
  await expect(calendar(page).getByRole("heading", { name: "Private personal events" })).toBeVisible();
}

async function ready(page) {
  await enter(page);
  await expect(createButton(page)).toBeEnabled();
}

async function mock(page, data) {
  await enqueue(page, { reply: reply(data) });
}

async function newEvent(page, title = "Fixture new private event") {
  await createButton(page).click();
  await editor(page).getByLabel("Title", { exact: true }).fill(title);
  await editor(page).getByLabel("End date (exclusive)").fill("2026-11-02");
}

async function timed(page, options) {
  await editor(page).getByLabel("Timing").selectOption("timed");
  for (const [name, value] of Object.entries(options)) {
    await editor(page).locator(`[name="${name}"]`).fill(value);
  }
}

const time = (startDate, startTime, endDate, endTime, timeZone, startOffsetSeconds, endOffsetSeconds) =>
  ({ kind: "timed", startDate, startTime, endDate, endTime, timeZone, startOffsetSeconds, endOffsetSeconds });
const timedRecord = (timing, startInstant, endInstant) => ({ ...row, id: otherId, timing: { ...timing, startInstant, endInstant } });
const save = page => editor(page).getByRole("button", { name: "Save event" }).click();
const load = page => calendar(page).getByRole("button", { name: "Load events" }).click();

const combined = page => calendar(page).locator("[data-combined-calendar]");
const operationalCalls = page => page.evaluate(() => window.__privateCalendarFixture.operations);
const game = (domain, gameDate = "2026-11-01", gameTime = "01:30:00", workspaceId = A) => ({
  workspaceId, sourceDomain: domain, sourceRecordType: "game", sourceRecordId: id,
  status: "scheduled", gameDate, gameTime, venueTimeZone: "America/New_York",
  title: domain === "league" ? "League game" : "Tournament game"
});
const source = (domain, records = [game(domain)]) => ({ domain, state: "ready", records });
const operationalReply = (sources, workspaceId = A) => reply({ workspaceId, sources });
const planOperations = (page, plan) => page.evaluate(plan =>
  window.__privateCalendarFixture.operationPlans.push(plan), plan);
const rpc = workspaceId => ({ name: "get_authorized_shared_calendar", args: { p_workspace_id: workspaceId } });
const releaseOperations = (page, response) => page.evaluate(response =>
  window.__privateCalendarFixture.operationPending.shift()(response), response);

test("P0523-01 approved member retains the private list without operations", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await expect(calendar(page)).toContainText(row.title);
  await expect(combined(page)).toBeHidden();
  expect(await operationalCalls(page)).toEqual([]);
  expect(await calls(page)).toHaveLength(1);
});

test.describe("Combined Calendar administrator", () => {
  test.use({ supabaseScenario: scenario("administrator") });

  for (const [number, domains] of [["02", ["league"]], ["03", ["tournament"]], ["04", ["league", "tournament"]]]) {
    test(`P0523-${number} lists only originating entitled sources`, async ({ page, supabaseAuthApp }) => {
      await planOperations(page, { reply: operationalReply(domains.map(domain => source(domain))) });
      await ready(page);
      await expect(combined(page).getByRole("listitem")).toHaveCount(domains.length + 1);
      for (const domain of ["league", "tournament"]) {
        const title = game(domain).title;
        await expect(combined(page).getByText(title, { exact: true })).toHaveCount(Number(domains.includes(domain)));
        if (!domains.includes(domain)) await expect(combined(page).getByRole("status")).not.toContainText(title.split(" ")[0]);
      }
      expect(await operationalCalls(page)).toEqual([rpc(A)]);
      expect(await calls(page)).toHaveLength(1);
    });
  }

  test("P0523-05 an ambiguous active workspace retires both Calendar sources", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { reply: operationalReply([source("league")]) });
    await ready(page);
    await expect(combined(page)).toContainText("League game");
    await page.evaluate(async () => {
      window.__supabaseFixture.settings.activeWorkspaceId = null;
      await workspaceService.loadAuthorized();
      renderPage("calendar");
    });
    await expect(combined(page)).toBeHidden();
    expect(await operationalCalls(page)).toEqual([rpc(A)]);
    expect(await calls(page)).toHaveLength(1);
  });

  test("P0523-06 SDK subject mismatch prevents both Calendar RPCs", async ({ page, supabaseAuthApp }) => {
    await expect(nav(page)).toBeVisible();
    await page.evaluate(() => {
      const { auth } = window.__supabaseFixture.client;
      const getSession = auth.getSession.bind(auth);
      auth.getSession = async () => {
        const result = await getSession();
        return { ...result, data: { session: { ...result.data.session, user: { id: "different-subject" } } } };
      };
    });
    await nav(page).click();
    await expect(calendar(page).locator("[data-calendar-window]")).toHaveCount(0);
    expect(await operationalCalls(page)).toEqual([]);
    expect(await calls(page)).toEqual([]);
  });

  test("P0523-08 a replacement subject cannot receive held creator rows", async ({ page, supabaseAuthApp }) => {
    await enqueue(page, { hold: true });
    await planOperations(page, { hold: true });
    await enter(page);
    await pending(page);
    await expect.poll(() => operationalCalls(page)).toEqual([rpc(A)]);
    await page.evaluate(() => window.__bluecrewAuthCallback("SIGNED_IN", {
      access_token: "synthetic-replacement", user: { id: "second-calendar-creator" }
    }));
    await release(page, reply(ok([row])));
    await releaseOperations(page, operationalReply([source("league")]));
    await expect(calendar(page)).not.toContainText(row.title);
    await expect(calendar(page)).not.toContainText(row.notes);
    await expect(combined(page)).toBeHidden();
  });

  test("P0523-09 exact two originating calls and malformed envelopes fail closed", async ({ page, supabaseAuthApp }) => {
    await enqueue(page, { reply: reply(ok([{ ...row, foreignField: "private extra field" }])) });
    await planOperations(page, { reply: reply({ workspaceId: A, sources: [], unauthorized: true }) });
    await enter(page);
    await expect(status(page)).toContainText("response could not be read");
    await expect(combined(page).getByRole("status")).toHaveText("Operational events are unavailable.");
    expect(await calls(page)).toEqual([{ name: "personal_calendar_list", args: { p_request: {
      expectedWorkspaceId: A, startDate: "2026-11-01", endDateExclusive: "2026-12-06"
    } } }]);
    expect(await operationalCalls(page)).toEqual([rpc(A)]);
    expect(await page.evaluate(() => window.__privateCalendarFixture.unexpected)).toEqual([]);
  });

  test("P0523-08 second approved creator completes a private read in the same workspace", async ({ page, supabaseAuthApp }, testInfo) => {
    const second = { ...scenario("administrator").profile, id: "profile-second-creator",
      auth_user_id: "fixture-second-creator", email: "second-creator@example.test" };
    const secondRow = { ...row, id: otherId, title: "Second creator event", notes: "Second creator notes",
      location: "Second creator location" };
    const identity = () => page.evaluate(async () => {
      const account = loginService.getCurrentAccount();
      const { data } = await window.__supabaseFixture.client.auth.getSession();
      return { subject: data.session.user.id, accountSubject: account.authUserId, profile: account.id,
        workspace: account.organizationId, status: account.status };
    });
    await ready(page);
    await expect(combined(page).getByRole("listitem").locator("strong")).toHaveText([row.title]);
    const firstIdentity = await identity();
    expect(firstIdentity).toEqual({ subject, accountSubject: subject, profile: scenario("administrator").profile.id,
      workspace: A, status: "approved" });
    await enqueue(page, { hold: true });
    await load(page);
    await pending(page);
    await page.evaluate(async ({ second, secondRow, A }) => {
      const { settings, client: { auth } } = window.__supabaseFixture;
      const originalSignIn = auth.signInWithPassword.bind(auth);
      const originalSession = auth.getSession.bind(auth);
      let signedInUser;
      auth.signInWithPassword = async credentials => {
        const result = await originalSignIn(credentials);
        if (result.error || credentials.email !== second.email) return result;
        const workspace = settings.workspaces.find(item => item.organization_id === A);
        Object.assign(workspace, { profile: second, profile_id: second.id, membership_id: "member-second-creator" });
        settings.profile = second;
        settings.activeWorkspaceId = A;
        window.__privateCalendarFixture.records = [secondRow];
        signedInUser = { id: second.auth_user_id, email: second.email, user_metadata: {} };
        return { ...result, data: { user: signedInUser, session: { ...result.data.session, user: signedInUser } } };
      };
      auth.getSession = async () => {
        const result = await originalSession();
        if (signedInUser && result.data.session) result.data.session = { ...result.data.session, user: signedInUser };
        return result;
      };
      await logoutFromNavigation();
    }, { second, secondRow, A });
    await expect(page.getByTestId("page-login")).toBeVisible();
    await expect(combined(page)).toBeHidden();
    await page.getByTestId("login-email").fill(second.email);
    await page.getByTestId("login-password").fill("synthetic-calendar-fixture");
    await page.getByTestId("login-submit").click();
    await ready(page);
    const secondIdentity = await identity();
    expect(secondIdentity).toEqual({ subject: second.auth_user_id, accountSubject: second.auth_user_id,
      profile: second.id, workspace: A, status: "approved" });
    await expect(combined(page).getByRole("listitem").locator("strong")).toHaveText([secondRow.title]);
    await release(page, reply(ok([row])));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(combined(page).getByRole("listitem").locator("strong")).toHaveText([secondRow.title]);
    await expect(calendar(page)).not.toContainText(row.title);
    await expect(combined(page)).not.toContainText(secondRow.notes);
    await expect(combined(page)).not.toContainText(secondRow.location);
    const lists = await calls(page);
    expect(lists).toEqual(Array.from({ length: 3 }, () => ({ name: "personal_calendar_list", args: { p_request: {
      expectedWorkspaceId: A, startDate: "2026-11-01", endDateExclusive: "2026-12-06"
    } } })));
    await writeFile(testInfo.outputPath("creator-transition.json"), JSON.stringify({
      firstIdentity, secondIdentity, completedReads: [lists[0], lists[2]], retiredRead: lists[1]
    }, null, 2) + "\n");
    await combined(page).screenshot({ path: testInfo.outputPath("second-creator-calendar.png") });
  });

  test("P0523-07 foreign response remains unavailable and only active workspace is sent", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { reply: operationalReply([source("league", [game("league", undefined, undefined, B)])], B) });
    await ready(page);
    await expect(combined(page).getByRole("status")).toHaveText("Operational events are unavailable.");
    expect(await operationalCalls(page)).toEqual([rpc(A)]);
  });

  test("P0523-07 originating authorization denial preserves the independent personal list", async ({ page, supabaseAuthApp }, testInfo) => {
    const denial = { data: null, error: { code: "42501", message: "calendar_access_denied", details: null, hint: null } };
    await planOperations(page, { reply: denial });
    await ready(page);
    await expect(combined(page).getByRole("status")).toHaveText("Operational events are unavailable.");
    await expect(combined(page).getByRole("listitem").locator("strong")).toHaveText([row.title]);
    await expect(combined(page)).not.toContainText(/calendar_access_denied|League|Tournament/);
    await expect(combined(page).getByRole("button", { name: "Edit" })).toBeEnabled();
    expect(await operationalCalls(page)).toEqual([rpc(A)]);
    expect((await calls(page)).map(call => call.name)).toEqual(["personal_calendar_list"]);
    expect(await page.evaluate(() => {
      const { operationPlans, unexpected } = window.__privateCalendarFixture;
      return { plansRemaining: operationPlans.length, unexpected };
    })).toEqual({ plansRemaining: 0, unexpected: [] });
    await writeFile(testInfo.outputPath("originating-denial.json"), JSON.stringify({ rpc: rpc(A), denial }, null, 2) + "\n");
    await combined(page).screenshot({ path: testInfo.outputPath("originating-denial-calendar.png") });
  });

  test("P0523-10 combined items omit private fields while the edit dialog retains them", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { reply: operationalReply([source("league")]) });
    await ready(page);
    await expect(combined(page).getByRole("listitem")).toHaveCount(2);
    await expect(combined(page)).not.toContainText(row.location);
    await expect(combined(page)).not.toContainText(row.notes);
    await combined(page).getByRole("button", { name: "Edit" }).click();
    await expect(editor(page).getByLabel("Location (optional)")).toHaveValue(row.location);
    await expect(editor(page).getByLabel("Notes (optional)")).toHaveValue(row.notes);
  });

  test("P0523-11 extra fields and altered fixed labels are rejected", async ({ page, supabaseAuthApp }) => {
    for (const unexpected of [{ opponent: "Sensitive opponent" }, { title: "Sensitive opponent" }]) {
      await planOperations(page, { reply: operationalReply([source("league", [{ ...game("league"), ...unexpected }])]) });
    }
    await ready(page);
    await expect(combined(page).getByRole("status")).toHaveText("Operational events are unavailable.");
    await load(page);
    await expect.poll(() => operationalCalls(page)).toEqual([rpc(A), rpc(A)]);
    await expect(combined(page).getByRole("status")).toHaveText("Operational events are unavailable.");
    await expect(combined(page)).not.toContainText("Sensitive opponent");
  });

  test("P0523-12 ready sources survive independent unavailability", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { reply: operationalReply([source("league"), { domain: "tournament", state: "unavailable" }]) });
    await ready(page);
    await expect(combined(page).getByRole("listitem")).toHaveCount(2);
    await expect(combined(page).getByRole("status")).toHaveText("League events loaded. Tournament events are unavailable.");
  });

  test("P0523-13 common error exposes no detail and does not retry", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { reply: { data: null, error: { message: "Sensitive error" } } });
    await ready(page);
    await expect(combined(page).getByRole("status")).toHaveText("Operational events are unavailable.");
    await expect(combined(page)).not.toContainText(/Sensitive error|No League|No Tournament/);
    expect(await operationalCalls(page)).toEqual([rpc(A)]);
  });

  test("P0523-14 private denial leaves operational rows available", async ({ page, supabaseAuthApp }) => {
    await mock(page, fail("denied"));
    await planOperations(page, { reply: operationalReply([source("league")]) });
    await enter(page);
    await expect(status(page)).toContainText("do not have access");
    await expect(combined(page).getByRole("listitem")).toHaveCount(1);
    await expect(combined(page)).toContainText("League game");
  });

  test("P0523-15 confirmed empty, denial, unavailability and omission remain distinct", async ({ page, supabaseAuthApp }) => {
    await mock(page, fail("denied"));
    await planOperations(page, { reply: operationalReply([
      { domain: "league", state: "empty" }, { domain: "tournament", state: "unavailable" }
    ]) });
    await planOperations(page, { reply: operationalReply([{ domain: "league", state: "empty" }]) });
    await enter(page);
    await expect(status(page)).toContainText("do not have access");
    await expect(combined(page).getByRole("status")).toHaveText("No League events in this date window. Tournament events are unavailable.");
    await load(page);
    await expect(combined(page).getByRole("status")).toHaveText("No League events in this date window.");
  });

  test("P0523-17 and P0523-20 preserve civil ordering and personal fold instants", async ({ page, supabaseAuthApp }) => {
    const first = timedRecord(time("2026-11-01", "01:30:00", "2026-11-01", "01:45:00", "America/New_York", -14400, -14400),
      "2026-11-01T05:30:00Z", "2026-11-01T05:45:00Z");
    const second = timedRecord(time("2026-11-01", "01:30:00", "2026-11-01", "01:45:00", "America/New_York", -18000, -18000),
      "2026-11-01T06:30:00Z", "2026-11-01T06:45:00Z");
    await mock(page, ok([{ ...second, id: "05220000-0000-4000-8000-000000000000", title: "Second fold" }, row, { ...first, title: "First fold" }]));
    await planOperations(page, { reply: operationalReply([source("tournament"), source("league")]) });
    await ready(page);
    await combined(page).locator("summary").filter({ hasText: "+2 more" }).click();
    const rows = combined(page).getByRole("listitem");
    await expect(rows.locator("strong")).toHaveText([row.title, "First fold", "Second fold", "League game", "Tournament game"]);
    await expect(rows.nth(1)).toContainText("2026-11-01T05:30:00Z");
    await expect(rows.nth(2)).toContainText("2026-11-01T06:30:00Z");
    await expect(rows.nth(3)).toHaveText("League game2026-11-01 01:30:00 · America/New_York");
    const nonHour = timedRecord(time("2026-03-08", "09:00:00", "2026-03-08", "10:00:00", "Asia/Kathmandu", 20700, 20700),
      "2026-03-08T03:15:00Z", "2026-03-08T04:15:00Z");
    await mock(page, ok([nonHour]));
    await planOperations(page, { reply: operationalReply([source("league", [game("league", "2026-03-08", "02:30:00")])]) });
    await calendar(page).getByLabel("From").fill("2026-03-08");
    await calendar(page).getByLabel("Until (exclusive)").fill("2026-03-10");
    await load(page);
    await expect(rows.first()).toHaveText("League game2026-03-08 02:30:00 · America/New_York");
    await expect(rows.nth(1)).toContainText("+05:45");
    await expect(rows.nth(1)).toContainText("2026-03-08T03:15:00Z");
  });

  test("P0523-19 spanning personal all-day event keeps its literal start and exclusive end", async ({ page, supabaseAuthApp }) => {
    await mock(page, ok([{ ...row, timing: { ...allDay, startDate: "2026-10-30" } }]));
    await ready(page);
    await expect(combined(page)).toContainText("All day · 2026-10-30 to 2026-11-02 (end exclusive)");
    expect((await calls(page))[0].args.p_request).toEqual({
      expectedWorkspaceId: A, startDate: "2026-11-01", endDateExclusive: "2026-12-06"
    });
  });

  test("P0523-16 shared identifiers retain all three source identities", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { reply: operationalReply([source("tournament"), source("league")]) });
    await ready(page);
    await expect(combined(page).getByRole("listitem").locator("strong")).toHaveText([row.title, "League game", "Tournament game"]);
    await expect(combined(page)).not.toContainText(id);
    await expect(combined(page).getByRole("button", { name: "Edit" })).toHaveCount(1);
  });

  test("P0523-18 operational dates use half-open civil filtering", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { reply: operationalReply([source("league", [
      game("league"),
      { ...game("league", "2026-11-07"), sourceRecordId: otherId },
      { ...game("league", "2026-12-06"), sourceRecordId: "05220000-0000-4000-8000-000000000099" }
    ])]) });
    await ready(page);
    await expect(combined(page).getByText("League game", { exact: true })).toHaveCount(2);
    await expect(combined(page)).toContainText("2026-11-07");
    await expect(combined(page)).not.toContainText("2026-12-06");
  });

  test("P0523-21 stale window results cannot replace newer rows or statuses", async ({ page, supabaseAuthApp }) => {
    await enqueue(page, { hold: true });
    await planOperations(page, { hold: true });
    await enter(page);
    await pending(page);
    await expect.poll(() => operationalCalls(page)).toEqual([rpc(A)]);
    await calendar(page).getByLabel("From").fill("2026-11-02");
    await mock(page, ok([]));
    await planOperations(page, { reply: operationalReply([source("tournament", [game("tournament", "2026-11-02")])]) });
    await load(page);
    await expect(combined(page)).toContainText("Tournament game");
    await release(page, reply(ok([row])));
    await releaseOperations(page, operationalReply([source("league")]));
    await expect(combined(page).getByRole("listitem")).toHaveCount(1);
    await expect(combined(page).getByRole("status")).toHaveText("Tournament events loaded.");
    await expect(status(page)).toHaveText("No private events in this date window.");
  });

  for (const [number, action] of [["22", "switch"], ["23", "return"], ["24", "route"], ["25", "signout"]]) {
    test(`P0523-${number} retires pending sources on ${action}`, async ({ page, supabaseAuthApp }) => {
      await enqueue(page, { hold: true });
      await planOperations(page, { hold: true });
      await enter(page);
      await pending(page);
      await expect.poll(() => operationalCalls(page)).toEqual([rpc(A)]);
      if (action === "switch" || action === "return") await switchTo(page, B);
      if (action === "return") await switchTo(page, A);
      if (action === "route") await page.getByTestId("nav-dashboard").click();
      if (action === "signout") await page.evaluate(() => logoutFromNavigation());
      if (action === "return") {
        await mock(page, ok([]));
        await planOperations(page, { reply: operationalReply([source("tournament")]) });
        if (!await combined(page).isVisible()) await enter(page);
        else await load(page);
        await expect(combined(page)).toContainText("Tournament game");
      }
      await release(page, reply(ok([{ ...row, title: "Retired personal row" }])));
      await releaseOperations(page, operationalReply([source("league")]));
      await expect(page.getByText("Retired personal row", { exact: true })).toHaveCount(0);
      await expect(combined(page).getByText("League game", { exact: true })).toHaveCount(0);
    });
  }

  test("P0523-26 and P0523-29 private mutations preserve operational rows and dispatch no operational writes", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { reply: operationalReply([source("league")]) });
    await ready(page);
    await newEvent(page, "New combined private event");
    await save(page);
    await expect(combined(page)).toContainText("New combined private event");
    const created = combined(page).getByRole("listitem").filter({ hasText: "New combined private event" });
    await created.getByRole("button", { name: "Edit" }).click();
    await editor(page).getByLabel("Title", { exact: true }).fill("Updated combined private event");
    await save(page);
    const updated = combined(page).getByRole("listitem").filter({ hasText: "Updated combined private event" });
    await updated.getByRole("button", { name: "Delete" }).click();
    await confirmation(page).getByRole("button", { name: "Delete event" }).click();
    await expect(updated).toHaveCount(0);
    await expect(combined(page)).toContainText("League game");
    expect(await operationalCalls(page)).toEqual([rpc(A)]);
    const ledger = await calls(page);
    expect(ledger.map(({ name }) => name)).toEqual([
      "personal_calendar_list", "personal_calendar_create", "personal_calendar_update", "personal_calendar_delete"
    ]);
    expect(ledger[2].args.p_request.expectedRevision).toBe(1);
    expect(ledger[3].args.p_request.expectedRevision).toBe(2);
  });

  test("P0523-27 a reserved conflicting private write requires explicit reconciliation", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { reply: operationalReply([source("league")]) });
    await ready(page);
    await combined(page).getByRole("button", { name: "Edit" }).click();
    await enqueue(page, { hold: true });
    await save(page);
    await pending(page);
    await editor(page).locator("form").evaluate(form => form.dispatchEvent(new SubmitEvent("submit", { cancelable: true })));
    await release(page, reply(fail("revision_conflict")));
    await expect(status(page)).toContainText("This event changed");
    await expect(combined(page)).toContainText("League game");
    expect((await calls(page)).map(({ name }) => name)).toEqual(["personal_calendar_list", "personal_calendar_update"]);
    expect(await operationalCalls(page)).toEqual([rpc(A)]);
  });

  test("P0523-28 unknown writes and confirmed density retain independent operational rows", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { reply: operationalReply([source("league")]) });
    await ready(page);
    await newEvent(page);
    await enqueue(page, { reply: { data: null, error: { message: "write response lost" } } });
    await save(page);
    await expect(status(page)).toContainText("result of your change is unknown");
    await expect(combined(page)).toContainText("League game");
    expect(await calls(page)).toHaveLength(2);
    expect(await operationalCalls(page)).toEqual([rpc(A)]);
    const dense = Array.from({ length: 200 }, (_, index) => ({
      ...row, id: `05220000-0000-4000-8000-${String(index + 100).padStart(12, "0")}`
    }));
    await mock(page, ok(dense));
    await planOperations(page, { reply: operationalReply([source("league")]) });
    await load(page);
    await expect(createButton(page)).toBeEnabled();
    await newEvent(page);
    await save(page);
    await expect(status(page)).toContainText("Private event saved. Too many events match.");
    await expect(combined(page).getByRole("listitem")).toHaveCount(1);
    await expect(combined(page)).toContainText("League game");
    expect(await operationalCalls(page)).toEqual([rpc(A), rpc(A)]);
  });

  test("P0523-30 genuine Workspace Home remains a separate consumer after Calendar", async ({ page, supabaseAuthApp }) => {
    const preview = page.locator("[data-calendar-home]");
    const homeStatus = preview.getByRole("status");
    const before = "No calendar sources are available to this workspace.";
    await expect(homeStatus).toHaveText(before);
    await planOperations(page, { reply: operationalReply([source("league")]) });
    await ready(page);
    await expect(combined(page)).toContainText("League game");
    await page.getByTestId("nav-dashboard").click();
    await expect(preview.getByRole("heading", { name: "Calendar preview" })).toBeVisible();
    await expect(homeStatus).toHaveText(before);
    expect(await operationalCalls(page)).toEqual([rpc(A)]);
    const homeCalls = await page.evaluate(() => window.__privateCalendarFixture.home);
    expect(homeCalls).toEqual([rpc(A), rpc(A)]);
  });

  test("P0523-32 announces operational loading and preserves keyboard editing", async ({ page, supabaseAuthApp }) => {
    await planOperations(page, { hold: true });
    await ready(page);
    await expect(combined(page).getByRole("status")).toHaveText("Loading operational events…");
    await expect.poll(() => operationalCalls(page)).toEqual([rpc(A)]);
    const edit = combined(page).getByRole("button", { name: "Edit" });
    await edit.focus();
    await releaseOperations(page, operationalReply([source("league")]));
    await expect(combined(page).getByRole("status")).toHaveText("League events loaded.");
    await expect(edit).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(editor(page).getByLabel("Title", { exact: true })).toBeFocused();
  });

  for (const [label, width] of [["desktop", 1280], ["mobile", 390]]) {
    test(`P0523-31 mixed Calendar on ${label}`, async ({ page, supabaseAuthApp }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await planOperations(page, { reply: operationalReply([source("tournament"), source("league")]) });
      await ready(page);
      await expect(combined(page).getByRole("listitem")).toHaveCount(3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath(`combined-calendar-${label}.png`), fullPage: true });
    });
  }
});

async function switchTo(page, workspace) {
  await page.getByTestId("workspace-switcher-select").selectOption(workspace);
  await expect.poll(() => page.evaluate(() => loginService.getCurrentAccount()?.organizationId)).toBe(workspace);
}


test.describe("authenticated shell", () => {
  test.use({ supabaseScenario: scenario("administrator") });
  test("P0522-01 Calendar is the permanent Command entry, distinct from Schedule", async ({ page, supabaseAuthApp }) => {
    await expect(page.getByTestId("nav-group-command").locator("[data-page]").nth(1)).toHaveAttribute("data-page", "calendar");
    await expect(nav(page)).toHaveText("Calendar");
    await expect(page.getByTestId("nav-schedule")).toHaveAttribute("data-page", "schedule");
    await ready(page);
    expect(await page.evaluate(() => history.state)).toEqual({ blueCrewPage: "calendar", context: {} });
    await expect(page.getByTestId("page-calendar")).toBeVisible();
    await expect(page.locator("[data-calendar-home]")).toHaveCount(0);
  });
});

test("P0522-02 eligible non-administrator can list without a Calendar entitlement", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  expect(await page.evaluate(() => loginService.getCurrentAccount().role)).toBe("assigner");
  expect(await calls(page)).toEqual([{ name: "personal_calendar_list", args: { p_request: {
    expectedWorkspaceId: A, startDate: "2026-11-01", endDateExclusive: "2026-12-06"
  } } }]);
});

test("P0522-03 rejects mismatched, ambiguous and unauthenticated restored entry", async ({ page, supabaseAuthApp }) => {
  await expect(nav(page)).toBeVisible();
  await page.evaluate(() => {
    const account = loginService.getCurrentAccount();
    const original = loginService.getCurrentAccount;
    loginService.getCurrentAccount = () => ({ ...account, id: "different-profile" });
    try { navigateTo("calendar"); } finally { loginService.getCurrentAccount = original; }
  });
  await expect(page.getByText("You do not have permission to view this page.")).toBeVisible();
  await page.evaluate(async () => {
    window.__supabaseFixture.settings.activeWorkspaceId = null;
    await workspaceService.loadAuthorized();
    renderPage("calendar");
  });
  await expect(nav(page)).toBeHidden();
  await page.evaluate(async () => {
    await logoutFromNavigation();
    history.pushState({ blueCrewPage: "calendar", context: { event: "private fixture" } }, "");
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  });
  await expect(page.getByTestId("page-login")).toBeVisible();
  expect(await calls(page)).toEqual([]);
});

test("P0522-04 ignores tampered Calendar history and leaves preferences unchanged", async ({ page, supabaseAuthApp }) => {
  const preference = () => page.evaluate(() => platformProductContextService.snapshot());
  const before = await preference();
  await page.evaluate(({ B }) => {
    history.pushState({ blueCrewPage: "calendar", context: { productId: "tampered", workspaceId: B, event: "private fixture" } }, "");
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }, { B });
  await expect(createButton(page)).toBeEnabled();
  expect(await page.evaluate(() => history.state)).toEqual({ blueCrewPage: "calendar", context: {} });
  expect(await preference()).toEqual(before);
  expect((await calls(page))[0].args.p_request.expectedWorkspaceId).toBe(A);
});

test("P0522-05 shows loading and only authorized private records from the exact list", async ({ page, supabaseAuthApp }) => {
  await enqueue(page, { hold: true });
  await enter(page);
  await pending(page);
  await expect(status(page)).toHaveText("Loading private events…");
  await expect(createButton(page)).toBeDisabled();
  await release(page, reply(ok([row, { ...row, id: otherId, title: "Second private item", timing: { ...allDay, startDate: "2026-11-02", endDateExclusive: "2026-11-03" } }])));
  await expect(calendar(page).getByRole("listitem")).toHaveCount(2);
  await expect(calendar(page).getByRole("listitem").first()).toContainText(row.title);
  await expect(calendar(page)).toContainText(row.notes);
  expect(await calls(page)).toHaveLength(1);
});

test("P0522-06 confirmed empty allows creation", async ({ page, supabaseAuthApp }) => {
  await mock(page, ok([]));
  await ready(page);
  await expect(status(page)).toHaveText("No private events in this date window.");
  await createButton(page).click();
  await expect(editor(page)).toBeVisible();
});

test("P0522-07 denied, malformed, unavailable and density states are distinct", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  for (const [response, message] of [
    [reply(fail("denied")), /do not have access/],
    [reply(ok([{ ...row, owner: "private fixture detail" }])), /response could not be read/],
    [{ data: null, error: { message: "private fixture detail" } }, /events are unavailable/],
    [reply(fail("window_too_dense")), /Choose a shorter date window/]
  ]) {
    await enqueue(page, { reply: response });
    await load(page);
    await expect(status(page)).toHaveText(message);
    await expect(calendar(page)).not.toContainText("private fixture detail");
    await expect(calendar(page).getByRole("listitem")).toHaveCount(0);
  }
  expect(await calls(page)).toHaveLength(5);
  const dense = Array.from({ length: 200 }, (_, index) => ({
    ...row, id: "05220000-0000-4000-8000-" + String(index + 100).padStart(12, "0")
  }));
  await mock(page, ok(dense));
  await load(page);
  await expect(calendar(page).getByRole("listitem")).toHaveCount(200);
  await newEvent(page);
  await save(page);
  await expect(status(page)).toContainText("Private event saved. Too many events match.");
  await expect(calendar(page).getByRole("listitem")).toHaveCount(0);
  expect(await calls(page)).toHaveLength(7);
});

test("P0522-08 accepts one to 93 days and rejects reversed or 94 days", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  const from = calendar(page).getByLabel("From");
  const until = calendar(page).getByLabel("Until (exclusive)");
  await expect(from).toHaveValue("2026-11-01");
  await expect(until).toHaveValue("2026-12-06");
  for (const [end, count] of [["2026-11-02", 2], ["2027-02-02", 3], ["2027-02-03", 3], ["2026-10-31", 3]]) {
    await until.fill(end);
    await load(page);
    if (count === 3 && ["2027-02-03", "2026-10-31"].includes(end)) {
      await expect(status(page)).toContainText("1 to 93 days");
    }
    await expect.poll(async () => (await calls(page)).length).toBe(count);
  }
});

test("P0522-09 creates a private all-day event with exact literal fields", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await newEvent(page, "  Creator’s event  ");
  await editor(page).getByLabel("Location (optional)").fill("  North field ");
  await editor(page).getByLabel("Notes (optional)").fill("Bring the list.");
  await save(page);
  await expect(editor(page)).not.toBeVisible();
  await expect(status(page)).toHaveText("Private event saved.");
  await expect(calendar(page)).toContainText("Creator’s event");
  expect(await calls(page)).toEqual([
    { name: "personal_calendar_list", args: { p_request: { expectedWorkspaceId: A, startDate: "2026-11-01", endDateExclusive: "2026-12-06" } } },
    { name: "personal_calendar_create", args: { p_request: {
      expectedWorkspaceId: A, event: { title: "  Creator’s event  ", location: "  North field ", notes: "Bring the list.", timing: allDay }
    } } }
  ]);
});

test("P0522-10 creates a timed event and renders the authoritative UTC interval", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await newEvent(page);
  const timing = time("2026-11-02", "10:15:04", "2026-11-02", "11:45:05", "America/New_York", -18000, -18000);
  await timed(page, { startDate: timing.startDate, startTime: timing.startTime, endTime: timing.endTime,
    timeZone: timing.timeZone, startOffset: "-05:00", endOffset: "-05:00" });
  await mock(page, ok(timedRecord(timing, "2026-11-02T15:15:04Z", "2026-11-02T16:45:05Z")));
  await save(page);
  await expect(calendar(page)).toContainText("2026-11-02T15:15:04Z");
  expect((await calls(page)).at(-1).args.p_request.event.timing).toEqual(timing);
});

test("P0522-11 exposes both fold suggestions and requires an explicit offset", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  for (const [choice, signed, hour] of [["-04:00", -14400, "05"], ["-05:00", -18000, "06"]]) {
    await newEvent(page);
    await timed(page, { startTime: "01:30:00", endDate: "2026-11-01", endTime: "01:45:00", timeZone: "America/New_York" });
    await expect(editor(page).locator("[name=startOffset]")).toHaveValue("");
    expect((await page.locator("#private-calendar-start-offsets option").evaluateAll(options => options.map(x => x.value))).sort())
      .toEqual(["-04:00", "-05:00"]);
    await editor(page).locator("[name=startOffset]").fill(choice);
    await editor(page).locator("[name=endOffset]").fill(choice);
    const timing = time("2026-11-01", "01:30:00", "2026-11-01", "01:45:00", "America/New_York", signed, signed);
    await mock(page, ok(timedRecord(timing, `2026-11-01T${hour}:30:00Z`, `2026-11-01T${hour}:45:00Z`)));
    await save(page);
    await expect(calendar(page)).toContainText(`2026-11-01T${hour}:30:00Z`);
    expect((await calls(page)).at(-1).args.p_request.event.timing).toEqual(timing);
  }
});

test("P0522-12 does not invent a gap instant or override origin rejection", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await newEvent(page);
  await timed(page, { startDate: "2026-03-08", startTime: "02:30:00", endDate: "2026-03-08", endTime: "03:45:00",
    timeZone: "America/New_York" });
  await expect(page.locator("#private-calendar-start-offsets option")).toHaveCount(0);
  await editor(page).locator("[name=startOffset]").fill("-05:00");
  await editor(page).locator("[name=endOffset]").fill("-04:00");
  await mock(page, fail("invalid_input"));
  await save(page);
  await expect(editor(page).getByRole("status")).toContainText("timezone and offsets");
  expect((await calls(page)).at(-1).args.p_request.event.timing.startOffsetSeconds).toBe(-18000);
});

test("P0522-13 supports non-hour suggestions and preserves explicitly entered offset seconds", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await newEvent(page);
  await timed(page, { startDate: "2026-04-05", startTime: "01:40:00", endDate: "2026-04-05", endTime: "01:40:00",
    timeZone: "Australia/Lord_Howe" });
  expect((await page.locator("#private-calendar-start-offsets option").evaluateAll(options => options.map(x => x.value))).sort())
    .toEqual(["+10:30", "+11:00"]);
  await editor(page).locator("[name=startOffset]").fill("+11:00:01");
  await editor(page).locator("[name=endOffset]").fill("+10:30");
  await mock(page, fail("invalid_input"));
  await save(page);
  await expect(editor(page).getByRole("status")).toContainText("timezone and offsets");
  expect((await calls(page)).at(-1).args.p_request.event.timing).toMatchObject({ startOffsetSeconds: 39601, endOffsetSeconds: 37800 });
});

test("P0522-14 invalid fields, ranges and missing offsets never submit", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await newEvent(page, " ");
  await save(page);
  await expect(editor(page).getByRole("status")).toContainText("title");
  await editor(page).getByLabel("Title", { exact: true }).fill("Valid title");
  await editor(page).getByLabel("End date (exclusive)").fill("2027-11-04");
  await save(page);
  await expect(editor(page).getByRole("status")).toContainText("366 days");
  await timed(page, { endDate: "2026-11-02", startTime: "09:00:00", endTime: "10:00:00", timeZone: "UTC" });
  await save(page);
  await expect(editor(page).getByRole("status")).toContainText("explicit start");
  expect(await calls(page)).toHaveLength(1);
});

test("P0522-15 edits an event across timing branches with the observed revision", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await calendar(page).getByRole("button", { name: "Edit", exact: true }).click();
  await expect(editor(page).getByLabel("Title", { exact: true })).toHaveValue(row.title);
  await timed(page, { startTime: "09:00:00", endTime: "10:00:00", timeZone: "UTC", startOffset: "+00:00", endOffset: "+00:00" });
  const timing = time("2026-11-01", "09:00:00", "2026-11-02", "10:00:00", "UTC", 0, 0);
  await mock(page, ok({ ...timedRecord(timing, "2026-11-01T09:00:00Z", "2026-11-02T10:00:00Z"), id, revision: 2 }));
  await save(page);
  await expect(status(page)).toHaveText("Private event saved.");
  expect((await calls(page)).at(-1)).toEqual({ name: "personal_calendar_update",
    args: { p_request: { id, expectedRevision: 1, expectedWorkspaceId: A, event: { ...event, timing } } } });
  expect(await calls(page)).toHaveLength(2);
});

test("P0522-16 confirms hard delete and sends exactly one current revision", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  const remove = () => calendar(page).getByRole("button", { name: "Delete", exact: true }).click();
  await remove();
  await expect(confirmation(page)).toContainText(row.title);
  await confirmation(page).getByRole("button", { name: "Keep event" }).click();
  expect(await calls(page)).toHaveLength(1);
  await remove();
  await confirmation(page).getByRole("button", { name: "Delete event" }).click();
  await expect(status(page)).toContainText("Private event deleted");
  await expect(calendar(page).getByRole("listitem")).toHaveCount(0);
  expect((await calls(page)).at(-1)).toEqual({ name: "personal_calendar_delete",
    args: { p_request: { id, expectedRevision: 1, expectedWorkspaceId: A } } });
});



test("P0522-17 revision conflicts require an explicit read for edit and delete", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await calendar(page).getByRole("button", { name: "Edit", exact: true }).click();
  await mock(page, fail("revision_conflict"));
  await save(page);
  await expect(status(page)).toContainText("Load");
  expect(await calls(page)).toHaveLength(2);
  await load(page);
  await calendar(page).getByRole("button", { name: "Delete", exact: true }).click();
  await mock(page, fail("revision_conflict"));
  await confirmation(page).getByRole("button", { name: "Delete event" }).click();
  await expect(status(page)).toContainText("Load");
  expect((await calls(page)).map(call => call.name)).toEqual([
    "personal_calendar_list", "personal_calendar_update", "personal_calendar_list", "personal_calendar_delete"
  ]);
});

test("P0522-18 definitive denied and missing mutation results render safe guidance", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await newEvent(page);
  await mock(page, fail("denied"));
  await save(page);
  await expect(editor(page).getByRole("status")).toContainText("do not have access");
  await page.keyboard.press("Escape");
  await calendar(page).getByRole("button", { name: "Delete", exact: true }).click();
  await mock(page, fail("not_found"));
  await confirmation(page).getByRole("button", { name: "Delete event" }).click();
  await expect(status(page)).toContainText("no longer available");
  expect(await calls(page)).toHaveLength(3);
});

test("P0522-19 pending create disables controls and rejects competing submissions", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await newEvent(page);
  await enqueue(page, { hold: true });
  await save(page);
  await pending(page);
  await expect(editor(page).getByRole("button", { name: "Save event" })).toBeDisabled();
  await editor(page).locator("form").evaluate(form => form.requestSubmit());
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeVisible();
  expect(await calls(page)).toHaveLength(2);
  await release(page, reply(ok({ ...row, id: otherId, title: "Fixture new private event", location: null, notes: null })));
  await expect(status(page)).toContainText("saved");
});

test("P0522-20 malformed submitted response requires an explicit list without retry", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await newEvent(page);
  await mock(page, { unexpected: true });
  await save(page);
  await expect(status(page)).toContainText("result of your change is unknown");
  expect(await calls(page)).toHaveLength(2);
  await load(page);
  await expect(calendar(page).getByText(row.title)).toBeVisible();
  expect((await calls(page)).map(call => call.name)).toEqual([
    "personal_calendar_list", "personal_calendar_create", "personal_calendar_list"
  ]);
});

test("P0522-21 a held read for workspace A cannot appear under workspace B", async ({ page, supabaseAuthApp }) => {
  await enqueue(page, { hold: true });
  await enter(page);
  await pending(page);
  await switchTo(page, B);
  if (!await calendar(page).isVisible()) await enter(page);
  await expect(createButton(page)).toBeEnabled();
  await release(page, reply(ok([row])));
  await expect(calendar(page).getByText(row.title)).toHaveCount(0);
  expect((await calls(page)).map(call => call.args.p_request.expectedWorkspaceId)).toEqual([A, B]);
});

test("P0522-22 returning to A suppresses the first A generation", async ({ page, supabaseAuthApp }) => {
  await enqueue(page, { hold: true });
  await enter(page);
  await pending(page);
  await switchTo(page, B);
  await page.evaluate(row => { window.__privateCalendarFixture.records = [{ ...row, title: "Current A mount" }]; }, row);
  await switchTo(page, A);
  if (!await calendar(page).isVisible()) await enter(page);
  await expect(calendar(page).getByText("Current A mount")).toBeVisible();
  await release(page, reply(ok([row])));
  await expect(calendar(page).getByText(row.title)).toHaveCount(0);
  await expect(calendar(page).getByText("Current A mount")).toBeVisible();
});

test("P0522-23 navigation retires held reads without private data or stale errors", async ({ page, supabaseAuthApp }) => {
  for (const response of [ok([row]), fail("denied")]) {
    await enqueue(page, { hold: true });
    await enter(page);
    await pending(page);
    await page.evaluate(() => navigateTo("dashboard"));
    await expect(calendar(page).locator("[data-private-calendar]")).toHaveCount(0);
    await release(page, reply(response));
    await expect(page.getByText(row.title)).toHaveCount(0);
    await expect(page.getByText("You do not have access to private events in this workspace.")).toHaveCount(0);
    await expect(page.getByTestId("nav-dashboard")).toHaveClass(/active/);
  }
});

test("P0522-24 navigation retires a dispatched write without status or follow-up read", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await newEvent(page);
  await enqueue(page, { hold: true });
  await save(page);
  await pending(page);
  await page.evaluate(() => navigateTo("dashboard"));
  await expect(editor(page)).toHaveCount(0);
  await release(page, reply(ok({ ...row, id: otherId, title: "Fixture new private event" })));
  await expect(page.getByText("Fixture new private event")).toHaveCount(0);
  await expect(page.getByText("Private event saved.")).toHaveCount(0);
  expect(await calls(page)).toHaveLength(2);
});

test("P0522-25 starting logout fences held reads, writes and attempted reentry", async ({ page, supabaseAuthApp }) => {
  const verifyLogout = async response => {
    await pending(page);
    await page.evaluate(() => {
      const auth = window.__supabaseFixture.client.auth;
      const realSignOut = auth.signOut.bind(auth);
      auth.signOut = () => new Promise(resolve => {
        window.__finishCalendarSignout = async () => resolve(await realSignOut());
      });
      void logoutFromNavigation();
      navigateTo("calendar");
    });
    await expect(calendar(page).locator("[data-private-calendar]")).toHaveCount(0);
    await release(page, reply(response));
    await expect(page.getByText(row.title)).toHaveCount(0);
    await expect(page.getByText("Private event saved.")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => typeof window.__finishCalendarSignout)).toBe("function");
    await page.evaluate(() => window.__finishCalendarSignout());
    await expect(nav(page)).toBeHidden();
  };
  await enqueue(page, { hold: true });
  await enter(page);
  await verifyLogout(ok([row]));
  await page.goto("/");
  await ready(page);
  await newEvent(page);
  await enqueue(page, { hold: true });
  await save(page);
  await verifyLogout(ok({ ...row, id: otherId }));
});

test("P0522-26 HTML-looking private fields render as literal text in the list and edit dialog", async ({ page, supabaseAuthApp }) => {
  const literal = { ...row, title: "<h1>Sample</h1>", location: "<img src=x>", notes: "<script>window.privateInjected=true</script>" };
  await mock(page, ok([literal]));
  await ready(page);
  for (const field of ["title", "location", "notes"]) {
    await expect(calendar(page).getByText(literal[field], { exact: false })).toBeVisible();
  }
  await expect(calendar(page).locator("img, script")).toHaveCount(0);
  await calendar(page).getByRole("button", { name: "Edit", exact: true }).click();
  await expect(editor(page).getByLabel("Title", { exact: true })).toHaveValue(literal.title);
  await expect(editor(page).getByLabel("Notes (optional)", { exact: true })).toHaveValue(literal.notes);
  expect(await page.evaluate(() => window.privateInjected)).toBeUndefined();
});



test("P0522-27 desktop and narrow mobile keep dates and editor within the viewport", async ({ page, supabaseAuthApp }, testInfo) => {
  await mock(page, ok([{ ...row, notes: "First line\nSecond line", title: "A narrow viewport with a longer private event title" }]));
  await ready(page);
  await expect(calendar(page).getByText("First line Second line")).toHaveCSS("white-space", "pre-wrap");
  await page.screenshot({ path: testInfo.outputPath("calendar-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("nav-schedule")).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await calendar(page).getByRole("button", { name: "Edit", exact: true }).click();
  await timed(page, { startTime: "09:00:00", endTime: "10:00:00", timeZone: "UTC" });
  const bounds = await editor(page).boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: testInfo.outputPath("calendar-mobile.png") });
});

test("P0522-28 keyboard opens and closes dialogs with predictable focus", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  const open = async (button, target) => {
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(target).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
  };
  const title = editor(page).getByLabel("Title", { exact: true });
  await open(createButton(page), title);
  await open(calendar(page).getByRole("button", { name: "Edit", exact: true }), title);
  await open(calendar(page).getByRole("button", { name: "Delete", exact: true }),
    confirmation(page).getByRole("button", { name: "Keep event" }));
  expect(await calls(page)).toHaveLength(1);
});

test("P0522-29 form errors are associated and list and pending changes announce status", async ({ page, supabaseAuthApp }) => {
  await enqueue(page, { hold: true });
  await enter(page);
  await pending(page);
  await expect(status(page)).toHaveRole("status");
  await expect(status(page)).toContainText("Loading");
  await release(page, reply(ok([])));
  await expect(status(page)).toContainText("No private");
  await newEvent(page, " ");
  await save(page);
  const title = editor(page).getByLabel("Title", { exact: true });
  await expect(title).toHaveAttribute("aria-invalid", "true");
  await expect(title).toHaveAccessibleDescription(/title/i);
  await title.fill("Valid private title");
  await enqueue(page, { hold: true });
  await save(page);
  await pending(page);
  await expect(editor(page).getByRole("status")).toContainText(/saving|pending/i);
  await release(page, reply(fail("denied")));
  await expect(editor(page).getByRole("status")).toContainText("do not have access");
});

test("P0522-30 non-Calendar destinations never enter the private source or change preferences", async ({ page, supabaseAuthApp }) => {
  await expect(nav(page)).toBeVisible();
  const before = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
  await page.evaluate(() => navigateTo("schedule"));
  await expect(calendar(page)).toHaveCount(0);
  await page.evaluate(() => navigateTo("dashboard"));
  await expect(calendar(page)).toHaveCount(0);
  expect(await calls(page)).toEqual([]);
  expect(await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)))).toEqual(before);
});

const viewSelect = page => page.locator("[data-calendar-view]");
const weekSelect = page => page.locator("[data-calendar-week-start]");
const dateCells = page => page.locator("[data-calendar-dates] section[data-date]");
const weekOrigin = page => page.locator("[data-calendar-week-origin]");
const preferenceStatus = page => page.locator("[data-calendar-preference-status]");
const preferenceWrites = page => page.evaluate(() =>
  window.__privateCalendarFixture.preferenceCalls.filter(call => call.name.startsWith("set_")));

test("P0524 C5-01 C5-08 desktop calendar renders four views and keyboard navigation", async ({ page, supabaseAuthApp }, info) => {
  await ready(page);
  await expect(viewSelect(page)).toHaveValue("month");
  await expect(dateCells(page)).toHaveCount(35);
  await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-11-01");
  await page.screenshot({ path: info.outputPath("desktop-calendar.png") });
  await viewSelect(page).selectOption("week");
  await expect(dateCells(page)).toHaveCount(7);
  await viewSelect(page).selectOption("day");
  await expect(dateCells(page)).toHaveCount(1);
  const next = calendar(page).getByRole("button", { name: "Next", exact: true });
  await next.focus();
  await next.press("Enter");
  await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-11-02");
  await expect(next).toBeFocused();
  await calendar(page).getByRole("button", { name: "Today", exact: true }).click();
  await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-11-01");
  await viewSelect(page).selectOption("agenda");
  await expect(page.locator("[data-calendar-dates]")).toHaveAttribute("data-view", "agenda");
  expect((await preferenceWrites(page)).map(call => call.args.p_change)).toEqual([
    { field: "lastView", value: "week", expectedRevision: 0 },
    { field: "lastView", value: "day", expectedRevision: 1 },
    { field: "lastView", value: "agenda", expectedRevision: 2 }
  ]);
});

test("P0524 C5-02 C6-06 mobile week has seven dates and reversible civil navigation", async ({ page, supabaseAuthApp }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await expect(viewSelect(page)).toHaveValue("week");
  await expect(dateCells(page)).toHaveCount(7);
  const selectedDay = date => page.getByRole("region", { name: `Selected day ${date}` });
  await expect(selectedDay("2026-11-01")).toContainText(event.title);
  await dateCells(page).nth(1).getByRole("button").click();
  await expect(selectedDay("2026-11-02")).toBeVisible();
  await page.screenshot({ path: info.outputPath("mobile-calendar.png") });
  await calendar(page).getByRole("button", { name: "Previous", exact: true }).click();
  await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-10-25");
  await calendar(page).getByRole("button", { name: "Next", exact: true }).click();
  await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-11-01");
  await expect(selectedDay("2026-11-02")).toBeVisible();
  await page.setViewportSize({ width: 1100, height: 850 });
  await expect(viewSelect(page)).toHaveValue("month");
  expect(await preferenceWrites(page)).toEqual([]);
});

test("P0524 C6-01 C6-02 fallback and explicit Sunday remain distinguishable", async ({ page, supabaseAuthApp }) => {
  await page.evaluate(() => {
    Object.defineProperty(Intl.Locale.prototype, "getWeekInfo", { value: undefined, configurable: true });
    Object.defineProperty(Intl.Locale.prototype, "weekInfo", { value: undefined, configurable: true });
  });
  await ready(page);
  await expect(weekOrigin(page)).toHaveAttribute("data-provenance", "fallback_sunday");
  await weekSelect(page).selectOption("0");
  await expect(weekOrigin(page)).toHaveAttribute("data-provenance", "explicit_override");
  await expect(page.locator("[data-calendar-view]")).toHaveValue("month");
  const saved = await page.evaluate(workspace => window.__privateCalendarFixture.preferences[workspace], A);
  expect(saved).toEqual({ view: null, week_start_override: 0, revision: 1 });
  await weekSelect(page).selectOption("");
  await expect(weekOrigin(page)).toHaveAttribute("data-provenance", "fallback_sunday");
  expect((await preferenceWrites(page)).map(call => call.args.p_change)).toEqual([
    { field: "weekStart", value: 0, expectedRevision: 0 },
    { field: "weekStart", value: null, expectedRevision: 1 }
  ]);
});

test("P0524 C6-01 native week info in en-GB positions Monday first", async ({ page, supabaseAuthApp }, info) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "languages", { value: ["en-GB"] });
  });
  await ready(page);
  const capability = await page.evaluate(() => {
    const locale = new Intl.Locale("en-GB");
    return { method: typeof locale.getWeekInfo, firstDay: (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay };
  });
  await writeFile(info.outputPath("locale-capability.json"), JSON.stringify(capability));
  expect(capability.firstDay).toBe(1);
  await expect(weekOrigin(page)).toHaveAttribute("data-provenance", "locale_default");
  await viewSelect(page).selectOption("week");
  await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-10-26");
  await expect(dateCells(page)).toHaveCount(7);
  await weekSelect(page).selectOption("0");
  await expect(weekOrigin(page)).toHaveAttribute("data-provenance", "explicit_override");
  await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-11-01");
  await weekSelect(page).selectOption("");
  await expect(weekOrigin(page)).toHaveAttribute("data-provenance", "locale_default");
  await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-10-26");
  expect((await preferenceWrites(page)).map(call => call.args.p_change)).toEqual([
    { field: "lastView", value: "week", expectedRevision: 0 },
    { field: "weekStart", value: 0, expectedRevision: 1 },
    { field: "weekStart", value: null, expectedRevision: 2 }
  ]);
});

test("P0524 PF-05 PF-07 conflict and uncertain save require explicit reload", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await expect(weekSelect(page)).toBeEnabled();
  await page.evaluate(() => window.__privateCalendarFixture.preferencePlans.push({
    data: { ok: false, status: "revision_conflict", preference: null }, error: null
  }));
  await viewSelect(page).selectOption("week");
  await expect(preferenceStatus(page)).toContainText("changed");
  await calendar(page).getByRole("button", { name: "Reload preferences" }).click();
  await expect(weekSelect(page)).toBeEnabled();
  await page.evaluate(() => window.__privateCalendarFixture.preferencePlans.push({
    data: null, error: { code: "TEST_TIMEOUT", message: "synthetic diagnostic" }
  }));
  await viewSelect(page).selectOption("day");
  await expect(preferenceStatus(page)).toContainText("result is unknown");
  await expect(preferenceStatus(page)).not.toContainText("synthetic diagnostic");
  expect(await preferenceWrites(page)).toHaveLength(2);
  expect((await calls(page)).every(call => call.name === "personal_calendar_list")).toBeTruthy();
});

test("P0524 C5-04 C6-03 corrupt preference and invalid native weekday preserve event access", async ({ page, supabaseAuthApp }) => {
  await page.evaluate(() => {
    Object.defineProperty(Intl.Locale.prototype, "getWeekInfo", {
      value: () => ({ firstDay: 9 }), configurable: true
    });
  });
  await page.evaluate(workspace => {
    window.__privateCalendarFixture.preferences[workspace] = { view: "year", week_start_override: 12, revision: 1 };
  }, A);
  await ready(page);
  await expect(viewSelect(page)).toHaveValue("month");
  await expect(weekOrigin(page)).toHaveAttribute("data-provenance", "fallback_sunday");
  await expect(preferenceStatus(page)).toContainText("unavailable");
  await expect(calendar(page)).toContainText(event.title);
  expect(await preferenceWrites(page)).toEqual([]);
});

for (const [name, year, month, date, first, next, target] of [
  ["spring DST", 2026, 2, 8, "2026-03-08", "2026-03-15", "2026-03-08"],
  ["leap day", 2028, 1, 29, "2028-02-27", "2028-03-05", "2028-02-29"],
  ["new year", 2026, 11, 31, "2026-12-27", "2027-01-03", "2027-01-01"]
]) {
  test(`P0524 C6-04 C6-05 C6-06 week crosses ${name}`, async ({ page, supabaseAuthApp }) => {
    await page.clock.setFixedTime(new Date(year, month, date, 12));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => Object.defineProperty(navigator, "languages", { value: ["en-US"] }));
    await ready(page);
    await expect(dateCells(page)).toHaveCount(7);
    await expect(dateCells(page).first()).toHaveAttribute("data-date", first);
    await expect(dateCells(page).filter({ has: page.getByRole("button", { name: target, exact: true }) })).toHaveCount(1);
    await calendar(page).getByRole("button", { name: "Next", exact: true }).click();
    await expect(dateCells(page).first()).toHaveAttribute("data-date", next);
    await expect(dateCells(page)).toHaveCount(7);
    await calendar(page).getByRole("button", { name: "Previous", exact: true }).click();
    await expect(dateCells(page).first()).toHaveAttribute("data-date", first);
    expect(await preferenceWrites(page)).toEqual([]);
  });
}

test("P0524 C6-08 week navigation stops at the supported date boundary", async ({ page, supabaseAuthApp }) => {
  await page.clock.setFixedTime(new Date(2199, 11, 23, 12));
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await expect(dateCells(page)).toHaveCount(7);
  await expect(calendar(page).getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  await expect.poll(async () => (await calls(page)).at(-1)?.args.p_request.endDateExclusive).toBe("2199-12-29");
  await page.clock.setFixedTime(new Date(1900, 0, 9, 12));
  await calendar(page).getByRole("button", { name: "Today", exact: true }).click();
  await expect(dateCells(page)).toHaveCount(7);
  await expect(dateCells(page).first()).toHaveAttribute("data-date", "1900-01-07");
  await expect(calendar(page).getByRole("button", { name: "Previous", exact: true })).toBeDisabled();
  await expect.poll(async () => (await calls(page)).at(-1)?.args.p_request.endDateExclusive).toBe("1900-01-14");
});

test("P0524 C5-03 saved view restores across remount and viewport", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await viewSelect(page).selectOption("day");
  await expect(dateCells(page)).toHaveCount(1);
  await page.getByTestId("nav-dashboard").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await expect(viewSelect(page)).toHaveValue("day");
  await expect(dateCells(page)).toHaveCount(1);
  expect(await preferenceWrites(page)).toHaveLength(1);
});

test("P0524 PF-03 PF-06 a held preference read from the first A generation is ignored", async ({ page, supabaseAuthApp }) => {
  await page.evaluate(() => window.__privateCalendarFixture.preferencePlans.push({ hold: true }));
  await ready(page);
  await expect.poll(() => page.evaluate(() => window.__privateCalendarFixture.preferencePending.length)).toBe(1);
  await switchTo(page, B);
  await ready(page);
  await switchTo(page, A);
  await ready(page);
  await expect(weekSelect(page)).toBeEnabled();
  await page.evaluate(() => window.__privateCalendarFixture.preferencePending.shift()({
    data: { ok: true, status: "ok", preference: { view: "agenda", week_start_override: 2, revision: 1 } }, error: null
  }));
  await expect(viewSelect(page)).toHaveValue("month");
  expect(await preferenceWrites(page)).toEqual([]);
});

test("P0524 C5-03 an independent browser context consumes the saved preference", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await viewSelect(page).selectOption("agenda");
  await expect(page.locator("[data-calendar-dates]")).toHaveAttribute("data-view", "agenda");
  const saved = await page.evaluate(workspace => window.__privateCalendarFixture.preferences[workspace], A);
  const independent = await supabaseAuthApp.openContext();
  try {
    await independent.page.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.hostname === "127.0.0.1" && url.port === "5501" ? route.continue() : route.abort();
    });
    await independent.page.setViewportSize({ width: 390, height: 844 });
    await independent.page.evaluate(({ A, saved }) => {
      const { client } = window.__supabaseFixture;
      const rpc = client.rpc.bind(client);
      window.preferenceSessionCalls = [];
      client.rpc = (name, args) => {
        if (name.endsWith("_calendar_presentation_preferences")) {
          window.preferenceSessionCalls.push({ name, args });
          if (name.startsWith("get_") && args.p_workspace_id === A) {
            return Promise.resolve({ data: { ok: true, status: "ok", preference: saved }, error: null });
          }
        }
        return rpc(name, args);
      };
    }, { A, saved });
    await enter(independent.page);
    await expect(viewSelect(independent.page)).toHaveValue("agenda");
    await expect(independent.page.locator("[data-calendar-dates]")).toHaveAttribute("data-view", "agenda");
    expect(await independent.page.evaluate(() => window.preferenceSessionCalls)).toEqual([
      { name: "get_calendar_presentation_preferences", args: { p_workspace_id: A } }
    ]);
  } finally {
    await independent.context.close();
  }
});

test("P0524 C5-05 200 records retain explicit overflow and 201 recover in Day", async ({ page, supabaseAuthApp }) => {
  const many = Array.from({ length: 201 }, (_, index) => ({
    ...row, id: `05240000-0000-4000-8000-${String(index).padStart(12, "0")}`, title: `Calendar record ${index}`
  }));
  await mock(page, ok(many.slice(0, 200)));
  await ready(page);
  await expect(calendar(page).locator("summary")).toHaveText("+197 more");
  await mock(page, ok(many));
  await load(page);
  await expect(status(page)).toContainText("response could not be read");
  await mock(page, fail("window_too_dense"));
  await load(page);
  await expect(status(page)).toContainText("Too many events");
  await expect(calendar(page)).not.toContainText("Calendar record 0");
  await mock(page, ok([many[0]]));
  await viewSelect(page).selectOption("day");
  await expect(dateCells(page)).toHaveCount(1);
  await expect(calendar(page)).toContainText("Calendar record 0");
  expect((await calls(page)).at(-1).args.p_request).toEqual({
    expectedWorkspaceId: A, startDate: "2026-11-01", endDateExclusive: "2026-11-02"
  });
});

test("P0524 PF-06 retired preference write response cannot affect a replacement mount", async ({ page, supabaseAuthApp }) => {
  await ready(page);
  await expect(weekSelect(page)).toBeEnabled();
  await page.evaluate(() => window.__privateCalendarFixture.preferencePlans.push({ hold: true }));
  await viewSelect(page).selectOption("agenda");
  await expect.poll(() => page.evaluate(() => window.__privateCalendarFixture.preferencePending.length)).toBe(1);
  await page.getByTestId("nav-dashboard").click();
  await ready(page);
  await expect(weekSelect(page)).toBeEnabled();
  await page.evaluate(() => window.__privateCalendarFixture.preferencePending.shift()({
    data: { ok: true, status: "ok", preference: { view: "agenda", week_start_override: null, revision: 1 } }, error: null
  }));
  await expect(viewSelect(page)).toHaveValue("month");
  await expect(preferenceStatus(page)).toHaveText("");
  expect(await preferenceWrites(page)).toHaveLength(1);
});

test("P0524 PF-06 preference read retires on SDK subject replacement and sign-out", async ({ page, supabaseAuthApp }) => {
  for (const [type, session] of [
    ["SIGNED_IN", { access_token: "synthetic-replacement", user: { id: "different-preference-subject" } }],
    ["SIGNED_OUT", null]
  ]) {
    await page.evaluate(() => window.__privateCalendarFixture.preferencePlans.push({ hold: true }));
    await ready(page);
    await expect.poll(() => page.evaluate(() => window.__privateCalendarFixture.preferencePending.length)).toBe(1);
    await page.evaluate(([type, session]) => window.__bluecrewAuthCallback(type, session), [type, session]);
    await page.evaluate(() => window.__privateCalendarFixture.preferencePending.shift()({
      data: { ok: true, status: "ok", preference: { view: "agenda", week_start_override: 0, revision: 1 } }, error: null
    }));
    await expect(calendar(page).locator("[data-calendar-view]")).toHaveCount(0);
    expect(await preferenceWrites(page)).toEqual([]);
    if (type === "SIGNED_IN") {
      await page.reload();
      await expect(nav(page)).toBeVisible();
    }
  }
});


for (const edge of [
  { name: "lower", year: 1900, month: 0, source: 1, direction: "Previous", reverse: "Next",
    start: "1900-01-01", until: "1900-02-04", first: "1899-12-31", last: "1900-02-03", selected: "1900-01-15" },
  { name: "upper", year: 2199, month: 11, source: 10, direction: "Next", reverse: "Previous",
    start: "2199-12-01", until: "2199-12-31", first: "2199-12-01", last: "2200-01-04", selected: "2199-12-15" }
]) {
  for (const entry of ["navigation", "direct"]) {
    test(`P0524R1 C5-01 C5-08 ${edge.name} Month ${entry}`, async ({ page, supabaseAuthApp }) => {
      await page.clock.setFixedTime(new Date(edge.year, entry === "direct" ? edge.month : edge.source, 15, 12));
      await page.evaluate(({ A, edge }) => {
        const fixture = window.__privateCalendarFixture;
        fixture.preferences[A] = { view: "month", week_start_override: 0, revision: 1 };
        fixture.records = [{
          ...fixture.records[0],
          timing: { kind: "all_day", startDate: edge.selected, endDateExclusive: edge.selected.replace(/15$/, "16") }
        }];
      }, { A, edge });
      await enter(page);
      await expect(weekOrigin(page)).toHaveAttribute("data-provenance", "explicit_override");
      const navigate = calendar(page).getByRole("button", { name: edge.direction, exact: true });
      if (entry === "navigation") {
        await expect(navigate).toBeEnabled();
        await navigate.focus();
        await navigate.press("Enter");
        await expect(calendar(page).getByRole("button", { name: edge.reverse, exact: true })).toBeEnabled();
      }
      await expect(dateCells(page)).toHaveCount(35);
      await expect(dateCells(page).first()).toHaveAttribute("data-date", edge.first);
      await expect(dateCells(page).last()).toHaveAttribute("data-date", edge.last);
      await expect(navigate).toBeDisabled();
      await expect.poll(async () => (await calls(page)).at(-1)?.args.p_request).toEqual({
        expectedWorkspaceId: A, startDate: edge.start, endDateExclusive: edge.until
      });
      const blockedDates = edge.name === "lower" ? [edge.first] :
        ["2199-12-31", "2200-01-01", "2200-01-02", "2200-01-03", "2200-01-04"];
      const before = (await calls(page)).length;
      for (const date of blockedDates) {
        const control = dateCells(page).getByRole("button", { name: date, exact: true });
        await expect(control).toBeDisabled();
        await control.evaluate(element => element.click());
      }
      expect(await calls(page)).toHaveLength(before);
      await expect(viewSelect(page)).toHaveValue("month");
      const selected = dateCells(page).getByRole("button", { name: edge.selected, exact: true });
      await expect(selected).toBeEnabled();
      await expect(selected).toHaveAttribute("aria-pressed", "true");
      await expect(calendar(page).getByRole("button", { name: "Edit", exact: true })).toBeEnabled();
      await expect(calendar(page).getByRole("button", { name: "Delete", exact: true })).toBeEnabled();
      await createButton(page).click();
      await expect(editor(page).getByLabel("Start date")).toHaveValue(edge.selected);
      await editor(page).getByRole("button", { name: "Cancel" }).click();
      expect(await preferenceWrites(page)).toEqual([]);
    });
  }
}

for (const [label, year, month, date, weekday, count, first, end, selected] of [
  ["first day, Monday", 1900, 0, 1, 1, 35, "1900-01-01", "1900-02-05", "1900-01-01"],
  ["last day, Wednesday", 2199, 11, 31, 3, 35, "2199-11-27", "2199-12-31", "2199-12-30"],
  ["28-day February", 2026, 1, 15, 0, 28, "2026-02-01", "2026-03-01", "2026-02-15"],
  ["42-cell May", 2026, 4, 15, 0, 42, "2026-04-26", "2026-06-07", "2026-05-15"],
  ["leap February", 2028, 1, 29, 1, 35, "2028-01-31", "2028-03-06", "2028-02-29"]
]) {
  test(`P0524R1 C5-01 C5-08 grid ${label}`, async ({ page, supabaseAuthApp }) => {
    await page.clock.setFixedTime(new Date(year, month, date, 12));
    await page.evaluate(({ A, weekday }) => {
      window.__privateCalendarFixture.preferences[A] = { view: "month", week_start_override: weekday, revision: 1 };
      window.__privateCalendarFixture.records = [];
    }, { A, weekday });
    await ready(page);
    await expect(weekOrigin(page)).toHaveAttribute("data-provenance", "explicit_override");
    await expect(dateCells(page)).toHaveCount(count);
    await expect(dateCells(page).getByRole("button", { name: selected, exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await calls(page)).at(-1)?.args.p_request).toEqual({
      expectedWorkspaceId: A, startDate: first, endDateExclusive: end
    });
    if (year === 2199) {
      await expect(dateCells(page).getByRole("button", { name: "2199-11-30", exact: true })).toBeEnabled();
      await expect(dateCells(page).getByRole("button", { name: "2199-12-31", exact: true })).toBeDisabled();
    }
    if (year === 2026 && month === 4) {
      const previous = calendar(page).getByRole("button", { name: "Previous", exact: true });
      const next = calendar(page).getByRole("button", { name: "Next", exact: true });
      await previous.focus();
      await previous.press("Enter");
      await expect(previous).toBeFocused();
      await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-03-29");
      await next.click();
      await expect(dateCells(page)).toHaveCount(42);
      await expect(dateCells(page).getByRole("button", { name: selected, exact: true })).toHaveAttribute("aria-pressed", "true");
      await dateCells(page).getByRole("button", { name: "2026-04-30", exact: true }).click();
      await expect(viewSelect(page)).toHaveValue("day");
      await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-04-30");
    }
    expect(await preferenceWrites(page)).toEqual([]);
  });
}

test("P0524R1 C5-08 Day Week and Agenda respect the upper query boundary", async ({ page, supabaseAuthApp }) => {
  await page.clock.setFixedTime(new Date(2199, 11, 30, 12));
  await ready(page);
  const next = calendar(page).getByRole("button", { name: "Next", exact: true });
  for (const [view, start, end] of [
    ["day", "2199-12-30", "2199-12-31"],
    ["week", "2199-12-22", "2199-12-29"],
    ["agenda", "2199-12-22", "2199-12-29"]
  ]) {
    await viewSelect(page).selectOption(view);
    await expect(page.locator("[data-calendar-dates]")).toHaveAttribute("data-view", view);
    await expect(next).toBeDisabled();
    await expect.poll(async () => (await calls(page)).at(-1)?.args.p_request).toEqual({
      expectedWorkspaceId: A, startDate: start, endDateExclusive: end
    });
  }
});


const miniMonth = page => calendar(page).getByRole("complementary", { name: "Mini-month" });
const miniDay = (page, date) => miniMonth(page).getByRole("button", { name: `Choose date ${date}`, exact: true });
const miniDays = page => miniMonth(page).locator("[data-mini-month-day]");
const miniNext = page => miniMonth(page).getByRole("button", { name: "Next mini-month", exact: true });
const miniPrevious = page => miniMonth(page).getByRole("button", { name: "Previous mini-month", exact: true });
const miniTitle = page => miniMonth(page).locator("[data-mini-month-title]");
async function seedMiniMonth(page, view, weekday) {
  await page.evaluate(({ A, view, weekday }) => {
    window.__privateCalendarFixture.preferences[A] = { view, week_start_override: weekday, revision: 1 };
  }, { A, view, weekday });
}

test("MN-01 MN-02 desktop mini-month browsing stays local and keys select in the current view",
  async ({ page, supabaseAuthApp }, testInfo) => {
    await seedMiniMonth(page, "month", 0);
    await ready(page);
    const history = await page.evaluate(() => history.state);
    await expect(miniMonth(page)).toBeVisible();
    await expect(miniDays(page)).toHaveCount(35);
    await expect(miniDay(page, "2026-11-01")).toHaveAttribute("aria-pressed", "true");
    await expect(miniMonth(page).locator("abbr")).toHaveText(["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]);
    await miniMonth(page).screenshot({ path: testInfo.outputPath("mini-month-desktop.png") });
    const prior = await calls(page);
    await miniNext(page).press("Enter");
    await expect(miniTitle(page)).toContainText("2026");
    await expect(miniDay(page, "2026-12-01")).toBeVisible();
    await expect(miniNext(page)).toBeFocused();
    await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-11-01");
    expect(await calls(page)).toEqual(prior);
    await calendar(page).getByRole("button", { name: "Today", exact: true }).click();
    await expect(miniDay(page, "2026-11-01")).toHaveAttribute("aria-pressed", "true");
    await miniNext(page).click();
    const beforeSelection = await calls(page);
    await miniDay(page, "2026-12-01").focus();
    await page.keyboard.press("ArrowDown");
    await expect(miniDay(page, "2026-12-08")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(miniDay(page, "2026-12-09")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(miniDay(page, "2026-12-09")).toBeFocused();
    await expect(miniDay(page, "2026-12-09")).toHaveAttribute("aria-pressed", "true");
    await expect(dateCells(page).first()).toHaveAttribute("data-date", "2026-11-29");
    await expect(viewSelect(page)).toHaveValue("month");
    expect(await calls(page)).toEqual([...beforeSelection, { name: "personal_calendar_list", args: {
      p_request: { expectedWorkspaceId: A, startDate: "2026-11-29", endDateExclusive: "2027-01-03" }
    } }]);
    expect(await preferenceWrites(page)).toEqual([]);
    expect(await page.evaluate(() => history.state)).toEqual(history);
  });

for (const [mode, startDate, endDateExclusive] of [
  ["week", "2026-11-08", "2026-11-15"],
  ["day", "2026-11-11", "2026-11-12"],
  ["agenda", "2026-11-08", "2026-11-15"]
]) {
  test(`MN-02 mini-month selects an exact civil date in saved ${mode}`, async ({ page, supabaseAuthApp }) => {
    await seedMiniMonth(page, mode, 0);
    await ready(page);
    await expect(viewSelect(page)).toHaveValue(mode);
    await miniDay(page, "2026-11-11").click();
    await expect(miniDay(page, "2026-11-11")).toBeFocused();
    await expect(miniDay(page, "2026-11-11")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-calendar-dates]")).toHaveAttribute("data-view", mode);
    expect((await calls(page)).at(-1).args.p_request).toEqual({ expectedWorkspaceId: A, startDate, endDateExclusive });
    expect(await preferenceWrites(page)).toEqual([]);
  });
}

for (const [source, weekday, first] of [
  ["locale_default", null, "2026-10-26"],
  ["explicit_override", 3, "2026-10-28"],
  ["fallback_sunday", null, "2026-11-01"]
]) {
  test(`MN-03 mini-month inherits ${source}`, async ({ page, supabaseAuthApp }) => {
    await page.evaluate(({ source }) => {
      Object.defineProperty(navigator, "languages", { value: ["en-GB"] });
      if (source === "fallback_sunday") {
        Object.defineProperty(Intl.Locale.prototype, "getWeekInfo", { value: undefined, configurable: true });
        Object.defineProperty(Intl.Locale.prototype, "weekInfo", { value: undefined, configurable: true });
      }
    }, { source });
    await seedMiniMonth(page, "month", weekday);
    await ready(page);
    await expect(weekOrigin(page)).toHaveAttribute("data-provenance", source);
    await expect(miniDays(page).first()).toHaveAttribute("data-mini-month-day", first);
    expect(await preferenceWrites(page)).toEqual([]);
  });
}

for (const [edge, year, month, day, disabled, canSelect, first, until] of [
  ["lower", 1900, 0, 1, ["1899-12-31"], "1900-01-15", "1900-01-01", "1900-02-04"],
  ["upper", 2199, 11, 31, ["2199-12-31", "2200-01-01"], "2199-12-15", "2199-12-01", "2199-12-31"]
]) {
  test(`MN-04 ${edge} structural dates never initiate an event query`, async ({ page, supabaseAuthApp }) => {
    await page.clock.setFixedTime(new Date(year, month, day, 12));
    await seedMiniMonth(page, "month", 0);
    await ready(page);
    await expect(miniDays(page)).toHaveCount(35);
    await expect(edge === "lower" ? miniPrevious(page) : miniNext(page)).toBeDisabled();
    const before = await calls(page);
    for (const date of disabled) {
      await expect(miniDay(page, date)).toBeDisabled();
      await miniDay(page, date).evaluate(control => control.click());
    }
    expect(await calls(page)).toEqual(before);
    await miniDay(page, canSelect).click();
    await expect(miniDay(page, canSelect)).toHaveAttribute("aria-pressed", "true");
    expect((await calls(page)).at(-1).args.p_request).toEqual({
      expectedWorkspaceId: A, startDate: first, endDateExclusive: until
    });
    expect(await preferenceWrites(page)).toEqual([]);
  });
}

for (const [year, month, day, count, date] of [
  [2026, 1, 15, 28, "2026-02-15"], [2026, 4, 15, 42, "2026-05-15"], [2028, 1, 29, 35, "2028-02-29"]
]) {
  test(`MN-04 mini-month civil grid ${year}-${month + 1} has ${count} dates`, async ({ page, supabaseAuthApp }) => {
    await page.clock.setFixedTime(new Date(year, month, day, 12));
    await seedMiniMonth(page, "month", 0);
    await ready(page);
    await expect(miniDays(page)).toHaveCount(count);
    await expect(miniDay(page, date)).toHaveAttribute("aria-pressed", "true");
    if (month === 4) {
      await miniDay(page, "2026-04-30").click();
      await expect(miniDay(page, "2026-04-30")).toBeFocused();
      await expect(miniDay(page, "2026-04-30")).toHaveAttribute("aria-pressed", "true");
      await expect(viewSelect(page)).toHaveValue("month");
    }
    expect(await preferenceWrites(page)).toEqual([]);
  });
}

test("MN-05 mini-month selection retains creator controls and does not grant operational access", async ({ page, supabaseAuthApp }) => {
  await seedMiniMonth(page, "day", 0);
  await ready(page);
  await expect(calendar(page)).toContainText(row.title);
  await expect(calendar(page).getByRole("button", { name: "Edit", exact: true })).toBeEnabled();
  await miniDay(page, "2026-11-02").click();
  await expect(calendar(page)).not.toContainText(row.title);
  await miniDay(page, "2026-11-01").click();
  await expect(calendar(page).getByRole("button", { name: "Delete", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.__privateCalendarFixture.operations)).toEqual([]);
  expect((await calls(page)).every(call => call.name === "personal_calendar_list")).toBe(true);
  expect(await preferenceWrites(page)).toEqual([]);
});

test("MN-06 mini-month hides on mobile and retired workspace selection cannot leak", async ({ page, supabaseAuthApp }, info) => {
  await seedMiniMonth(page, "week", 0);
  await ready(page);
  await expect(viewSelect(page)).toHaveValue("week");
  await enqueue(page, { hold: true });
  await miniDay(page, "2026-11-15").click();
  await pending(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(miniMonth(page)).toBeHidden();
  await expect(dateCells(page)).toHaveCount(7);
  await expect(viewSelect(page)).toHaveValue("week");
  await page.screenshot({ path: info.outputPath("calendar-mobile-no-mini-month.png") });
  await switchTo(page, B);
  await ready(page);
  await release(page, reply(ok([{ ...row, title: "Retired mini-month selection" }])));
  await expect(calendar(page)).not.toContainText("Retired mini-month selection");
  await expect(dateCells(page)).toHaveCount(7);
  expect((await calls(page)).at(-1).args.p_request.expectedWorkspaceId).toBe(B);
  expect(await preferenceWrites(page)).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(miniMonth(page)).toBeVisible();
  await expect(miniDay(page, "2026-11-01")).toHaveAttribute("aria-pressed", "true");
});

test("MN-07 Calendar mini-month stays out of Workspace Home and Schedule", async ({ page, supabaseAuthApp }) => {
  await expect(page.getByTestId("nav-dashboard")).toBeVisible();
  await expect(page.locator("[data-mini-month]")).toHaveCount(0);
  await ready(page);
  await expect(miniMonth(page)).toBeVisible();
  await page.getByTestId("nav-schedule").click();
  await expect(page.getByTestId("page-schedule")).toBeVisible();
  await expect(page.locator("[data-mini-month]")).toHaveCount(0);
  await page.getByTestId("nav-dashboard").click();
  await expect(page.locator("[data-mini-month]")).toHaveCount(0);
  expect(await preferenceWrites(page)).toEqual([]);
});


test("MN-04 saved Week keeps incomplete upper week dates disabled in the mini-month", async ({ page, supabaseAuthApp }) => {
  await page.clock.setFixedTime(new Date(2199, 11, 31, 12));
  await seedMiniMonth(page, "week", 0);
  await ready(page);
  await expect(viewSelect(page)).toHaveValue("week");
  await expect(miniDay(page, "2199-12-24")).toHaveAttribute("aria-pressed", "true");
  const before = await calls(page);
  for (const date of ["2199-12-29", "2199-12-30", "2199-12-31"]) {
    await expect(miniDay(page, date)).toBeDisabled();
    await miniDay(page, date).evaluate(control => control.click());
  }
  expect(await calls(page)).toEqual(before);
  await miniDay(page, "2199-12-28").click();
  await expect(miniDay(page, "2199-12-28")).toHaveAttribute("aria-pressed", "true");
  await expect(dateCells(page)).toHaveCount(7);
  expect((await calls(page)).at(-1).args.p_request).toEqual({
    expectedWorkspaceId: A, startDate: "2199-12-22", endDateExclusive: "2199-12-29"
  });
  expect(await preferenceWrites(page)).toEqual([]);
});
