"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { projectSharedCalendar: project } = require("../js/services/sharedCalendarProjectionService.js");

const L = "league";
const F = "facilities";
const T = "tournament";
const O = "officials";

function record(domain = L, extra = {}) {
  return {
    workspaceId: "workspace-1",
    sourceDomain: domain,
    sourceRecordType: "game",
    sourceRecordId: "G",
    title: "Diamond match",
    locationLabel: "Field 1",
    status: "published",
    timing: { kind: "instant", start: "2027-03-14T03:30:00-04:00" },
    ...extra
  };
}

function source(domain = L, records = [record(domain)]) {
  return { workspaceId: "workspace-1", domain, state: "ready", records };
}

function state(domain, value) {
  return { workspaceId: "workspace-1", domain, state: value };
}

function input(extra = {}) {
  return { workspaceId: "workspace-1", entry: "home", authorizedDomains: [L],
    savedDomains: [], sources: [source()], ...extra };
}

function fails(request, code = "invalid_input") {
  assert.deepEqual(project(request), { ok: false, error: { code } });
}

function one(timing) {
  return input({ sources: [source(L, [record(L, { timing })])] });
}

test("P0517-01 selects authorized empty sources without treating ready-no-records as empty", () => {
  const request = input({ authorizedDomains: [F, L], sources: [state(F, "empty"), state(L, "empty")] });
  assert.deepEqual(project(request), {
    ok: true, workspaceId: "workspace-1", selectedDomains: [L, F],
    sources: [{ domain: L, state: "empty" }, { domain: F, state: "empty" }], events: [], searchMatches: []
  });
  fails({ ...request, sources: [source(L, [])] });
  assert.deepEqual(project(input({ authorizedDomains: [], sources: [] })).sources, []);
});

test("P0517-02 projects a safe summary with an opaque source reference", () => {
  const event = project(input({ sources: [source(L, [record(L, {
    internalNotes: "private", roster: ["private"]
  })])] })).events[0];
  assert.ok(Object.isFrozen(event) && Object.isFrozen(event.timing));
  assert.deepEqual(event, {
    ...record(), eventId: '["workspace-1","league","game","G"]',
    originRef: '["workspace-1","league","game","G"]'
  });
});

test("P0517-03 projects all four authorized domains in fixed source order", () => {
  const sources = [source(T), source(F), source(O), source(L)];
  const request = input({ authorizedDomains: [T, F, O, L], sources });
  const result = project(request);
  assert.deepEqual(result.selectedDomains, [L, O, T, F]);
  assert.deepEqual(result.sources.map(item => item.domain), [L, O, T, F]);
  assert.equal(result.events.length, 4);
  assert.deepEqual(project({ ...request, sources: sources.toReversed() }), result);
});

test("P0517-04 selects the authorized product without changing saved filters", () => {
  const savedDomains = [L];
  const request = input({ entry: "product", productDomain: F, authorizedDomains: [L, F],
    savedDomains, sources: [source(), source(F)] });
  const result = project(request);
  assert.deepEqual(result.selectedDomains, [F]);
  assert.deepEqual(result.events.map(event => event.sourceDomain), [F]);
  assert.deepEqual(savedDomains, [L]);
  fails({ ...request, productDomain: T }, "unauthorized_source");
});

test("P0517-05 sidebar drops revoked sources without exposing their status", () => {
  const request = input({ entry: "sidebar", savedDomains: [F, L] });
  assert.deepEqual(project(request).selectedDomains, [L]);
  assert.deepEqual(project(request).sources, [{ domain: L, state: "ready" }]);
  fails({ ...request, sources: [source(), source(F)] }, "unauthorized_source");
});

test("P0517-06 distinguishes a saved empty selection from missing selection", () => {
  const request = input({ entry: "sidebar" });
  assert.deepEqual(project(request).selectedDomains, []);
  assert.deepEqual(project(request).events, []);
  delete request.savedDomains;
  fails(request);
});

test("P0517-07 preserves stable source identity across separately constructed snapshots", () => {
  const first = project(input()).events[0];
  const second = project(input({ sources: [source(L, [record(L, { title: "Renamed" })])] })).events[0];
  assert.equal(first.eventId, second.eventId);
  assert.equal(second.sourceRecordId, "G");
  const missing = record();
  delete missing.sourceRecordId;
  fails(input({ sources: [source(L, [missing])] }));
  fails(input({ sources: [source(L, [record(L, { sourceRecordId: "  " })])] }));
});

