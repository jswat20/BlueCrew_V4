const assert = require("node:assert/strict");
const { test } = require("node:test");
const { loadSharedCalendarProjection } = require("../js/services/sharedCalendarSourceAdapterService");
const { projectSharedCalendar } = require("../js/services/sharedCalendarProjectionService");

const workspaceId = "11111111-1111-4111-8111-111111111111";
const otherWorkspace = "22222222-2222-4222-8222-222222222222";
const sourceRecordId = "33333333-3333-4333-8333-333333333333";

function record(domain, changes = {}) {
  return {
    workspaceId, sourceDomain: domain, sourceRecordType: "game", sourceRecordId,
    status: "scheduled", title: domain === "league" ? "League game" : "Tournament game",
    gameDate: "2026-03-08", gameTime: "02:30:00", venueTimeZone: "America/New_York",
    ...changes
  };
}

function ready(domain, ...records) {
  return { domain, state: "ready", records: records.length ? records : [record(domain)] };
}

const snapshot = (...sources) => ({ workspaceId, sources });

function run(data, selection = {}, dependencies = {}) {
  return loadSharedCalendarProjection({ workspaceId, entry: "home", savedDomains: [], ...selection }, {
    readCalendar: async () => ({ data }),
    getContextGeneration: () => 0,
    projectSharedCalendar,
    ...dependencies
  });
}

test("A01 repository issues only the calendar RPC and preserves the client response", async () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  const source = fs.readFileSync(require.resolve("../js/repositories/supabaseSharedRepository"), "utf8");
  const body = source.match(/  async function getAuthorizedSharedCalendar\([\s\S]*?\n  }/)[0];
  const result = { data: snapshot(ready("league")), error: null };
  const calls = [];
  const method = vm.runInNewContext(body + "\ngetAuthorizedSharedCalendar;", {
    client: async () => ({ rpc: (name, args) => { calls.push([name, args.p_workspace_id]); return result; } })
  });
  assert.equal(await method({ workspaceId }), result);
  assert.deepEqual(calls, [["get_authorized_shared_calendar", workspaceId]]);
  assert.match(source, /^    getAuthorizedSharedCalendar,$/m);
});

test("A02 origin envelopes define entitled domains", async () => {
  assert.deepEqual((await run(snapshot(ready("tournament")))).selectedDomains, ["tournament"]);
  assert.deepEqual((await run(snapshot())).selectedDomains, []);
});

test("A03 context change discards any in-flight response", async () => {
  let generation = 0;
  const pending = run(snapshot(), {}, {
    getContextGeneration: () => generation,
    readCalendar: async () => { generation += 2; return { data: snapshot(ready("league")) }; }
  });
  assert.deepEqual(await pending, { ok: false, error: { code: "workspace_changed" } });
});

test("A04 foreign or overbroad responses fail without details", async () => {
  for (const data of [
    { ...snapshot(), workspaceId: otherWorkspace },
    snapshot(ready("league", record("league", { workspaceId: otherWorkspace }))),
    snapshot(ready("league", record("tournament"))),
    snapshot(ready("league", record("league", { notes: "private" }))),
    snapshot(ready("league", record("league", { title: "Private club" }))),
    snapshot({ ...ready("league"), workspaceId }),
    { ...snapshot(), extra: true }
  ]) {
    assert.deepEqual(await run(data), { ok: false, error: { code: "invalid_calendar_response" } });
  }
});

test("A05 home, product and saved sidebar selection obey origin authority", async () => {
  const data = snapshot(ready("league"), ready("tournament"));
  const savedDomains = ["tournament", "officials"];
  assert.deepEqual((await run(data)).selectedDomains, ["league", "tournament"]);
  assert.deepEqual((await run(data, { entry: "product", productDomain: "league" })).selectedDomains, ["league"]);
  assert.deepEqual((await run(data, { entry: "sidebar", savedDomains })).selectedDomains, ["tournament"]);
  assert.deepEqual(savedDomains, ["tournament", "officials"]);
  assert.equal((await run(data, { entry: "product", productDomain: "officials" })).error.code, "unauthorized_source");
});

test("A06 unchecked entitled ready domain is searchable using fixed labels", async () => {
  const data = snapshot(ready("league"), ready("tournament"));
  const result = await run(data, { entry: "sidebar", savedDomains: ["league"], searchText: "tournament" });
  assert.equal(result.events[0].title, "League game");
  assert.equal(result.searchMatches[0].title, "Tournament game");
  assert.deepEqual((await run(data, { searchText: "private" })).searchMatches, []);
});

test("A07 shared canonical IDs remain distinct and stable across timing and ordering", async () => {
  const before = await run(snapshot(ready("league"), ready("tournament")));
  const after = await run(snapshot(ready("tournament"), ready("league", record("league", { gameTime: "03:30:00" }))));
  assert.equal(new Set(before.events.map(event => event.eventId)).size, 2);
  assert.deepEqual(before.events.map(event => event.eventId).sort(), after.events.map(event => event.eventId).sort());
});

