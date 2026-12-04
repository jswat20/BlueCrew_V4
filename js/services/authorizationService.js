// js/services/authorizationService.js

const authorizationService = (() => {
  const ROLES = Object.freeze({
    ADMINISTRATOR: "administrator",
    ASSIGNER: "assigner",
    UMPIRE: "umpire",
    LEAGUE_VIEWER: "league_viewer"
  });

  const VALID_ROLES = Object.freeze(Object.values(ROLES));

  // Disabled destinations stay fail-closed even if a future role mapping is
  // added or retained in PAGE_ACCESS. Re-enabling one requires an explicit
  // product decision here as well as navigation and authorization changes.
  const DISABLED_PAGES = Object.freeze([
    "availability"
  ]);

  const PERMISSIONS = Object.freeze({
    [ROLES.ADMINISTRATOR]: Object.freeze({
      editSchedule: true,
      approveClaims: true,
      manageAccounts: true,
      assignGames: true,
      manageCrew: true,
      manageAvailability: true,
      claimGames: false
    }),

    [ROLES.ASSIGNER]: Object.freeze({
      editSchedule: true,
      approveClaims: true,
      manageAccounts: false,
      assignGames: true,
      manageCrew: false,
      manageAvailability: true,
      claimGames: false
    }),

    [ROLES.UMPIRE]: Object.freeze({
      editSchedule: false,
      approveClaims: false,
      manageAccounts: false,
      assignGames: false,
      manageCrew: false,
      manageAvailability: false,
      claimGames: true
    }),

    [ROLES.LEAGUE_VIEWER]: Object.freeze({
      editSchedule: false,
      approveClaims: false,
      manageAccounts: false,
      assignGames: false,
      manageCrew: false,
      manageAvailability: false,
      claimGames: false
    })
  });

  const PAGE_ACCESS = Object.freeze({
    dashboard: Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER,
      ROLES.UMPIRE
    ]),

    schedule: Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER,
      ROLES.LEAGUE_VIEWER
    ]),

    crew: Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.LEAGUE_VIEWER
    ]),

    reports: Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER
    ]),

    "season-dashboard": Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER
    ]),

    "assigner-workbench": Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER
    ]),

  "operations-center": Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER
    ]),

    settings: Object.freeze([
      ROLES.ADMINISTRATOR
    ]),

    admin: Object.freeze([
      ROLES.ADMINISTRATOR
    ]),

    "operational-monitoring": Object.freeze([
      ROLES.ADMINISTRATOR
    ]),

    login: Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER,
      ROLES.UMPIRE
    ]),

    accounts: Object.freeze([
      ROLES.ADMINISTRATOR
    ]),

    "claim-games": Object.freeze([
      ROLES.UMPIRE
    ]),

    "my-claims": Object.freeze([
      ROLES.UMPIRE
    ]),
"my-schedule": Object.freeze([
  ROLES.UMPIRE
]),
    "rules-and-regulations": Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER,
      ROLES.UMPIRE
    ]),
    "profile": Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER,
      ROLES.UMPIRE
    ]),
