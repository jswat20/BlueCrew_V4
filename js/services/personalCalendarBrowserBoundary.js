// Claimed only by the private calendar composition, never registered on window.
const personalCalendarBrowserBoundary = (() => {
  "use strict";

  const createRepository = takePersonalCalendarRepositoryFactory();
  const createService = takePersonalCalendarServiceFactory();
  const fail = code => ({ ok: false, code });
  let current = null;

  function retire(activation) {
    if (current !== activation) return;
    current = null;
    activation.unsubscribeScope();
    activation.authSubscription?.unsubscribe();
  }

  function identity() {
    const { workspace, generation } = workspaceService.calendarScope();
    const account = loginService.getCurrentAccount();
    const role = account?.role?.trim().toLowerCase();
    if (!loginService.isLoggedIn() || !workspace?.organizationId || workspace.status !== "approved" ||
        account?.status !== "approved" || !account.authUserId || !workspace.profileId ||
        account.id !== workspace.profileId || account.organizationId !== workspace.organizationId ||
        !role || role !== workspace.role?.trim().toLowerCase()) return null;

    return { id: account.id, user: account.authUserId, workspace: workspace.organizationId, generation, role };
  }

  function isCurrent(activation) {
    if (activation !== current) return false;
    const active = identity();
    const expected = activation.identity;
    return active?.generation === expected.generation && active.workspace === expected.workspace &&
      active.user === expected.user && active.id === expected.id && active.role === expected.role;
  }

  function matchesSession(session, activation) {
    return Boolean(session?.access_token) && session.user?.id === activation.identity.user;
  }

  async function verifySession(activation) {
    if (!isCurrent(activation)) {
      retire(activation);
      return "retired";
    }
    const { data, error } = await activation.client.auth.getSession();
    if (!isCurrent(activation)) {
      retire(activation);
      return "retired";
    }
    if (error || !matchesSession(data?.session, activation)) {
      retire(activation);
      return error ? "unavailable" : "denied";
    }
    return null;
  }

  async function execute(activation, operation, request) {
    if (!isCurrent(activation)) {
      retire(activation);
      return fail("retired");
    }
    const write = operation !== "list";
    if (write && activation.reservation) return fail("pending");
    const reservation = write ? Symbol() : null;
    if (write) activation.reservation = reservation;
    let dispatched = false;
    try {
      const failure = await verifySession(activation);
      if (failure) return fail(failure);
      const repository = createRepository({
        rpc(name, args) {
          // The service builds an exact plain request before this final guard.
          if (!isCurrent(activation)) {
            retire(activation);
            return { data: fail("retired") };
          }
          if (args.p_request.expectedWorkspaceId.toLowerCase() !== activation.identity.workspace.toLowerCase()) {
            return { data: fail("denied") };
          }
          dispatched = true;
          return activation.client.rpc(name, args);
        }
      });
      const outcome = await createService(repository)[operation](request);
      if (!isCurrent(activation)) {
        retire(activation);
        return fail(write && dispatched ? "indeterminate" : "retired");
      }
      if (write && dispatched && (outcome.code === "unavailable" || outcome.code === "malformed_response")) {
        return fail("indeterminate");
      }
      return outcome;
    } catch {
      if (!isCurrent(activation)) {
        retire(activation);
        return fail(write && dispatched ? "indeterminate" : "retired");
      }
      return fail(write && dispatched ? "indeterminate" : "unavailable");
    } finally {
      if (write && activation.reservation === reservation) activation.reservation = null;
    }
  }

  async function activate() {
    if (current) retire(current);
    const startingIdentity = identity();
    if (!startingIdentity || !supabaseClientService.isConfigured()) return fail("denied");
    const activation = { identity: startingIdentity, reservation: null };
    current = activation;
    activation.unsubscribeScope = workspaceService.onScopeInvalidated(() => retire(activation));

    try {
      activation.client = await supabaseClientService.getClient();
      if (!isCurrent(activation)) {
        retire(activation);
        return fail("retired");
      }
      const { data } = activation.client.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || event === "PASSWORD_RECOVERY" || !matchesSession(session, activation)) {
          retire(activation);
        }
      });
      activation.authSubscription = data.subscription;
      // An auth implementation can notify immediately while registering.
      if (current !== activation) activation.authSubscription.unsubscribe();
      const failure = await verifySession(activation);
      if (failure) return fail(failure);
      if (!isCurrent(activation)) {
        retire(activation);
        return fail("retired");
      }

      return { ok: true, data: Object.freeze({
        create: request => execute(activation, "create", request),
        list: request => execute(activation, "list", request),
        update: request => execute(activation, "update", request),
        delete: request => execute(activation, "delete", request),
        retire: () => retire(activation)
      }) };
    } catch {
      const active = isCurrent(activation);
      retire(activation);
      return fail(active ? "unavailable" : "retired");
    }
  }

  return Object.freeze({ activate });
})();
