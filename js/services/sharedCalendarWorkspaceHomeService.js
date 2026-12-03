// The only browser consumer of the calendar adapter binds the app's own RPC and scope.
const sharedCalendarWorkspaceHomeService = (() => {
  let currentMount = null;

  function retire() {
    if (!currentMount) return;
    currentMount.unsubscribe();
    currentMount.node?.replaceChildren();
    if (currentMount.node) currentMount.node.hidden = true;
    currentMount = null;
  }

  function eligibleScope() {
    const { workspace, generation } = workspaceService.calendarScope();
    const account = loginService.getCurrentAccount();
    if (!loginService.isLoggedIn() || !authService.isAdmin() || workspace?.role !== "administrator" ||
        workspace.status !== "approved" || account?.status !== "approved" || account.role !== "administrator" ||
        account.id !== workspace.profileId || account.organizationId !== workspace.organizationId ||
        platformProductContextService.landingIntent().kind !== "workspace-home") return null;
    return { workspaceId: workspace.organizationId, generation };
  }

  function stillCurrent(mount) {
    if (currentMount !== mount || !mount.node.isConnected) return false;
    const scope = eligibleScope();
    return scope?.generation === mount.generation && scope.workspaceId === mount.workspaceId;
  }

  async function load(mount) {
    try {
      mount.result = await sharedCalendarAdapterForHome(mount.workspaceId);
    } catch {
      mount.result = { ok: false };
    }

    if (!stillCurrent(mount)) return;
    renderWorkspaceHomeCalendarPreview(mount.node, mount.result);
  }

  function mount(entry, node) {
    const scope = node && eligibleScope();
    if (!scope) {
      retire();
      return;
    }

    if (currentMount?.entry === entry && currentMount.generation === scope.generation) {
      currentMount.node = node;
      renderWorkspaceHomeCalendarPreview(node, currentMount.result);
      return;
    }

    retire();
    const next = {
      ...scope,
      entry,
      node,
      result: null,
      unsubscribe: workspaceService.onScopeInvalidated(retire)
    };
    currentMount = next;
    renderWorkspaceHomeCalendarPreview(node, null);
    void load(next);
  }

  return Object.freeze({ mount, retire });
})();
