const privatePersonalCalendarEditor = (() => {
  "use strict";

  const earliest = "1900-01-01";
  const latest = "2199-12-31";
  const day = 86400000;
  const messages = Object.freeze({
    denied: "You do not have access to private events in this workspace.",
    unavailable: "Private events are unavailable. Try loading the list again.",
    malformed_response: "The private events response could not be read. Try loading the list again.",
    window_too_dense: "Too many events match. Choose a shorter date window.",
    invalid_input: "Check the event fields, dates, timezone and offsets.",
    not_found: "This event is no longer available. Load the list again.",
    revision_conflict: "This event changed. Load the list again before making another change.",
    indeterminate: "The result of your change is unknown. Load the list to check before trying again.",
    pending: "A change is still pending."
  });
  let active = null;

  function render() {
    return `
      <section class="page-section" data-private-calendar aria-labelledby="private-calendar-heading">
        <h2 id="private-calendar-heading">Private personal events</h2>
        <form class="form-actions" data-calendar-window novalidate>
          <label>From <input name="from" type="date" required min="${earliest}" max="${latest}"></label>
          <label>Until (exclusive) <input name="until" type="date" required min="${earliest}" max="${latest}"></label>
          <button type="submit" class="button button-secondary">Load events</button>
          <button type="button" class="button button-primary" data-calendar-new disabled>New personal event</button>
        </form>
        <p data-calendar-status role="status" aria-live="polite"></p>
        <section data-combined-calendar aria-labelledby="combined-calendar-heading" hidden>
          <h3 id="combined-calendar-heading">Combined Calendar</h3>
          <p data-combined-status role="status" aria-live="polite"></p>
          <ul data-combined-items></ul>
        </section>
        <div data-calendar-list aria-label="Private event list"></div>
        <dialog class="game-hub-completion-dialog" data-calendar-editor aria-labelledby="private-event-editor-title">
          <h3 id="private-event-editor-title"></h3>
          <form data-calendar-event novalidate>
            <fieldset data-calendar-event-fields>
              <label>Title <input name="title" required></label>
              <label>Location (optional) <input name="location"></label>
              <label>Notes (optional) <textarea name="notes"></textarea></label>
              <label>Timing <select name="kind"><option value="all_day">All-day</option><option value="timed">Timed</option></select></label>
              <label>Start date <input name="startDate" type="date" required min="${earliest}" max="${latest}"></label>
              <label><span data-calendar-end-label>End date (exclusive)</span>
                <input name="endDate" type="date" required min="${earliest}" max="${latest}"></label>
              <div data-calendar-timed hidden>
                <label>Start time <input name="startTime" type="time" step="1"></label>
                <label>End time <input name="endTime" type="time" step="1"></label>
                <label>Timezone <input name="timeZone" list="private-calendar-zones" autocomplete="off" spellcheck="false"></label>
                <datalist id="private-calendar-zones"></datalist>
                <p id="private-calendar-offset-help">Choose an offset for each time. Suggestions are advisory. You can enter an offset as +HH:MM or −HH:MM, with optional seconds.</p>
                <label>Start offset <input name="startOffset" list="private-calendar-start-offsets" aria-describedby="private-calendar-offset-help" autocomplete="off"></label>
                <datalist id="private-calendar-start-offsets"></datalist>
                <label>End offset <input name="endOffset" list="private-calendar-end-offsets" aria-describedby="private-calendar-offset-help" autocomplete="off"></label>
                <datalist id="private-calendar-end-offsets"></datalist>
              </div>
            </fieldset>
            <p id="private-calendar-form-status" data-calendar-form-status role="status" aria-live="polite"></p>
            <div class="game-hub-dialog-actions">
              <button type="button" class="button button-secondary" data-calendar-cancel>Cancel</button>
              <button type="submit" class="button button-primary">Save event</button>
            </div>
          </form>
        </dialog>
        <dialog class="game-hub-completion-dialog" data-calendar-delete aria-labelledby="private-event-delete-title">
          <h3 id="private-event-delete-title">Delete private event?</h3>
          <p data-calendar-delete-name></p>
          <p>This action permanently removes this event.</p>
          <p data-calendar-delete-status role="status" aria-live="polite"></p>
          <div class="game-hub-dialog-actions">
            <button type="button" class="button button-secondary" data-calendar-keep>Keep event</button>
            <button type="button" class="button button-primary" data-calendar-confirm>Delete event</button>
          </div>
        </dialog>
      </section>`;
  }

  function dateNumber(value) {
    if (value.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < earliest || value > latest) return NaN;
    const [y, m, d] = value.split("-").map(Number);
    const result = Date.UTC(y, m - 1, d);
    return new Date(result).toISOString().slice(0, 10) === value ? result : NaN;
  }

  function initialWindow() {
    const now = new Date();
    const localDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const end = Math.min(dateNumber(latest), Math.max(dateNumber(earliest) + 7 * day, localDay + 7 * day));
    return { startDate: new Date(end - 7 * day).toISOString().slice(0, 10), endDateExclusive: new Date(end).toISOString().slice(0, 10) };
  }

  function clock(value) {
    // Native time controls serialize zero seconds as HH:mm even with step=1.
    const exact = value.length === 5 ? value + ":00" : value;
    return /^(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/.test(exact) ? exact : "";
  }

  function offset(value) {
    const match = /^([+\-−])([01][0-9]|2[0-3]):([0-5][0-9])(?::([0-5][0-9]))?$/.exec(value.trim());
    if (!match) return null;
    const [, sign, hours, minutes, seconds = "0"] = match;
    const total = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
    return sign === "+" ? total : -total;
  }

  function offsetText(seconds) {
    const pad = number => String(number).padStart(2, "0");
    const magnitude = Math.abs(seconds);
    const remainder = magnitude % 60;
    return (seconds < 0 ? "-" : "+") + pad(Math.floor(magnitude / 3600)) + ":" +
      pad(Math.floor(magnitude / 60) % 60) + (remainder ? ":" + pad(remainder) : "");
  }

  function zoneShape(value) {
    return value === "UTC" || (/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+$/.test(value) &&
      !/^(posix|right)\//.test(value));
  }

  function field(mount, name) {
    return mount.form.elements.namedItem(name);
  }

  function suggest(mount, endpoint) {
    const output = mount.root.querySelector(`#private-calendar-${endpoint}-offsets`);
    output.replaceChildren();
    const date = field(mount, endpoint + "Date").value;
    const time = clock(field(mount, endpoint + "Time").value);
    const zone = field(mount, "timeZone").value.trim();
    const epoch = dateNumber(date);
    if (!time || !Number.isFinite(epoch) || !zoneShape(zone)) return;

    try {
      const formatter = new Intl.DateTimeFormat("en-GB", {
        timeZone: zone, calendar: "iso8601", numberingSystem: "latn", hourCycle: "h23",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "longOffset"
      });
      const [hours, minutes, seconds] = time.split(":").map(Number);
      const local = epoch + (hours * 3600 + minutes * 60 + seconds) * 1000;
      const parts = instant => Object.fromEntries(formatter.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
      const candidates = new Set();
      // Sampling is advisory. An explicitly entered valid offset is always possible.
      for (const delta of [-36, -24, -12, 0, 12, 24, 36]) {
        const name = parts(local + delta * 3600000).timeZoneName;
        const number = name === "GMT" ? 0 : offset(name?.slice(3) || "");
        if (number === null) continue;
        const result = parts(local - number * 1000);
        if (`${result.year}-${result.month}-${result.day}` === date &&
            `${result.hour}:${result.minute}:${result.second}` === time) candidates.add(number);
      }
      for (const number of candidates) {
        const option = document.createElement("option");
        option.value = offsetText(number);
        output.append(option);
      }
    } catch {
      // The server accepts its installed tzdb. No browser fallback zone is chosen.
    }
  }


  function ready(mount) {
    const scope = workspaceService.calendarScope();
    const account = loginService.getCurrentAccount();
    return active === mount && mount.root.isConnected && scope.generation === mount.generation &&
      scope.workspace?.organizationId === mount.workspaceId && account?.authUserId === mount.user &&
      account?.id === mount.profileId && authorizationService.canView("calendar");
  }

  function retire() {
    const mount = active;
    if (!mount) return;
    active = null;
    mount.unsubscribeScope();
    mount.authSubscription?.unsubscribe();
    mount.provider?.retire();
    mount.editor.close();
    mount.confirmation.close();
    mount.root.replaceChildren();
  }

  function visible(mount) {
    if (ready(mount)) return true;
    if (active === mount) retire();
    return false;
  }

  function status(mount, message) {
    mount.status.textContent = message;
  }

  function button(text, action, disabled = false) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "button button-secondary";
    element.textContent = text;
    element.disabled = disabled;
    element.addEventListener("click", action);
    return element;
  }

  function timingText(timing) {
    if (timing.kind === "all_day") return `All day · ${timing.startDate} to ${timing.endDateExclusive} (end exclusive)`;
    return `${timing.startDate} ${timing.startTime} ${offsetText(timing.startOffsetSeconds)} to ` +
      `${timing.endDate} ${timing.endTime} ${offsetText(timing.endOffsetSeconds)} · ${timing.timeZone} · ` +
      `${timing.startInstant} to ${timing.endInstant}`;
  }

  function draw(mount) {
    drawCombined(mount);
    mount.list.replaceChildren();
    const disabled = !mount.provider || mount.pending || mount.needsRead || mount.loading;
    mount.create.disabled = disabled;
    if (mount.operations || !mount.records.length) return;

    const list = document.createElement("ul");
    list.style.cssText = "list-style:none;padding-inline-start:0;display:grid;gap:0.75rem";
    for (const event of mount.records) {
      const item = document.createElement("li");
      item.className = "panel";
      item.style.overflowWrap = "anywhere";
      const title = document.createElement("h3");
      title.textContent = event.title;
      const timing = document.createElement("p");
      timing.textContent = timingText(event.timing);
      item.append(title, timing);
      for (const detail of [event.location, event.notes]) {
        if (!detail) continue;
        const text = document.createElement("p");
        text.textContent = detail;
        text.style.whiteSpace = "pre-wrap";
        item.append(text);
      }
      const actions = document.createElement("div");
      actions.className = "form-actions";
      actions.append(button("Edit", () => openEditor(mount, event), disabled),
        button("Delete", () => openDelete(mount, event), disabled));
      item.append(actions);
      list.append(item);
    }
    mount.list.append(list);
  }

  function drawCombined(mount) {
    if (!mount.operations) return;
    const key = id => JSON.stringify([mount.workspaceId, "personal", "event", id]);
    const records = new Map(mount.records.map(record => [key(record.id), record]));
    const personal = Array.from(records, ([eventId, { title, timing }]) => ({
      eventId,
      sourceDomain: "personal", title, timing
    }));
    const { events = [], sources = [], message } = mount.operations;
    const domains = ["personal", "league", "tournament"];
    const rows = [...personal, ...events].sort((left, right) => {
      const a = left.timing;
      const b = right.timing;
      return a.startDate.localeCompare(b.startDate) ||
        Number(b.kind === "all_day") - Number(a.kind === "all_day") ||
        (a.startTime || "").localeCompare(b.startTime || "") ||
        domains.indexOf(left.sourceDomain) - domains.indexOf(right.sourceDomain) ||
        (a.startInstant || "").localeCompare(b.startInstant || "") ||
        left.eventId.localeCompare(right.eventId);
    });
    const statuses = sources.map(({ domain, state }) => {
      const label = domain === "league" ? "League" : "Tournament";
      if (state === "unavailable") return `${label} events are unavailable.`;
      if (state === "empty" || !events.some(event => event.sourceDomain === domain)) {
        return `No ${label} events in this date window.`;
      }
      return `${label} events loaded.`;
    });
    const text = message || statuses.join(" ");
    if (mount.combinedStatus.textContent !== text) mount.combinedStatus.textContent = text;
    const previousFocus = mount.combinedActions.get(document.activeElement);
    let nextFocus;
    mount.combinedActions.clear();
    mount.combinedItems.replaceChildren(...rows.map(({ title, timing, sourceDomain, eventId }) => {
      const row = document.createElement("li");
      row.style.overflowWrap = "anywhere";
      const heading = document.createElement("strong");
      heading.textContent = title;
      const details = document.createElement("p");
      details.textContent = timing.kind === "local"
        ? `${timing.startDate} ${timing.startTime} · ${timing.venueTimeZone}` : timingText(timing);
      row.append(heading, details);
      if (sourceDomain === "personal") {
        const record = records.get(eventId);
        const disabled = !mount.provider || mount.pending || mount.needsRead || mount.loading;
        const actions = document.createElement("div");
        actions.className = "form-actions";
        for (const [label, action] of [["Edit", openEditor], ["Delete", openDelete]]) {
          const control = button(label, () => action(mount, record), disabled);
          const focusKey = JSON.stringify([eventId, label]);
          mount.combinedActions.set(control, focusKey);
          if (focusKey === previousFocus && !disabled) nextFocus = control;
          actions.append(control);
        }
        row.append(actions);
      }
      return row;
    }));
    mount.combined.hidden = false;
    nextFocus?.focus({ preventScroll: true });
  }

  function adminScope(mount) {
    const { workspace } = workspaceService.calendarScope();
    const account = loginService.getCurrentAccount();
    return ready(mount) && supabaseClientService.isConfigured() && loginService.isLoggedIn() &&
      authService.isAdmin() && workspace.role === "administrator" && workspace.status === "approved" &&
      account?.role === "administrator" && account.status === "approved" && Boolean(mount.user) &&
      Boolean(mount.profileId) && workspace.profileId === mount.profileId &&
      account.organizationId === mount.workspaceId;
  }

  function matchesSession(mount, session) {
    return Boolean(session?.access_token) && session.user?.id === mount.user;
  }

  async function verifySession(mount) {
    try {
      const { data, error } = await mount.client.auth.getSession();
      if (error) return false;
      if (matchesSession(mount, data?.session)) return true;
      if (active === mount) retire();
    } catch {
      return false;
    }
    return false;
  }

  async function loadOperations(mount, window, request) {
    const isCurrent = () => adminScope(mount) && mount.read === request;
    let result;
    try {
      result = await sharedCalendarAdapterForHome.forCalendar({
        workspaceId: mount.workspaceId, isCurrent, verifySession: () => verifySession(mount)
      });
    } catch {
      result = null;
    }
    if (!isCurrent()) return;
    mount.operations = result?.ok ? {
      sources: result.sources,
      events: result.events.filter(({ timing }) =>
        timing.startDate >= window.startDate && timing.startDate < window.endDateExclusive)
    } : { message: "Operational events are unavailable." };
    drawCombined(mount);
  }

  async function load(mount) {
    if (!visible(mount) || mount.pending) return;
    const window = { startDate: mount.from.value, endDateExclusive: mount.to.value };
    const duration = (dateNumber(window.endDateExclusive) - dateNumber(window.startDate)) / day;
    if (!(duration >= 1 && duration <= 93)) {
      status(mount, "Choose a date window of 1 to 93 days, with the end date after the start date.");
      mount.to.focus();
      return;
    }
    const request = ++mount.read;
    mount.loading = true;
    mount.records = [];
    mount.operations = null;
    mount.combined.hidden = true;
    if (adminScope(mount)) {
      mount.operations = { message: "Loading operational events…" };
      void loadOperations(mount, window, request);
    }
    status(mount, "Loading private events…");
    draw(mount);
    const result = mount.provider
      ? await mount.provider.list({ expectedWorkspaceId: mount.workspaceId, ...window })
      : { ok: false, code: mount.providerError };
    if (!visible(mount) || request !== mount.read) return;
    const checked = result.ok && mount.client ? await verifySession(mount) : true;
    if (!visible(mount) || request !== mount.read) return;
    mount.loading = false;

    if (result.ok && checked) {
      mount.window = window;
      mount.records = result.data;
      mount.needsRead = false;
      status(mount, result.data.length ? "" : "No private events in this date window.");
    } else {
      mount.needsRead = true;
      status(mount, messages[result.code] || messages.unavailable);
    }
    draw(mount);
  }

  function showTiming(mount) {
    const timed = field(mount, "kind").value === "timed";
    mount.root.querySelector("[data-calendar-timed]").hidden = !timed;
    mount.root.querySelector("[data-calendar-end-label]").textContent = timed ? "End date" : "End date (exclusive)";
    if (timed) {
      suggest(mount, "start");
      suggest(mount, "end");
    }
  }

  function openEditor(mount, record = null) {
    if (!visible(mount) || mount.needsRead || mount.pending) return;
    mount.record = record;
    mount.invoker = document.activeElement;
    mount.form.reset();
    clearFieldError(mount.form);
    mount.formStatus.textContent = "";
    const timing = record?.timing;
    mount.root.querySelector("#private-event-editor-title").textContent = record ? "Edit private event" : "New private event";
    field(mount, "title").value = record?.title || "";
    field(mount, "location").value = record?.location || "";
    field(mount, "notes").value = record?.notes || "";
    field(mount, "kind").value = timing?.kind || "all_day";
    field(mount, "startDate").value = timing?.startDate || mount.window.startDate;
    field(mount, "endDate").value = timing?.endDateExclusive || timing?.endDate || "";
    if (timing?.kind === "timed") {
      field(mount, "startTime").value = timing.startTime;
      field(mount, "endTime").value = timing.endTime;
      field(mount, "timeZone").value = timing.timeZone;
      field(mount, "startOffset").value = offsetText(timing.startOffsetSeconds);
      field(mount, "endOffset").value = offsetText(timing.endOffsetSeconds);
    }
    showTiming(mount);
    mount.editor.showModal();
    field(mount, "title").focus();
  }

  function openDelete(mount, record) {
    if (!visible(mount) || mount.needsRead || mount.pending) return;
    mount.record = record;
    mount.invoker = document.activeElement;
    mount.deleteStatus.textContent = "";
    mount.root.querySelector("[data-calendar-delete-name]").textContent = record.title;
    mount.confirmation.showModal();
    mount.keep.focus();
  }

  function eventInput(mount) {
    const value = name => field(mount, name).value;
    const title = value("title");
    const location = value("location");
    const notes = value("notes");
    if (!title.trim() || [...title].length > 160 || [...location].length > 240 || [...notes].length > 4000) {
      return { error: "Enter a title of 1–160 characters, a location of up to 240 and notes of up to 4,000.", field: "title" };
    }
    const kind = value("kind");
    const startDate = value("startDate");
    const endDate = value("endDate");
    const days = (dateNumber(endDate) - dateNumber(startDate)) / day;
    if (!(days >= (kind === "all_day" ? 1 : 0) && days <= 366)) {
      return { error: "Enter valid dates in order for an event of up to 366 days. All-day end dates are exclusive.", field: "endDate" };
    }
    const fields = { title, location: location || null, notes: notes || null };
    if (kind === "all_day") return { ...fields, timing: { kind, startDate, endDateExclusive: endDate } };

    const startTime = clock(value("startTime"));
    const endTime = clock(value("endTime"));
    const timeZone = value("timeZone").trim();
    const startOffsetSeconds = offset(value("startOffset"));
    const endOffsetSeconds = offset(value("endOffset"));
    if (!startTime) return { error: "Enter a valid start time.", field: "startTime" };
    if (!endTime) return { error: "Enter a valid end time.", field: "endTime" };
    if (!zoneShape(timeZone)) return { error: "Enter a named IANA timezone, such as America/New_York, or UTC.", field: "timeZone" };
    if (startOffsetSeconds === null) return { error: "Select or enter an explicit start offset.", field: "startOffset" };
    if (endOffsetSeconds === null) return { error: "Select or enter an explicit end offset.", field: "endOffset" };
    return { ...fields, timing: { kind, startDate, endDate, startTime, endTime, timeZone, startOffsetSeconds, endOffsetSeconds } };
  }

  function compareEvents(left, right) {
    return left.timing.startDate.localeCompare(right.timing.startDate) ||
      Number(right.timing.kind === "all_day") - Number(left.timing.kind === "all_day") ||
      (left.timing.startInstant || "").localeCompare(right.timing.startInstant || "") ||
      left.id.localeCompare(right.id);
  }

  function belongs(event, window) {
    const timing = event.timing;
    const start = dateNumber(timing.startDate);
    const end = timing.kind === "all_day"
      ? dateNumber(timing.endDateExclusive)
      : Math.max(start + day, dateNumber(timing.endDate) + (timing.endTime === "00:00:00" ? 0 : day));
    return start < dateNumber(window.endDateExclusive) && end > dateNumber(window.startDate);
  }


  function setPending(mount, pending) {
    mount.pending = pending;
    mount.editor.querySelector("fieldset").disabled = pending;
    mount.editor.querySelector("[type=submit]").disabled = pending;
    mount.editor.querySelector("[data-calendar-cancel]").disabled = pending;
    mount.confirm.disabled = pending;
    mount.keep.disabled = pending;
    mount.windowForm.querySelector("[type=submit]").disabled = pending;
  }

  async function mutate(mount, operation, event = null) {
    if (!visible(mount) || mount.pending || mount.needsRead || !mount.provider) return;
    const request = { expectedWorkspaceId: mount.workspaceId };
    if (operation !== "create") {
      request.id = mount.record.id;
      request.expectedRevision = mount.record.revision;
    }
    if (event) request.event = event;
    const deleting = operation === "delete";
    const dialog = deleting ? mount.confirmation : mount.editor;
    const feedback = deleting ? mount.deleteStatus : mount.formStatus;
    setPending(mount, true);
    feedback.textContent = deleting ? "Deleting event…" : "Saving event…";
    const result = await mount.provider[operation](request);
    if (!visible(mount)) return;
    setPending(mount, false);
    if (result.ok) {
      mount.loading = false;
      const changed = result.data;
      mount.records = mount.records.filter(record => record.id !== changed.id);
      if (!deleting && belongs(changed, mount.window)) mount.records.push(changed);
      mount.records.sort(compareEvents);
      const done = deleting ? "Private event deleted." : "Private event saved.";
      if (mount.records.length > 200) {
        mount.records = [];
        mount.needsRead = true;
        status(mount, done + " " + messages.window_too_dense);
      } else {
        status(mount, mount.records.length ? done : done + " No private events in this date window.");
      }
      dialog.close();
      draw(mount);
      (mount.needsRead ? mount.windowForm.querySelector("[type=submit]") : mount.create).focus();
      return;
    }

    const message = messages[result.code] || messages.unavailable;
    if (["indeterminate", "revision_conflict", "not_found", "retired"].includes(result.code)) {
      mount.needsRead = true;
      mount.records = [];
      status(mount, result.code === "retired" ? messages.unavailable : message);
      dialog.close();
      draw(mount);
      mount.windowForm.querySelector("[type=submit]").focus();
    } else {
      feedback.textContent = message;
      (deleting ? mount.confirm : mount.editor.querySelector("[type=submit]")).focus();
    }
  }

  function clearFieldError(form) {
    const previous = form.querySelector("[aria-invalid=true]");
    if (!previous) return;
    previous.removeAttribute("aria-invalid");
    if (previous.name === "startOffset" || previous.name === "endOffset") {
      previous.setAttribute("aria-describedby", "private-calendar-offset-help");
    } else {
      previous.removeAttribute("aria-describedby");
    }
  }

  function bind(mount) {
    const { root, windowForm, form, editor, confirmation } = mount;
    windowForm.addEventListener("submit", event => {
      event.preventDefault();
      void load(mount);
    });
    mount.create.addEventListener("click", () => openEditor(mount));
    field(mount, "kind").addEventListener("change", () => showTiming(mount));
    for (const endpoint of ["start", "end"]) {
      for (const part of ["Date", "Time"]) {
        field(mount, endpoint + part).addEventListener("input", () => {
          field(mount, endpoint + "Offset").value = "";
          suggest(mount, endpoint);
        });
      }
    }
    field(mount, "timeZone").addEventListener("input", () => {
      for (const endpoint of ["start", "end"]) {
        field(mount, endpoint + "Offset").value = "";
        suggest(mount, endpoint);
      }
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (mount.pending) return;
      clearFieldError(form);
      const payload = eventInput(mount);
      if (payload.error) {
        mount.formStatus.textContent = payload.error;
        const invalid = field(mount, payload.field);
        invalid.setAttribute("aria-invalid", "true");
        const help = invalid.getAttribute("aria-describedby");
        invalid.setAttribute("aria-describedby", help ? help + " private-calendar-form-status" : "private-calendar-form-status");
        invalid.focus();
        return;
      }
      void mutate(mount, mount.record ? "update" : "create", payload);
    });
    root.querySelector("[data-calendar-cancel]").addEventListener("click", () => editor.close());
    mount.keep.addEventListener("click", () => confirmation.close());
    mount.confirm.addEventListener("click", () => void mutate(mount, "delete"));

    for (const dialog of [editor, confirmation]) {
      dialog.addEventListener("cancel", event => { if (mount.pending) event.preventDefault(); });
      dialog.addEventListener("close", () => {
        if (!ready(mount)) return;
        if (mount.needsRead) {
          windowForm.querySelector("[type=submit]").focus();
        } else {
          const target = mount.invoker?.isConnected ? mount.invoker : mount.create;
          target.focus();
        }
      });
    }
    try {
      const values = Intl.supportedValuesOf("timeZone");
      const zones = root.querySelector("#private-calendar-zones");
      for (const zone of ["UTC", ...values]) {
        const option = document.createElement("option");
        option.value = zone;
        zones.append(option);
      }
    } catch {
      // Explicit input remains available when the advisory list is unavailable.
    }
  }

  async function mount(root) {
    retire();
    if (!root || !authorizationService.canView("calendar")) return;
    const scope = workspaceService.calendarScope();
    if (!scope.workspace) return;
    const account = loginService.getCurrentAccount();
    const mount = {
      root, generation: scope.generation, workspaceId: scope.workspace.organizationId,
      user: account?.authUserId, profileId: account?.id,
      read: 0, records: [], loading: false, pending: false, needsRead: false, window: initialWindow(),
      windowForm: root.querySelector("[data-calendar-window]"),
      from: root.querySelector("[name=from]"), to: root.querySelector("[name=until]"),
      status: root.querySelector("[data-calendar-status]"), list: root.querySelector("[data-calendar-list]"),
      combined: root.querySelector("[data-combined-calendar]"),
      combinedStatus: root.querySelector("[data-combined-status]"),
      combinedItems: root.querySelector("[data-combined-items]"),
      combinedActions: new Map(),
      create: root.querySelector("[data-calendar-new]"), editor: root.querySelector("[data-calendar-editor]"),
      confirmation: root.querySelector("[data-calendar-delete]"), form: root.querySelector("[data-calendar-event]"),
      formStatus: root.querySelector("[data-calendar-form-status]"), deleteStatus: root.querySelector("[data-calendar-delete-status]"),
      keep: root.querySelector("[data-calendar-keep]"), confirm: root.querySelector("[data-calendar-confirm]")
    };
    active = mount;
    mount.unsubscribeScope = workspaceService.onScopeInvalidated(() => { if (active === mount) retire(); });
    mount.from.value = mount.window.startDate;
    mount.to.value = mount.window.endDateExclusive;
    bind(mount);
    status(mount, "Loading private events…");
    if (supabaseClientService.isConfigured() && mount.user) {
      try {
        mount.client = await supabaseClientService.getClient();
        if (!visible(mount)) return;
        const { data } = mount.client.auth.onAuthStateChange((event, session) => {
          if (active === mount && (event === "SIGNED_OUT" || event === "PASSWORD_RECOVERY" ||
              !matchesSession(mount, session))) retire();
        });
        mount.authSubscription = data.subscription;
        if (!visible(mount)) {
          mount.authSubscription.unsubscribe();
          return;
        }
      } catch {
        if (!visible(mount)) return;
      }
    }
    const activation = await personalCalendarBrowserBoundary.activate();
    if (!visible(mount)) {
      if (activation.ok) activation.data.retire();
      return;
    }
    if (activation.ok) mount.provider = activation.data;
    else mount.providerError = activation.code;
    await load(mount);
  }

  return Object.freeze({ render, mount, retire });
})();