test("P0517-08 deduplicates identical projections and rejects conflicting duplicate identity", () => {
  const build = records => input({ sources: [source(L, records)] });
  assert.equal(project(build([record(), record(L, {
    timing: { start: "2027-03-14T03:30:00-04:00", kind: "instant" }, internalNote: "ignored"
  })])).events.length, 1);
  fails(build([record(), record(L, { title: "Conflicting" })]), "duplicate_conflict");
});

test("P0517-09 preserves identities across domains, types and delimiter-like IDs", () => {
  const records = [record(), record(L, { sourceRecordType: "practice" }),
    record(L, { sourceRecordType: "a:b", sourceRecordId: "c" }),
    record(L, { sourceRecordType: "a", sourceRecordId: "b:c" })];
  const result = project(input({ authorizedDomains: [L, T], sources: [source(L, records), source(T)] }));
  assert.equal(new Set(result.events.map(event => event.eventId)).size, 5);
  assert.equal(result.events.filter(event => event.sourceRecordId === "G").length, 3);
});

test("P0517-10 rejects foreign envelopes and records without partial output", () => {
  fails(input({ sources: [{ ...source(), workspaceId: "foreign" }] }), "cross_workspace");
  fails(input({ sources: [source(L, [record(), record(L, { workspaceId: "foreign", sourceRecordId: "private" })])] }),
    "cross_workspace");
});

test("P0517-11 rejects malformed and unauthorized envelopes", () => {
  fails(input({ sources: [source(), source()] }));
  fails(input({ sources: [{ ...source(), state: "disabled" }] }));
  fails(input({ sources: [state("unrecognized", "empty")] }));
  fails(input({ sources: [source(F)], searchText: "Diamond" }), "unauthorized_source");
  fails(input({ sources: Array(1) }));
});

test("P0517-12 requires source type and matching domain provenance", () => {
  const missing = record();
  delete missing.sourceRecordType;
  fails(input({ sources: [source(L, [missing])] }));
  fails(input({ sources: [source(L, [record(T)])] }));
});

test("P0517-13 rejects invalid, offset-less, and untagged instant timing", () => {
  for (const start of ["2027-02-30T01:30:00Z", "2027-11-07T01:30:00",
    "2027-01-01T24:00:00Z", "2027-01-01T00:00.5Z", "2027-01-01T00:00:00+03:60", "2027-01-01T00:00:00Z\n"]) {
    fails(one({ kind: "instant", start }), "invalid_time");
  }
  fails(one({ start: "2027-01-01T00:00:00Z" }), "invalid_time");
  assert.equal(project(one({ kind: "instant", start: "2028-02-29T12:00:00Z" })).ok, true);
});

test("P0517-14 preserves tagged ambiguous and gap wall-clock values with no invented instant", () => {
  for (const [startDate, startTime] of [["2027-11-07", "01:30"], ["2027-03-14", "02:30"]]) {
    const timing = { kind: "local", startDate, startTime, venueTimeZone: "America/New_York" };
    assert.deepEqual(project(one(timing)).events[0].timing, timing);
    fails(one({ ...timing, venueTimeZone: "Unknown/Zone" }), "invalid_time");
    fails(one({ ...timing, venueTimeZone: "+01:00" }), "invalid_time");
    const { venueTimeZone, ...missingZone } = timing;
    fails(one(missingZone), "invalid_time");
    fails(one({ ...timing, endDate: startDate }), "invalid_time");
  }
});

test("P0517-15 preserves all-day exclusive civil bounds across DST", () => {
  const timing = { kind: "allDay", start: "2027-03-13", end: "2027-03-15" };
  assert.deepEqual(project(one(timing)).events[0].timing, timing);
  fails(one({ ...timing, end: "2027-03-12" }), "invalid_time");
  fails(one({ kind: "allDay", start: timing.start }), "invalid_time");
});

test("P0517-16 preserves explicit offset and venue zone and validates chronological bounds", () => {
  const timing = { kind: "instant", start: "2027-03-14T03:30:00-04:00",
    end: "2027-03-14T08:00:00Z", venueTimeZone: "America/New_York" };
  assert.deepEqual(project(one(timing)).events[0].timing, timing);
  assert.deepEqual(project(one({ ...timing, start: "2027-03-14T03:30-04:00" })).events[0].timing,
    { ...timing, start: "2027-03-14T03:30-04:00" });
  fails(one({ ...timing, venueTimeZone: "Invalid" }), "invalid_time");
  fails(one({ ...timing, end: "2027-03-14T07:30:00Z" }), "invalid_time");
});

