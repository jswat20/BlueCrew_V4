import { writeFile } from "node:fs/promises";
import { test, expect } from "./fixtures/supabase-auth.fixture.js";

const A = "05210000-0000-4000-8000-000000000001";
const B = "05210000-0000-4000-8000-000000000002";
const id = "05210000-0000-4000-8000-000000000003";
const subject = "fixture-personal-owner";
const allDay = { kind: "all_day", startDate: "2026-11-01", endDateExclusive: "2026-11-02" };
const event = { title: "  <private>  ", location: null, notes: " literal ", timing: allDay };
const record = { ...event, id, visibility: "private", revision: 1 };
const list = { expectedWorkspaceId: A, startDate: "2026-11-01", endDateExclusive: "2026-11-03" };
const create = { expectedWorkspaceId: A, event };
const update = { ...create, id, expectedRevision: 1 };
const remove = { expectedWorkspaceId: A, id, expectedRevision: 1 };
const ok = data => ({ ok: true, data });
const fail = code => ({ ok: false, code });
const reply = data => ({ data, error: null });

function workspace(organizationId) {
  const profile = {
    id: "profile-" + organizationId, auth_user_id: subject, organization_id: organizationId,
    role: "assigner", status: "approved", first_name: "Personal", last_name: "Fixture",
    email: "owner@example.test", communication_preferences: {}
  };
  return {
    organization_id: organizationId, organization_name: "Fixture Workspace",
    organization_slug: organizationId, organization_timezone: "America/New_York",
    membership_id: "member-" + organizationId, profile_id: profile.id,
    role_code: "assigner", membership_status: "approved",
    enabled_modules: ["league", "facility"], profile, crewId: null
  };
}

const first = workspace(A);
test.use({ supabaseScenario: {
  initialSession: true, activeWorkspaceId: A, workspaces: [first, workspace(B)], profile: first.profile,
  organization: { id: A, name: first.organization_name, slug: A, timezone: "America/New_York", settings: {} }
} });

test.beforeEach(async ({ page }) => {
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5501" ? route.continue() : route.abort();
  });

  await page.addInitScript(({ record, id }) => {
    const copy = value => JSON.parse(JSON.stringify(value));
    const rpcNames = new Set(["personal_calendar_create", "personal_calendar_list", "personal_calendar_update", "personal_calendar_delete"]);
    const control = { calls: [], pending: [], plan: null, sessionWait: null, activations: [], outcomes: {}, subscriptions: new Set() };

    function decorate(fixture) {
      const client = fixture.client;
      const rpc = client.rpc.bind(client);
      client.rpc = async (name, args) => {
        if (!rpcNames.has(name)) return rpc(name, args);
        control.calls.push({ name, args: copy(args) });
        const plan = control.plan;
        control.plan = null;
        if (plan?.hold) return new Promise(resolve => control.pending.push(resolve));
        if (plan?.reply) return copy(plan.reply);
        const data = {
          personal_calendar_create: record,
          personal_calendar_list: [record],
          personal_calendar_update: { ...record, revision: 2 },
          personal_calendar_delete: { id }
        }[name];
        return { data: { ok: true, data: copy(data) }, error: null };
      };

      // The base fixture stores one auth callback. Multiplex its same SDK events
      // so both the application and the proposed provider receive them.
      const subscribe = client.auth.onAuthStateChange.bind(client.auth);
      const fanout = (name, session) => {
        for (const callback of [...control.subscriptions]) callback(name, session);
      };
      let attached = false;
      client.auth.onAuthStateChange = callback => {
        if (!attached) {
          subscribe(fanout);
          attached = true;
        }
        control.subscriptions.add(callback);
        return { data: { subscription: { unsubscribe: () => control.subscriptions.delete(callback) } } };
      };
      control.emitAuth = fanout;
      const getSession = client.auth.getSession.bind(client.auth);
      client.auth.getSession = async () => {
        const hold = control.holdSession;
        control.holdSession = false;
        if (hold) await new Promise(resolve => { control.sessionWait = resolve; });
        return getSession();
      };
      return fixture;
    }
    let fixture = window.__supabaseFixture;
    if (fixture) fixture = decorate(fixture);
    Object.defineProperty(window, "__supabaseFixture", {
      configurable: true, get: () => fixture, set: value => { fixture = decorate(value); }
    });
    window.__personalFixture = control;
  }, { record, id });
});

