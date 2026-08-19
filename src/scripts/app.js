(() => {
  "use strict";
  const {
    DAYS, SECTIONS, FREE_DAY_CHOICES, PORTAL_UNAVAILABLE, SUBJECTS, offerings
  } = globalThis.FEUScheduler.data;
  const {
    sectionRisk,
    offeringKey,
    offeringStatus,
    offeringIsBlocked,
    validateManualSelection,
    manualOptionAvailability,
    calculateMetrics,
    compatibleAlternatives,
    attachFallbacks,
    enumerateSchedules,
    analyzeFreeDayFlexibility,
    diversifySchedules
  } = globalThis.FEUScheduler.solver;

      const STORAGE_KEY = "feutech-scheduler-v1";
      const SAVED_SCHEDULES_KEY = "feutech-scheduler-saved-v1";
      const LATEST_SCHEDULE_KEY = "feutech-scheduler-latest-v1";
      const THEME_KEY = "feutech-scheduler-theme";
      const TIME_OPTIONS = [7, 9, 11, 13, 15, 17, 19, 21];

      function enforcePortalAvailability(statuses = {}) {
        return { ...statuses, ...Object.fromEntries(Object.keys(PORTAL_UNAVAILABLE).map(key => [key, "unavailable"])) };
      }

      function defaultPreferences() {
        return {
          schemaVersion: 4,
          freeDays: [],
          timeMode: "grouped",
          groupedTimes: {
            tf: { start: 9, end: 19 },
            other: { start: 11, end: 19 }
          },
          dailyTimes: Object.fromEntries(DAYS.map(day => [
            day,
            { start: day === "Tuesday" || day === "Friday" ? 9 : 11, end: 19 }
          ])),
          risks: { TN45: 9, TN48: 9 },
          statuses: enforcePortalAvailability(Object.fromEntries(SUBJECTS.flatMap(subject =>
            offerings[subject.code].map(option => [offeringKey(subject.code, option.section), "available"])
          ))),
          locks: {},
          collapsed: {},
          panelHeights: {},
          lastSelection: {}
        };
      }

      const appState = {
        prefs: defaultPreferences(),
        theme: "light",
        ranked: [],
        selectedIndex: 0,
        evaluatedCount: 0,
        activeBoardSubject: null,
        manualDraft: null,
        manualOpenSubject: null,
        history: [],
        dirty: false,
        generationAttempted: false,
        savedSchedules: [],
        activeSavedId: null,
        savedDirty: false
      };

      const ui = {
        themeButton: document.getElementById("themeButton"),
        themeButtonLabel: document.getElementById("themeButtonLabel"),
        easterEggTrigger: document.getElementById("easterEggTrigger"),
        easterEgg: document.getElementById("easterEgg"),
        eggClose: document.getElementById("eggClose"),
        fireworks: document.getElementById("fireworks"),
        undoButton: document.getElementById("undoButton"),
        resetButton: document.getElementById("resetButton"),
        loadLatestButton: document.getElementById("loadLatestButton"),
        generateButton: document.getElementById("generateButton"),
        generateControl: document.getElementById("generateControl"),
        generateMenuButton: document.getElementById("generateMenuButton"),
        generatePopover: document.getElementById("generatePopover"),
        shuffleRemainingButton: document.getElementById("shuffleRemainingButton"),
        applyPreferencesButton: document.getElementById("applyPreferencesButton"),
        generationStatus: document.getElementById("generationStatus"),
        portalAvailabilitySummary: document.getElementById("portalAvailabilitySummary"),
        calendarShell: document.getElementById("calendarShell"),
        boardEditor: document.getElementById("boardEditor"),
        scheduleMetrics: document.getElementById("scheduleMetrics"),
        scheduleTitle: document.getElementById("scheduleTitle"),
        scheduleSubtitle: document.getElementById("scheduleSubtitle"),
        resultFreshness: document.getElementById("resultFreshness"),
        scheduleOption: document.getElementById("scheduleOption"),
        previousOption: document.getElementById("previousOption"),
        nextOption: document.getElementById("nextOption"),
        saveScheduleButton: document.getElementById("saveScheduleButton"),
        downloadScheduleButton: document.getElementById("downloadScheduleButton"),
        savedScheduleList: document.getElementById("savedScheduleList"),
        preferenceSummary: document.getElementById("preferenceSummary"),
        freeDayChecks: document.getElementById("freeDayChecks"),
        dayOffAdvisor: document.getElementById("dayOffAdvisor"),
        groupedTimes: document.getElementById("groupedTimes"),
        dailyTimes: document.getElementById("dailyTimes"),
        manualBuilder: document.getElementById("manualBuilder"),
        availabilityScope: document.getElementById("availabilityScope"),
        availabilitySection: document.getElementById("availabilitySection"),
        availabilitySubjectRow: document.getElementById("availabilitySubjectRow"),
        availabilitySubject: document.getElementById("availabilitySubject"),
        availabilityStatus: document.getElementById("availabilityStatus"),
        applyAvailability: document.getElementById("applyAvailability"),
        availabilityRules: document.getElementById("availabilityRules"),
        guidanceContent: document.getElementById("guidanceContent"),
        riskControls: document.getElementById("riskControls"),
        riskBlockSelect: document.getElementById("riskBlockSelect"),
        addRiskBlock: document.getElementById("addRiskBlock"),
        toastStack: document.getElementById("toastStack")
      };

      function clone(value) {
        return JSON.parse(JSON.stringify(value));
      }

      function safeText(value) {
        return String(value)
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll('"', "&quot;");
      }

      function displayClock(hour, minute = 0) {
        const suffix = hour >= 12 ? "PM" : "AM";
        return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${suffix}`;
      }

      function displayHour(hour) {
        return displayClock(hour);
      }

      function displayMeetingTime(meeting) {
        return `${displayClock(meeting.start)}–${displayClock(meeting.end - 1, 50)}`;
      }

      function displayMeeting(meeting) {
        return `${meeting.day} ${displayMeetingTime(meeting)}`;
      }

      function meetingRowsMarkup(meetings) {
        return `<div class="manual-meeting-list" aria-label="Meeting times">
          ${meetings.map(meeting => `
            <div class="manual-meeting-row">
              <strong>${safeText(meeting.day)}</strong>
              <time>${safeText(displayMeetingTime(meeting))}</time>
            </div>`).join("")}
        </div>`;
      }

      function timeOptionMarkup(selected) {
        return TIME_OPTIONS.map(hour =>
          `<option value="${hour}" ${hour === Number(selected) ? "selected" : ""}>${displayHour(hour)}</option>`
        ).join("");
      }

      function currentCandidate() {
        return appState.ranked[appState.selectedIndex] || null;
      }

      function currentSelectionMap(candidate = currentCandidate()) {
        return candidate
          ? Object.fromEntries(candidate.selection.map(item => [item.subject, item.section]))
          : {};
      }

      function selectionSignature(candidate) {
        return candidate
          ? SUBJECTS.map(subject =>
              candidate.selection.find(item => item.subject === subject.code)?.section || ""
            ).join("|")
          : "";
      }

      function draftCandidate(selectionMap, forceInvalid = false) {
        const result = validateManualSelection(selectionMap || {}, appState.prefs);
        if (!result.selection.length) return null;
        const invalid = forceInvalid || result.issues.length > 0;
        if (result.complete) {
          return attachFallbacks({
            selection: result.selection,
            custom: true,
            invalid
          }, appState.prefs);
        }
        const selection = result.selection;
        return {
          selection,
          custom: true,
          partial: true,
          invalid,
          metrics: calculateMetrics(selection, appState.prefs),
          fallbackMap: Object.fromEntries(selection.map(item => [item.subject, []])),
          totalBackups: 0,
          minBackups: 0,
          maxBackups: 0,
          score: 0
        };
      }

      function syncCandidateFromDraft(selectionMap = appState.manualDraft, forceInvalid = false) {
        appState.manualDraft = { ...(selectionMap || {}) };
        const candidate = draftCandidate(appState.manualDraft, forceInvalid);
        appState.ranked = candidate ? [candidate] : [];
        appState.selectedIndex = 0;
        return candidate;
      }

      function updateGenerateActions() {
        const candidate = currentCandidate();
        const lockCount = Object.keys(appState.prefs.locks).length;
        const remaining = Math.max(0, SUBJECTS.length - lockCount);
        ui.generateButton.textContent = candidate?.partial || lockCount
          ? "Fill remaining"
          : candidate
            ? "Regenerate"
            : "Generate";
        ui.generateButton.title = lockCount
          ? `Keep ${lockCount} locked manual choice${lockCount === 1 ? "" : "s"} and fill the rest`
          : "Create a complete schedule using the active constraints";
        ui.shuffleRemainingButton.disabled = !candidate || remaining === 0;
        ui.applyPreferencesButton.disabled = !appState.dirty;
      }

      function loadPreferences() {
        try {
          const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
          if (!saved || typeof saved !== "object") return;
          const defaults = defaultPreferences();
          const savedStatuses = { ...(saved.statuses || {}) };
          if (!saved.schemaVersion) {
            for (const section of ["TN45", "TN48"]) {
              if (savedStatuses[section] === "avoid") savedStatuses[section] = "available";
            }
          }
          appState.prefs = {
            ...defaults,
            ...saved,
            groupedTimes: {
              tf: { ...defaults.groupedTimes.tf, ...(saved.groupedTimes?.tf || {}) },
              other: { ...defaults.groupedTimes.other, ...(saved.groupedTimes?.other || {}) }
            },
            dailyTimes: Object.fromEntries(DAYS.map(day => [
              day,
              { ...defaults.dailyTimes[day], ...(saved.dailyTimes?.[day] || {}) }
            ])),
            risks: saved.schemaVersion >= 3 && saved.risks
              ? saved.risks
              : { ...defaults.risks, ...(saved.risks || {}) },
            statuses: enforcePortalAvailability(Object.fromEntries(SUBJECTS.flatMap(subject =>
              offerings[subject.code].map(option => {
                const key = offeringKey(subject.code, option.section);
                const savedStatus = saved.schemaVersion >= 3
                  ? savedStatuses[key]
                  : savedStatuses[option.section];
                return [
                  key,
                  ["available", "avoid", "full", "unavailable"].includes(savedStatus)
                    ? savedStatus
                    : defaults.statuses[key]
                ];
              })
            ))),
            locks: saved.locks || {},
            collapsed: saved.collapsed || {},
            panelHeights: saved.panelHeights || {},
            lastSelection: saved.lastSelection || {}
          };
          appState.prefs.freeDays = appState.prefs.freeDays.filter(day => FREE_DAY_CHOICES.includes(day));
        } catch {
          appState.prefs = defaultPreferences();
        }
      }

      function savePreferences() {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(appState.prefs));
        } catch {
          // Browser storage is optional; the optimizer remains fully usable.
        }
      }

      function savedPreferenceSnapshot() {
        return clone({
          freeDays: appState.prefs.freeDays,
          timeMode: appState.prefs.timeMode,
          groupedTimes: appState.prefs.groupedTimes,
          dailyTimes: appState.prefs.dailyTimes,
          risks: appState.prefs.risks,
          statuses: appState.prefs.statuses,
          locks: appState.prefs.locks
        });
      }

      function validSavedSelection(selection) {
        return Object.fromEntries(SUBJECTS.flatMap(subject => {
          const section = selection?.[subject.code];
          const exists = offerings[subject.code].some(option => option.section === section);
          return exists ? [[subject.code, section]] : [];
        }));
      }

      function normalizeSavedSchedule(record, index) {
        if (!record || typeof record !== "object") return null;
        const selection = validSavedSelection(record.selection);
        if (!Object.keys(selection).length) return null;
        const now = new Date().toISOString();
        return {
          id: String(record.id || `saved-${index + 1}-${Date.now()}`),
          name: String(record.name || `Schedule ${index + 1}`).slice(0, 80),
          createdAt: record.createdAt || now,
          updatedAt: record.updatedAt || record.createdAt || now,
          selection,
          prefs: record.prefs && typeof record.prefs === "object" ? record.prefs : {}
        };
      }

      function readLatestSchedule() {
        try {
          const record = JSON.parse(localStorage.getItem(LATEST_SCHEDULE_KEY) || "null");
          return normalizeSavedSchedule(record, 0);
        } catch {
          return null;
        }
      }

      function updateLatestScheduleAction() {
        const latest = readLatestSchedule();
        ui.loadLatestButton.disabled = !latest;
        ui.loadLatestButton.title = latest
          ? `Load the latest schedule cached ${formatSavedDate(latest.updatedAt)}`
          : "A complete schedule will be cached automatically after you build one";
      }

      function cacheLatestSchedule(candidate = currentCandidate()) {
        if (!candidate || candidate.partial || candidate.invalid || candidate.selection.length !== SUBJECTS.length) return false;
        const validation = validateManualSelection(currentSelectionMap(candidate), appState.prefs);
        if (!validation.valid) return false;
        try {
          const selection = currentSelectionMap(candidate);
          const prefs = savedPreferenceSnapshot();
          const existing = readLatestSchedule();
          if (existing
            && JSON.stringify(existing.selection) === JSON.stringify(selection)
            && JSON.stringify(existing.prefs) === JSON.stringify(prefs)) {
            updateLatestScheduleAction();
            return true;
          }
          const now = new Date().toISOString();
          localStorage.setItem(LATEST_SCHEDULE_KEY, JSON.stringify({
            id: "latest-schedule",
            name: "Latest schedule",
            createdAt: existing?.createdAt || now,
            updatedAt: now,
            selection,
            prefs
          }));
          updateLatestScheduleAction();
          return true;
        } catch {
          return false;
        }
      }

      function migrateLastSelectionToLatest() {
        if (readLatestSchedule()) return false;
        const selection = validSavedSelection(appState.prefs.lastSelection);
        if (Object.keys(selection).length !== SUBJECTS.length) return false;
        const validation = validateManualSelection(selection, appState.prefs);
        if (!validation.valid) return false;
        try {
          const now = new Date().toISOString();
          localStorage.setItem(LATEST_SCHEDULE_KEY, JSON.stringify({
            id: "latest-schedule",
            name: "Latest schedule",
            createdAt: now,
            updatedAt: now,
            selection,
            prefs: savedPreferenceSnapshot()
          }));
          return true;
        } catch {
          return false;
        }
      }

      function loadSavedSchedules() {
        try {
          const saved = JSON.parse(localStorage.getItem(SAVED_SCHEDULES_KEY) || "[]");
          appState.savedSchedules = Array.isArray(saved)
            ? saved.map(normalizeSavedSchedule).filter(Boolean)
            : [];
        } catch {
          appState.savedSchedules = [];
        }
      }

      function persistSavedSchedules() {
        try {
          localStorage.setItem(SAVED_SCHEDULES_KEY, JSON.stringify(appState.savedSchedules));
        } catch {
          showToast("This browser could not save the schedule locally.");
        }
      }

      function newSavedScheduleId() {
        if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
        return `schedule-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      }

      function nextSavedScheduleName() {
        const used = new Set(appState.savedSchedules.map(record => record.name));
        let number = appState.savedSchedules.length + 1;
        while (used.has(`Schedule ${number}`)) number++;
        return `Schedule ${number}`;
      }

      function activeSavedSchedule() {
        return appState.savedSchedules.find(record => record.id === appState.activeSavedId) || null;
      }

      function markSavedScheduleDirty() {
        if (appState.activeSavedId) appState.savedDirty = true;
      }

      function loadTheme() {
        try {
          const saved = localStorage.getItem(THEME_KEY);
          if (saved === "light" || saved === "dark") {
            appState.theme = saved;
          } else if (typeof globalThis.matchMedia === "function" && globalThis.matchMedia("(prefers-color-scheme: dark)").matches) {
            appState.theme = "dark";
          }
        } catch {
          appState.theme = "light";
        }
        applyTheme();
      }

      function applyTheme() {
        document.documentElement.dataset.theme = appState.theme;
        ui.themeButtonLabel.textContent = appState.theme === "dark" ? "Light" : "Dark";
        ui.themeButton.setAttribute("aria-pressed", String(appState.theme === "dark"));
      }

      function toggleTheme() {
        appState.theme = appState.theme === "dark" ? "light" : "dark";
        applyTheme();
        try {
          localStorage.setItem(THEME_KEY, appState.theme);
        } catch {
          // Theme persistence is optional.
        }
      }

      function buildFireworks() {
        if (ui.fireworks.children.length) return;
        const colors = ["#ffdf6e", "#ff76b8", "#78e4ff", "#bca0ff", "#7cf2ad", "#ff8b6d"];
        const positions = [
          [14, 19], [32, 29], [52, 16], [73, 26],
          [88, 17], [20, 67], [44, 77], [70, 70], [87, 58]
        ];
        positions.forEach(([left, top], burstIndex) => {
          const burst = document.createElement("div");
          burst.className = "firework-burst";
          burst.style.left = `${left}%`;
          burst.style.top = `${top}%`;
          burst.style.setProperty("--delay", `${(burstIndex % 4) * .22}s`);
          for (let sparkIndex = 0; sparkIndex < 14; sparkIndex++) {
            const spark = document.createElement("span");
            spark.className = "firework-spark";
            spark.style.setProperty("--angle", `${sparkIndex * (360 / 14)}deg`);
            spark.style.setProperty("--distance", `${70 + (burstIndex % 3) * 22}px`);
            spark.style.setProperty("--spark", colors[(sparkIndex + burstIndex) % colors.length]);
            spark.style.setProperty("--delay", `${(burstIndex % 4) * .22}s`);
            burst.appendChild(spark);
          }
          ui.fireworks.appendChild(burst);
        });
      }

      function openEasterEgg() {
        buildFireworks();
        ui.easterEgg.hidden = false;
        ui.eggClose.focus();
      }

      function closeEasterEgg() {
        ui.easterEgg.hidden = true;
        ui.easterEggTrigger.focus();
      }

      function makeSnapshot() {
        return {
          prefs: clone(appState.prefs),
          selected: currentSelectionMap()
        };
      }

      function pushHistory() {
        appState.history.push(makeSnapshot());
        if (appState.history.length > 30) appState.history.shift();
        ui.undoButton.disabled = false;
      }

      function showToast(message) {
        const item = document.createElement("div");
        item.className = "toast";
        item.textContent = message;
        ui.toastStack.appendChild(item);
        setTimeout(() => item.remove(), 2600);
      }

      function markDirty(message = "Changes are pending. Apply keeps this schedule; Fill or Shuffle changes only unlocked subjects.") {
        appState.dirty = true;
        markSavedScheduleDirty();
        ui.generationStatus.textContent = message;
        updateFreshness();
        updateGenerateActions();
        updateSavedScheduleActions();
        renderSavedSchedules();
        renderPreferenceSummary();
        renderManualBuilder();
        renderAvailabilityManager();
        renderBoardEditor(currentCandidate());
        savePreferences();
      }

      function renderPreferenceSummary() {
        const freeDays = appState.prefs.freeDays.length
          ? appState.prefs.freeDays.map(day => day.slice(0, 3)).join(" + ")
          : "Auto · fewest class days";
        const lockLabels = Object.entries(appState.prefs.locks).map(([subject, section]) => `${subject} ${section}`);
        const effectiveStatuses = SUBJECTS.flatMap(subject => offerings[subject.code].map(option => {
          const key = offeringKey(subject.code, option.section);
          return [key, offeringStatus(appState.prefs, subject.code, option.section)];
        }));
        const fullLabels = effectiveStatuses
          .filter(([, status]) => status === "full")
          .map(([key]) => key.replace("|", " "));
        const unavailableLabels = effectiveStatuses
          .filter(([, status]) => status === "unavailable")
          .map(([key]) => key.replace("|", " "));
        const avoidLabels = effectiveStatuses
          .filter(([, status]) => status === "avoid")
          .map(([key]) => key.replace("|", " "));
        const riskLabels = Object.entries(appState.prefs.risks).map(([section, risk]) => `${section} (${risk})`);
        ui.preferenceSummary.innerHTML = `
          <div class="info-chip"><span>Protected days</span><strong title="${safeText(freeDays)}">${safeText(freeDays)}</strong></div>
          <div class="info-chip"><span>Time windows</span><strong>${appState.prefs.timeMode === "daily" ? "Per weekday" : "Grouped days"}</strong></div>
          <div class="info-chip"><span>Locked subjects</span><strong title="${safeText(lockLabels.join(", "))}">${lockLabels.length ? safeText(lockLabels.join(", ")) : "None"}</strong></div>
          <div class="info-chip"><span>Portal unavailable</span><strong title="${safeText(unavailableLabels.join(", "))}">${unavailableLabels.length ? safeText(unavailableLabels.join(", ")) : "None"}</strong></div>
          <div class="info-chip"><span>Full offerings</span><strong title="${safeText(fullLabels.join(", "))}">${fullLabels.length ? safeText(fullLabels.join(", ")) : "None"}</strong></div>
          <div class="info-chip"><span>Avoid offerings</span><strong title="${safeText(avoidLabels.join(", "))}">${avoidLabels.length ? safeText(avoidLabels.join(", ")) : "None"}</strong></div>
          <div class="info-chip"><span>Demand risk</span><strong title="${safeText(riskLabels.join(", "))}">${riskLabels.length ? safeText(riskLabels.join(", ")) : "None"}</strong></div>`;
        renderDayOffAdvisor();
      }

      let dayAdvisorCacheKey = "";
      let dayAdvisorCache = [];
      function renderDayOffAdvisor() {
        const hardStatus = Object.fromEntries(SUBJECTS.flatMap(subject => offerings[subject.code].map(option => {
          const key = offeringKey(subject.code, option.section);
          return [key, offeringIsBlocked(appState.prefs, subject.code, option.section) ? "blocked" : "usable"];
        })));
        const cacheKey = JSON.stringify({
          timeMode: appState.prefs.timeMode,
          groupedTimes: appState.prefs.groupedTimes,
          dailyTimes: appState.prefs.dailyTimes,
          locks: appState.prefs.locks,
          statuses: hardStatus
        });
        if (cacheKey !== dayAdvisorCacheKey) {
          dayAdvisorCacheKey = cacheKey;
          dayAdvisorCache = analyzeFreeDayFlexibility(appState.prefs);
        }

        const maxCount = Math.max(1, ...dayAdvisorCache.map(item => item.count));
        const recommended = dayAdvisorCache.find(item => item.count > 0) || null;
        ui.dayOffAdvisor.innerHTML = dayAdvisorCache.map(item => {
          const selected = appState.prefs.freeDays.length === 1 && appState.prefs.freeDays[0] === item.day;
          const isRecommended = recommended?.day === item.day;
          const width = item.count ? Math.max(7, Math.round((item.count / maxCount) * 100)) : 0;
          return `
            <div class="day-option ${isRecommended ? "recommended" : ""}">
              <div class="day-option-head">
                <strong>${item.day}${isRecommended ? " · Best flexibility" : ""}</strong>
                <span>${item.count.toLocaleString()} valid mix${item.count === 1 ? "" : "es"}</span>
              </div>
              <div class="day-option-bar" aria-hidden="true"><span style="width:${width}%"></span></div>
              <div class="day-option-actions">
                <small>${item.count ? `Can use as few as ${item.minClassDays} class days.` : "No complete schedule under current hard rules."}</small>
                <button class="compact-button" type="button" data-use-free-day="${item.day}" ${item.count ? "" : "disabled"}>${selected ? "Selected" : `Use ${item.day.slice(0,3)}`}</button>
              </div>
            </div>`;
        }).join("");
      }

      function updateFreshness() {
        const candidate = currentCandidate();
        const stale = appState.dirty && Boolean(candidate);
        const invalid = Boolean(candidate?.invalid);
        const freshnessState = !candidate ? "empty" : invalid ? "conflict" : stale ? "stale" : "current";
        ui.resultFreshness.dataset.state = freshnessState;
        ui.resultFreshness.textContent = {
          empty: "Empty",
          conflict: "Conflicts",
          stale: "Pending",
          current: "Current"
        }[freshnessState];
        ui.calendarShell.classList.toggle("stale", stale);
        ui.calendarShell.dataset.notice = invalid
          ? "This timetable is preserved, but it conflicts with one or more applied constraints."
          : "Changes are pending. Apply keeps these sections; Fill or Shuffle may change unlocked subjects.";
        const noNavigation = appState.ranked.length < 2 || stale;
        [ui.previousOption, ui.nextOption].forEach(button => {
          button.disabled = noNavigation;
        });
        ui.scheduleOption.disabled = !candidate || stale;
        updateGenerateActions();
      }

      function activeConstraintDetails() {
        const protectedDays = appState.prefs.freeDays.length
          ? appState.prefs.freeDays.join(", ")
          : "Auto: minimize total class days";
        const fullOfferings = Object.entries(appState.prefs.statuses)
          .filter(([, status]) => status === "full")
          .map(([key]) => key.replace("|", " "));
        const unavailableOfferings = Object.keys(PORTAL_UNAVAILABLE).map(key => key.replace("|", " "));
        const locks = Object.entries(appState.prefs.locks).map(([subject, section]) => `${subject} → ${section}`);
        return [
          `Protected days: ${protectedDays}`,
          `Time mode: ${appState.prefs.timeMode === "daily" ? "per weekday" : "grouped"}`,
          `Portal unavailable: ${unavailableOfferings.join(", ") || "none"}`,
          `Full offerings: ${fullOfferings.length ? fullOfferings.join(", ") : "none"}`,
          `Locks: ${locks.length ? locks.join(", ") : "none"}`
        ];
      }

      function renderPortalAvailabilitySummary() {
        const entries = Object.keys(PORTAL_UNAVAILABLE).map(key => {
          const [subjectCode, section] = key.split("|");
          return { subjectCode, section };
        });
        const bySection = entries.reduce((groups, entry) => {
          (groups[entry.section] ||= []).push(entry);
          return groups;
        }, {});
        const labels = Object.entries(bySection).map(([section, items]) => {
          if (items.length === SUBJECTS.length) return `${section}: all subjects`;
          return items.map(item => {
            const subject = SUBJECTS.find(candidate => candidate.code === item.subjectCode);
            return `${item.subjectCode} ${subject?.short || ""} · ${section}`.trim();
          }).join(", ");
        });
        ui.portalAvailabilitySummary.innerHTML = `
          <strong>Portal availability applied</strong>
          ${labels.map(label => `<span>${safeText(label)}</span>`).join("")}
          <small>These choices are excluded from schedules and backups.</small>`;
      }

      function createCalendar(candidate) {
        const bySubject = Object.fromEntries(candidate.selection.map(item => [item.subject, item]));
        const active = new Set(candidate.metrics.activeDays);
        let html = '<div class="calendar" aria-label="Weekly timetable for the selected schedule">';
        html += '<div class="calendar-corner"></div>';
        DAYS.forEach((day, index) => {
          html += `<div class="day-head ${active.has(day) ? "" : "free"}" style="grid-column:${index + 2};grid-row:1">${day.slice(0,3)}${active.has(day) ? "" : " · FREE"}</div>`;
        });
        for (let hour = 7; hour < 21; hour++) {
          const row = hour - 5;
          html += `<div class="time-label" style="grid-column:1;grid-row:${row}">${displayHour(hour).replace(":00 "," ")}</div>`;
          DAYS.forEach((day, index) => {
            html += `<div class="grid-cell" style="grid-column:${index + 2};grid-row:${row}"></div>`;
          });
        }

        function meetingBlock(subject, offering, meeting, extraClass = "") {
          const col = DAYS.indexOf(meeting.day) + 2;
          const rowStart = meeting.start - 5;
          const rowEnd = meeting.end - 5;
          return `
            <button class="class-block ${subject.key} ${extraClass}" type="button"
              data-subject="${subject.code}" data-section="${offering.section}"
              style="grid-column:${col};grid-row:${rowStart}/${rowEnd}"
              aria-label="${subject.code} ${safeText(subject.name)} ${offering.section}, ${safeText(displayMeeting(meeting))}. Click to customize."
              title="Click to customize ${subject.code} · ${safeText(subject.name)}">
              <strong>${safeText(subject.short)}</strong>
              <span class="class-course">${subject.code} · ${safeText(offering.section)}</span>
              <span>${safeText(displayMeetingTime(meeting))}</span>
              <span class="class-meta">${safeText(meeting.room)}</span>
            </button>`;
        }

        for (const subject of SUBJECTS) {
          const selected = bySubject[subject.code];
          if (!selected) continue;
          for (const meeting of selected.meetings) {
            html += meetingBlock(subject, selected, meeting, appState.prefs.locks[subject.code] ? "locked" : "");
          }
        }
        return `<div class="board-hover-card" id="boardHoverCard" hidden></div>${html}</div>`;
      }

      function renderMetrics(candidate) {
        if (!candidate) {
          ui.scheduleMetrics.innerHTML = "";
          return;
        }
        if (candidate.partial) {
          const remaining = SUBJECTS.length - candidate.selection.length;
          const freeDays = candidate.metrics.freeAll.join(", ") || "Not known yet";
          ui.scheduleMetrics.innerHTML = `
            <div class="mini-metric"><span>Manual choices</span><strong>${candidate.selection.length} of ${SUBJECTS.length}</strong></div>
            <div class="mini-metric"><span>Still needed</span><strong>${remaining} subject${remaining === 1 ? "" : "s"}</strong></div>
            <div class="mini-metric"><span>Current free days</span><strong title="${safeText(freeDays)}">${safeText(freeDays)}</strong></div>
            <div class="mini-metric"><span>Locked</span><strong>${Object.keys(appState.prefs.locks).length}</strong></div>`;
          return;
        }
        const freeDays = candidate.metrics.freeAll.join(", ");
        ui.scheduleMetrics.innerHTML = `
          <div class="mini-metric"><span>Free days</span><strong title="${safeText(freeDays)}">${safeText(freeDays)}</strong></div>
          <div class="mini-metric"><span>Fallback choices</span><strong>${candidate.totalBackups} total · min ${candidate.minBackups}</strong></div>
          <div class="mini-metric"><span>Class days</span><strong>${candidate.metrics.classDays} · ${candidate.metrics.gapHours}h gaps</strong></div>
          <div class="mini-metric"><span>Avoided picks</span><strong>${candidate.metrics.avoidedPicks || "None"}</strong></div>`;
      }

      function priorityItems(candidate) {
        return [...SUBJECTS]
          .map(subject => {
            const selected = candidate.selection.find(item => item.subject === subject.code);
            const backups = candidate.fallbackMap[subject.code].length;
            const risk = sectionRisk(selected.section, appState.prefs);
            return { subject, selected, backups, risk, priority: risk * 3 + (10 - backups) * 2 };
          })
          .sort((a,b) => b.priority - a.priority);
      }

      function renderGuidance(candidate) {
        if (!candidate) {
          ui.guidanceContent.innerHTML = '<div class="insight-item"><strong>No schedule yet</strong><span>Choose sections manually or press Generate to build a complete timetable.</span></div>';
          return;
        }
        if (candidate.partial) {
          const remaining = SUBJECTS.length - candidate.selection.length;
          ui.guidanceContent.innerHTML = `
            <div class="insight-item">
              <strong>${remaining} subject${remaining === 1 ? "" : "s"} still needed</strong>
              <span>Your manual choices are locked. Press Fill remaining to complete the timetable without replacing them.</span>
            </div>`;
          return;
        }
        const rankingNote = `
          <div class="insight-item">
            <strong>How this schedule was ranked</strong>
            <span>The optimizer first avoids every section marked Avoid when possible. ${appState.prefs.freeDays.length ? "Your checked free days are enforced as hard rules." : "In Auto, it then minimizes total class days."} Among equally eligible schedules, it protects the subject with the fewest safe replacements, then considers total fallbacks, free days, demand risk, and gaps.</span>
          </div>`;
        ui.guidanceContent.innerHTML = rankingNote + priorityItems(candidate).map((item, index) => {
          const fallbacks = candidate.fallbackMap[item.subject.code];
          const fallbackText = fallbacks.length
            ? `Safe swaps: ${fallbacks.slice(0,4).map(option => option.section).join(", ")}${fallbacks.length > 4 ? "…" : ""}`
            : "No one-subject swap preserves all current rules.";
          const descriptor = item.backups === candidate.minBackups
            ? "Fragile—enroll this choice early."
            : item.backups === candidate.maxBackups
              ? "Malleable—safe to adjust later."
              : `${item.backups} clean replacements remain.`;
          return `
            <div class="insight-item">
              <strong>${index + 1}. ${safeText(item.subject.short)} · ${item.selected.section}</strong>
              <span>${safeText(descriptor)} ${safeText(fallbackText)}</span>
            </div>`;
        }).join("");
      }

      function renderOptionControls() {
        const candidate = currentCandidate();
        ui.scheduleOption.innerHTML = appState.ranked.length
          ? appState.ranked.map((item, index) =>
              `<option value="${index}" ${index === appState.selectedIndex ? "selected" : ""}>${item.partial ? `Manual · ${item.selection.length}/${SUBJECTS.length}` : item.custom ? "Custom" : `Option ${index + 1}`} · ${item.metrics.freeAll.length} free days</option>`
            ).join("")
          : '<option>No schedule yet</option>';
        const noNavigation = appState.ranked.length < 2;
        [ui.previousOption, ui.nextOption].forEach(button => {
          button.disabled = noNavigation;
        });
        ui.scheduleOption.disabled = !candidate || appState.dirty;
      }

      function availabilityLabel(state) {
        return {
          unavailable: "Portal unavailable",
          full: "Full",
          conflict: "Conflict",
          locked: "Locked",
          constraint: "Constraint",
          avoid: "Avoid",
          available: "Available"
        }[state] || "Unavailable";
      }

      function availabilityReason(availability) {
        if (availability.reasons.length) {
          return availability.reasons.map(issue => issue.message).join(" ");
        }
        return availability.state === "avoid"
          ? "Selectable, but marked Avoid and not recommended as a first choice."
          : "Selectable under every active constraint.";
      }

      function statusDisplayName(status) {
        return {
          available: "Available",
          avoid: "Avoid",
          full: "Full",
          unavailable: "Unavailable"
        }[status] || status;
      }

      function initializeAvailabilityManager() {
        if (!ui.availabilityScope.value) ui.availabilityScope.value = "course";
        if (!ui.availabilityStatus.value) ui.availabilityStatus.value = "full";
        ui.availabilitySection.innerHTML = SECTIONS.map(section => `<option value="${section}">${section}</option>`).join("");
        ui.availabilitySubject.innerHTML = SUBJECTS.map(subject =>
          `<option value="${subject.code}">${subject.code} · ${safeText(subject.short)}</option>`
        ).join("");
        if (!SECTIONS.includes(ui.availabilitySection.value)) ui.availabilitySection.value = SECTIONS[0];
        if (!SUBJECTS.some(subject => subject.code === ui.availabilitySubject.value)) ui.availabilitySubject.value = SUBJECTS[0].code;
        renderAvailabilityManager();
      }

      function renderAvailabilityManager() {
        const scope = ui.availabilityScope.value || "course";
        const section = ui.availabilitySection.value || SECTIONS[0];
        const subjectCode = ui.availabilitySubject.value || SUBJECTS[0].code;
        const selectedKey = offeringKey(subjectCode, section);
        const portalProtected = scope === "course" && Boolean(PORTAL_UNAVAILABLE[selectedKey]);
        const editableInBlock = SUBJECTS.filter(subject => !PORTAL_UNAVAILABLE[offeringKey(subject.code, section)]).length;
        ui.availabilitySubjectRow.hidden = scope === "block";
        if (portalProtected) ui.availabilityStatus.value = "unavailable";
        ui.availabilityStatus.disabled = portalProtected;
        ui.applyAvailability.disabled = portalProtected || (scope === "block" && editableInBlock === 0);
        ui.applyAvailability.textContent = portalProtected
          ? "Recorded by portal"
          : scope === "block"
            ? `Apply to ${editableInBlock} editable course${editableInBlock === 1 ? "" : "s"}`
            : "Apply to course";

        const portalEntries = Object.keys(PORTAL_UNAVAILABLE).map(key => {
          const [course, block] = key.split("|");
          return { course, block };
        });
        const portalByBlock = portalEntries.reduce((groups, entry) => {
          (groups[entry.block] ||= []).push(entry.course);
          return groups;
        }, {});
        const portalMarkup = Object.entries(portalByBlock).map(([block, courses]) => {
          const label = courses.length === SUBJECTS.length
            ? `${block} · All courses`
            : courses.map(course => `${course} · ${block}`).join(", ");
          return `<div class="availability-rule portal"><span><strong>${safeText(label)}</strong><small>Recorded from FEU portal</small></span><em>Portal unavailable</em><span class="rule-pinned">Pinned</span></div>`;
        }).join("");

        const userEntries = Object.entries(appState.prefs.statuses)
          .filter(([key, status]) => status !== "available" && !PORTAL_UNAVAILABLE[key])
          .map(([key, status]) => {
            const [course, block] = key.split("|");
            return { key, course, block, status };
          });
        const grouped = userEntries.reduce((groups, entry) => {
          const key = `${entry.block}|${entry.status}`;
          (groups[key] ||= []).push(entry);
          return groups;
        }, {});
        const userMarkup = Object.values(grouped).flatMap(entries => {
          const blockEditableCount = SUBJECTS.filter(subject => !PORTAL_UNAVAILABLE[offeringKey(subject.code, entries[0].block)]).length;
          if (entries.length === blockEditableCount) {
            const { block, status } = entries[0];
            return [`<div class="availability-rule" data-status="${status}"><span><strong>${block} · Entire editable block</strong><small>Applies to ${entries.length} courses</small></span><em>${statusDisplayName(status)}</em><button type="button" data-clear-block="${block}">Remove</button></div>`];
          }
          return entries.map(entry => {
            const subject = SUBJECTS.find(item => item.code === entry.course);
            return `<div class="availability-rule" data-status="${entry.status}"><span><strong>${entry.course} · ${entry.block}</strong><small>${safeText(subject?.short || entry.course)}</small></span><em>${statusDisplayName(entry.status)}</em><button type="button" data-clear-offering="${entry.key}">Remove</button></div>`;
          });
        }).join("");
        ui.availabilityRules.innerHTML = `
          <div class="availability-rules-head"><strong>Current availability rules</strong><span>${portalEntries.length + userEntries.length} affected offering${portalEntries.length + userEntries.length === 1 ? "" : "s"}</span></div>
          ${portalMarkup}${userMarkup || '<div class="availability-rules-empty">No personal Full, Unavailable, or Avoid rules yet.</div>'}`;
      }

      function renderBoardEditor(candidate) {
        const subjectCode = appState.activeBoardSubject;
        const subject = SUBJECTS.find(item => item.code === subjectCode);
        const selected = candidate?.selection.find(item => item.subject === subjectCode);
        if (!subject || !selected) {
          ui.boardEditor.hidden = true;
          ui.boardEditor.innerHTML = "";
          return;
        }

        const locked = appState.prefs.locks[subjectCode] === selected.section;
        const alternatives = compatibleAlternatives(candidate, subjectCode, appState.prefs);
        const status = offeringStatus(appState.prefs, subjectCode, selected.section);
        const portalUnavailable = Boolean(PORTAL_UNAVAILABLE[offeringKey(subjectCode, selected.section)]);
        const selectionMap = currentSelectionMap(candidate);
        const blockedChoices = offerings[subjectCode]
          .filter(option => option.section !== selected.section)
          .map(option => ({
            option,
            availability: manualOptionAvailability(selectionMap, subjectCode, option.section, appState.prefs)
          }))
          .filter(item => !item.availability.allowed);
        ui.boardEditor.hidden = false;
        ui.boardEditor.innerHTML = `
          <div class="board-editor-head">
            <div class="board-editor-title">
              <span class="subject-dot ${subject.key}"></span>
              <div><strong>${safeText(subject.short)}</strong><span>${subject.code} · editing on the schedule</span></div>
            </div>
            <button class="mini-icon" type="button" data-board-action="close" aria-label="Close class editor">×</button>
          </div>
          <div class="board-editor-current">
            <strong>${selected.section}</strong>
            ${selected.meetings.map(meeting => safeText(`${displayMeeting(meeting)} · ${meeting.room}`)).join("<br>")}
          </div>
          <div class="section-picker">
            <button class="mini-icon" type="button" data-board-action="previous" ${locked || !alternatives.length ? "disabled" : ""}>←</button>
            <select data-board-action="choose" ${locked ? "disabled" : ""} aria-label="Section for ${subject.code}">
              ${[selected, ...alternatives].map(option => `<option value="${option.section}" ${selected.section === option.section ? "selected" : ""}>${option.section} · ${option.meetings.map(displayMeeting).join(", ")}</option>`).join("")}
            </select>
            <button class="mini-icon" type="button" data-board-action="next" ${locked || !alternatives.length ? "disabled" : ""}>→</button>
          </div>
          <div class="board-editor-actions">
            <button class="compact-button" type="button" data-board-action="lock" ${portalUnavailable ? "disabled" : ""}>${locked ? "Unlock" : "Lock"}</button>
            <button class="compact-button" type="button" data-board-action="avoid" ${portalUnavailable ? "disabled" : ""}>${status === "avoid" ? "Make available" : "Avoid"}</button>
            <button class="compact-button" type="button" data-board-action="full" ${portalUnavailable ? "disabled" : ""}>Mark Full</button>
            <button class="compact-button" type="button" data-board-action="unavailable" ${portalUnavailable ? "disabled" : ""}>Mark unavailable</button>
          </div>
          ${blockedChoices.length ? `
            <div class="board-blocked-list">
              <strong>Unavailable sections</strong>
              ${blockedChoices.map(item => `
                <span data-state="${item.availability.state}" title="${safeText(availabilityReason(item.availability))}">
                  ${item.option.section} · ${availabilityLabel(item.availability.state)}
                </span>`).join("")}
            </div>` : ""}
          <p class="board-editor-note">${alternatives.length} compatible one-subject swap${alternatives.length === 1 ? "" : "s"}. Changes appear immediately. Full means no seats; Unavailable means the portal will not let you choose that offering.</p>`;
      }

      function renderManualBuilder(candidate = currentCandidate()) {
        if (appState.manualDraft === null) {
          appState.manualDraft = currentSelectionMap(candidate);
        }
        const result = validateManualSelection(appState.manualDraft, appState.prefs);
        const groupNames = {
          schedule: "Schedule conflict",
          section: "Section rule",
          time: "Allowed time",
          day: "Protected day"
        };
        const issueMarkup = [
          ...(result.missing.length ? [`Missing: ${result.missing.join(", ")}.`] : []),
          ...result.issues.map(issue => `${groupNames[issue.group] || "Constraint"}: ${issue.message}`)
        ];
        const statusClass = result.valid ? "valid" : result.issues.length ? "invalid" : "incomplete";
        const heading = result.valid
          ? "Current schedule is valid"
          : `${result.missing.length ? `${result.missing.length} subject${result.missing.length === 1 ? "" : "s"} needed` : "All subjects selected"}${result.issues.length ? ` · ${result.issues.length} blocked rule${result.issues.length === 1 ? "" : "s"}` : ""}`;

        ui.manualBuilder.innerHTML = SUBJECTS.map(subject => {
          const selectedSection = appState.manualDraft[subject.code] || "";
          const selectedOffering = offerings[subject.code].find(option => option.section === selectedSection);
          const open = appState.manualOpenSubject === subject.code;
          const subjectIssues = result.issues.filter(issue => issue.subjects.includes(subject.code));
          const locked = Boolean(appState.prefs.locks[subject.code]);
          return `
            <section class="manual-subject ${subjectIssues.length ? "has-issue" : ""}">
              <div class="manual-subject-head">
                <button class="manual-subject-toggle" type="button" data-manual-toggle="${subject.code}" aria-expanded="${open}" aria-label="${subject.code} ${safeText(subject.name)}">
                  <span class="subject-dot ${subject.key}"></span>
                  <span class="manual-subject-name"><strong>${safeText(subject.name)}</strong><small>${subject.code}</small></span>
                  <span class="manual-subject-selection">
                    <strong>${selectedOffering ? selectedOffering.section : "Not selected"}</strong>
                    <small>${subjectIssues.length ? `${subjectIssues.length} issue${subjectIssues.length === 1 ? "" : "s"}` : selectedOffering ? "Fits current rules" : "Choose a section"}</small>
                  </span>
                  <span class="manual-chevron">⌄</span>
                </button>
                <button class="manual-lock ${locked ? "active" : ""}" type="button" data-manual-lock="${subject.code}"
                  title="${locked ? `Unlock ${subject.code}` : `Lock ${subject.code} to ${selectedSection || "its selected section"}`}"
                  ${selectedOffering ? "" : "disabled"}>${locked ? "▣" : "▢"}</button>
              </div>
              ${open ? `
                <div class="manual-options" aria-label="${subject.code} section choices">
                  ${offerings[subject.code].map(option => {
                    const availability = manualOptionAvailability(appState.manualDraft, subject.code, option.section, appState.prefs);
                    const selected = selectedSection === option.section;
                    const status = offeringStatus(appState.prefs, subject.code, option.section);
                    const reason = availabilityReason(availability);
                    return `
                      <div class="manual-option-shell ${selected ? "selected" : ""}" data-state="${availability.state}">
                        <button class="manual-option" type="button"
                          data-manual-subject="${subject.code}" data-manual-section="${option.section}"
                          aria-pressed="${selected}" title="${safeText(reason)}"
                          ${!availability.allowed || selected ? "disabled" : ""}>
                          <span><strong>${option.section}</strong><em>${selected ? "Selected" : availabilityLabel(availability.state)}</em></span>
                          ${meetingRowsMarkup(option.meetings)}
                          <small class="manual-option-reason">${safeText(reason)}</small>
                        </button>
                        <label class="offering-status-control">
                          <span><strong>Availability</strong><small>${subject.code} · ${safeText(subject.short)} · ${option.section}</small></span>
                          <select data-offering-status="${subject.code}" data-section="${option.section}" aria-label="${subject.code} ${safeText(subject.name)} ${option.section} availability" ${PORTAL_UNAVAILABLE[offeringKey(subject.code, option.section)] ? "disabled title=\"Recorded from the FEU portal screenshot\"" : ""}>
                            ${[["available", "Available"], ["avoid", "Avoid"], ["full", "Full"], ["unavailable", "Unavailable"]].map(([value, label]) =>
                              `<option value="${value}" ${status === value ? "selected" : ""}>${label}</option>`
                            ).join("")}
                          </select>
                        </label>
                      </div>`;
                  }).join("")}
                </div>` : ""}
            </section>`;
        }).join("") + `
          <div class="manual-validation ${statusClass}" role="status">
            <strong>${safeText(heading)}</strong>
            ${result.valid
              ? "<span>Every selected offering fits the protected days, allowed times, availability, locks, and each other.</span>"
              : `<ul>${issueMarkup.slice(0, 8).map(issue => `<li>${safeText(issue)}</li>`).join("")}${issueMarkup.length > 8 ? `<li>${issueMarkup.length - 8} more issue(s)</li>` : ""}</ul>`}
          </div>`;
      }

      function selectedOfferingsFromMap(selectionMap) {
        return SUBJECTS.flatMap(subject => {
          const section = selectionMap?.[subject.code];
          const option = offerings[subject.code].find(item => item.section === section);
          return option ? [{ subject: subject.code, ...option }] : [];
        });
      }

      function savedScheduleSummary(record) {
        const selected = selectedOfferingsFromMap(record.selection);
        const classDays = new Set(selected.flatMap(item => item.meetings.map(meeting => meeting.day))).size;
        return `${selected.length} of ${SUBJECTS.length} subjects · ${classDays} class day${classDays === 1 ? "" : "s"}`;
      }

      function formatSavedDate(value) {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "Saved locally";
        return `Updated ${date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
      }

      function renderSavedSchedules() {
        const latest = readLatestSchedule();
        const latestMarkup = latest ? `
          <article class="saved-schedule-item latest" data-saved-id="latest-schedule">
            <div class="saved-schedule-heading">
              <strong>Latest schedule</strong>
              <span class="saved-version-badge">Auto-cached</span>
            </div>
            <p>${safeText(savedScheduleSummary(latest))}</p>
            <small>${safeText(formatSavedDate(latest.updatedAt))}</small>
            <div class="saved-schedule-actions">
              <button type="button" data-saved-action="latest">Load previous</button>
            </div>
          </article>` : "";
        if (!appState.savedSchedules.length) {
          ui.savedScheduleList.innerHTML = latestMarkup + `
            <div class="saved-schedule-empty">
              <strong>No saved versions yet</strong>
              <span>${latest ? "The latest schedule is cached automatically. Press Save above the timetable for named versions." : "Build a schedule, then press Save above the timetable."}</span>
            </div>`;
          return;
        }
        ui.savedScheduleList.innerHTML = latestMarkup + appState.savedSchedules.map(record => {
          const active = record.id === appState.activeSavedId;
          return `
            <article class="saved-schedule-item ${active ? "active" : ""}" data-saved-id="${safeText(record.id)}">
              <div class="saved-schedule-heading">
                <input class="saved-schedule-name" type="text" value="${safeText(record.name)}"
                  data-saved-name="${safeText(record.id)}" maxlength="80" aria-label="Saved schedule name">
                ${active ? `<span class="saved-version-badge">${appState.savedDirty ? "Edited" : "Open"}</span>` : ""}
              </div>
              <p>${safeText(savedScheduleSummary(record))}</p>
              <small>${safeText(formatSavedDate(record.updatedAt))}</small>
              <div class="saved-schedule-actions">
                <button type="button" data-saved-action="open" data-saved-id="${safeText(record.id)}">${active ? "Reload" : "Open"}</button>
                <button type="button" data-saved-action="copy" data-saved-id="${safeText(record.id)}">Copy</button>
                <button type="button" data-saved-action="png" data-saved-id="${safeText(record.id)}">PNG</button>
                <button class="danger" type="button" data-saved-action="delete" data-saved-id="${safeText(record.id)}">Delete</button>
              </div>
            </article>`;
        }).join("");
      }

      function updateSavedScheduleActions() {
        const candidate = currentCandidate();
        const active = activeSavedSchedule();
        ui.saveScheduleButton.disabled = !candidate;
        ui.downloadScheduleButton.disabled = !candidate;
        ui.saveScheduleButton.textContent = active
          ? appState.savedDirty ? "Update saved" : "Saved"
          : "Save";
        ui.saveScheduleButton.title = active
          ? `Update ${active.name} with the timetable currently on screen`
          : "Save this timetable as a new local version";
        ui.downloadScheduleButton.title = candidate
          ? "Download the timetable currently on screen as a PNG image"
          : "Build a schedule before downloading an image";
      }

      function saveCurrentSchedule() {
        const candidate = currentCandidate();
        if (!candidate) {
          showToast("Build a schedule before saving a version.");
          return;
        }
        const selection = currentSelectionMap(candidate);
        const now = new Date().toISOString();
        const active = activeSavedSchedule();
        if (active) {
          active.selection = { ...selection };
          active.prefs = savedPreferenceSnapshot();
          active.updatedAt = now;
          showToast(`${active.name} updated.`);
        } else {
          const record = {
            id: newSavedScheduleId(),
            name: nextSavedScheduleName(),
            createdAt: now,
            updatedAt: now,
            selection: { ...selection },
            prefs: savedPreferenceSnapshot()
          };
          appState.savedSchedules.unshift(record);
          appState.activeSavedId = record.id;
          showToast(`${record.name} saved on this device.`);
        }
        appState.savedDirty = false;
        persistSavedSchedules();
        renderSavedSchedules();
        updateSavedScheduleActions();
      }

      function restoreSavedPreferences(snapshot = {}) {
        const defaults = defaultPreferences();
        const currentLayout = {
          collapsed: appState.prefs.collapsed,
          panelHeights: appState.prefs.panelHeights
        };
        appState.prefs = {
          ...defaults,
          ...currentLayout,
          freeDays: Array.isArray(snapshot.freeDays)
            ? snapshot.freeDays.filter(day => FREE_DAY_CHOICES.includes(day))
            : defaults.freeDays,
          timeMode: snapshot.timeMode === "daily" ? "daily" : "grouped",
          groupedTimes: {
            tf: { ...defaults.groupedTimes.tf, ...(snapshot.groupedTimes?.tf || {}) },
            other: { ...defaults.groupedTimes.other, ...(snapshot.groupedTimes?.other || {}) }
          },
          dailyTimes: Object.fromEntries(DAYS.map(day => [
            day,
            { ...defaults.dailyTimes[day], ...(snapshot.dailyTimes?.[day] || {}) }
          ])),
          risks: { ...(snapshot.risks || defaults.risks) },
          statuses: enforcePortalAvailability({ ...defaults.statuses, ...(snapshot.statuses || {}) }),
          locks: { ...(snapshot.locks || {}) }
        };
      }

      function loadLatestSchedule() {
        const latest = readLatestSchedule();
        if (!latest) {
          showToast("No previous complete schedule has been cached yet.");
          return;
        }
        if (currentCandidate()) pushHistory();
        restoreSavedPreferences(latest.prefs);
        const selection = validSavedSelection(latest.selection);
        const result = validateManualSelection(selection, appState.prefs);
        syncCandidateFromDraft(selection, result.issues.length > 0);
        appState.prefs.lastSelection = { ...selection };
        appState.activeSavedId = null;
        appState.savedDirty = false;
        appState.activeBoardSubject = null;
        appState.manualOpenSubject = null;
        appState.dirty = false;
        appState.generationAttempted = false;
        syncPreferenceControls();
        initPanels();
        savePreferences();
        renderApp();
        showToast(result.valid ? "Latest schedule loaded." : "Latest schedule loaded; review its highlighted conflicts.");
      }

      function openSavedSchedule(id) {
        const record = appState.savedSchedules.find(item => item.id === id);
        if (!record) return;
        if (currentCandidate()) pushHistory();
        restoreSavedPreferences(record.prefs);
        const selection = validSavedSelection(record.selection);
        syncCandidateFromDraft(selection);
        appState.prefs.lastSelection = { ...selection };
        appState.activeSavedId = record.id;
        appState.savedDirty = false;
        appState.activeBoardSubject = null;
        appState.manualOpenSubject = null;
        appState.dirty = false;
        appState.generationAttempted = false;
        syncPreferenceControls();
        initPanels();
        savePreferences();
        renderApp();
        showToast(`${record.name} opened for editing.`);
      }

      function copySavedSchedule(id) {
        const source = appState.savedSchedules.find(item => item.id === id);
        if (!source) return;
        const now = new Date().toISOString();
        const copy = {
          ...clone(source),
          id: newSavedScheduleId(),
          name: `${source.name} copy`.slice(0, 80),
          createdAt: now,
          updatedAt: now
        };
        appState.savedSchedules.unshift(copy);
        persistSavedSchedules();
        openSavedSchedule(copy.id);
        showToast(`${copy.name} created as an independent version.`);
      }

      function deleteSavedSchedule(id) {
        const record = appState.savedSchedules.find(item => item.id === id);
        if (!record) return;
        const approved = typeof globalThis.confirm === "function"
          ? globalThis.confirm(`Delete "${record.name}"? The timetable on screen will stay open.`)
          : true;
        if (!approved) return;
        appState.savedSchedules = appState.savedSchedules.filter(item => item.id !== id);
        if (appState.activeSavedId === id) {
          appState.activeSavedId = null;
          appState.savedDirty = false;
        }
        persistSavedSchedules();
        renderSavedSchedules();
        updateSavedScheduleActions();
        showToast(`${record.name} deleted from saved versions.`);
      }

      function renameSavedSchedule(id, name) {
        const record = appState.savedSchedules.find(item => item.id === id);
        if (!record) return;
        const trimmed = String(name || "").trim();
        if (!trimmed) {
          renderSavedSchedules();
          showToast("A saved schedule needs a name.");
          return;
        }
        record.name = trimmed.slice(0, 80);
        record.updatedAt = new Date().toISOString();
        persistSavedSchedules();
        renderSavedSchedules();
        updateSavedScheduleActions();
      }

      function roundedRect(context, x, y, width, height, radius) {
        const r = Math.min(radius, width / 2, height / 2);
        context.beginPath();
        context.moveTo(x + r, y);
        context.arcTo(x + width, y, x + width, y + height, r);
        context.arcTo(x + width, y + height, x, y + height, r);
        context.arcTo(x, y + height, x, y, r);
        context.arcTo(x, y, x + width, y, r);
        context.closePath();
      }

      function fitCanvasText(context, text, maxWidth) {
        let output = String(text);
        while (output.length > 3 && context.measureText(output).width > maxWidth) {
          output = `${output.slice(0, -2)}…`;
        }
        return output;
      }

      function downloadSchedulePng(selectionMap = currentSelectionMap(), scheduleName = activeSavedSchedule()?.name || "FEU Tech Schedule") {
        const selected = selectedOfferingsFromMap(selectionMap);
        if (!selected.length) {
          showToast("Build a schedule before downloading an image.");
          return;
        }
        const canvas = document.createElement("canvas");
        canvas.width = 1600;
        canvas.height = 1080;
        const context = canvas.getContext?.("2d");
        if (!context) {
          showToast("This browser cannot create a schedule image.");
          return;
        }

        const colors = {
          foreign: ["#f5d77d", "#5d4300"],
          social: ["#e8909b", "#5a1620"],
          environment: ["#8fb8ee", "#16375f"],
          enterprise: ["#a8d58d", "#244f1a"],
          architecture: ["#b9a0e9", "#35205f"],
          elective: ["#efb1df", "#5a1f4d"]
        };
        const left = 112;
        const top = 190;
        const gridWidth = 1430;
        const gridHeight = 800;
        const dayWidth = gridWidth / DAYS.length;
        const hourHeight = gridHeight / 14;

        context.fillStyle = "#f6f3fb";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = "#211a31";
        context.font = "800 52px system-ui, sans-serif";
        context.fillText(fitCanvasText(context, scheduleName, 1120), 70, 78);
        context.fillStyle = "#70667f";
        context.font = "600 24px system-ui, sans-serif";
        context.fillText("FEU Tech Schedule Optimizer · 1st Term, SY 2026–2027", 72, 120);
        context.textAlign = "right";
        context.fillText(`${selected.length} of ${SUBJECTS.length} subjects`, 1530, 80);
        context.fillText(`Exported ${new Date().toLocaleDateString()}`, 1530, 118);
        context.textAlign = "left";

        context.fillStyle = "#ffffff";
        roundedRect(context, 48, 154, 1504, 872, 28);
        context.fill();
        context.strokeStyle = "#ded8e8";
        context.lineWidth = 2;
        context.stroke();

        context.fillStyle = "#f0ebf7";
        context.fillRect(left, top, gridWidth, 54);
        context.strokeStyle = "#ddd6e8";
        context.lineWidth = 1;
        for (let index = 0; index <= DAYS.length; index++) {
          const x = left + dayWidth * index;
          context.beginPath();
          context.moveTo(x, top);
          context.lineTo(x, top + 54 + gridHeight);
          context.stroke();
        }
        for (let hour = 0; hour <= 14; hour++) {
          const y = top + 54 + hourHeight * hour;
          context.beginPath();
          context.moveTo(left, y);
          context.lineTo(left + gridWidth, y);
          context.stroke();
        }

        context.fillStyle = "#3a304b";
        context.font = "800 22px system-ui, sans-serif";
        context.textAlign = "center";
        DAYS.forEach((day, index) => {
          context.fillText(day, left + dayWidth * index + dayWidth / 2, top + 35);
        });
        context.textAlign = "right";
        context.font = "700 17px system-ui, sans-serif";
        context.fillStyle = "#766b83";
        for (let hour = 7; hour <= 21; hour++) {
          const y = top + 54 + (hour - 7) * hourHeight;
          context.fillText(displayHour(hour), left - 14, y + 6);
        }
        context.textAlign = "left";

        selected.forEach(item => {
          const subject = SUBJECTS.find(entry => entry.code === item.subject);
          item.meetings.forEach(meeting => {
            const dayIndex = DAYS.indexOf(meeting.day);
            if (dayIndex < 0) return;
            const x = left + dayWidth * dayIndex + 7;
            const y = top + 54 + (meeting.start - 7) * hourHeight + 5;
            const width = dayWidth - 14;
            const height = Math.max(42, (meeting.end - meeting.start) * hourHeight - 10);
            const [fill, ink] = colors[subject?.key] || ["#d8d0e6", "#312840"];
            context.fillStyle = fill;
            roundedRect(context, x, y, width, height, 13);
            context.fill();
            context.strokeStyle = `${ink}33`;
            context.stroke();
            context.save();
            context.beginPath();
            context.rect(x + 9, y + 7, width - 18, height - 14);
            context.clip();
            context.fillStyle = ink;
            context.font = "800 19px system-ui, sans-serif";
            context.fillText(fitCanvasText(context, subject?.short || item.subject, width - 20), x + 12, y + 28);
            context.font = "700 16px system-ui, sans-serif";
            context.fillText(`${item.subject} · ${item.section}`, x + 12, y + 51);
            context.font = "600 14px system-ui, sans-serif";
            context.fillText(`${displayMeetingTime(meeting)} · ${meeting.room}`, x + 12, y + 72);
            context.restore();
          });
        });

        context.fillStyle = "#756b82";
        context.font = "600 16px system-ui, sans-serif";
        context.fillText("Generated offline. Verify enrollment availability in the official FEU Tech portal.", 70, 1052);

        const filename = `${String(scheduleName).trim().replace(/[<>:"/\\|?*]+/g, "-") || "FEU-Tech-Schedule"}.png`;
        canvas.toBlob(blob => {
          if (!blob) {
            showToast("The schedule image could not be created.");
            return;
          }
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 800);
          showToast(`${filename} downloaded.`);
        }, "image/png");
      }

      function renderApp() {
        const candidate = currentCandidate();
        if (candidate) cacheLatestSchedule(candidate);
        updateLatestScheduleAction();
        renderPortalAvailabilitySummary();
        renderAvailabilityManager();
        renderOptionControls();
        renderMetrics(candidate);
        renderGuidance(candidate);
        renderManualBuilder(candidate);
        renderSavedSchedules();
        updateSavedScheduleActions();

        if (!candidate) {
          if (appState.generationAttempted) {
            ui.scheduleTitle.textContent = "No complete schedule found";
            ui.scheduleSubtitle.textContent = "The active hard constraints cannot all be satisfied.";
            ui.calendarShell.innerHTML = `
              <div class="empty-stage"><div>
                <span class="empty-eyebrow">No valid result</span>
                <h2>No schedule matches every active rule</h2>
                <p>Try unchecking a free day, widening a time window, unlocking a subject, or changing a Full section to Available.</p>
                <div class="insight-list" style="margin-top:14px;text-align:left">
                  ${activeConstraintDetails().map(detail => `<div class="insight-item"><span>${safeText(detail)}</span></div>`).join("")}
                </div>
              </div></div>`;
          } else {
            ui.scheduleTitle.textContent = "Build your schedule";
            ui.scheduleSubtitle.textContent = "Start manually or generate a complete timetable.";
            ui.calendarShell.innerHTML = `
              <div class="empty-stage"><div>
                <span class="empty-eyebrow">Start empty</span>
                <h2>Choose your path</h2>
                <p>Generate uses your current constraints. Manual mode clears day and time rules first. Load previous restores only when you ask for it.</p>
                <div class="empty-paths">
                  <button class="empty-path" type="button" data-empty-action="manual">
                    <strong>Choose manually</strong>
                    <span>Clear day/time constraints, then pick sections yourself</span>
                  </button>
                  <button class="empty-path primary" type="button" data-empty-action="generate">
                    <strong>Generate schedule</strong>
                    <span>Build a complete valid timetable automatically</span>
                  </button>
                  <button class="empty-path" type="button" data-empty-action="latest" ${readLatestSchedule() ? "" : "disabled"}>
                    <strong>Load previous</strong>
                    <span>${readLatestSchedule() ? "Restore the latest automatically cached schedule" : "Available after you complete your first schedule"}</span>
                  </button>
                </div>
              </div></div>`;
          }
          renderBoardEditor(null);
          updateFreshness();
          return;
        }

        ui.scheduleTitle.textContent = candidate.partial
          ? "Manual schedule in progress"
          : candidate.custom
            ? "Custom timetable"
            : "Best mix-and-match timetable";
        ui.scheduleSubtitle.textContent = candidate.partial
          ? `${candidate.selection.length} of ${SUBJECTS.length} subjects selected · manual choices are locked`
          : candidate.custom
            ? `Custom schedule · live-validated against every active rule · ${candidate.totalBackups} compatible fallback choices`
          : `Option ${appState.selectedIndex + 1} of ${appState.ranked.length} · ${appState.evaluatedCount.toLocaleString()} conflict-free combinations evaluated`;
        ui.calendarShell.innerHTML = createCalendar(candidate);
        renderBoardEditor(candidate);
        updateFreshness();
      }

      function buildTimeControls() {
        const grouped = appState.prefs.groupedTimes;
        ui.groupedTimes.innerHTML = `
          <div class="setting-label"><span>Tuesday / Friday</span></div>
          <div class="time-grid">
            <label>Earliest<select data-time-group="tf" data-time-edge="start">${timeOptionMarkup(grouped.tf.start)}</select></label>
            <label>Latest<select data-time-group="tf" data-time-edge="end">${timeOptionMarkup(grouped.tf.end)}</select></label>
          </div>
          <div class="setting-label" style="margin-top:12px"><span>Other class days</span></div>
          <div class="time-grid">
            <label>Earliest<select data-time-group="other" data-time-edge="start">${timeOptionMarkup(grouped.other.start)}</select></label>
            <label>Latest<select data-time-group="other" data-time-edge="end">${timeOptionMarkup(grouped.other.end)}</select></label>
          </div>`;

        ui.dailyTimes.innerHTML = `<div class="day-time-grid">${DAYS.map(day => `
          <div class="day-time-row">
            <span>${day.slice(0,3)}</span>
            <select aria-label="${day} earliest" data-time-day="${day}" data-time-edge="start">${timeOptionMarkup(appState.prefs.dailyTimes[day].start)}</select>
            <select aria-label="${day} latest" data-time-day="${day}" data-time-edge="end">${timeOptionMarkup(appState.prefs.dailyTimes[day].end)}</select>
          </div>`).join("")}</div>`;

        document.querySelectorAll(".mode-tab").forEach(button => {
          button.classList.toggle("active", button.dataset.timeMode === appState.prefs.timeMode);
        });
        ui.groupedTimes.hidden = appState.prefs.timeMode !== "grouped";
        ui.dailyTimes.hidden = appState.prefs.timeMode !== "daily";
      }

      function buildRiskControls() {
        const activeRisks = Object.entries(appState.prefs.risks)
          .filter(([section]) => SECTIONS.includes(section))
          .sort(([a], [b]) => a.localeCompare(b));
        ui.riskControls.innerHTML = activeRisks.length
          ? activeRisks.map(([section, risk]) => `
              <div class="risk-row">
                <div class="setting-label"><label for="risk-${section}">${section} demand risk</label><span data-risk-value="${section}">${risk}</span></div>
                <div class="risk-input-row">
                  <input id="risk-${section}" type="range" min="1" max="10" value="${risk}" data-risk-input="${section}">
                  <button class="mini-icon danger" type="button" data-remove-risk="${section}" aria-label="Remove ${section} demand risk">×</button>
                </div>
              </div>`).join("")
          : '<div class="insight-item"><span>No demand-risk blocks. Generate will treat every block normally.</span></div>';
        const available = SECTIONS.filter(section => !Object.prototype.hasOwnProperty.call(appState.prefs.risks, section));
        ui.riskBlockSelect.innerHTML = available.length
          ? available.map(section => `<option value="${section}">${section}</option>`).join("")
          : '<option value="">All blocks added</option>';
        ui.riskBlockSelect.disabled = !available.length;
        ui.addRiskBlock.disabled = !available.length;
      }

      function syncPreferenceControls() {
        document.querySelectorAll("#freeDayChecks input").forEach(input => {
          input.checked = appState.prefs.freeDays.includes(input.value);
        });
        buildTimeControls();
        buildRiskControls();
        renderPreferenceSummary();
      }

      function cycleBoardChoice(subjectCode, direction) {
        const candidate = currentCandidate();
        const selected = candidate?.selection.find(item => item.subject === subjectCode);
        if (!candidate || !selected) return;
        const alternatives = compatibleAlternatives(candidate, subjectCode, appState.prefs);
        if (!alternatives.length) return;
        const next = direction < 0 ? alternatives.at(-1) : alternatives[0];
        applyManualChoice(subjectCode, next.section);
      }

      function toggleSubjectLock(subjectCode) {
        const section = appState.manualDraft?.[subjectCode]
          || currentCandidate()?.selection.find(item => item.subject === subjectCode)?.section;
        if (!section) {
          showToast("Select a section before locking this subject.");
          return;
        }
        if (offeringIsBlocked(appState.prefs, subjectCode, section)) {
          showToast(`${subjectCode} ${section} is unavailable and cannot be locked.`);
          return;
        }
        pushHistory();
        if (appState.prefs.locks[subjectCode]) {
          delete appState.prefs.locks[subjectCode];
          showToast(`${subjectCode} unlocked.`);
        } else {
          appState.prefs.locks[subjectCode] = section;
          showToast(`${subjectCode} ${section} locked for future generations.`);
        }
        markSavedScheduleDirty();
        ui.generationStatus.textContent = appState.prefs.locks[subjectCode]
          ? `${subjectCode} will stay fixed during Fill and Shuffle.`
          : `${subjectCode} may now change during Fill or Shuffle.`;
        renderPreferenceSummary();
        savePreferences();
        renderApp();
      }

      function setOfferingStatus(subjectCode, section, status) {
        const key = offeringKey(subjectCode, section);
        if (PORTAL_UNAVAILABLE[key]) {
          showToast(`${subjectCode} ${section} is recorded as unavailable in the FEU portal.`);
          return;
        }
        if (!section || appState.prefs.statuses[key] === status) return;
        pushHistory();
        appState.prefs.statuses[key] = status;
        let clearedLock = false;
        if (["full", "unavailable"].includes(status) && appState.prefs.locks[subjectCode] === section) {
          delete appState.prefs.locks[subjectCode];
          clearedLock = true;
        }
        markDirty(`${subjectCode} ${section} marked ${status}.${clearedLock ? " Its conflicting lock was cleared." : ""} Fill or Shuffle will recalculate without it.`);
        renderApp();
      }

      function setBlockStatus(section, status) {
        if (!SECTIONS.includes(section) || !["available", "avoid", "full", "unavailable"].includes(status)) return;
        const editableSubjects = SUBJECTS.filter(subject => !PORTAL_UNAVAILABLE[offeringKey(subject.code, section)]);
        const changed = editableSubjects.filter(subject => appState.prefs.statuses[offeringKey(subject.code, section)] !== status);
        if (!changed.length) {
          showToast(editableSubjects.length ? `${section} is already marked ${status}.` : `${section} is protected by portal availability data.`);
          return;
        }
        pushHistory();
        let clearedLocks = 0;
        for (const subject of changed) {
          appState.prefs.statuses[offeringKey(subject.code, section)] = status;
          if (["full", "unavailable"].includes(status) && appState.prefs.locks[subject.code] === section) {
            delete appState.prefs.locks[subject.code];
            clearedLocks++;
          }
        }
        markDirty(`${section}: ${changed.length} course offering${changed.length === 1 ? "" : "s"} marked ${status}.${clearedLocks ? ` ${clearedLocks} conflicting lock${clearedLocks === 1 ? " was" : "s were"} cleared.` : ""} Fill or Shuffle will recalculate without blocked offerings.`);
        renderApp();
      }

      function applyAvailabilityRule() {
        const scope = ui.availabilityScope.value;
        const section = ui.availabilitySection.value;
        const status = ui.availabilityStatus.value;
        if (scope === "block") {
          setBlockStatus(section, status);
        } else {
          setOfferingStatus(ui.availabilitySubject.value, section, status);
        }
      }

      function applyManualChoice(subjectCode, section) {
        const availability = manualOptionAvailability(appState.manualDraft, subjectCode, section, appState.prefs);
        if (!availability.allowed) {
          showToast(availabilityReason(availability));
          return;
        }
        const nextDraft = { ...appState.manualDraft, [subjectCode]: section };
        const result = validateManualSelection(nextDraft, appState.prefs);
        pushHistory();
        appState.prefs.locks[subjectCode] = section;
        syncCandidateFromDraft(nextDraft, result.issues.length > 0);
        markSavedScheduleDirty();
        appState.dirty = false;
        appState.generationAttempted = false;
        appState.activeBoardSubject = null;
        appState.prefs.lastSelection = { ...nextDraft };
        ui.generationStatus.textContent = result.complete
          ? "Manual schedule complete. Every manual subject is locked."
          : `${subjectCode} ${section} locked. Fill remaining will preserve it.`;
        savePreferences();
        renderApp();
        showToast(`${subjectCode} ${section} selected and locked. Press Ctrl+Z to undo.`);
      }

      function navigateOptions(direction) {
        if (appState.dirty) {
          showToast("Apply pending changes before switching schedule options.");
          return;
        }
        if (appState.ranked.length < 2) return;
        appState.activeBoardSubject = null;
        appState.selectedIndex = (appState.selectedIndex + direction + appState.ranked.length) % appState.ranked.length;
        markSavedScheduleDirty();
        appState.prefs.lastSelection = currentSelectionMap();
        savePreferences();
        renderApp();
      }

      function generateSchedules({ recordHistory = true, preferredSelection = null, shuffle = false } = {}) {
        const previousSignature = selectionSignature(currentCandidate());
        const preservedDraft = { ...(appState.manualDraft || {}) };
        if (recordHistory && (currentCandidate() || Object.keys(preservedDraft).length)) pushHistory();
        ui.generateButton.disabled = true;
        ui.generateButton.textContent = shuffle ? "Shuffling…" : "Filling…";
        ui.shuffleRemainingButton.disabled = true;
        ui.generationStatus.textContent = "Checking hard constraints and fallback strength…";

        requestAnimationFrame(() => {
          const allCandidates = enumerateSchedules(appState.prefs);
          appState.evaluatedCount = allCandidates.length;
          appState.ranked = diversifySchedules(allCandidates, 8);
          appState.selectedIndex = 0;

          if (shuffle && previousSignature && appState.ranked.length > 1) {
            const nextIndex = appState.ranked.findIndex(candidate =>
              selectionSignature(candidate) !== previousSignature
            );
            if (nextIndex > 0) {
              appState.ranked = [
                ...appState.ranked.slice(nextIndex),
                ...appState.ranked.slice(0, nextIndex)
              ];
            }
          }

          if (preferredSelection && allCandidates.length) {
            const desired = SUBJECTS.map(subject => preferredSelection[subject.code]).join("|");
            const preferredCandidate = allCandidates.find(candidate =>
              selectionSignature(candidate) === desired
            );
            if (preferredCandidate) {
              const existingIndex = appState.ranked.findIndex(candidate => selectionSignature(candidate) === desired);
              if (existingIndex >= 0) {
                appState.selectedIndex = existingIndex;
              } else {
                appState.ranked.unshift(preferredCandidate);
                if (appState.ranked.length > 8) appState.ranked.pop();
              }
            }
          }

          appState.dirty = false;
          appState.generationAttempted = true;
          markSavedScheduleDirty();
          ui.generateButton.disabled = false;
          const lockCount = Object.keys(appState.prefs.locks).length;
          if (appState.ranked.length) {
            appState.manualDraft = currentSelectionMap();
            appState.prefs.lastSelection = { ...appState.manualDraft };
            ui.generationStatus.textContent = shuffle
              ? `Shuffled unlocked subjects while preserving ${lockCount} locked choice${lockCount === 1 ? "" : "s"}.`
              : `${appState.evaluatedCount.toLocaleString()} valid combinations · ${lockCount ? `${lockCount} manual lock${lockCount === 1 ? "" : "s"} preserved` : "best complete layout selected"}.`;
          } else {
            appState.manualDraft = preservedDraft;
            appState.prefs.lastSelection = { ...preservedDraft };
            ui.generationStatus.textContent = `No valid combination. Review: ${activeConstraintDetails().join(" · ")}.`;
          }
          savePreferences();
          setGenerateMenu(false);
          renderApp();
        });
      }

      function applyPendingChanges() {
        if (!appState.dirty) {
          showToast("There are no pending changes to apply.");
          return;
        }
        const selection = Object.keys(appState.manualDraft || {}).length
          ? appState.manualDraft
          : currentSelectionMap();
        const result = validateManualSelection(selection, appState.prefs);
        syncCandidateFromDraft(selection, result.issues.length > 0);
        appState.dirty = false;
        appState.generationAttempted = false;
        appState.prefs.lastSelection = { ...selection };
        ui.generationStatus.textContent = result.issues.length
          ? `Changes applied without replacing sections. ${result.issues.length} conflict${result.issues.length === 1 ? "" : "s"} need attention.`
          : "Changes applied without regenerating or replacing any selected section.";
        savePreferences();
        setGenerateMenu(false);
        renderApp();
        showToast(result.issues.length ? "Applied; review the highlighted conflicts." : "Changes applied. Schedule choices were preserved.");
      }

      function undoLastChange() {
        const previous = appState.history.pop();
        if (!previous) return;
        appState.prefs = previous.prefs;
        markSavedScheduleDirty();
        appState.activeBoardSubject = null;
        syncCandidateFromDraft(previous.selected);
        appState.manualOpenSubject = null;
        appState.dirty = false;
        appState.generationAttempted = false;
        appState.prefs.lastSelection = { ...previous.selected };
        syncPreferenceControls();
        initPanels();
        ui.undoButton.disabled = appState.history.length === 0;
        savePreferences();
        renderApp();
        showToast("Last change undone.");
      }

      function startManualSchedule() {
        const existing = currentCandidate();
        if (existing) {
          cacheLatestSchedule(existing);
          pushHistory();
        }
        appState.prefs.freeDays = [];
        appState.prefs.timeMode = "grouped";
        appState.prefs.groupedTimes = {
          tf: { start: 7, end: 21 },
          other: { start: 7, end: 21 }
        };
        appState.prefs.dailyTimes = Object.fromEntries(DAYS.map(day => [day, { start: 7, end: 21 }]));
        appState.prefs.locks = {};
        appState.prefs.lastSelection = {};
        appState.prefs.collapsed["manual-builder"] = false;
        appState.manualDraft = {};
        appState.manualOpenSubject = SUBJECTS[0].code;
        appState.ranked = [];
        appState.selectedIndex = 0;
        appState.evaluatedCount = 0;
        appState.activeBoardSubject = null;
        appState.activeSavedId = null;
        appState.savedDirty = false;
        appState.dirty = false;
        appState.generationAttempted = false;
        syncPreferenceControls();
        initPanels();
        savePreferences();
        renderApp();
        requestAnimationFrame(() => {
          const manualCard = document.querySelector('[data-panel="manual-builder"]');
          manualCard?.scrollIntoView({ behavior: "smooth", block: "start" });
          manualCard?.querySelector(".manual-subject-toggle")?.focus();
        });
        showToast("Manual mode started. Day and time constraints were cleared; portal availability remains enforced.");
      }

      function resetPreferences() {
        pushHistory();
        appState.prefs = defaultPreferences();
        appState.activeBoardSubject = null;
        appState.manualDraft = {};
        appState.manualOpenSubject = null;
        appState.ranked = [];
        appState.selectedIndex = 0;
        appState.evaluatedCount = 0;
        appState.dirty = false;
        appState.generationAttempted = false;
        appState.activeSavedId = null;
        appState.savedDirty = false;
        syncPreferenceControls();
        initPanels();
        savePreferences();
        renderApp();
        showToast("Defaults restored. Start manually or generate a new schedule.");
      }

      function initPanels() {
        document.querySelectorAll(".bento-card").forEach(card => {
          const key = card.dataset.panel;
          const collapsed = Boolean(appState.prefs.collapsed[key]);
          card.classList.toggle("collapsed", collapsed);
          card.querySelector(".collapse-arrow")?.setAttribute("aria-expanded", String(!collapsed));
          if (!collapsed && appState.prefs.panelHeights[key]) {
            card.style.height = `${Math.max(100, Number(appState.prefs.panelHeights[key]))}px`;
          } else {
            card.style.height = "";
          }
        });
      }

      const resizeStarts = new WeakMap();
      document.querySelectorAll(".bento-card").forEach(card => {
        const header = card.querySelector(".bento-header");
        const key = card.dataset.panel;
        header.addEventListener("click", event => {
          if (event.target.closest("button") && !event.target.closest(".collapse-arrow")) return;
          appState.prefs.collapsed[key] = !card.classList.contains("collapsed");
          initPanels();
          savePreferences();
        });
        card.addEventListener("pointerdown", event => {
          const bounds = card.getBoundingClientRect();
          const nearResizeCorner = bounds.bottom - event.clientY <= 18 && bounds.right - event.clientX <= 24;
          if (nearResizeCorner && !card.classList.contains("collapsed")) {
            resizeStarts.set(card, bounds.height);
          }
        });
        card.addEventListener("pointerup", () => {
          if (resizeStarts.has(card) && !card.classList.contains("collapsed")) {
            const initialHeight = resizeStarts.get(card);
            const finalHeight = card.getBoundingClientRect().height;
            resizeStarts.delete(card);
            if (Math.abs(finalHeight - initialHeight) < 3) return;
            appState.prefs.panelHeights[key] = Math.round(finalHeight);
            savePreferences();
          }
        });
      });

      document.querySelectorAll(".mode-tab").forEach(button => {
        button.addEventListener("click", () => {
          if (appState.prefs.timeMode === button.dataset.timeMode) return;
          pushHistory();
          appState.prefs.timeMode = button.dataset.timeMode;
          buildTimeControls();
          markDirty();
        });
      });

      ui.freeDayChecks.addEventListener("change", event => {
        if (!event.target.matches("input")) return;
        pushHistory();
        appState.prefs.freeDays = [...ui.freeDayChecks.querySelectorAll("input:checked")].map(input => input.value);
        markDirty();
      });

      ui.dayOffAdvisor.addEventListener("click", event => {
        const button = event.target.closest("button[data-use-free-day]");
        if (!button) return;
        const day = button.dataset.useFreeDay;
        pushHistory();
        appState.prefs.freeDays = [day];
        syncPreferenceControls();
        markDirty(`${day} selected as the protected shared day off. Apply keeps current sections; Fill or Shuffle may replace unlocked conflicts.`);
        showToast(`${day} is pending. Apply it or fill the remaining schedule.`);
      });

      function handleTimeChange(event) {
        if (!event.target.matches("select")) return;
        const select = event.target;
        const edge = select.dataset.timeEdge;
        const container = select.dataset.timeGroup
          ? appState.prefs.groupedTimes[select.dataset.timeGroup]
          : appState.prefs.dailyTimes[select.dataset.timeDay];
        const next = Number(select.value);
        const start = edge === "start" ? next : container.start;
        const end = edge === "end" ? next : container.end;
        if (Number(start) >= Number(end)) {
          select.value = container[edge];
          showToast("Earliest time must be before the latest time.");
          return;
        }
        pushHistory();
        container[edge] = next;
        markDirty();
      }
      ui.groupedTimes.addEventListener("change", handleTimeChange);
      ui.dailyTimes.addEventListener("change", handleTimeChange);

      ui.calendarShell.addEventListener("click", event => {
        const emptyAction = event.target.closest("[data-empty-action]");
        if (emptyAction?.dataset.emptyAction === "generate") {
          generateSchedules();
          return;
        }
        if (emptyAction?.dataset.emptyAction === "latest") {
          loadLatestSchedule();
          return;
        }
        if (emptyAction?.dataset.emptyAction === "manual") {
          startManualSchedule();
          return;
        }
        const block = event.target.closest(".class-block");
        if (!block) return;
        appState.activeBoardSubject = block.dataset.subject;
        renderBoardEditor(currentCandidate());
      });

      function showBoardHover(subjectCode) {
        const candidate = currentCandidate();
        const subject = SUBJECTS.find(item => item.code === subjectCode);
        const selected = candidate?.selection.find(item => item.subject === subjectCode);
        const hoverCard = document.getElementById("boardHoverCard");
        if (!hoverCard || !subject || !selected) return;
        const backups = candidate.fallbackMap[subjectCode]?.length || 0;
        hoverCard.innerHTML = `<strong>${subject.code} · ${safeText(subject.name)} · ${selected.section}</strong><span>${selected.meetings.map(meeting => safeText(`${displayMeeting(meeting)} · ${meeting.room}`)).join("<br>")}</span><span>${backups} compatible swap${backups === 1 ? "" : "s"} · Click to customize</span>`;
        hoverCard.hidden = false;
        ui.calendarShell.querySelectorAll(".class-block").forEach(block => {
          block.classList.toggle("subject-focused", block.dataset.subject === subjectCode);
          block.classList.toggle("subject-dimmed", block.dataset.subject !== subjectCode);
        });
      }

      function clearBoardHover() {
        const hoverCard = document.getElementById("boardHoverCard");
        if (hoverCard) hoverCard.hidden = true;
        ui.calendarShell.querySelectorAll(".class-block").forEach(block => {
          block.classList.remove("subject-focused", "subject-dimmed");
        });
      }

      ui.calendarShell.addEventListener("pointerover", event => {
        const block = event.target.closest(".class-block");
        if (block) showBoardHover(block.dataset.subject);
      });
      ui.calendarShell.addEventListener("pointerleave", clearBoardHover);
      ui.calendarShell.addEventListener("focusin", event => {
        const block = event.target.closest(".class-block");
        if (block) showBoardHover(block.dataset.subject);
      });
      ui.calendarShell.addEventListener("focusout", event => {
        if (!ui.calendarShell.contains(event.relatedTarget)) clearBoardHover();
      });

      ui.boardEditor.addEventListener("click", event => {
        const button = event.target.closest("button[data-board-action]");
        if (!button) return;
        const subject = appState.activeBoardSubject;
        const selected = currentCandidate()?.selection.find(item => item.subject === subject);
        if (!subject || !selected) return;
        const action = button.dataset.boardAction;
        if (action === "close") {
          appState.activeBoardSubject = null;
          renderBoardEditor(null);
          renderApp();
        } else if (action === "previous") {
          cycleBoardChoice(subject, -1);
        } else if (action === "next") {
          cycleBoardChoice(subject, 1);
        } else if (action === "lock") {
          toggleSubjectLock(subject);
        } else if (action === "avoid") {
          setOfferingStatus(subject, selected.section, offeringStatus(appState.prefs, subject, selected.section) === "avoid" ? "available" : "avoid");
        } else if (action === "full") {
          setOfferingStatus(subject, selected.section, "full");
        } else if (action === "unavailable") {
          setOfferingStatus(subject, selected.section, "unavailable");
        }
      });
      ui.boardEditor.addEventListener("change", event => {
        const select = event.target.closest('select[data-board-action="choose"]');
        if (select) applyManualChoice(appState.activeBoardSubject, select.value);
      });

      ui.manualBuilder.addEventListener("click", event => {
        const toggle = event.target.closest("button[data-manual-toggle]");
        if (toggle) {
          appState.manualOpenSubject = appState.manualOpenSubject === toggle.dataset.manualToggle
            ? null
            : toggle.dataset.manualToggle;
          renderManualBuilder();
          return;
        }
        const option = event.target.closest("button[data-manual-section]");
        if (option) {
          appState.manualOpenSubject = option.dataset.manualSubject;
          applyManualChoice(option.dataset.manualSubject, option.dataset.manualSection);
          return;
        }
        const lock = event.target.closest("button[data-manual-lock]");
        if (lock) {
          toggleSubjectLock(lock.dataset.manualLock);
        }
      });
      ui.manualBuilder.addEventListener("change", event => {
        const select = event.target.closest("select[data-offering-status]");
        if (!select) return;
        setOfferingStatus(select.dataset.offeringStatus, select.dataset.section, select.value);
      });

      ui.availabilityScope.addEventListener("change", renderAvailabilityManager);
      ui.availabilitySection.addEventListener("change", renderAvailabilityManager);
      ui.availabilitySubject.addEventListener("change", renderAvailabilityManager);
      ui.applyAvailability.addEventListener("click", applyAvailabilityRule);
      ui.availabilityRules.addEventListener("click", event => {
        const offeringButton = event.target.closest("button[data-clear-offering]");
        if (offeringButton) {
          const [subjectCode, section] = offeringButton.dataset.clearOffering.split("|");
          setOfferingStatus(subjectCode, section, "available");
          return;
        }
        const blockButton = event.target.closest("button[data-clear-block]");
        if (blockButton) setBlockStatus(blockButton.dataset.clearBlock, "available");
      });

      ui.riskControls.addEventListener("input", event => {
        const input = event.target.closest("input[data-risk-input]");
        if (!input) return;
        const value = ui.riskControls.querySelector(`[data-risk-value="${input.dataset.riskInput}"]`);
        if (value) value.textContent = input.value;
      });
      ui.riskControls.addEventListener("change", event => {
        const input = event.target.closest("input[data-risk-input]");
        if (!input || Number(appState.prefs.risks[input.dataset.riskInput]) === Number(input.value)) return;
        pushHistory();
        appState.prefs.risks[input.dataset.riskInput] = Number(input.value);
        markDirty();
      });
      ui.riskControls.addEventListener("click", event => {
        const button = event.target.closest("button[data-remove-risk]");
        if (!button) return;
        pushHistory();
        delete appState.prefs.risks[button.dataset.removeRisk];
        buildRiskControls();
        markDirty(`${button.dataset.removeRisk} removed from demand risk.`);
      });
      ui.addRiskBlock.addEventListener("click", () => {
        const section = ui.riskBlockSelect.value;
        if (!section) return;
        pushHistory();
        appState.prefs.risks[section] = 5;
        buildRiskControls();
        markDirty(`${section} added to demand risk at 5/10.`);
      });

      ui.saveScheduleButton.addEventListener("click", saveCurrentSchedule);
      ui.downloadScheduleButton.addEventListener("click", () => downloadSchedulePng());
      ui.savedScheduleList.addEventListener("click", event => {
        const button = event.target.closest("button[data-saved-action]");
        if (!button) return;
        const { savedAction, savedId } = button.dataset;
        if (savedAction === "latest") loadLatestSchedule();
        if (savedAction === "open") openSavedSchedule(savedId);
        if (savedAction === "copy") copySavedSchedule(savedId);
        if (savedAction === "png") {
          const record = appState.savedSchedules.find(item => item.id === savedId);
          if (record) downloadSchedulePng(record.selection, record.name);
        }
        if (savedAction === "delete") deleteSavedSchedule(savedId);
      });
      ui.savedScheduleList.addEventListener("change", event => {
        const input = event.target.closest("input[data-saved-name]");
        if (input) renameSavedSchedule(input.dataset.savedName, input.value);
      });
      ui.savedScheduleList.addEventListener("input", event => {
        const input = event.target.closest("input[data-saved-name]");
        if (!input || !input.value.trim()) return;
        const record = appState.savedSchedules.find(item => item.id === input.dataset.savedName);
        if (!record) return;
        record.name = input.value.slice(0, 80);
        record.updatedAt = new Date().toISOString();
        persistSavedSchedules();
        updateSavedScheduleActions();
      });

      ui.generateButton.addEventListener("click", () => generateSchedules());
      ui.shuffleRemainingButton.addEventListener("click", () => generateSchedules({ shuffle: true }));
      ui.applyPreferencesButton.addEventListener("click", applyPendingChanges);
      function setGenerateMenu(open) {
        ui.generateControl.classList.toggle("menu-open", open);
        ui.generateMenuButton.setAttribute("aria-expanded", String(open));
      }
      ui.generateMenuButton.addEventListener("click", event => {
        event.stopPropagation();
        setGenerateMenu(!ui.generateControl.classList.contains("menu-open"));
      });
      ui.generateControl.addEventListener("click", event => event.stopPropagation());
      ui.themeButton.addEventListener("click", toggleTheme);
      ui.undoButton.addEventListener("click", undoLastChange);
      ui.resetButton.addEventListener("click", resetPreferences);
      ui.loadLatestButton.addEventListener("click", loadLatestSchedule);
      ui.previousOption.addEventListener("click", () => navigateOptions(-1));
      ui.nextOption.addEventListener("click", () => navigateOptions(1));
      ui.scheduleOption.addEventListener("change", () => {
        if (appState.dirty) return;
        appState.selectedIndex = Number(ui.scheduleOption.value);
        markSavedScheduleDirty();
        appState.prefs.lastSelection = currentSelectionMap();
        savePreferences();
        renderApp();
      });

      let easterEggClicks = 0;
      ui.easterEggTrigger.addEventListener("click", () => {
        easterEggClicks++;
        if (easterEggClicks === 67) {
          easterEggClicks = 0;
          openEasterEgg();
        }
      });
      ui.eggClose.addEventListener("click", closeEasterEgg);
      ui.easterEgg.addEventListener("click", event => {
        if (event.target === ui.easterEgg) closeEasterEgg();
      });

      document.addEventListener("keydown", event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
          event.preventDefault();
          undoLastChange();
        }
        if (event.key === "Escape") {
          if (!ui.easterEgg.hidden) {
            closeEasterEgg();
          } else if (ui.generateControl.classList.contains("menu-open")) {
            setGenerateMenu(false);
          }
        }
      });
      document.addEventListener("click", () => setGenerateMenu(false));

      loadPreferences();
      loadSavedSchedules();
      migrateLastSelectionToLatest();
      appState.prefs.locks = {};
      appState.prefs.lastSelection = {};
      appState.manualDraft = {};
      appState.ranked = [];
      appState.selectedIndex = 0;
      appState.evaluatedCount = 0;
      appState.dirty = false;
      appState.generationAttempted = false;
      savePreferences();
      loadTheme();
      initializeAvailabilityManager();
      syncPreferenceControls();
      initPanels();
      renderApp();
})();
