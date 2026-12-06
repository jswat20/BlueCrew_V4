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
  const views = ["month", "week", "day", "agenda"];
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  let active = null;

  function render() {
    return `
      <section class="page-section" data-private-calendar aria-labelledby="private-calendar-heading">
        <h2 id="private-calendar-heading">Private personal events</h2>
        <style>
          [data-calendar-layout] { display: grid; gap: 1rem; align-items: start; }
          [data-calendar-main] { min-width: 0; }
          [data-mini-month] { box-sizing: border-box; width: min(100%, 17rem); padding: .65rem; }
          [data-mini-month-toolbar] { display: flex; align-items: center; justify-content: space-between; gap: .3rem; }
          [data-mini-month-toolbar] .button { min-width: 2rem; padding: .3rem .5rem; }
          [data-mini-month-title] { margin: 0; font-size: 1rem; }
          [data-mini-month-days] {
            display: grid; grid-template-columns: repeat(7, minmax(0, 1fr));
            gap: .15rem; margin-top: .4rem; text-align: center;
          }
          [data-mini-month-day] {
            min-width: 0; min-height: 2rem; padding: .15rem; font-size: .8rem;
            border-color: transparent;
          }
          [data-mini-month-day][aria-pressed="true"] { border-color: currentColor; font-weight: 700; }
          [data-mini-month-day][data-adjacent]:not([aria-pressed="true"]) { opacity: .7; }
          @media (min-width: 1051px) {
            [data-calendar-layout]:has([data-mini-month]:not([hidden])) {
              grid-template-columns: 17rem minmax(0, 1fr);
            }
          }
        </style>
        <div data-calendar-layout>
          <aside class="panel" data-mini-month aria-label="Mini-month" hidden>
            <div data-mini-month-toolbar>
              <button type="button" class="button button-secondary" data-mini-month-prev aria-label="Previous mini-month">‹</button>
              <h3 data-mini-month-title aria-live="polite"></h3>
              <button type="button" class="button button-secondary" data-mini-month-next aria-label="Next mini-month">›</button>
            </div>
            <div data-mini-month-days role="group" aria-label="Mini-month dates"></div>
          </aside>
          <div data-calendar-main>
        <div class="form-actions" data-calendar-presentation aria-label="Calendar presentation">
          <label>View <select data-calendar-view>${views.map(view =>
            `<option value="${view}">${view[0].toUpperCase() + view.slice(1)}</option>`).join("")}</select></label>
          <label>Week starts <select data-calendar-week-start>
            <option value="">Use locale</option>${weekdays.map((name, index) =>
            `<option value="${index}">${name}</option>`).join("")}</select></label>
          <span data-calendar-week-origin></span>
          <button type="button" class="button button-secondary" data-calendar-preference-reload>Reload preferences</button>
        </div>
        <p data-calendar-preference-status role="status"></p>
        <div class="form-actions" aria-label="Calendar navigation">
          <button type="button" class="button button-secondary" data-calendar-prev>Previous</button>
          <button type="button" class="button button-secondary" data-calendar-today>Today</button>
          <button type="button" class="button button-secondary" data-calendar-next>Next</button>
          <span data-calendar-range role="status"></span>
        </div>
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
          <div data-calendar-dates></div>
          <ul data-combined-items></ul>
        </section>
        <div data-calendar-list aria-label="Private event list"></div>
          </div>
        </div>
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

  function civilDate(date) {
    return date.toISOString().slice(0, 10);
  }

  function shifted(date, amount) {
    const result = new Date(date);
    result.setUTCDate(result.getUTCDate() + amount);
    return result;
  }

  function today() {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  }

  function weekStart(override) {
    if (Number.isInteger(override) && override >= 0 && override <= 6) {
      return { weekday: override, provenance: "explicit_override" };
    }
    try {
      const locale = new Intl.Locale(navigator.languages?.[0] || navigator.language);
      const info = typeof locale.getWeekInfo === "function" ? locale.getWeekInfo() : locale.weekInfo;
      if (Number.isInteger(info?.firstDay) && info.firstDay >= 1 && info.firstDay <= 7) {
        return { weekday: info.firstDay % 7, provenance: "locale_default" };
      }
    } catch {
      // A missing or invalid locale cannot establish a week start.
    }
    return { weekday: 0, provenance: "fallback_sunday" };
  }

  function presentationWindow(anchor, mode, weekday) {
    const firstOfWeek = date => shifted(date, -((date.getUTCDay() - weekday + 7) % 7));
    let first = anchor;
    let until = shifted(anchor, 1);
    if (mode === "week" || mode === "agenda") {
      first = firstOfWeek(anchor);
      until = shifted(first, 7);
    } else if (mode === "month") {
      const firstOfMonth = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
      const lastOfMonth = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0));
      first = firstOfWeek(firstOfMonth);
      until = shifted(firstOfWeek(lastOfMonth), 7);
    }
    return { startDate: civilDate(first), endDateExclusive: civilDate(until) };
  }

  function adjacentAnchor(mount, direction) {
    if (mount.mode === "month") {
      const year = mount.anchor.getUTCFullYear();
      const month = mount.anchor.getUTCMonth() + direction;
      const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      return new Date(Date.UTC(year, month, Math.min(mount.anchor.getUTCDate(), last)));
    }
    return shifted(mount.anchor, direction * (mount.mode === "day" ? 1 : 7));
  }

  function queryWindow(anchor, mode, presentation) {
    const date = civilDate(anchor);
    if (date < earliest || date > latest) return null;

    const window = mode === "month" ? {
      startDate: presentation.startDate < earliest ? earliest : presentation.startDate,
      endDateExclusive: presentation.endDateExclusive > latest ? latest : presentation.endDateExclusive
    } : presentation;
    return window.startDate >= earliest && window.endDateExclusive <= latest &&
      window.startDate < window.endDateExclusive ? window : null;
  }

  function applyPresentation(mount, anchor = mount.anchor) {
    if (!visible(mount) || mount.pending) return;
    mount.mode = (mount.previewDay ? "day" : mount.preference?.view || mount.localView) || (mount.mobile.matches ? "week" : "month");
    mount.week = weekStart(mount.preference?.week_start_override);
    let presentation = presentationWindow(anchor, mount.mode, mount.week.weekday);
    let window = queryWindow(anchor, mount.mode, presentation);
    if (!window) {
      const edge = presentation.startDate < earliest || civilDate(anchor) < earliest ? earliest : latest;
      const date = new Date(edge);
      anchor = mount.mode === "month" ? date : shifted(date, edge === earliest ? 7 : -7);
      presentation = presentationWindow(anchor, mount.mode, mount.week.weekday);
      window = queryWindow(anchor, mount.mode, presentation);
    }
    if (!window) return;
    // The last in-domain date is a valid exclusive query end, not a selectable grid cell.
    mount.anchor = civilDate(anchor) >= window.endDateExclusive
      ? shifted(new Date(window.endDateExclusive), -1) : anchor;
    mount.miniMonth.anchor = monthStart(mount.anchor);
    mount.presentation = presentation;
    mount.presentationQuery = window;
    mount.manualWindow = false;
    mount.from.value = window.startDate;
    mount.to.value = window.endDateExclusive;
    return load(mount);
  }

  function monthStart(date, offset = 0) {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));
  }

  function focusMiniMonthDay(grid, target) {
    if (!target || target.disabled) return;
    const previous = grid.querySelector('[tabindex="0"]');
    if (previous) previous.tabIndex = -1;
    target.tabIndex = 0;
    target.focus({ preventScroll: true });
  }

  function drawMiniMonth(mount) {
    const { miniMonth } = mount;
    miniMonth.panel.hidden = mount.mobile.matches;
    if (mount.mobile.matches) return;

    const selected = civilDate(mount.anchor);
    if (miniMonth.selected !== selected) {
      miniMonth.anchor = monthStart(mount.anchor);
      miniMonth.selected = selected;
    }
    const month = civilDate(miniMonth.anchor);
    const signature = [month, selected, mount.mode, mount.week.weekday, mount.pending].join("/");
    if (signature === miniMonth.signature) return;
    miniMonth.signature = signature;

    const { grid, previous, next, anchor } = miniMonth;
    const bounds = presentationWindow(anchor, "month", mount.week.weekday);
    const focus = grid.contains(document.activeElement) ? document.activeElement.dataset.miniMonthDay : null;
    const title = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
    miniMonth.title.textContent = title.format(anchor);
    previous.disabled = civilDate(monthStart(anchor, -1)) < earliest;
    next.disabled = civilDate(monthStart(anchor, 1)) >= latest;

    const headers = weekdays.map((_, index) => {
      const heading = document.createElement("abbr");
      const name = weekdays[(mount.week.weekday + index) % weekdays.length];
      heading.textContent = name.slice(0, 2);
      heading.title = name;
      return heading;
    });
    const dates = [];
    for (let cursor = new Date(bounds.startDate);
      civilDate(cursor) < bounds.endDateExclusive; cursor = shifted(cursor, 1)) {
      const date = civilDate(cursor);
      const disabled = mount.pending || date < earliest || date >= latest ||
        !queryWindow(cursor, mount.mode, presentationWindow(cursor, mount.mode, mount.week.weekday));
      const control = button(String(cursor.getUTCDate()), () => {
        if (!visible(mount) || mount.pending || mount.mobile.matches) return;
        void applyPresentation(mount, new Date(date));
        focusMiniMonthDay(grid, grid.querySelector(`[data-mini-month-day="${date}"]`));
      }, disabled);
      control.dataset.miniMonthDay = date;
      if (!date.startsWith(month.slice(0, 7))) control.dataset.adjacent = "";
      control.setAttribute("aria-label", `Choose date ${date}`);
      control.setAttribute("aria-pressed", String(date === selected));
      control.tabIndex = -1;
      dates.push(control);
    }
    grid.replaceChildren(...headers, ...dates);
    const target = dates.find(control => !control.disabled && control.dataset.miniMonthDay === (focus || selected)) ||
      dates.find(control => !control.disabled && !control.hasAttribute("data-adjacent"));
    if (target) target.tabIndex = 0;
    if (focus) focusMiniMonthDay(grid, target);
  }

  function bindMiniMonth(mount) {
    const { miniMonth } = mount;
    for (const [control, direction, other] of [
      [miniMonth.previous, -1, miniMonth.next], [miniMonth.next, 1, miniMonth.previous]
    ]) {
      control.addEventListener("click", () => {
        if (!visible(mount) || mount.mobile.matches || control.disabled) return;
        miniMonth.anchor = monthStart(miniMonth.anchor, direction);
        drawMiniMonth(mount);
        if (control.disabled) other.focus();
      });
    }
    miniMonth.grid.addEventListener("keydown", event => {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
      if (!step || !event.target.hasAttribute("data-mini-month-day")) return;
      event.preventDefault();
      const dates = Array.from(miniMonth.grid.querySelectorAll("[data-mini-month-day]"));
      for (let index = dates.indexOf(event.target) + step; index >= 0 && index < dates.length; index += step) {
        if (!dates[index].disabled) {
          focusMiniMonthDay(miniMonth.grid, dates[index]);
          break;
        }
      }
    });
  }

  function preferenceEnvelope(data) {
    if (!data || Object.keys(data).sort().join(",") !== "ok,preference,status") return null;
    if (data.status === "absent" && data.ok === true && data.preference === null) return data;
    if (data.ok === false && data.preference === null &&
        ["invalid_request", "revision_conflict", "denied"].includes(data.status)) return data;
    const value = data.preference;
    if (data.ok !== true || data.status !== "ok" || !value ||
        Object.keys(value).sort().join(",") !== "revision,view,week_start_override" ||
        !(value.view === null || views.includes(value.view)) ||
        !(value.week_start_override === null ||
          Number.isInteger(value.week_start_override) && value.week_start_override >= 0 && value.week_start_override <= 6) ||
        !Number.isInteger(value.revision) || value.revision < 1 || value.revision > 2147483647) return null;
    return data;
  }

  function drawPreferenceControls(mount) {
    const control = selector => mount.root.querySelector(selector);
    const { provenance } = mount.week;
    control("[data-calendar-view]").value = mount.mode;
    control("[data-calendar-week-start]").value = mount.preference?.week_start_override ?? "";
    control("[data-calendar-week-start]").disabled = !mount.preferenceReady || mount.preferenceBusy;
    control("[data-calendar-view]").disabled = mount.preferenceBusy;
    control("[data-calendar-preference-reload]").disabled = mount.preferenceBusy || !mount.client;
    control("[data-calendar-week-origin]").dataset.provenance = provenance;
    control("[data-calendar-week-origin]").textContent = {
      explicit_override: "Your override", locale_default: "Locale default", fallback_sunday: "Sunday fallback"
    }[provenance];
    control("[data-calendar-preference-status]").textContent = mount.preferenceStatus || "";
    control("[data-calendar-range]").textContent = `${mount.presentation.startDate} to ${civilDate(shifted(new Date(mount.presentation.endDateExclusive), -1))}`;
    for (const [selector, direction] of [["[data-calendar-prev]", -1], ["[data-calendar-next]", 1]]) {
      const anchor = adjacentAnchor(mount, direction);
      const grid = presentationWindow(anchor, mount.mode, mount.week.weekday);
      control(selector).disabled = mount.pending || !queryWindow(anchor, mount.mode, grid);
    }
  }

  async function usePreferences(mount, field, value) {
    if (!visible(mount) || mount.preferenceBusy || mount.pending) return;
    const writing = Boolean(field);
    if (writing && !mount.preferenceReady) {
      if (field === "lastView" && !mount.preference) {
        mount.previewDay = false;
        mount.localView = value;
        await applyPresentation(mount);
      }
      return;
    }
    mount.preferenceBusy = true;
    drawPreferenceControls(mount);
    let data, error, submitted = false;
    try {
      if (mount.client && await verifySession(mount) && visible(mount)) {
        const change = { field, value, expectedRevision: mount.preference?.revision ?? 0 };
        submitted = writing;
        ({ data, error } = writing
          ? await supabaseSharedRepository.setCalendarPresentationPreferences(mount.workspaceId, change)
          : await supabaseSharedRepository.getCalendarPresentationPreferences(mount.workspaceId));
      }
    } catch {
      // A transport failure can occur after a submitted write commits.
    }
    if (!visible(mount)) return;
    const sessionCurrent = !mount.client || await verifySession(mount);
    if (!visible(mount)) return;
    mount.preferenceBusy = false;
    const result = sessionCurrent && !error ? preferenceEnvelope(data) : null;
    mount.preferenceReady = result?.ok === true || result?.status === "invalid_request";
    if (result?.ok && (!writing || result.status === "ok")) {
      mount.previewDay = false;
      const previous = mount.preference;
      mount.preference = result.preference;
      mount.localView = null;
      mount.preferenceStatus = "";
      if (previous?.view !== result.preference?.view ||
          previous?.week_start_override !== result.preference?.week_start_override) await applyPresentation(mount);
      else drawPreferenceControls(mount);
    } else {
      mount.preferenceStatus = result?.status === "revision_conflict"
        ? "Calendar preferences changed. Reload preferences before saving."
        : result?.status === "denied" || error?.code === "42501"
          ? "Calendar preferences are unavailable for this account."
          : result?.status === "invalid_request"
            ? "Calendar preference was rejected."
            : submitted ? "The save result is unknown. Reload preferences to check before saving."
              : "Calendar preferences are unavailable. Reload to try again.";
      drawPreferenceControls(mount);
    }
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
    mount.mobile.removeEventListener("change", mount.onViewport);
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
    drawPreferenceControls(mount);
    drawCombined(mount);
    mount.create.disabled = !mount.provider || mount.pending || mount.needsRead || mount.loading;
  }

  function drawCombined(mount) {
    drawMiniMonth(mount);
    const key = id => JSON.stringify([mount.workspaceId, "personal", "event", id]);
    const records = new Map(mount.records.map(record => [key(record.id), record]));
    const personal = Array.from(records, ([eventId, { title, timing }]) => ({
      eventId,
      sourceDomain: "personal", title, timing
    }));
    const { events = [], sources = [], message } = mount.operations || {};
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
    const makeRow = ({ title, timing, sourceDomain, eventId }) => {
      const row = document.createElement("li");
      row.style.overflowWrap = "anywhere";
      const heading = document.createElement("strong");
      heading.textContent = title;
      const details = document.createElement("p");
      details.textContent = timing.kind === "local"
        ? `${timing.startDate} ${timing.startTime} · ${timing.venueTimeZone}` : timingText(timing);
      row.append(heading, details);
      row.dataset.sourceDomain = sourceDomain;
      if (sourceDomain === "personal") {
        const record = records.get(eventId);
        if (!mount.operations) {
          for (const detail of [record.location, record.notes]) {
            if (!detail) continue;
            const plainText = document.createElement("p");
            plainText.textContent = detail;
            plainText.style.whiteSpace = "pre-wrap";
            row.append(plainText);
          }
        }
        const disabled = !mount.provider || mount.pending || mount.needsRead || mount.loading;
        const actions = document.createElement("div");
        actions.className = "form-actions";
        for (const [label, action] of [["Edit", openEditor], ["Delete", openDelete]]) {
          const control = button(label, () => action(mount, record), disabled);
          const focusKey = JSON.stringify([eventId, label, mount.renderDate]);
          mount.combinedActions.set(control, focusKey);
          if (focusKey === previousFocus && !disabled) nextFocus = control;
          actions.append(control);
        }
        row.append(actions);
      }
      return row;
    };
    mount.renderDate = null;
    mount.combinedItems.replaceChildren();
    const { dates } = mount;
    const destination = mount.operations ? mount.combined : mount.list;
    if (dates.parentElement !== destination) destination.append(dates, mount.combinedItems);
    const focusedDate = dates.contains(document.activeElement) ? document.activeElement.dataset.date : null;
    dates.replaceChildren();
    dates.dataset.view = mount.manualWindow ? "agenda" : mount.mode;
    if (mount.manualWindow || mount.mode === "agenda") {
      mount.combinedItems.append(...rows.map(makeRow));
    } else {
      const grid = document.createElement("div");
      const week = mount.mode === "week";
      const columnView = week || mount.mode === "month";
      grid.style.cssText = columnView ? "display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:0.25rem" : "";
      const selected = civilDate(mount.anchor);
      if (mount.mode === "month") {
        for (let index = 0; index < 7; index++) {
          const heading = document.createElement("strong");
          const name = weekdays[(mount.week.weekday + index) % 7];
          heading.textContent = name.slice(0, 3);
          heading.setAttribute("aria-label", name);
          grid.append(heading);
        }
      }
      const selectedDay = document.createElement("section");
      selectedDay.setAttribute("aria-label", `Selected day ${selected}`);
      const displayDay = (container, date, limit) => {
        const matches = rows.filter(({ timing }) => {
          if (timing.startDate > date) return false;
          if (timing.kind === "all_day") return date < timing.endDateExclusive;
          if (timing.kind === "timed") return date < timing.endDate || date === timing.endDate &&
            (timing.endTime !== "00:00:00" || timing.startDate === date);
          return date === timing.startDate;
        });
        const list = document.createElement("ul");
        list.style.cssText = "list-style:none;padding:0;margin-inline:0";
        mount.renderDate = date;
        list.append(...matches.slice(0, limit).map(makeRow));
        if (matches.length) container.append(list);
        if (matches.length > limit) {
          const overflow = document.createElement("details");
          const summary = document.createElement("summary");
          summary.textContent = `+${matches.length - limit} more`;
          const extra = document.createElement("ul");
          extra.append(...matches.slice(limit).map(makeRow));
          overflow.append(summary, extra);
          container.append(overflow);
        }
      };
      for (let cursor = new Date(mount.presentation.startDate);
        civilDate(cursor) < mount.presentation.endDateExclusive; cursor = shifted(cursor, 1)) {
        const date = civilDate(cursor);
        const cell = document.createElement("section");
        cell.dataset.date = date;
        cell.setAttribute("aria-label", date);
        cell.style.cssText = "min-width:0;overflow-wrap:anywhere;padding:0.25rem;border:1px solid currentColor";
        const label = cursor.getUTCDate().toString();
        const { startDate, endDateExclusive } = mount.presentationQuery;
        const structural = date < startDate || date >= endDateExclusive;
        const select = button(label, () => {
          mount.anchor = new Date(date);
          if (mount.mode === "month") {
            mount.previewDay = true;
            void applyPresentation(mount, mount.anchor);
          } else {
            drawCombined(mount);
            dates.querySelector(`button[data-date="${date}"]`)?.focus({ preventScroll: true });
          }
        }, structural);
        select.dataset.date = date;
        select.setAttribute("aria-label", date);
        if (structural) select.setAttribute("aria-description", "Outside the available event dates");
        select.setAttribute("aria-pressed", String(date === selected));
        select.style.cssText = "width:100%;min-width:0;padding-inline:0";
        cell.append(select);
        if (!structural) {
          if (!week || !mount.mobile.matches) displayDay(cell, date, mount.mode === "month" ? 3 : Infinity);
          else if (selected === date) displayDay(selectedDay, date, Infinity);
        }
        grid.append(cell);
      }
      dates.append(grid);
      if (week && mount.mobile.matches) {
        const heading = document.createElement("h4");
        heading.textContent = selected;
        selectedDay.prepend(heading);
        dates.append(selectedDay);
      }
      if (focusedDate) dates.querySelector(`button[data-date="${focusedDate}"]`)?.focus({ preventScroll: true });
    }
    mount.combined.hidden = !mount.operations;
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
    field(mount, "startDate").value = timing?.startDate || (mount.manualWindow ? mount.window.startDate : civilDate(mount.anchor));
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
    drawMiniMonth(mount);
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
      mount.manualWindow = true;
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
        // A native close event can arrive after focus has already moved to a new control.
        const focused = document.activeElement;
        if (focused && focused !== document.body && !dialog.contains(focused)) return;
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
      read: 0, records: [], loading: false, pending: false, needsRead: false,
      anchor: today(), mobile: matchMedia("(max-width: 640px)"),
      miniMonth: {
        panel: root.querySelector("[data-mini-month]"), grid: root.querySelector("[data-mini-month-days]"),
        title: root.querySelector("[data-mini-month-title]"), previous: root.querySelector("[data-mini-month-prev]"),
        next: root.querySelector("[data-mini-month-next]")
      },
      windowForm: root.querySelector("[data-calendar-window]"),
      from: root.querySelector("[name=from]"), to: root.querySelector("[name=until]"),
      status: root.querySelector("[data-calendar-status]"), list: root.querySelector("[data-calendar-list]"),
      combined: root.querySelector("[data-combined-calendar]"),
      combinedStatus: root.querySelector("[data-combined-status]"),
      combinedItems: root.querySelector("[data-combined-items]"),
      combinedActions: new Map(), dates: root.querySelector("[data-calendar-dates]"),
      create: root.querySelector("[data-calendar-new]"), editor: root.querySelector("[data-calendar-editor]"),
      confirmation: root.querySelector("[data-calendar-delete]"), form: root.querySelector("[data-calendar-event]"),
      formStatus: root.querySelector("[data-calendar-form-status]"), deleteStatus: root.querySelector("[data-calendar-delete-status]"),
      keep: root.querySelector("[data-calendar-keep]"), confirm: root.querySelector("[data-calendar-confirm]")
    };
    active = mount;
    mount.unsubscribeScope = workspaceService.onScopeInvalidated(() => { if (active === mount) retire(); });
    mount.mode = mount.mobile.matches ? "week" : "month";
    mount.week = weekStart();
    mount.presentation = presentationWindow(mount.anchor, mount.mode, mount.week.weekday);
    mount.presentationQuery = queryWindow(mount.anchor, mount.mode, mount.presentation);
    mount.window = mount.presentationQuery;
    mount.onViewport = () => {
      if (!mount.preference?.view && !mount.localView) void applyPresentation(mount);
      else drawCombined(mount);
    };
    mount.mobile.addEventListener("change", mount.onViewport);
    root.querySelector("[data-calendar-view]").addEventListener("change", event =>
      void usePreferences(mount, "lastView", event.target.value));
    root.querySelector("[data-calendar-week-start]").addEventListener("change", event =>
      void usePreferences(mount, "weekStart", event.target.value === "" ? null : Number(event.target.value)));
    root.querySelector("[data-calendar-preference-reload]").addEventListener("click", () => void usePreferences(mount));
    root.querySelector("[data-calendar-prev]").addEventListener("click", () => void applyPresentation(mount, adjacentAnchor(mount, -1)));
    root.querySelector("[data-calendar-next]").addEventListener("click", () => void applyPresentation(mount, adjacentAnchor(mount, 1)));
    root.querySelector("[data-calendar-today]").addEventListener("click", () => void applyPresentation(mount, today()));
    bind(mount);
    bindMiniMonth(mount);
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
    if (mount.client) void usePreferences(mount);
    await applyPresentation(mount);
  }

  return Object.freeze({ render, mount, retire });
})();