test.afterEach(async ({ page }, testInfo) => {
  // Only the four synthetic intercepted RPCs enter this ledger, never SDK auth calls.
  const calls = await page.evaluate(() => window.__personalFixture?.calls ?? null);
  if (calls) {
    await writeFile(testInfo.outputPath("personal-calendar-rpc-ledger.json"),
      JSON.stringify({ scenario: testInfo.title.slice(0, 8), calls }, null, 2) + "\n");
  }
});

async function load(page) {
  await expect.poll(() => page.evaluate(() => workspaceService.calendarScope().workspace?.status)).toBe("approved");
  for (const url of [
    "/js/repositories/supabasePersonalCalendarRepository.js",
    "/js/services/personalCalendarService.js",
    "/js/services/personalCalendarBrowserBoundary.js"
  ]) await page.addScriptTag({ url });
}

async function activate(page) {
  return page.evaluate(async () => {
    const result = await personalCalendarBrowserBoundary.activate();
    if (!result.ok) return result;
    const index = window.__personalFixture.activations.push(result.data) - 1;
    return { ok: true, index };
  });
}

const calls = page => page.evaluate(() => window.__personalFixture.calls);
const run = (page, operation, request, index = 0) => page.evaluate(
  ({ operation, request, index }) => window.__personalFixture.activations[index][operation](request),
  { operation, request, index }
);
const plan = (page, value) => page.evaluate(value => { window.__personalFixture.plan = value; }, value);
const retire = (page, index = 0) => page.evaluate(index => window.__personalFixture.activations[index].retire(), index);

async function start(page, key, operation, request, index = 0) {
  await page.evaluate(({ key, operation, request, index }) => {
    const fixture = window.__personalFixture;
    fixture.outcomes[key] = fixture.activations[index][operation](request);
  }, { key, operation, request, index });
}

const outcome = (page, key) => page.evaluate(key => window.__personalFixture.outcomes[key], key);
const pending = (page, count = 1) => expect.poll(() => page.evaluate(() => window.__personalFixture.pending.length)).toBe(count);
const release = (page, value) => page.evaluate(value => window.__personalFixture.pending.shift()(value), value);

async function enter(page) {
  await load(page);
  expect(await activate(page)).toEqual({ ok: true, index: 0 });
}

async function switchTo(page, workspaceId) {
  await expect(page.getByTestId("workspace-switcher-select")).toBeVisible();
  await page.getByTestId("workspace-switcher-select").selectOption(workspaceId);
  await expect.poll(() => page.evaluate(() => loginService.getCurrentAccount()?.organizationId)).toBe(workspaceId);
}

test("P0521-01 loads exact classic source with no window factories or collisions", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  expect(await page.evaluate(() => ({
    classic: [...document.scripts].filter(script => /[Pp]ersonalCalendar/.test(script.src))
      .map(script => ({ type: script.type, path: new URL(script.src).pathname })),
    globals: ["takePersonalCalendarServiceFactory", "takePersonalCalendarRepositoryFactory", "personalCalendarBrowserBoundary"]
      .filter(name => Object.hasOwn(window, name)),
    claimed: takePersonalCalendarServiceFactory() === undefined && takePersonalCalendarRepositoryFactory() === undefined
  }))).toEqual({ classic: [
    { type: "", path: "/js/repositories/supabasePersonalCalendarRepository.js" },
    { type: "", path: "/js/services/personalCalendarService.js" },
    { type: "", path: "/js/services/personalCalendarBrowserBoundary.js" }
  ], globals: [], claimed: true });
});

test("P0521-02 accepted CommonJS exports and real Node proxy rejection", async () => {
  const repository = require("../js/repositories/supabasePersonalCalendarRepository.js");
  const services = require("../js/services/personalCalendarService.js");
  expect(Object.keys(repository)).toEqual(["createSupabasePersonalCalendarRepository"]);
  expect(Object.keys(services)).toEqual(["createPersonalCalendarService"]);
  const service = services.createPersonalCalendarService({ create() { throw new Error("must not dispatch"); } });
  expect(await service.create(new Proxy(create, { ownKeys() { throw new Error("must not inspect"); } }))).toEqual(fail("invalid_input"));
});

for (const [scenario, operation, args, expected] of [
  ["03", "create", create, record], ["04", "list", list, [record]],
  ["05", "update", update, { ...record, revision: 2 }], ["06", "delete", remove, { id }]
]) {
  test(`P0521-${scenario} exact authorized ${operation} request and response`, async ({ page, supabaseAuthApp }) => {
    await enter(page);
    expect(await run(page, operation, args)).toEqual(ok(expected));
    expect(await calls(page)).toEqual([{ name: `personal_calendar_${operation}`, args: { p_request: args } }]);
  });
}

