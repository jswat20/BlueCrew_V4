const takePersonalCalendarRepositoryFactory = (() => {
  "use strict";

  const commonJS = typeof module === "object" && typeof require === "function";

  function createSupabasePersonalCalendarRepository(client) {
    async function call(operation, request) {
      try {
        const { data, error } = await client.rpc(`personal_calendar_${operation}`, { p_request: request });
        if (error) {
          return { ok: false, code: error.code === "42501" ? "denied" : "unavailable" };
        }
        return data;
      } catch {
        return { ok: false, code: "unavailable" };
      }
    }

    return Object.freeze({
      create: request => call("create", request),
      list: request => call("list", request),
      update: request => call("update", request),
      delete: request => call("delete", request)
    });
  }

  if (commonJS) {
    module.exports = { createSupabasePersonalCalendarRepository };
    return undefined;
  }
  let factory = createSupabasePersonalCalendarRepository;
  return () => {
    const claimed = factory;
    factory = undefined;
    return claimed;
  };
})();