test("A08 provider deduplicates identical rows and rejects conflicting duplicates", async () => {
  assert.equal((await run(snapshot(ready("league", record("league"), record("league"))))).events.length, 1);
  const conflict = await run(snapshot(ready("league", record("league"), record("league", { status: "postponed" }))));
  assert.deepEqual(conflict, { ok: false, error: { code: "duplicate_conflict" } });
});

test("A09 valid civil data keeps its exact clock and avoids derived ends", async () => {
  const result = await run(snapshot(ready("league")));
  assert.deepEqual(result.events[0].timing, {
    kind: "local", startDate: "2026-03-08", startTime: "02:30:00", venueTimeZone: "America/New_York"
  });
});

test("A10 invalid timing fails without a midnight fallback", async () => {
  for (const timing of [{ gameTime: null }, { gameTime: "24:00:00" }, { venueTimeZone: "Bad/Zone" }]) {
    assert.deepEqual(await run(snapshot(ready("league", record("league", timing)))), {
      ok: false, error: { code: "invalid_time" }
    });
  }
});

test("A11 civil DST gap and fold survive projection", async () => {
  const fold = record("tournament", { gameDate: "2026-11-01", gameTime: "01:30:00" });
  const result = await run(snapshot(ready("league"), ready("tournament", fold)));
  assert.deepEqual(result.events.map(({ timing }) => [timing.kind, timing.startDate, timing.startTime]), [
    ["local", "2026-03-08", "02:30:00"], ["local", "2026-11-01", "01:30:00"]
  ]);
});

test("A12 empty, unavailable, unentitled and failed are distinct", async () => {
  const result = await run(snapshot({ domain: "league", state: "empty" }, { domain: "tournament", state: "unavailable" }));
  assert.deepEqual(result.sources.map(({ state }) => state), ["empty", "unavailable"]);
  assert.deepEqual((await run(snapshot())).sources, []);
  assert.deepEqual(await run(null, {}, { readCalendar: async () => { throw Error("private"); } }),
    { ok: false, error: { code: "calendar_read_failed" } });
});

test("A13 lifecycle changes preserve identity", async () => {
  const before = await run(snapshot(ready("league"), ready("tournament")));
  const after = await run(snapshot(ready("league", record("league", { status: "cancelled" })),
    ready("tournament", record("tournament", { status: "postponed" }))));
  assert.deepEqual(after.events.map(event => event.status), ["cancelled", "postponed"]);
  assert.deepEqual(before.events.map(event => event.eventId), after.events.map(event => event.eventId));
});

test("A14 immutable source fixtures and detached outputs", async () => {
  const row = Object.freeze(record("league"));
  const source = Object.freeze({ domain: "league", state: "ready", records: Object.freeze([row]) });
  const data = Object.freeze(snapshot(source));
  Object.freeze(data.sources);
  const result = await run(data);
  result.events.pop();
  assert.deepEqual(data.sources[0].records, [record("league")]);
});

test("A15 contradictory states, duplicate envelopes and accessors are rejected", async () => {
  let accessed = false;
  const accessor = { domain: "league", get state() { accessed = true; return "ready"; }, records: [] };
  const proxy = new Proxy(ready("league"), { getOwnPropertyDescriptor() { accessed = true; throw Error("private"); } });
  const records = [];
  Object.defineProperty(records, "0", { enumerable: true, get() { accessed = true; return record("league"); } });
  for (const data of [snapshot(proxy), snapshot({ domain: "league", state: "ready", records }),
    snapshot(ready("league"), ready("league")), snapshot({ domain: "league", state: "empty", records: [] }),
    snapshot({ domain: "league", state: "ready", records: [] }), snapshot(accessor)]) {
    assert.equal((await run(data)).error.code, "invalid_calendar_response");
  }
  assert.equal(accessed, false);
});

test("A16 one read per attempt, no projection on denial and no preference mutation", async () => {
  const calls = [];
  const data = snapshot(ready("league"));
  const savedDomains = Object.freeze(["league"]);
  const dependencies = {
    readCalendar: async args => { calls.push(["read", args.workspaceId]); return { data }; },
    projectSharedCalendar: input => { calls.push(["project"]); return projectSharedCalendar(input); }
  };
  await run(data, { savedDomains }, dependencies);
  await run(data, { savedDomains }, { ...dependencies, readCalendar: async () => {
    calls.push(["denied"]); return { error: { message: "private" } };
  } });
  assert.deepEqual(calls, [["read", workspaceId], ["project"], ["denied"]]);
  assert.deepEqual(savedDomains, ["league"]);
});