test("P0521-07 forbids caller authority keys and preserves literal input", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  for (const bad of [{ ...create, creatorId: id }, { ...create, generation: 1 },
    { ...create, event: { ...event, visibility: "private" } },
    { ...create, event: { ...event, recurrence: "never" } }]) {
    expect(await run(page, "create", bad)).toEqual(fail("invalid_input"));
  }
  expect(await calls(page)).toEqual([]);
  expect(await page.evaluate(async intent => {
    Object.freeze(intent.event.timing);
    Object.freeze(intent.event);
    Object.freeze(intent);
    return window.__personalFixture.activations[0].create(intent);
  }, create)).toEqual(ok(record));
  expect((await calls(page))[0].args.p_request).toEqual(create);
});

test("P0521-08 filters malformed and sparse responses and strips submitted write result", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await plan(page, { reply: reply(ok([{ ...record, creator: subject }])) });
  expect(await run(page, "list", list)).toEqual(fail("malformed_response"));
  await plan(page, { reply: reply(ok({ ...record, id: B, revision: 2 })) });
  expect(await run(page, "update", update)).toEqual(fail("indeterminate"));
  expect(await page.evaluate(async list => {
    const client = window.__supabaseFixture.client;
    const real = client.rpc;
    client.rpc = (name, args) => name === "personal_calendar_list"
      ? Promise.resolve({ data: { ok: true, data: Array(1) } }) : real(name, args);
    try { return await window.__personalFixture.activations[0].list(list); }
    finally { client.rpc = real; }
  }, list)).toEqual(fail("malformed_response"));
});


test("P0521-09 retains both explicit DST resolutions and literal clock values", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  for (const [offset, hour] of [[-14400, "05"], [-18000, "06"]]) {
    const timing = { kind: "timed", startDate: "2026-11-01", startTime: "01:30:00",
      endDate: "2026-11-01", endTime: "01:45:00", timeZone: "America/New_York",
      startOffsetSeconds: offset, endOffsetSeconds: offset };
    const origin = { ...record, timing: { ...timing,
      startInstant: `2026-11-01T${hour}:30:00Z`, endInstant: `2026-11-01T${hour}:45:00Z` } };
    await plan(page, { reply: reply(ok(origin)) });
    const request = { ...create, event: { ...event, timing } };
    expect(await run(page, "create", request)).toEqual(ok(origin));
    expect((await calls(page)).at(-1).args.p_request).toEqual(request);
  }
});

test("P0521-10 rejects malformed input, dates and offsets before RPC", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  for (const timing of [{ ...allDay, startDate: "2026-02-30" },
    { kind: "timed", startDate: "2026-11-01", startTime: "01:30:00", endDate: "2026-11-01",
      endTime: "01:45:00", timeZone: "America/New_York", startOffsetSeconds: -14400 }]) {
    expect(await run(page, "create", { ...create, event: { ...event, timing } })).toEqual(fail("invalid_input"));
  }
  expect(await run(page, "list", { ...list, endDateExclusive: list.startDate })).toEqual(fail("invalid_input"));
  expect(await calls(page)).toEqual([]);
});

test("P0521-11 eligible non-administrator works, mismatched role, profile and user fail closed", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  expect(await page.evaluate(() => loginService.getCurrentAccount().role)).toBe("assigner");
  await page.evaluate(() => window.__personalFixture.activations[0].retire());
  for (const mismatch of [{ role: "administrator" }, { id: "different" }, { status: "pending" }, { authUserId: "different" }]) {
    const result = await page.evaluate(async mismatch => {
      const original = loginService.getCurrentAccount;
      const account = original();
      loginService.getCurrentAccount = () => ({ ...account, ...mismatch });
      try { return await personalCalendarBrowserBoundary.activate(); }
      finally { loginService.getCurrentAccount = original; }
    }, mismatch);
    expect(result).toEqual(fail("denied"));
  }
  expect(await calls(page)).toEqual([]);
});

test("P0521-12 denies missing SDK session with an otherwise ready application account", async ({ page, supabaseAuthApp }) => {
  await load(page);
  await page.evaluate(async () => {
    await window.__supabaseFixture.client.auth.signOut();
  });
  expect(await activate(page)).toEqual(fail("denied"));
  expect(await calls(page)).toEqual([]);
});