test("P0517-17 sorts by timing kind, precise start, and stable identity", () => {
  const records = [
    record(L, { sourceRecordId: "local", timing: {
      kind: "local", startDate: "2027-01-01", startTime: "01:00", venueTimeZone: "UTC"
    } }),
    record(L, { sourceRecordId: "Z", timing: { kind: "instant", start: "2027-03-14T07:30:00.0009Z" } }),
    record(L, { sourceRecordId: "A", timing: { kind: "instant", start: "2027-03-14T03:30:00.00090-04:00" } }),
    record(L, { sourceRecordId: "precise", timing: { kind: "instant", start: "2027-03-14T07:30:00.0008Z" } }),
    record(L, { sourceRecordId: "all", timing: { kind: "allDay", start: "2027-12-01", end: "2027-12-02" } })
  ];
  const build = values => input({ sources: [source(L, values)] });
  const result = project(build(records));
  assert.deepEqual(result.events.map(event => event.sourceRecordId), ["all", "precise", "A", "Z", "local"]);
  assert.deepEqual(project(build(records.toReversed())), result);
});

test("P0517-18 does not mutate input, alias output or invoke accessors or proxy traps", () => {
  function freeze(object) {
    for (const value of Object.values(object)) if (value && typeof value === "object") freeze(value);
    return Object.freeze(object);
  }

  const request = freeze(input({ searchText: "diamond" }));
  const result = project(request);
  assert.notEqual(result.events[0].timing, result.searchMatches[0].timing);
  assert.throws(() => { result.events[0].timing.start = "changed"; }, TypeError);
  result.events.push({});
  assert.equal(result.searchMatches[0].timing.start, record().timing.start);
  assert.equal(request.sources[0].records[0].timing.start, record().timing.start);
  const accessor = Object.defineProperty(record(), "title", { enumerable: true, get() { assert.fail("getter invoked"); } });
  fails(input({ sources: [source(L, [accessor])] }));
  const proxy = new Proxy({}, { getPrototypeOf() { assert.fail("proxy trap invoked"); } });
  fails(input({ sources: [source(L, [proxy])] }));
});

test("P0517-19 preserves cancellation and rescheduled snapshots without changing identity", () => {
  const original = project(input()).events[0];
  const changed = project(one({ kind: "instant", start: "2027-03-15T08:00:00Z" })).events[0];
  const cancelled = project(input({ sources: [source(L, [record(L, {
    timing: changed.timing, status: "cancelled"
  })])] })).events;
  assert.notEqual(original.timing.start, changed.timing.start);
  assert.deepEqual(cancelled, [{ ...changed, status: "cancelled" }]);
  assert.equal(cancelled[0].eventId, original.eventId);
});

test("P0517-20 distinguishes missing and explicitly unavailable from disabled and empty", () => {
  const request = input({ authorizedDomains: [L, O, T, F], sources: [
    state(O, "unavailable"), state(F, "disabled"), state(T, "empty")
  ] });
  assert.deepEqual(project(request).sources, [
    { domain: L, state: "unavailable" }, { domain: O, state: "unavailable" },
    { domain: T, state: "empty" }, { domain: F, state: "disabled" }
  ]);
  assert.deepEqual(project(request).events, []);
});

test("P0517-21 searches authorized unchecked sources and ignores private fields", () => {
  const request = input({ entry: "product", productDomain: L, authorizedDomains: [L, F],
    sources: [source(), source(F, [record(F, { title: "Reservation", locationLabel: "North End", secret: "restricted" })])],
    searchText: "  NORTH " });
  const result = project(request);
  assert.deepEqual(result.events.map(event => event.sourceDomain), [L]);
  assert.deepEqual(result.searchMatches.map(event => event.sourceDomain), [F]);
  assert.deepEqual(project({ ...request, searchText: "restricted" }).searchMatches, []);
});

test("P0517-22 does not use unrelated Officials availability or load runtime dependencies", () => {
  const request = input({ authorizedDomains: [L, T], sources: [source(), source(T)] });
  assert.deepEqual(project({ ...request, umpireAvailability: [{ available: false }] }), project(request));
  assert.equal(project(request).events.length, 2);
  const moduleRecord = require.cache[require.resolve("../js/services/sharedCalendarProjectionService.js")];
  assert.deepEqual(moduleRecord.children, []);
});
