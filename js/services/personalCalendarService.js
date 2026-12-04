const takePersonalCalendarServiceFactory = (() => {
  "use strict";

  const commonJS = typeof module === "object" && typeof require === "function";

  const isProxy = commonJS ? require("node:util").types.isProxy : undefined;
  const uuidShape = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const clockShape = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/;
  const allDayKeys = ["kind", "startDate", "endDateExclusive"];
  const timedKeys = ["kind", "startDate", "startTime", "endDate", "endTime", "timeZone", "startOffsetSeconds", "endOffsetSeconds"];
  const eventKeys = ["title", "location", "notes", "timing"];
  const recordKeys = ["id", "revision", "visibility", ...eventKeys];
  const keysByOperation = {
    create: ["expectedWorkspaceId", "event"],
    list: ["expectedWorkspaceId", "startDate", "endDateExclusive"],
    update: ["expectedWorkspaceId", "id", "expectedRevision", "event"],
    delete: ["expectedWorkspaceId", "id", "expectedRevision"]
  };
  const failureCodes = new Set(["invalid_input", "denied", "not_found", "revision_conflict", "window_too_dense", "unavailable"]);
  const fail = code => ({ ok: false, code });

  function exact(value, keys) {
    if (!value || typeof value !== "object" || isProxy?.(value) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
        Reflect.ownKeys(value).length !== keys.length) return null;
    const output = {};
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) return null;
      output[key] = descriptor.value;
    }
    return output;
  }

  function uuid(value) {
    return typeof value === "string" && value.length === 36 && uuidShape.test(value);
  }

  function revision(value) {
    return Number.isInteger(value) && value > 0 && value <= 2147483647;
  }

  function dateNumber(value) {
    if (typeof value !== "string" || value.length !== 10 ||
        !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) ||
        value < "1900-01-01" || value > "2199-12-31") return NaN;
    const milliseconds = Date.parse(value + "T00:00:00Z");
    if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString().slice(0, 10) !== value) return NaN;
    return milliseconds / 86400000;
  }

  function plainText(value, limit) {
    return typeof value === "string" && !value.includes("\0") &&
      !/[\uD800-\uDFFF]/u.test(value) && [...value].length <= limit;
  }

  function validateTiming(value, response) {
    const allDay = exact(value, allDayKeys);
    if (allDay) {
      const span = dateNumber(allDay.endDateExclusive) - dateNumber(allDay.startDate);
      return allDay.kind === "all_day" && span >= 1 && span <= 366 ? allDay : null;
    }
    const keys = response ? [...timedKeys, "startInstant", "endInstant"] : timedKeys;
    const timed = exact(value, keys);
    if (!timed || timed.kind !== "timed") return null;
    const span = dateNumber(timed.endDate) - dateNumber(timed.startDate);
    if (!(span >= 0 && span <= 366) || typeof timed.timeZone !== "string" ||
        (timed.timeZone !== "UTC" && (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+$/.test(timed.timeZone) ||
          /^(posix|right)\//.test(timed.timeZone)))) return null;
    for (const endpoint of ["start", "end"]) {
      const time = timed[endpoint + "Time"];
      const offset = timed[endpoint + "OffsetSeconds"];
      if (typeof time !== "string" || time.length !== 8 || !clockShape.test(time) ||
          !Number.isInteger(offset) || Math.abs(offset) > 86399) return null;
      if (response) {
        const milliseconds = Date.parse(timed[endpoint + "Date"] + "T" + time + "Z") - offset * 1000;
        if (timed[endpoint + "Instant"] !== new Date(milliseconds).toISOString().replace(".000Z", "Z")) return null;
      }
    }
    if (response && timed.endInstant <= timed.startInstant) return null;
    return timed;
  }

  function validateEvent(value, response) {
    const event = exact(value, response ? recordKeys : eventKeys);
    if (!event || !plainText(event.title, 160) || !event.title.trim() ||
        (event.location !== null && !plainText(event.location, 240)) ||
        (event.notes !== null && !plainText(event.notes, 4000))) return null;
    const timing = validateTiming(event.timing, response);
    if (!timing || (response && (!uuid(event.id) || !revision(event.revision) || event.visibility !== "private"))) return null;
    return { ...event, timing };
  }

  function validateRequest(operation, input) {
    const request = exact(input, keysByOperation[operation]);
    if (!request || !uuid(request.expectedWorkspaceId)) return null;
    if (operation === "update" || operation === "delete") {
      if (!uuid(request.id) || !revision(request.expectedRevision)) return null;
    }
    if (operation === "create" || operation === "update") {
      request.event = validateEvent(request.event, false);
      if (!request.event) return null;
    }
    if (operation === "list") {
      const span = dateNumber(request.endDateExclusive) - dateNumber(request.startDate);
      if (!(span >= 1 && span <= 93)) return null;
    }
    return request;
  }

  function validateList(data) {
    if (isProxy?.(data) || !Array.isArray(data) || Object.getPrototypeOf(data) !== Array.prototype ||
        data.length > 200 || Reflect.ownKeys(data).length !== data.length + 1) return null;
    const records = [];
    const ids = new Set();
    for (let index = 0; index < data.length; index++) {
      const entry = Object.getOwnPropertyDescriptor(data, String(index));
      const record = entry?.enumerable && validateEvent(entry.value, true);
      if (!record || ids.has(record.id.toLowerCase())) return null;
      records.push(record);
      ids.add(record.id.toLowerCase());
    }
    return records;
  }

  function validateResponse(operation, request, response, malformed) {
    const rejected = exact(response, ["ok", "code"]);
    if (rejected?.ok === false && failureCodes.has(rejected.code)) return fail(rejected.code);
    const envelope = exact(response, ["ok", "data"]);
    if (envelope?.ok !== true) return fail(malformed);

    if (operation === "list") {
      const records = validateList(envelope.data);
      return records ? { ok: true, data: records } : fail(malformed);
    }
    if (operation === "delete") {
      const removed = exact(envelope.data, ["id"]);
      return uuid(removed?.id) && removed.id.toLowerCase() === request.id.toLowerCase()
        ? { ok: true, data: removed } : fail(malformed);
    }
    const record = validateEvent(envelope.data, true);
    if (!record || (operation === "create" && record.revision !== 1) ||
        (operation === "update" && (record.id.toLowerCase() !== request.id.toLowerCase() ||
          record.revision !== request.expectedRevision + 1))) return fail(malformed);
    return { ok: true, data: record };
  }

  function createPersonalCalendarService(repository) {
    return buildPersonalCalendarService(repository, "unavailable");
  }

  function buildPersonalCalendarService(repository, malformed) {
    async function execute(operation, input) {
      try {
        const request = validateRequest(operation, input);
        if (!request) return fail("invalid_input");
        return validateResponse(operation, request, await repository[operation](request), malformed);
      } catch {
        return fail("unavailable");
      }
    }
    return Object.freeze({
      create: request => execute("create", request),
      list: request => execute("list", request),
      update: request => execute("update", request),
      delete: request => execute("delete", request)
    });
  }

  if (commonJS) {
    module.exports = { createPersonalCalendarService };
    return undefined;
  }
  let factory = repository => buildPersonalCalendarService(repository, "malformed_response");
  return () => {
    const claimed = factory;
    factory = undefined;
    return claimed;
  };
})();