test("P0521-13 denies unavailable scope during invalidation, failed selection and missing context", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await page.evaluate(async () => workspaceService.select("not-a-workspace"));
  expect(await activate(page)).toEqual(fail("denied"));
  expect(await run(page, "list", list)).toEqual(fail("retired"));
  await page.evaluate(async () => {
    // Multiple eligible workspaces with no validated active selection are ambiguous.
    window.__supabaseFixture.settings.activeWorkspaceId = null;
    await workspaceService.loadAuthorized();
  });
  expect(await activate(page)).toEqual(fail("denied"));
  await page.evaluate(() => workspaceService.clear());
  expect(await activate(page)).toEqual(fail("denied"));
  expect(await calls(page)).toEqual([]);
});

test("P0521-14 denies wrong-workspace assertion for every command", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  for (const [operation, request] of [["create", create], ["list", list], ["update", update], ["delete", remove]]) {
    expect(await run(page, operation, { ...request, expectedWorkspaceId: B })).toEqual(fail("denied"));
  }
  expect(await calls(page)).toEqual([]);
});

test("P0521-15 preserves confirmed empty", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await plan(page, { reply: reply(ok([])) });
  expect(await run(page, "list", list)).toEqual(ok([]));
  expect(await calls(page)).toHaveLength(1);
});

test("P0521-16 preserves definitive update and delete revision_conflict", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  for (const [operation, request] of [["update", update], ["delete", remove]]) {
    await plan(page, { reply: reply(fail("revision_conflict")) });
    expect(await run(page, operation, request)).toEqual(fail("revision_conflict"));
  }
  expect(await calls(page)).toHaveLength(2);
});

test("P0521-17 distinguishes definitive authorization and density outcomes", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  for (const [operation, request, code] of [
    ["create", create, "denied"], ["delete", remove, "not_found"], ["list", list, "window_too_dense"]
  ]) {
    await plan(page, { reply: reply(fail(code)) });
    expect(await run(page, operation, request)).toEqual(fail(code));
  }
  expect(await calls(page)).toHaveLength(3);
});

test("P0521-18 sanitizes transport errors and leaves submitted writes indeterminate", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  for (const [operation, request, code] of [["list", list, "unavailable"], ["create", create, "indeterminate"]]) {
    await plan(page, { reply: { data: null, error: { code: "500", message: "fixture private detail" } } });
    expect(await run(page, operation, request)).toEqual(fail(code));
  }
  expect(await calls(page)).toHaveLength(2);
});

test("P0521-19 switches A to B during read and rejects A result", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await plan(page, { hold: true });
  await start(page, "A", "list", list);
  await pending(page);
  await switchTo(page, B);
  await release(page, reply(ok([record])));
  expect(await outcome(page, "A")).toEqual(fail("retired"));
  expect(await activate(page)).toEqual({ ok: true, index: 1 });
  expect(await run(page, "list", { ...list, expectedWorkspaceId: B }, 1)).toEqual(ok([record]));
  expect((await calls(page)).map(call => call.args.p_request.expectedWorkspaceId)).toEqual([A, B]);
});

test("P0521-20 rejects first A read after A to B to A", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await plan(page, { hold: true });
  await start(page, "old", "list", list);
  await pending(page);
  await switchTo(page, B);
  await switchTo(page, A);
  expect(await activate(page)).toEqual({ ok: true, index: 1 });
  expect(await run(page, "list", list, 1)).toEqual(ok([record]));
  await release(page, reply(ok([record])));
  expect(await outcome(page, "old")).toEqual(fail("retired"));
});

test("P0521-21 switching during a submitted write yields only indeterminate", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await plan(page, { hold: true });
  await start(page, "old", "create", create);
  await pending(page);
  await switchTo(page, B);
  await release(page, reply(ok(record)));
  expect(await outcome(page, "old")).toEqual(fail("indeterminate"));
  expect(await calls(page)).toEqual([{ name: "personal_calendar_create", args: { p_request: create } }]);
});

test("P0521-22 retirement during authentication prevents RPC dispatch", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await page.evaluate(() => { window.__personalFixture.holdSession = true; });
  await start(page, "early", "create", create);
  await expect.poll(() => page.evaluate(() => Boolean(window.__personalFixture.sessionWait))).toBe(true);
  await page.evaluate(() => {
    const fixture = window.__personalFixture;
    fixture.activations[0].retire();
    fixture.sessionWait();
  });
  expect(await outcome(page, "early")).toEqual(fail("retired"));
  expect(await calls(page)).toEqual([]);
});