"game-hub": Object.freeze([
  ROLES.ADMINISTRATOR,
  ROLES.ASSIGNER,
  ROLES.UMPIRE
]),
"review-queue": Object.freeze([
  "administrator",
  "assigner"
]),

    "claims-queue": Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER
    ]),

    "claim-history": Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER
    ]),

    availability: Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER,
      ROLES.UMPIRE
    ]),

    notifications: Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.ASSIGNER,
      ROLES.UMPIRE
    ]),

    messages: Object.freeze([
      ROLES.ADMINISTRATOR,
      ROLES.UMPIRE
    ])
  });

  function normalizeRole(role) {
    if (role === "admin") {
      return ROLES.ADMINISTRATOR;
    }

    return VALID_ROLES.includes(role) ? role : null;
  }

  function getRoleFromLoginService() {
    if (typeof loginService === "undefined") {
      return null;
    }

    if (typeof loginService.getCurrentAccount === "function") {
      const account = loginService.getCurrentAccount();

      if (account?.role) {
        return account.role;
      }
    }

    if (typeof loginService.getCurrentSession === "function") {
      const session = loginService.getCurrentSession();

      if (session?.role) {
        return session.role;
      }
    }

    return null;
  }

  function getRoleFromLegacyAuthService() {
    if (
      typeof authService === "undefined" ||
      typeof authService.getCurrentUser !== "function"
    ) {
      return null;
    }

    return authService.getCurrentUser()?.role || null;
  }

 function currentRole() {
  const legacyRole = getRoleFromLegacyAuthService();

  if (legacyRole) {
    return normalizeRole(legacyRole);
  }

  return normalizeRole(getRoleFromLoginService());
}

  function can(permission, role = currentRole()) {
    if (
      typeof supabaseClientService !== "undefined" &&
      supabaseClientService.isConfigured() &&
      !loginService.getCurrentAccount()
    ) {
      return false;
    }

    const normalizedRole = normalizeRole(role);
    const rolePermissions = PERMISSIONS[normalizedRole];

    return rolePermissions?.[permission] === true;
  }

  function canView(page, role = currentRole()) {
    const normalizedPage = String(page || "").trim().toLowerCase();

    if (normalizedPage === "workspace-selection") {
      return typeof workspaceService !== "undefined" && workspaceService.snapshot().workspaces.length > 0;
    }

    if (normalizedPage === "calendar") {
      if (typeof supabaseClientService === "undefined" || !supabaseClientService.isConfigured() ||
          !loginService.isLoggedIn() || typeof workspaceService === "undefined") return false;
      const account = loginService.getCurrentAccount();
      const { workspace } = workspaceService.calendarScope();
      const accountRole = account?.role?.trim()?.toLowerCase();
      return Boolean(workspace?.organizationId && workspace.status === "approved" &&
        account?.status === "approved" && account.authUserId && workspace.profileId &&
        account.id === workspace.profileId && account.organizationId === workspace.organizationId &&
        accountRole && accountRole === workspace.role?.trim()?.toLowerCase());
    }

    if (DISABLED_PAGES.includes(normalizedPage)) {
      return false;
    }

    if (
      typeof supabaseClientService !== "undefined" &&
      supabaseClientService.isConfigured() &&
      !loginService.getCurrentAccount()
    ) {
      return normalizedPage === "login";
    }

    const normalizedRole = normalizeRole(role);
    const allowedRoles = PAGE_ACCESS[normalizedPage];

    return Array.isArray(allowedRoles) &&
      allowedRoles.includes(normalizedRole) &&
      moduleAllowsPage(normalizedPage);
  }

  function moduleAllowsPage(page) {
    if (typeof supabaseClientService === "undefined" || !supabaseClientService.isConfigured() || typeof workspaceService === "undefined") return true;
    const active = workspaceService.snapshot().activeWorkspace;
    if (!active) return false;
    const umpirePages = new Set([
      "operations-center", "assigner-workbench", "season-dashboard", "crew", "accounts", "reports",
      "availability", "claim-games", "my-claims", "my-schedule", "claims-queue", "claim-history", "review-queue"
    ]);
    if (umpirePages.has(page)) return workspaceService.hasModule("umpire");
    if (page === "settings") return ["league", "umpire", "tournament", "facility"].some(code => workspaceService.hasModule(code));
    if (page === "operational-monitoring") return true;
    if (["schedule", "game-hub"].includes(page)) return ["league", "umpire", "tournament"].some(code => workspaceService.hasModule(code));
    return true;
  }

  function isPageDisabled(page) {
    return DISABLED_PAGES.includes(
      String(page || "").trim().toLowerCase()
    );
  }

  function resolveNotificationDestination(notification = {}, role = currentRole()) {
    const normalizedRole = normalizeRole(role);
    const destination = notification.destination || {};
    const requestedPage = String(destination.page || "").trim().toLowerCase();
    const context = destination.context && typeof destination.context === "object"
      ? { ...destination.context }
      : {};
    const authenticatedAccount = typeof loginService !== "undefined" && typeof loginService.getCurrentAccount === "function"
      ? loginService.getCurrentAccount()
      : null;
    const account = authenticatedAccount || (
      typeof authService !== "undefined" && typeof authService.getCurrentUser === "function"
        ? authService.getCurrentUser()
        : null
    );
    const notificationOrganizationId = notification.organizationId || notification.organization_id || context.organizationId || "";
    const accountOrganizationId = account?.organizationId || account?.organization_id || "";

    if (!requestedPage) return null;
    if (notificationOrganizationId && accountOrganizationId && String(notificationOrganizationId) !== String(accountOrganizationId)) {
      return null;
    }
    if (canView(requestedPage, normalizedRole)) return { page: requestedPage, context };

    const relatedId = notification.relatedId || context.gameId || context.highlightId || "";
    const isAdministrativeRole = [ROLES.ADMINISTRATOR, ROLES.ASSIGNER].includes(normalizedRole);

    if (isAdministrativeRole && requestedPage === "claim-games" && relatedId && canView("game-hub", normalizedRole)) {
      return {
        page: "game-hub",
        context: { gameId: relatedId, origin: "notifications", returnPage: "notifications" }
      };
    }

    return null;
  }

  function canEditSchedule(role) {
    return can("editSchedule", role);
  }

  function canApproveClaims(role) {
    return can("approveClaims", role);
  }

  function canManageAccounts(role) {
    return can("manageAccounts", role);
  }

  function canAssignGames(role) {
    return can("assignGames", role);
  }

  function canManageCrew(role) {
    return can("manageCrew", role);
  }

  function canManageAvailability(role) {
    return can("manageAvailability", role);
  }

  function canClaimGames(role) {
    return can("claimGames", role);
  }

  return {
    currentRole,
    can,
    canView,
    resolveNotificationDestination,
    canEditSchedule,
    canApproveClaims,
    canManageAccounts,
    canAssignGames,
      canManageCrew,
      canManageAvailability,
      canClaimGames,
      isPageDisabled
    };
})();
