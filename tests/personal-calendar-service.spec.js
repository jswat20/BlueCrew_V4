"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSupabasePersonalCalendarRepository } = require("../js/repositories/supabasePersonalCalendarRepository");
const { createPersonalCalendarService } = require("../js/services/personalCalendarService");

const expectedWorkspaceId = "3fca0411-7bc7-4e45-b251-a1812781fd3b";
const id = "8c1278fb-23c9-4d1a-ab66-6afc5c71f5a7";
const windowRequest = { expectedWorkspaceId, startDate: "2026-11-01", endDateExclusive: "2026-11-04" };
const timing = Object.freeze({ kind: "all_day", startDate: "2026-11-01", endDateExclusive: "2026-11-02" });
const event = Object.freeze({ title: "  <private>  ", location: null, notes: "   ", timing });
const record = { id, revision: 1, visibility: "private", ...event };
const create = Object.freeze({ expectedWorkspaceId, event });
const update = Object.freeze({ ...create, id, expectedRevision: 1 });
const remove = { expectedWorkspaceId, id, expectedRevision: 2 };
const ok = data => ({ ok: true, data });
const fail = code => ({ ok: false, code });

function fixture(respond = () => ({ data: ok(record), error: null })) {
  const calls = [];
  const client = {
    rpc(name, payload) {
      calls.push([name, payload]);
      return respond(name);
    },
    from() { assert.fail("Unrelated table read or write"); }
  };
  return { calls, service: createPersonalCalendarService(createSupabasePersonalCalendarRepository(client)) };
}

test("P0520-28 calls one exact RPC per valid operation", async () => {
  const { calls, service } = fixture(name => ({ data: {
    personal_calendar_create: ok(record),
    personal_calendar_list: ok([record]),
    personal_calendar_update: ok({ ...record, revision: 2 }),
    personal_calendar_delete: ok({ id })
  }[name], error: null }));
  assert.deepEqual(await service.create(create), ok(record));
  assert.deepEqual(await service.list(windowRequest), ok([record]));
  assert.deepEqual(await service.update(update), ok({ ...record, revision: 2 }));
  assert.deepEqual(await service.delete(remove), ok({ id }));
  assert.deepEqual(calls, [
    ["personal_calendar_create", { p_request: create }],
    ["personal_calendar_list", { p_request: windowRequest }],
    ["personal_calendar_update", { p_request: update }],
    ["personal_calendar_delete", { p_request: remove }]
  ]);
});

test("P0520-29 rejects noncanonical requests without invoking accessors or mutating input", async () => {
  const { calls, service } = fixture();
  const hostile = { ...create, get event() { assert.fail("Unexpected accessor invocation"); } };
  for (const bad of [hostile, new Proxy(create, { ownKeys() { assert.fail("Unexpected proxy trap"); } }),
    { ...create, ownerId: id }, { ...create, event: { ...event, recurrence: "never" } },
    { ...create, event: { ...event, title: "\0" } },
    { ...create, event: { ...event, timing: { ...timing, startDate: "2026-02-30" } } }]) {
    assert.deepEqual(await service.create(bad), fail("invalid_input"));
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(await service.create(create), ok(record));
  assert.deepEqual(calls[0][1], { p_request: create });
  assert.notEqual(calls[0][1].p_request.event, event);
});

test("P0520-30 rejects malformed envelopes, internal keys, invalid IDs and non-dense records", async () => {
  let response;
  const { service } = fixture(() => ({ data: response }));
  for (const item of [{ ...record, ownerId: id }, { ...record, revision: 0 }, { ...record, id: "bad" }]) {
    response = ok(item);
    assert.deepEqual(await service.create(create), fail("unavailable"));
  }
  for (const list of [Array(1), [record, record], [record, { ...record, ws: expectedWorkspaceId }]]) {
    response = ok(list);
    assert.deepEqual(await service.list(windowRequest), fail("unavailable"));
  }
  response = ok({ ...record, revision: 1 });
  assert.deepEqual(await service.update(update), fail("unavailable"));
  response = ok({ id: expectedWorkspaceId });
  assert.deepEqual(await service.delete(remove), fail("unavailable"));
});

test("P0520-31 passes known conflicts and sanitizes every infrastructure error without retry", async () => {
  const cases = [
    [() => ({ data: fail("revision_conflict") }), "revision_conflict"],
    [() => ({ data: fail("private details") }), "unavailable"],
    [() => ({ error: { code: "42501", message: "private details" } }), "denied"],
    [() => ({ error: { code: "53500", message: "private details" } }), "unavailable"],
    [() => { throw new Error("private details"); }, "unavailable"]
  ];
  for (const [response, code] of cases) {
    const { service, calls } = fixture(response);
    assert.deepEqual(await service.update(update), fail(code));
    assert.equal(calls.length, 1);
  }
});

test("P0520-32 has no fallback or secondary dependencies on success or failure", async () => {
  const accesses = [];
  const client = new Proxy({}, {
    get(target, key) {
      accesses.push(key);
      if (key !== "rpc") assert.fail("Unexpected collaborator");
      return (name) => name === "personal_calendar_create" ? { data: ok(record) } : { data: fail("denied") };
    }
  });
  const service = createPersonalCalendarService(createSupabasePersonalCalendarRepository(client));
  assert.deepEqual(await service.create(create), ok(record));
  assert.deepEqual(await service.list(windowRequest), fail("denied"));
  assert.deepEqual(accesses, ["rpc", "rpc"]);
});

test("P0520-33 round-trips literal all-day and both explicitly resolved fold values", async () => {
  for (const [offset, hour] of [[-14400, "05"], [-18000, "06"]]) {
    const timed = { kind: "timed", timeZone: "America/New_York", startDate: "2026-11-01", endDate: "2026-11-01",
      startTime: "01:30:00", endTime: "01:45:00", startOffsetSeconds: offset, endOffsetSeconds: offset };
    const responseTiming = { ...timed, startInstant: `2026-11-01T${hour}:30:00Z`, endInstant: `2026-11-01T${hour}:45:00Z` };
    const incoming = ok({ ...record, timing: responseTiming });
    const { service } = fixture(() => ({ data: incoming }));
    assert.deepEqual(await service.create({ ...create, event: { ...event, timing: timed } }), incoming);
    responseTiming.startInstant = "2026-11-01T00:00:00Z";
    assert.deepEqual(await service.create({ ...create, event: { ...event, timing: timed } }), fail("unavailable"));
  }
  assert.deepEqual(await fixture().service.create(create), ok(record));
});
