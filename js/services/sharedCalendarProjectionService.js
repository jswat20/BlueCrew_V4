// The browser Home entry supplies only app-owned values and decoded RPC JSON.
const takeSharedCalendarProjectionForHome = (() => {
  "use strict";

  const commonJS = typeof module === "object" && typeof require === "function";
  const isProxy = commonJS ? require("node:util").types.isProxy : undefined;

  const domains = ["league", "officials", "tournament", "facilities"];
  const timingKinds = ["allDay", "instant", "local"];
  const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
  const clockPattern = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;
  const instantPattern = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)(?:\.(\d+))?(Z|[+-](\d{2}):(\d{2}))$/;

  class ProjectionError extends Error {}

  function reject(code = "invalid_input") {
    throw new ProjectionError(code);
  }

  function plainObject(value, code = "invalid_input") {
    if (!value || typeof value !== "object" || isProxy?.(value)) reject(code);
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) reject(code);

    const result = Object.create(null);
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (typeof key !== "string" || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        reject(code);
      }
      result[key] = descriptor.value;
    }
    return result;
  }

  function denseArray(value) {
    if (isProxy?.(value) || !Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
        Reflect.ownKeys(value).length !== value.length + 1) {
      reject();
    }

    const result = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, index);
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) reject();
      result.push(descriptor.value);
    }
    return result;
  }

  function nonempty(value) {
    return typeof value === "string" && value.trim().length > 0;
  }

  function domainSet(value) {
    const values = denseArray(value);
    if (values.some(domain => !domains.includes(domain))) reject();
    return new Set(values);
  }

  function checkWorkspace(workspaceId, expected) {
    if (!nonempty(workspaceId)) reject();
    if (workspaceId !== expected) reject("cross_workspace");
  }

  function validDate(value) {
    const parts = typeof value === "string" && datePattern.exec(value);
    if (!parts || parts[0] !== value) return false;
    const [year, month, day] = parts.slice(1).map(Number);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return day >= 1 && day <= days[month - 1];
  }

  function clock(value) {
    const parts = typeof value === "string" && clockPattern.exec(value);
    if (!parts || parts[0] !== value || +parts[1] > 23 || +parts[2] > 59 || +(parts[3] ?? 0) > 59) {
      reject("invalid_time");
    }
    return parts[3] ? value : value + ":00";
  }

  function validZone(value) {
    if (!nonempty(value) || /^[+-]/.test(value)) reject("invalid_time");
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      reject("invalid_time");
    }
  }

  function instant(value) {
    const parts = typeof value === "string" && instantPattern.exec(value);
    if (!parts || parts[0] !== value || !validDate(parts[1]) || (parts[3] && parts[2].length === 5) || +(parts[5] ?? 0) > 23 ||
        +(parts[6] ?? 0) > 59) reject("invalid_time");
    const second = Date.parse(parts[1] + "T" + clock(parts[2]) + parts[4]);
    if (!Number.isFinite(second)) reject("invalid_time");
    return { second, fraction: (parts[3] ?? "").replace(/0+$/, "") };
  }

  function compare(a, b) {
    if (a < b) return -1;
    return a > b ? 1 : 0;
  }

  function compareInstants(a, b) {
    return compare(a.second, b.second) || compare(a.fraction, b.fraction);
  }

  function projectTiming(value) {
    const timing = plainObject(value, "invalid_time");
    const { kind, start, end, startDate, startTime, endDate, endTime, venueTimeZone } = timing;
    const fields = {
      allDay: ["kind", "start", "end"],
      instant: ["kind", "start", "end", "venueTimeZone"],
      local: ["kind", "startDate", "startTime", "endDate", "endTime", "venueTimeZone"]
    };
    if (!timingKinds.includes(kind) || Object.keys(timing).some(key => !fields[kind].includes(key))) {
      reject("invalid_time");
    }
    if (kind === "allDay") {
      if (!validDate(start) || !validDate(end) || start >= end) reject("invalid_time");
      return { timing: { kind, start, end }, order: start };
    }
    if (kind === "instant") {
      if (Object.hasOwn(timing, "venueTimeZone")) validZone(venueTimeZone);
      const order = instant(start);
      if (Object.hasOwn(timing, "end") && compareInstants(order, instant(end)) >= 0) reject("invalid_time");
      return { timing: { kind, start, ...(end !== undefined && { end }),
        ...(venueTimeZone !== undefined && { venueTimeZone }) }, order };
    }

    validZone(venueTimeZone);
    if (!validDate(startDate)) reject("invalid_time");
    const order = startDate + "T" + clock(startTime);
    if (Object.hasOwn(timing, "endDate") || Object.hasOwn(timing, "endTime")) {
      if (!validDate(endDate) || order >= endDate + "T" + clock(endTime)) reject("invalid_time");
    }
    return { timing: { kind, startDate, startTime, venueTimeZone,
      ...(endDate !== undefined && { endDate, endTime }) }, order };
  }

  function selectDomains({ entry, productDomain, saved, authorized }) {
    if (entry === "product") {
      if (!domains.includes(productDomain)) reject();
      if (!authorized.has(productDomain)) reject("unauthorized_source");
      return [productDomain];
    }
    if (productDomain !== undefined) reject();
    if (entry === "home") return domains.filter(domain => authorized.has(domain));
    if (entry !== "sidebar") reject();
    return domains.filter(domain => authorized.has(domain) && saved.has(domain));
  }

  function projectEvent(value, domain, workspaceId) {
    const record = plainObject(value);
    checkWorkspace(record.workspaceId, workspaceId);
    if (record.sourceDomain !== domain || !nonempty(record.sourceRecordType) ||
        !nonempty(record.sourceRecordId) || !nonempty(record.title) || !nonempty(record.status)) {
      reject();
    }
    if (Object.hasOwn(record, "locationLabel") && typeof record.locationLabel !== "string") reject();

    const { timing, order } = projectTiming(record.timing);
    const identity = [workspaceId, domain, record.sourceRecordType, record.sourceRecordId];
    const eventId = JSON.stringify(identity);
    const event = {
      workspaceId,
      sourceDomain: domain,
      sourceRecordType: record.sourceRecordType,
      sourceRecordId: record.sourceRecordId,
      eventId,
      originRef: eventId,
      title: record.title,
      status: record.status,
      timing
    };
    if (Object.hasOwn(record, "locationLabel")) event.locationLabel = record.locationLabel;
    return { event, order };
  }

  function compareEvents(a, b) {
    const left = a.event.timing.kind;
    const right = b.event.timing.kind;
    return compare(timingKinds.indexOf(left), timingKinds.indexOf(right)) ||
      (left === "instant" ? compareInstants(a.order, b.order) : compare(a.order, b.order)) ||
      compare(a.event.eventId, b.event.eventId);
  }

  function detachedEvent(event) {
    return Object.freeze({ ...event, timing: Object.freeze({ ...event.timing }) });
  }

  function projectSharedCalendar(input) {
    try {
      const request = plainObject(input);
      const { workspaceId, entry, productDomain, searchText } = request;
      if (!nonempty(workspaceId) || (Object.hasOwn(request, "searchText") && !nonempty(searchText)) ||
          (entry !== "product" && Object.hasOwn(request, "productDomain"))) reject();
      const authorized = domainSet(request.authorizedDomains);
      const saved = domainSet(request.savedDomains);
      const selectedDomains = selectDomains({ entry, productDomain, saved, authorized });
      const states = new Map();
      const events = new Map();

      // Callers must enforce record and field access at the originating read boundary.
      for (const value of denseArray(request.sources)) {
        const source = plainObject(value);
        checkWorkspace(source.workspaceId, workspaceId);
        if (!domains.includes(source.domain)) reject();
        if (!authorized.has(source.domain)) reject("unauthorized_source");
        if (states.has(source.domain) || !["ready", "disabled", "unavailable", "empty"].includes(source.state)) reject();
        states.set(source.domain, source.state);
        if (source.state !== "ready") {
          if (Object.hasOwn(source, "records")) reject();
          continue;
        }

        const records = denseArray(source.records);
        if (!records.length) reject();
        for (const record of records) {
          const item = projectEvent(record, source.domain, workspaceId);
          const id = item.event.eventId;
          const fingerprint = JSON.stringify(item.event);
          const prior = events.get(id);
          if (prior && prior.fingerprint !== fingerprint) reject("duplicate_conflict");
          events.set(id, { ...item, fingerprint });
        }
      }

      const ordered = [...events.values()].sort(compareEvents).map(item => item.event);
      const selected = new Set(selectedDomains);
      const query = searchText?.trim().toLowerCase();
      return {
        ok: true,
        workspaceId,
        selectedDomains,
        sources: domains.filter(domain => authorized.has(domain)).map(domain => ({
          domain, state: states.get(domain) ?? "unavailable"
        })),
        events: ordered.filter(event => selected.has(event.sourceDomain)).map(detachedEvent),
        searchMatches: query ? ordered.filter(event => [event.title, event.locationLabel]
          .some(label => label?.toLowerCase().includes(query))).map(detachedEvent) : []
      };
    } catch (error) {
      if (!(error instanceof ProjectionError)) throw error;
      return { ok: false, error: { code: error.message } };
    }
  }

  if (commonJS) {
    module.exports = { projectSharedCalendar };
    return undefined;
  }

  // Transfer the private projection once during classic-script registration.
  let registration = projectSharedCalendar;
  return () => {
    const project = registration;
    registration = undefined;
    return project;
  };
})();
