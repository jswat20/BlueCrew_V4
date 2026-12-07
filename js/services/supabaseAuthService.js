const supabaseAuthService = (() => {
  let currentAccount = null;
  let authSubscription = null;
  let hydrationState = { status: "idle", message: "" };
  let recoveryState = false;
  let interactiveLoginInProgress = false;
  const PENDING_APPROVAL_MESSAGE = "Your account has been created and is awaiting administrator approval. You do not need to register again. You will receive an email when your account is approved.";

  function mutationResult(success, message, data = null) {
    return { success, message, data };
  }

  function mapProfile(profile, crewId = null) {
    return sharedDomainMappingService.mapProfile(profile, crewId);
  }

  async function loadAccountForUser(user) {
    if (!user?.id) return null;
    hydrationState = { status: "loading", message: "" };
    messagingService?.clear?.();
    let profile = await accountService.loadAuthenticatedProfile(user);
    const pendingRegistration = user.user_metadata?.slate_pending_registration;
    if (!profile && pendingRegistration) {
      const client = await supabaseClientService.getClient();
      const { error: provisionError } = await client.rpc("provision_public_pending_account", {
        p_first_name: pendingRegistration.firstName || "",
        p_last_name: pendingRegistration.lastName || "",
        p_phone: pendingRegistration.phone || "",
        p_birthdate: pendingRegistration.birthdate || null,
        p_requested_role: pendingRegistration.requestedRole || ""
      });
      if (provisionError) throw provisionError;
      await client.auth.updateUser({ data: { slate_pending_registration: null } });
      profile = await accountService.loadAuthenticatedProfile(user);
    }
    if (!profile) throw new Error("Account profile was not found.");
    if (profile.status !== "approved") {
      crewService?.clearAllSharedCrew?.();
      availabilityService?.clearAuthenticatedAvailability?.();
      notificationService?.clearAuthenticatedNotifications?.();
      messagingService?.clear?.();
      clearSchedulingState();
      hydrationState = { status: "ready", message: "" };
      return profile;
    }
    const { data: organization, error: organizationError } = await supabaseSharedRepository.getCurrentOrganization(profile.organizationId);
    if (organizationError) throw organizationError;
    levelTerminologyService.configure(organization?.settings || {});
    organizationContactService.configure(organization?.settings || {}, organization || {});
    if (typeof document !== "undefined") document.body.dataset.organizationName = organization?.name || "";
    const crewMember = profile.role === "league_viewer" ? null : await crewService.loadAuthenticatedCrewMember(profile.id);
    accountService.setAuthenticatedCrewId(crewMember?.id || null);
    if (profile.role === "umpire" && !crewMember) throw new Error("Approved umpire has no linked crew member.");
    if (crewMember) await availabilityService.loadAuthenticatedAvailability(crewMember.id);
    if (profile.role === "administrator") {
      await Promise.all([
        accountService.loadPendingAuthenticatedAccounts(),
        crewService.loadAdministrativeCrew()
      ]);
    }
    if (profile.role === "league_viewer") {
      const viewerCrew = await crewService.loadLeagueViewerCrew();
      if (!viewerCrew.success) throw new Error(viewerCrew.message);
    }
    await notificationService?.hydrateAuthenticatedNotifications?.();
    if (["administrator", "assigner"].includes(profile.role)) {
      try { await activityService?.hydrateAuthenticatedActivities?.(); }
      catch (_) { activityService?.clearAuthenticatedActivities?.(); }
    } else activityService?.clearAuthenticatedActivities?.();
    try {
      const preparedLocations = await locationService.prepareSharedLocations();
      const preparedSchedule = await gameService.prepareSharedGames(preparedLocations);
      locationService.publishSharedLocations(preparedLocations);
      crewService.publishReferencedCrewMembers(preparedSchedule.referencedCrew);
      gameService.publishSharedGames(preparedSchedule);
    } catch (error) {
      clearSchedulingState();
      const account = accountService.getAuthenticatedProfile();
      applyIdentity(account);
      const hydrationError = error instanceof Error
        ? error
        : new Error(error?.message || "Shared schedule data could not be loaded.");
      hydrationState = { status: "error", message: hydrationError.message, authenticated: true };
      hydrationError.isSchedulingHydrationError = true;
      hydrationError.account = account;
      throw hydrationError;
    }
    hydrationState = { status: "ready", message: "" };
    return accountService.getAuthenticatedProfile();
  }

  async function hydrateSessionUser(user) {
    if (workspaceInvitationService?.hasPending?.()) {
      clearSharedState();
      applyIdentity(null);
      hydrationState = { status: "workspace-invitation", message: "Review the workspace invitation.", authenticated: true };
      return { workspaceInvitation: true };
    }
    const workspace = await workspaceService.ensureActive();
    if (!workspace.success) throw new Error(workspace.message || "Workspace access could not be verified.");
    if (workspace.selectionRequired) {
      clearSharedState();
      applyIdentity(null);
      hydrationState = { status: "workspace-selection", message: workspace.message };
      return { workspaceSelection: true, workspaces: workspace.data.workspaces };
    }
    if (workspace.onboardingRequired) {
      clearSharedState();
      applyIdentity(null);
      hydrationState = { status: "workspace-onboarding", message: workspace.message, authenticated: true };
      return { workspaceOnboarding: true };
    }
    const account = await loadAccountForUser(user);
    platformProductContextService?.reconcile?.(workspaceService.snapshot().activeWorkspace);
    renderWorkspaceSwitcher?.();
    return account;
  }

  function clearSharedState() {
    levelTerminologyService?.clear?.();
    organizationContactService?.clear?.();
    accountService?.clearAuthenticatedProfile?.();
    crewService?.clearAllSharedCrew?.();
    availabilityService?.clearAuthenticatedAvailability?.();
    notificationService?.clearAuthenticatedNotifications?.();
    messagingService?.clear?.();
    activityService?.clearAuthenticatedActivities?.();
    workspaceInvitationService?.clearIssuedSecret?.();
    facilityService?.clear?.();
    workspaceSetupService?.clear?.();
    clearSchedulingState();
    if (typeof uiStateService !== "undefined") uiStateService.clearSelections?.();
  }

  function clearSchedulingState() {
    if (typeof closeTournamentManager === "function") closeTournamentManager();
    crewService?.clearReferencedCrewMembers?.();
    locationService?.clearSharedLocations?.();
    gameService?.clearSharedGames?.();
    leagueScheduleGeneratorService?.clear?.();
    tournamentManagementService?.clear?.();
  }

  async function refreshScheduling() {
    const { workspace, generation } = workspaceService.calendarScope();
    const account = currentAccount;
    const retired = () => mutationResult(false, "Workspace context changed.");
    if (!account?.authUserId || account.status !== "approved" ||
        workspace?.status !== "approved" || workspace.organizationId !== account.organizationId ||
        workspace.profileId !== account.id || workspace.role !== account.role) return retired();

    const isCurrent = () => {
      const { workspace: active, generation: current } = workspaceService.calendarScope();
      return current === generation && active?.membershipId === workspace.membershipId &&
        currentAccount?.authUserId === account.authUserId && currentAccount.id === account.id &&
        currentAccount.organizationId === account.organizationId &&
        currentAccount.role === account.role && currentAccount.status === "approved";
    };

    const verifyScope = async () => {
      if (!isCurrent()) return false;
      const client = await supabaseClientService.getClient();
      const { data, error } = await client.auth.getSession();
      return !error && data?.session?.user?.id === account.authUserId && isCurrent();
    };

    try {
      if (!await verifyScope()) return retired();
      const preparedLocations = await locationService.prepareSharedLocations();
      if (!await verifyScope()) return retired();
      const preparedSchedule = await gameService.prepareSharedGames(preparedLocations);
      if (!await verifyScope()) return retired();
      locationService.publishSharedLocations(preparedLocations);
      crewService.publishReferencedCrewMembers(preparedSchedule.referencedCrew);
      gameService.publishSharedGames(preparedSchedule);
      hydrationState = { status: "ready", message: "" };
      return mutationResult(true, "Schedule refreshed.");
    } catch (error) {
      if (!await verifyScope()) return retired();
      clearSchedulingState();
      hydrationState = { status: "error", message: error?.message || "Shared schedule data could not be loaded.", authenticated: true };
      return mutationResult(false, hydrationState.message);
    }
  }

  function applyIdentity(account) {
    currentAccount = account;
    if (account && typeof authService !== "undefined") {
      authService.useAuthenticatedAccount(account);
    } else if (typeof authService !== "undefined" && authService.clearAuthenticatedAccount) {
      authService.clearAuthenticatedAccount();
    }
    if (document?.body) {
      const supportedRoles = ["administrator", "assigner", "umpire", "league_viewer"];
      const role = supportedRoles.includes(account?.role) ? account.role : account ? "umpire" : "none";
      document.body.dataset.role = role;
      if (window.BlueCrew?.test) window.BlueCrew.test.currentRole = role;
    }
    renderWorkspaceSwitcher?.();
    return account;
  }

  async function activateMessaging(account) {
    if (["administrator", "umpire"].includes(account?.role)) {
      await messagingService?.hydrate?.();
      await messagingService?.subscribe?.();
    } else messagingService?.clear?.();
  }

  function refreshAuthenticatedAccount(account) {
    return applyIdentity(account);
  }

  function failHydration(error) {
    clearSharedState();
    applyIdentity(null);
    authenticatedIdentityService?.updateDocumentTitle?.(null);
    hydrationState = { status: "error", message: error?.message || "Shared account data could not be loaded." };
  }

  async function restoreSession() {
    const client = await supabaseClientService.getClient();
    const { data, error } = await client.auth.getSession();
    if (error) {
      if (typeof operationalMonitoringService !== "undefined") void operationalMonitoringService.captureFailure("auth", "auth.session_read", error, { workflow: "session_restoration" });
      return mutationResult(false, error.message);
    }
    if (!data.session?.user) {
      clearSharedState();
      hydrationState = { status: "idle", message: "" };
      applyIdentity(null);
      return mutationResult(true, "No active session.");
    }

    if (recoveryState || /(?:^|[&#?])type=recovery(?:&|$)/.test(window.location.hash + window.location.search)) {
      recoveryState = true;
      clearSharedState();
      applyIdentity(null);
      hydrationState = { status: "recovery", message: "" };
      return mutationResult(true, "Password recovery session ready.", { recovery: true });
    }

    try {
      const account = await hydrateSessionUser(data.session.user);
      if (account?.workspaceSelection) {
        return mutationResult(true, "Choose a workspace to continue.", account);
      }
      if (account?.workspaceOnboarding) {
        return mutationResult(true, "Create your first workspace to continue.", account);
      }
      if (account?.workspaceInvitation) {
        return mutationResult(true, "Review the workspace invitation.", account);
      }
      if (!account || account.status !== "approved") {
        applyIdentity(null);
        return mutationResult(false, account?.status === "pending" ? PENDING_APPROVAL_MESSAGE : "Account not found or unavailable.", account);
      }
      applyIdentity(account);
      await activateMessaging(account);
      return mutationResult(true, "Session restored.", account);
    } catch (error) {
      if (typeof operationalMonitoringService !== "undefined") void operationalMonitoringService.captureFailure("auth", "auth.session_restore", error, { workflow: "session_restoration" });
      if (error.isSchedulingHydrationError) {
        return mutationResult(false, error.message || "Could not load shared schedule data.", error.account);
      }
      failHydration(error);
      return mutationResult(false, error.message || "Could not restore the session.");
    }
  }

  async function login(email, password) {
    const client = await supabaseClientService.getClient();
    interactiveLoginInProgress = true;
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) {
        if (typeof operationalMonitoringService !== "undefined") void operationalMonitoringService.captureFailure("auth", "auth.login", error, { workflow: "interactive_login" });
        return mutationResult(false, error.message);
      }
      const account = await hydrateSessionUser(data.user);
      if (account?.workspaceSelection) {
        return mutationResult(true, "Choose a workspace to continue.", account);
      }
      if (account?.workspaceOnboarding) {
        return mutationResult(true, "Create your first workspace to continue.", account);
      }
      if (account?.workspaceInvitation) {
        return mutationResult(true, "Review the workspace invitation.", account);
      }
      if (!account || account.status !== "approved") {
        await client.auth.signOut();
        applyIdentity(null);
        return mutationResult(false, account?.status === "pending" ? PENDING_APPROVAL_MESSAGE : "Account not found or unavailable.");
      }
      applyIdentity(account);
      await activateMessaging(account);
      return mutationResult(true, "Login successful.", account);
    } catch (loadError) {
      if (typeof operationalMonitoringService !== "undefined") void operationalMonitoringService.captureFailure("auth", "auth.account_hydration", loadError, { workflow: "interactive_login" });
      if (loadError.isSchedulingHydrationError) {
        return mutationResult(false, loadError.message || "Could not load shared schedule data.", loadError.account);
      }
      await client.auth.signOut();
      failHydration(loadError);
      return mutationResult(false, loadError.message || "Could not load the account profile.");
    } finally {
      interactiveLoginInProgress = false;
    }
  }

  async function signUpAndProvision({ email, password, firstName, lastName, phone = "", birthdate = "", requestedRole = "" }) {
    const client = await supabaseClientService.getClient();
    const { data: existingSessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) return mutationResult(false, sessionError.message);

    if (existingSessionData.session?.user) {
      return completeVerifiedRegistration({ firstName, lastName, phone, birthdate, requestedRole });
    }

    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/`,
        data: {
          slate_pending_registration: { firstName, lastName, phone, birthdate, requestedRole }
        }
      }
    });
    if (error) return mutationResult(false, error.message);

    if (!data.session) {
      return mutationResult(
        true,
        "Check your email to verify your account, then return to the login page and sign in.",
        { verificationRequired: true }
      );
    }

    const { data: profile, error: provisionError } = await client.rpc(
      "provision_public_pending_account",
      {
        p_first_name: firstName,
        p_last_name: lastName,
        p_phone: phone,
        p_birthdate: birthdate || null,
        p_requested_role: requestedRole
      }
    );

    if (provisionError) return mutationResult(false, provisionError.message);
    await client.auth.signOut();
    applyIdentity(null);
    return mutationResult(true, PENDING_APPROVAL_MESSAGE, mapProfile(profile));
  }

  async function completeVerifiedRegistration({ firstName, lastName, phone = "", birthdate = "", requestedRole = "" }) {
    const client = await supabaseClientService.getClient();
    const { data: profile, error } = await client.rpc("provision_public_pending_account", {
      p_first_name: firstName,
      p_last_name: lastName,
      p_phone: phone,
      p_birthdate: birthdate || null,
      p_requested_role: requestedRole
    });
    if (error) return mutationResult(false, error.message);
    await client.auth.signOut();
    applyIdentity(null);
    return mutationResult(true, PENDING_APPROVAL_MESSAGE, mapProfile(profile));
  }

  async function logout() {
    const client = await supabaseClientService.getClient();
    let workspaceError = null;
    try {
      const workspaceResult = await workspaceService.clearServerSelection();
      workspaceError = workspaceResult.error || null;
    } catch (error) { workspaceError = error; }
    const { error } = await client.auth.signOut();
    clearSharedState();
    workspaceService.clear();
    applyIdentity(null);
    hydrationState = { status: "idle", message: "" };
    return error || workspaceError
      ? mutationResult(false, error?.message || workspaceError?.message || "Workspace selection could not be cleared.")
      : mutationResult(true, "Logged out.");
  }

  async function switchWorkspace(organizationId) {
    const client = await supabaseClientService.getClient();
    const { data, error } = await client.auth.getSession();
    if (error || !data.session?.user) return mutationResult(false, error?.message || "Authentication required.");
    const selection = await workspaceService.select(organizationId);
    if (!selection.success) return mutationResult(false, selection.message);
    clearSharedState();
    try {
      const account = await loadAccountForUser(data.session.user);
      if (!account || account.status !== "approved") throw new Error("Workspace profile is unavailable.");
      applyIdentity(account);
      platformProductContextService?.reconcile?.(workspaceService.snapshot().activeWorkspace);
      await activateMessaging(account);
      renderWorkspaceSwitcher?.();
      hydrationState = { status: "ready", message: "" };
      return mutationResult(true, "Workspace switched.", account);
    } catch (error) {
      if (typeof operationalMonitoringService !== "undefined") void operationalMonitoringService.captureFailure("auth", "auth.workspace_switch", error, { workflow: "workspace_switch" });
      failHydration(error);
      return mutationResult(false, error.message || "Workspace switch failed.");
    }
  }

  async function startSessionListener() {
    if (authSubscription) return;
    const client = await supabaseClientService.getClient();
    const { data } = client.auth.onAuthStateChange((event, session) => {
      // signInWithPassword emits SIGNED_IN before login() finishes its own
      // hydration. Running both paths concurrently can make one hydration
      // fail and the interactive path then signs out a valid session.
      if (event === "SIGNED_IN" && interactiveLoginInProgress) return;
      if (event === "PASSWORD_RECOVERY" && session?.user) {
        recoveryState = true;
        clearSharedState();
        applyIdentity(null);
        hydrationState = { status: "recovery", message: "" };
        setTimeout(() => renderPage?.("password-recovery"), 0);
        return;
      }
      setTimeout(async () => {
        if (event === "SIGNED_OUT" || !session?.user) {
          clearSharedState();
          workspaceService.clear();
          applyIdentity(null);
          hydrationState = { status: "idle", message: "" };
          return;
        }
        if (!recoveryState && (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "USER_UPDATED")) {
          try {
            const account = await hydrateSessionUser(session.user);
            if (account?.workspaceSelection) {
              renderPage?.("workspace-selection");
              return;
            }
            if (account?.workspaceOnboarding) {
              renderPage?.("workspace-onboarding");
              return;
            }
            if (account?.workspaceInvitation) {
              renderPage?.("workspace-invitation");
              return;
            }
            if (account?.status === "approved") {
              applyIdentity(account);
              await activateMessaging(account);
            }
          } catch (error) {
            if (typeof operationalMonitoringService !== "undefined") void operationalMonitoringService.captureFailure("auth", "auth.listener_hydration", error, { workflow: "session_restoration" });
            if (!error.isSchedulingHydrationError) failHydration(error);
          }
        }
      }, 0);
    });
    authSubscription = data.subscription;
  }

  function getCurrentAccount() {
    return currentAccount;
  }

  function getCurrentSession() {
    if (!currentAccount) return null;
    return {
      accountId: currentAccount.id,
      authUserId: currentAccount.authUserId,
      role: currentAccount.role,
      organizationId: currentAccount.organizationId,
      crewId: currentAccount.crewId || null
    };
  }

  function clearForTests() {
    authSubscription?.unsubscribe?.();
    authSubscription = null;
    currentAccount = null;
    clearSharedState();
    hydrationState = { status: "idle", message: "" };
    recoveryState = false;
    interactiveLoginInProgress = false;
  }

  function clearRecoveryState() { recoveryState = false; hydrationState = { status: "idle", message: "" }; }

  return {
    login,
    logout,
    restoreSession,
    startSessionListener,
    signUpAndProvision,
    refreshScheduling,
    completeVerifiedRegistration,
    loadAccountForUser,
    getCurrentAccount,
    getCurrentSession,
    getHydrationState: () => ({ ...hydrationState }),
    isRecoveringPassword: () => recoveryState,
    clearRecoveryState,
    refreshAuthenticatedAccount,
    switchWorkspace,
    clearForTests
  };
})();