test("P0521-23 actual logout and SDK loss retire held operations", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await plan(page, { hold: true });
  await start(page, "read", "list", list);
  await pending(page);
  await plan(page, { hold: true });
  await start(page, "write", "create", create);
  await pending(page, 2);
  await page.evaluate(() => window.__personalFixture.emitAuth("SIGNED_OUT", null));
  await release(page, reply(ok([record])));
  await release(page, reply(ok(record)));
  expect(await outcome(page, "read")).toEqual(fail("retired"));
  expect(await outcome(page, "write")).toEqual(fail("indeterminate"));
  await page.reload();
  await enter(page);
  await plan(page, { hold: true });
  await start(page, "logout", "create", create);
  await pending(page);
  await page.evaluate(() => loginService.logout());
  await release(page, reply(ok(record)));
  expect(await outcome(page, "logout")).toEqual(fail("indeterminate"));
  expect(await activate(page)).toEqual(fail("denied"));
  expect(await page.evaluate(() => window.__supabaseFixture.calls.some(call => call.operation === "signOut"))).toBe(true);
});


test("P0521-24 consumer departure silences delayed success and failure and unsubscribes", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await plan(page, { hold: true });
  await start(page, "good", "list", list);
  await pending(page);
  await plan(page, { hold: true });
  await start(page, "bad", "list", list);
  await pending(page, 2);
  await page.evaluate(() => window.__personalFixture.activations[0].retire());
  await release(page, reply(ok([record])));
  await release(page, { data: null, error: { message: "private stale error" } });
  expect(await outcome(page, "good")).toEqual(fail("retired"));
  expect(await outcome(page, "bad")).toEqual(fail("retired"));
  expect(await page.evaluate(() => window.__personalFixture.subscriptions.size)).toBe(1);
});

test("P0521-25 competing writes are rejected while a separate read can dispatch", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await page.evaluate(() => { window.__personalFixture.holdSession = true; });
  await start(page, "held", "create", create);
  await expect.poll(() => page.evaluate(() => Boolean(window.__personalFixture.sessionWait))).toBe(true);
  expect(await run(page, "create", create)).toEqual(fail("pending"));
  expect(await run(page, "update", update)).toEqual(fail("pending"));
  expect(await run(page, "delete", remove)).toEqual(fail("pending"));
  expect(await run(page, "list", list)).toEqual(ok([record]));
  await page.evaluate(() => window.__personalFixture.sessionWait());
  expect(await outcome(page, "held")).toEqual(ok(record));
  expect((await calls(page)).map(x => x.name)).toEqual(["personal_calendar_list", "personal_calendar_create"]);
});

test("P0521-26 completing an old activation cannot release the replacement slot", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await plan(page, { hold: true });
  await start(page, "old", "create", create);
  await pending(page);
  expect(await activate(page)).toEqual({ ok: true, index: 1 });
  await plan(page, { hold: true });
  await start(page, "new", "update", update, 1);
  await pending(page, 2);
  await release(page, reply(ok(record)));
  expect(await outcome(page, "old")).toEqual(fail("indeterminate"));
  expect(await run(page, "delete", remove, 1)).toEqual(fail("pending"));
  await release(page, reply(ok({ ...record, revision: 2 })));
  expect(await outcome(page, "new")).toEqual(ok({ ...record, revision: 2 }));
  expect(await calls(page)).toHaveLength(2);
});

test("P0521-27 explicit read reconciles an uncertain write without hidden retry", async ({ page, supabaseAuthApp }) => {
  await enter(page);
  await plan(page, { reply: { error: { message: "response lost" }, data: null } });
  expect(await run(page, "create", create)).toEqual(fail("indeterminate"));
  expect((await calls(page)).map(x => x.name)).toEqual(["personal_calendar_create"]);
  expect(await run(page, "list", list)).toEqual(ok([record]));
  expect((await calls(page)).map(x => x.name)).toEqual(["personal_calendar_create", "personal_calendar_list"]);
});

test("P0521-28 exact browser scope leaves production navigation and unrelated behavior intact", async ({ page, supabaseAuthApp }) => {
  expect(await page.evaluate(() => ({
    scripts: [...document.scripts].filter(script => /[Pp]ersonalCalendar/.test(script.src)).length,
    links: document.querySelectorAll('[data-page="personal-calendar"]').length
  }))).toEqual({ scripts: 0, links: 0 });
  await enter(page);
  const snapshot = () => page.evaluate(() => ({
    page: document.body.dataset.page,
    calls: window.__supabaseFixture.calls.filter(call => call.operation !== "getSession")
  }));
  const before = await snapshot();
  expect(await run(page, "create", create)).toEqual(ok(record));
  await plan(page, { reply: reply(fail("denied")) });
  expect(await run(page, "list", list)).toEqual(fail("denied"));
  expect(await snapshot()).toEqual(before);
  expect((await calls(page)).map(x => x.name)).toEqual(["personal_calendar_create", "personal_calendar_list"]);
});
