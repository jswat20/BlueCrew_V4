// The browser Home entry supplies only app-owned values and decoded RPC JSON.
const sharedCalendarAdapterForHome = (() => {
  "use strict";

  const commonJS = typeof module === "object" && typeof require === "function";
  const isProxy = commonJS ? require("node:util").types.isProxy : undefined;

  const titles = Object.freeze({ league: "League game", tournament: "Tournament game" });
  const statuses = ["scheduled", "completed", "postponed", "cancelled"];
  const recordKeys = [
    "workspaceId", "sourceDomain", "sourceRecordType", "sourceRecordId",
    "status", "gameDate", "gameTime", "venueTimeZone", "title"
  ];
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  function fail(code) {
    return { ok: false, error: { code } };
  }

  function exactObject(value, keys) {
    if (!value || isProxy?.(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
      throw new TypeError("Invalid calendar response object");
    }

    const fields = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(fields).length !== keys.length ||
        !keys.every(key => Object.hasOwn(fields, key) && fields[key].enumerable && Object.hasOwn(fields[key], "value"))) {
      throw new TypeError("Invalid calendar response fields");
    }
    return value;
  }

  function mapDenseArray(value, map) {
    if (isProxy?.(value) || !Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype ||
        Reflect.ownKeys(value).length !== value.length + 1) {
      throw new TypeError("Invalid calendar response array");
    }

    const result = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, index);
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw new TypeError("Invalid calendar response array item");
      }
      result.push(map(descriptor.value));
    }
    return result;
  }

  function mapRecord(row, workspaceId, domain) {
    exactObject(row, recordKeys);
    if (row.workspaceId !== workspaceId || row.sourceDomain !== domain ||
        row.sourceRecordType !== "game" || typeof row.sourceRecordId !== "string" ||
        !uuid.test(row.sourceRecordId) || !statuses.includes(row.status) || row.title !== titles[domain]) {
      throw new TypeError("Invalid calendar record");
    }

    return {
      workspaceId,
      sourceDomain: domain,
      sourceRecordType: "game",
      sourceRecordId: row.sourceRecordId,
      status: row.status,
      title: row.title,
      timing: {
        kind: "local",
        startDate: row.gameDate,
        startTime: row.gameTime,
        venueTimeZone: row.venueTimeZone
      }
    };
  }

  function mapSources(data, workspaceId) {
    exactObject(data, ["workspaceId", "sources"]);
    if (data.workspaceId !== workspaceId || !Array.isArray(data.sources)) {
      throw new TypeError("Invalid calendar snapshot");
    }

    const domains = new Set();
    const sources = mapDenseArray(data.sources, raw => {
      if (!raw || isProxy?.(raw)) throw new TypeError("Invalid calendar source");
      const state = Object.getOwnPropertyDescriptor(raw, "state")?.value;
      const source = exactObject(raw, state === "ready" ? ["domain", "state", "records"] : ["domain", "state"]);
      const { domain } = source;
      if (!Object.hasOwn(titles, domain) || domains.has(domain) ||
          !["ready", "empty", "unavailable"].includes(state)) {
        throw new TypeError("Invalid calendar source");
      }
      domains.add(domain);
      if (state !== "ready") return { workspaceId, domain, state };
      if (!Array.isArray(source.records) || source.records.length === 0) {
        throw new TypeError("Invalid ready calendar source");
      }
      return { workspaceId, domain, state, records: mapDenseArray(source.records, row => mapRecord(row, workspaceId, domain)) };
    });
    return { authorizedDomains: [...domains], sources };
  }

  async function loadSharedCalendarProjection(request, { readCalendar, getContextGeneration, projectSharedCalendar }) {
    const { workspaceId, entry, productDomain, savedDomains, searchText } = request;
    if (typeof workspaceId !== "string" || !uuid.test(workspaceId)) return fail("invalid_input");

    const generation = getContextGeneration();
    const selection = Array.isArray(savedDomains) ? [...savedDomains] : savedDomains;
    let response;
    try {
      response = await readCalendar({ workspaceId });
    } catch {
      response = null;
    }

    if (getContextGeneration() !== generation) return fail("workspace_changed");
    if (!response || response.error || !response.data) return fail("calendar_read_failed");

    try {
      const origin = mapSources(response.data, workspaceId);
      return projectSharedCalendar({
        workspaceId,
        entry,
        savedDomains: selection,
        ...(productDomain !== undefined && { productDomain }),
        ...(searchText !== undefined && { searchText }),
        ...origin
      });
    } catch {
      return fail("invalid_calendar_response");
    }
  }

  if (commonJS) {
    module.exports = { loadSharedCalendarProjection };
    return undefined;
  }

  const projectSharedCalendar = takeSharedCalendarProjectionForHome();
  const forHome = workspaceId => loadSharedCalendarProjection(
    { workspaceId, entry: "home", savedDomains: [] },
    {
      readCalendar: request => supabaseSharedRepository.getAuthorizedSharedCalendar(request),
      getContextGeneration: () => workspaceService.calendarScope().generation,
      projectSharedCalendar
    }
  );

  forHome.forCalendar = async ({ workspaceId, isCurrent, verifySession }) => {
    if (!isCurrent() || !await verifySession() || !isCurrent()) return fail("calendar_read_failed");
    const result = await forHome(workspaceId);
    if (!isCurrent() || !await verifySession() || !isCurrent()) return fail("calendar_read_failed");
    return result;
  };
  return Object.freeze(forHome);
})();
