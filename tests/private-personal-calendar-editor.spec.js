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
    const rpcNames = new Set(["personal_calendar_create", "personal_calendar_list", "personal_calendar_update", "personal_calendar_delete"]);
    const control = { calls: [], plans: [], pending: [], records: [row] };

    function decorate(fixture) {
      const client = fixture.client;
      const rpc = client.rpc.bind(client);
      client.rpc = async (name, args) => {
        if (!rpcNames.has(name)) return rpc(name, args);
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
  const calls = await page.evaluate(() => window.__privateCalendarFixture?.calls ?? null);
  if (calls) {
    await writeFile(testInfo.outputPath("private-calendar-rpc-ledger.json"),
      JSON.stringify({ scenario: testInfo.title.slice(0, 8), calls }, null, 2) + "\n");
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
    expectedWorkspaceId: A, startDate: "2026-11-01", endDateExclusive: "2026-11-08"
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
  await expect(until).toHaveValue("2026-11-08");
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
    { name: "personal_calendar_list", args: { p_request: { expectedWorkspaceId: A, startDate: "2026-11-01", endDateExclusive: "2026-11-08" } } },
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
