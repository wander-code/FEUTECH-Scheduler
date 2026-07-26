(() => {
  "use strict";
  const {
    DAYS, SECTIONS, FREE_DAY_CHOICES, SUBJECTS, offerings
  } = globalThis.FEUScheduler.data;
  const {
    sectionRisk,
    timeWindowFor,
    meetingAllowed,
    overlaps,
    offeringConflicts,
    activeDaysFor,
    satisfiesFreeDays,
    scheduleConflicts,
    hardValid,
    calculateMetrics,
    validReplacement,
    compatibleAlternatives,
    attachFallbacks,
    enumerateSchedules,
    analyzeOneFreeDay,
    analyzeFreeDayFlexibility,
    scheduleTimeSignature,
    diversifySchedules
  } = globalThis.FEUScheduler.solver;

      const STORAGE_KEY = "feutech-scheduler-v1";
      const THEME_KEY = "feutech-scheduler-theme";
      const TIME_OPTIONS = [7, 9, 11, 13, 15, 17, 19, 21];

      function defaultPreferences() {
        return {
          schemaVersion: 2,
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
          statuses: Object.fromEntries(SECTIONS.map(section => [
            section,
            "available"
          ])),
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
        draftSwap: null,
        history: [],
        dirty: false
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
        generateButton: document.getElementById("generateButton"),
        generationStatus: document.getElementById("generationStatus"),
        calendarShell: document.getElementById("calendarShell"),
        scheduleMetrics: document.getElementById("scheduleMetrics"),
        scheduleTitle: document.getElementById("scheduleTitle"),
        scheduleSubtitle: document.getElementById("scheduleSubtitle"),
        resultFreshness: document.getElementById("resultFreshness"),
        scheduleOption: document.getElementById("scheduleOption"),
        previousOption: document.getElementById("previousOption"),
        nextOption: document.getElementById("nextOption"),
        preferenceSummary: document.getElementById("preferenceSummary"),
        freeDayChecks: document.getElementById("freeDayChecks"),
        dayOffAdvisor: document.getElementById("dayOffAdvisor"),
        groupedTimes: document.getElementById("groupedTimes"),
        dailyTimes: document.getElementById("dailyTimes"),
        subjectControls: document.getElementById("subjectControls"),
        sectionStatuses: document.getElementById("sectionStatuses"),
        guidanceContent: document.getElementById("guidanceContent"),
        tn45Risk: document.getElementById("tn45Risk"),
        tn48Risk: document.getElementById("tn48Risk"),
        tn45RiskValue: document.getElementById("tn45RiskValue"),
        tn48RiskValue: document.getElementById("tn48RiskValue"),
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

      function displayHour(hour) {
        const suffix = hour >= 12 ? "PM" : "AM";
        return `${hour % 12 || 12}:00 ${suffix}`;
      }

      function displayMeeting(meeting) {
        return `${meeting.day.slice(0,3)} ${displayHour(meeting.start).replace(":00 "," ")}–${displayHour(meeting.end).replace(":00 "," ")}`;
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
            risks: { ...defaults.risks, ...(saved.risks || {}) },
            statuses: Object.fromEntries(SECTIONS.map(section => [
              section,
              ["available", "avoid", "full"].includes(savedStatuses[section])
                ? savedStatuses[section]
                : defaults.statuses[section]
            ])),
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

      function markDirty(message = "Preferences changed. Generate to refresh the ranking.") {
        appState.dirty = true;
        ui.generationStatus.textContent = message;
        updateFreshness();
        renderPreferenceSummary();
        savePreferences();
      }

      function renderPreferenceSummary() {
        const freeDays = appState.prefs.freeDays.length
          ? appState.prefs.freeDays.map(day => day.slice(0, 3)).join(" + ")
          : "Auto · fewest class days";
        const locks = Object.keys(appState.prefs.locks).length;
        const full = SECTIONS.filter(section => appState.prefs.statuses[section] === "full").length;
        const avoid = SECTIONS.filter(section => appState.prefs.statuses[section] === "avoid").length;
        ui.preferenceSummary.innerHTML = `
          <div class="info-chip"><span>Protected days</span><strong title="${safeText(freeDays)}">${safeText(freeDays)}</strong></div>
          <div class="info-chip"><span>Time windows</span><strong>${appState.prefs.timeMode === "daily" ? "Per weekday" : "Grouped days"}</strong></div>
          <div class="info-chip"><span>Locked subjects</span><strong>${locks || "None"}</strong></div>
          <div class="info-chip"><span>Section rules</span><strong>${avoid} avoid · ${full} full</strong></div>`;
        renderDayOffAdvisor();
      }

      let dayAdvisorCacheKey = "";
      let dayAdvisorCache = [];
      function renderDayOffAdvisor() {
        const hardStatus = Object.fromEntries(SECTIONS.map(section => [
          section,
          appState.prefs.statuses[section] === "full" ? "full" : "usable"
        ]));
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
        const stale = appState.dirty && Boolean(currentCandidate());
        ui.resultFreshness.dataset.state = stale ? "stale" : "current";
        ui.resultFreshness.textContent = stale ? "Needs generate" : "Current";
        ui.calendarShell.classList.toggle("stale", stale);
        const noNavigation = appState.ranked.length < 2 || stale;
        [ui.previousOption, ui.nextOption].forEach(button => {
          button.disabled = noNavigation;
        });
        ui.scheduleOption.disabled = !currentCandidate() || stale;
      }

      function activeConstraintDetails() {
        const protectedDays = appState.prefs.freeDays.length
          ? appState.prefs.freeDays.join(", ")
          : "Auto: minimize total class days";
        const fullSections = SECTIONS.filter(section => appState.prefs.statuses[section] === "full");
        const locks = Object.entries(appState.prefs.locks).map(([subject, section]) => `${subject} → ${section}`);
        return [
          `Protected days: ${protectedDays}`,
          `Time mode: ${appState.prefs.timeMode === "daily" ? "per weekday" : "grouped"}`,
          `Full sections: ${fullSections.length ? fullSections.join(", ") : "none"}`,
          `Locks: ${locks.length ? locks.join(", ") : "none"}`
        ];
      }

      function createCalendar(candidate) {
        const bySubject = Object.fromEntries(candidate.selection.map(item => [item.subject, item]));
        const active = new Set(candidate.metrics.activeDays);
        const draft = appState.draftSwap;
        const draftAlternative = draft?.alternatives[draft.index];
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
              data-subject="${subject.code}" style="grid-column:${col};grid-row:${rowStart}/${rowEnd}"
              title="${safeText(subject.short)} · ${offering.section} · Click to switch">
              <strong>${safeText(subject.short)}</strong>
              <span>${safeText(offering.section)} · ${displayHour(meeting.start).replace(":00 "," ")}–${displayHour(meeting.end).replace(":00 "," ")}</span>
              <span class="class-meta">${safeText(meeting.room)}</span>
            </button>`;
        }

        for (const subject of SUBJECTS) {
          const selected = bySubject[subject.code];
          const isDraftSubject = draft?.subject === subject.code;
          for (const meeting of selected.meetings) {
            const classes = [
              appState.prefs.locks[subject.code] ? "locked" : "",
              isDraftSubject ? "removing" : ""
            ].join(" ");
            html += meetingBlock(subject, selected, meeting, classes);
          }
          if (isDraftSubject && draftAlternative) {
            for (const meeting of draftAlternative.meetings) {
              html += meetingBlock(subject, draftAlternative, meeting, "draft");
            }
          }
        }
        return `${html}</div>`;
      }

      function renderMetrics(candidate) {
        if (!candidate) {
          ui.scheduleMetrics.innerHTML = "";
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
          ui.guidanceContent.innerHTML = '<div class="insight-item"><strong>No guidance yet</strong><span>Relax a hard constraint and generate again.</span></div>';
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
              `<option value="${index}" ${index === appState.selectedIndex ? "selected" : ""}>${item.custom ? "Custom" : `Option ${index + 1}`} · ${item.metrics.freeAll.length} free days</option>`
            ).join("")
          : '<option>No valid options</option>';
        const noNavigation = appState.ranked.length < 2;
        [ui.previousOption, ui.nextOption].forEach(button => {
          button.disabled = noNavigation;
        });
        ui.scheduleOption.disabled = !candidate || appState.dirty;
      }

      function renderSubjectControls(candidate) {
        if (!candidate) {
          ui.subjectControls.innerHTML = '<p class="setting-help">No valid subject mix is available.</p>';
          return;
        }
        const bySubject = Object.fromEntries(candidate.selection.map(item => [item.subject, item]));
        ui.subjectControls.innerHTML = SUBJECTS.map(subject => {
          const selected = bySubject[subject.code];
          const locked = appState.prefs.locks[subject.code] === selected.section;
          const alternatives = compatibleAlternatives(candidate, subject.code, appState.prefs);
          const draft = appState.draftSwap?.subject === subject.code ? appState.draftSwap : null;
          const draftAlternative = draft?.alternatives[draft.index];
          const optionSections = [selected, ...alternatives];
          return `
            <div class="subject-control" data-subject-card="${subject.code}">
              <div class="subject-top">
                <div class="subject-identity">
                  <span class="subject-dot ${subject.key}"></span>
                  <div><strong>${safeText(subject.short)}</strong><span>${subject.code} · ${alternatives.length} compatible swaps</span></div>
                </div>
                <div class="subject-actions">
                  <button class="mini-icon ${locked ? "active" : ""}" type="button" data-action="lock" data-subject="${subject.code}" title="${locked ? "Unlock" : "Lock"} this subject">${locked ? "▣" : "▢"}</button>
                  <button class="mini-icon danger" type="button" data-action="remove" data-subject="${subject.code}" title="Preview a replacement" ${locked || !alternatives.length ? "disabled" : ""}>×</button>
                </div>
              </div>
              <div class="section-picker">
                <button class="mini-icon" type="button" data-action="previous-section" data-subject="${subject.code}" ${locked || !alternatives.length ? "disabled" : ""}>←</button>
                <select data-action="choose-section" data-subject="${subject.code}" ${locked ? "disabled" : ""}>
                  ${optionSections.map(option => `<option value="${option.section}" ${draftAlternative?.section === option.section || (!draftAlternative && selected.section === option.section) ? "selected" : ""}>${option.section} · ${option.meetings.map(displayMeeting).join(", ")}</option>`).join("")}
                </select>
                <button class="mini-icon" type="button" data-action="next-section" data-subject="${subject.code}" ${locked || !alternatives.length ? "disabled" : ""}>→</button>
              </div>
              ${draft ? `
                <div class="draft-actions">
                  <button class="compact-button" type="button" data-action="cancel-swap" data-subject="${subject.code}">Cancel</button>
                  <button class="compact-button" type="button" data-action="confirm-swap" data-subject="${subject.code}">✓ Use ${draftAlternative.section}</button>
                </div>` : ""}
            </div>`;
        }).join("");
      }

      function renderApp() {
        const candidate = currentCandidate();
        renderOptionControls();
        renderMetrics(candidate);
        renderSubjectControls(candidate);
        renderGuidance(candidate);

        if (!candidate) {
          ui.scheduleTitle.textContent = "No complete schedule found";
          ui.scheduleSubtitle.textContent = "The active hard constraints cannot all be satisfied.";
          ui.calendarShell.innerHTML = `
            <div class="empty-stage"><div>
              <h2>No schedule matches every active rule</h2>
              <p>Try unchecking a free day, widening a time window, unlocking a subject, or changing a Full section to Available.</p>
              <div class="insight-list" style="margin-top:14px;text-align:left">
                ${activeConstraintDetails().map(detail => `<div class="insight-item"><span>${safeText(detail)}</span></div>`).join("")}
              </div>
            </div></div>`;
          updateFreshness();
          return;
        }

        ui.scheduleTitle.textContent = appState.draftSwap ? "Previewing a section replacement" : "Best mix-and-match timetable";
        ui.scheduleSubtitle.textContent = `${candidate.custom ? "Custom option" : `Option ${appState.selectedIndex + 1} of ${appState.ranked.length}`} · ${appState.evaluatedCount.toLocaleString()} conflict-free combinations evaluated`;
        ui.calendarShell.innerHTML = createCalendar(candidate);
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

      function buildSectionStatuses() {
        ui.sectionStatuses.innerHTML = SECTIONS.map(section => `
          <div class="status-row">
            <strong>${section}</strong>
            <div class="status-segment">
              ${[
                ["available", "Available"],
                ["avoid", "Avoid"],
                ["full", "Full"]
              ].map(([status, label]) => `
                <button class="status-button ${appState.prefs.statuses[section] === status ? "active" : ""}"
                  type="button" data-section="${section}" data-status="${status}">${label}</button>`).join("")}
            </div>
          </div>`).join("");
      }

      function syncPreferenceControls() {
        document.querySelectorAll("#freeDayChecks input").forEach(input => {
          input.checked = appState.prefs.freeDays.includes(input.value);
        });
        ui.tn45Risk.value = appState.prefs.risks.TN45;
        ui.tn48Risk.value = appState.prefs.risks.TN48;
        ui.tn45RiskValue.textContent = appState.prefs.risks.TN45;
        ui.tn48RiskValue.textContent = appState.prefs.risks.TN48;
        buildTimeControls();
        buildSectionStatuses();
        renderPreferenceSummary();
      }

      function startSwap(subjectCode, section = null) {
        if (appState.dirty) {
          showToast("Generate first so replacements match the changed settings.");
          return;
        }
        const candidate = currentCandidate();
        if (!candidate || appState.prefs.locks[subjectCode]) return;
        const alternatives = compatibleAlternatives(candidate, subjectCode, appState.prefs);
        if (!alternatives.length) {
          showToast("No compatible replacement preserves every active rule.");
          return;
        }
        let index = section ? alternatives.findIndex(item => item.section === section) : 0;
        if (index < 0) {
          const selected = candidate.selection.find(item => item.subject === subjectCode);
          if (selected?.section === section) {
            appState.draftSwap = null;
            renderApp();
            return;
          }
          index = 0;
        }
        appState.draftSwap = { subject: subjectCode, alternatives, index };
        renderApp();
      }

      function cycleSwap(subjectCode, direction) {
        if (appState.draftSwap?.subject !== subjectCode) startSwap(subjectCode);
        const draft = appState.draftSwap;
        if (!draft || !draft.alternatives.length) return;
        draft.index = (draft.index + direction + draft.alternatives.length) % draft.alternatives.length;
        renderApp();
      }

      function confirmSwap() {
        const candidate = currentCandidate();
        const draft = appState.draftSwap;
        if (!candidate || !draft) return;
        const alternative = draft.alternatives[draft.index];
        const selection = candidate.selection.map(item => item.subject === draft.subject ? alternative : item);
        if (!hardValid(selection, appState.prefs)) {
          showToast("That replacement is no longer valid under the current settings.");
          appState.draftSwap = null;
          renderApp();
          return;
        }
        pushHistory();
        appState.ranked[appState.selectedIndex] = attachFallbacks({ selection, custom: true }, appState.prefs);
        appState.prefs.lastSelection = currentSelectionMap();
        appState.draftSwap = null;
        renderApp();
        savePreferences();
        showToast(`${alternative.section} is now selected. Press Ctrl+Z to undo.`);
      }

      function navigateOptions(direction) {
        if (appState.dirty) {
          showToast("Generate first to refresh the schedule options.");
          return;
        }
        if (appState.ranked.length < 2) return;
        appState.draftSwap = null;
        appState.selectedIndex = (appState.selectedIndex + direction + appState.ranked.length) % appState.ranked.length;
        appState.prefs.lastSelection = currentSelectionMap();
        savePreferences();
        renderApp();
      }

      function generateSchedules({ recordHistory = true, preferredSelection = null } = {}) {
        if (recordHistory && currentCandidate()) pushHistory();
        appState.draftSwap = null;
        ui.generateButton.disabled = true;
        ui.generateButton.textContent = "Evaluating combinations…";
        ui.generationStatus.textContent = "Checking hard constraints and fallback strength…";

        requestAnimationFrame(() => {
          const allCandidates = enumerateSchedules(appState.prefs);
          appState.evaluatedCount = allCandidates.length;
          appState.ranked = diversifySchedules(allCandidates, 8);
          appState.selectedIndex = 0;

          if (preferredSelection && allCandidates.length) {
            const desired = SUBJECTS.map(subject => preferredSelection[subject.code]).join("|");
            const preferredCandidate = allCandidates.find(candidate =>
              SUBJECTS.map(subject => candidate.selection.find(item => item.subject === subject.code)?.section).join("|") === desired
            );
            if (preferredCandidate) {
              const existingIndex = appState.ranked.findIndex(candidate =>
                SUBJECTS.map(subject => candidate.selection.find(item => item.subject === subject.code)?.section).join("|") === desired
              );
              if (existingIndex >= 0) {
                appState.selectedIndex = existingIndex;
              } else {
                appState.ranked.unshift(preferredCandidate);
                if (appState.ranked.length > 8) appState.ranked.pop();
              }
            }
          }

          appState.dirty = false;
          ui.generateButton.disabled = false;
          ui.generateButton.textContent = "Generate best schedule";
          ui.generationStatus.textContent = appState.ranked.length
            ? `${appState.evaluatedCount.toLocaleString()} valid combinations · ${appState.ranked.length} distinct layouts · ranked for fallback safety first.`
            : `No valid combination. Review: ${activeConstraintDetails().join(" · ")}.`;
          appState.prefs.lastSelection = currentSelectionMap();
          savePreferences();
          renderApp();
        });
      }

      function undoLastChange() {
        const previous = appState.history.pop();
        if (!previous) return;
        appState.prefs = previous.prefs;
        appState.draftSwap = null;
        syncPreferenceControls();
        initPanels();
        ui.undoButton.disabled = appState.history.length === 0;
        generateSchedules({ recordHistory: false, preferredSelection: previous.selected });
        showToast("Last change undone.");
      }

      function resetPreferences() {
        pushHistory();
        appState.prefs = defaultPreferences();
        appState.draftSwap = null;
        syncPreferenceControls();
        initPanels();
        generateSchedules({ recordHistory: false });
        showToast("Default preferences restored.");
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
        markDirty(`${day} selected as the protected shared day off. Generate to apply it.`);
        showToast(`${day} will be kept free after you generate.`);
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

      ui.sectionStatuses.addEventListener("click", event => {
        const button = event.target.closest(".status-button");
        if (!button) return;
        const section = button.dataset.section;
        const status = button.dataset.status;
        if (appState.prefs.statuses[section] === status) return;
        pushHistory();
        appState.prefs.statuses[section] = status;
        let clearedLocks = 0;
        if (status === "full") {
          for (const [subject, lockedSection] of Object.entries(appState.prefs.locks)) {
            if (lockedSection === section) {
              delete appState.prefs.locks[subject];
              clearedLocks++;
            }
          }
        }
        buildSectionStatuses();
        markDirty(`${section} marked ${status}.${clearedLocks ? ` ${clearedLocks} conflicting lock${clearedLocks === 1 ? " was" : "s were"} cleared.` : ""} Generate to apply it.`);
      });

      ui.subjectControls.addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        const { action, subject } = button.dataset;
        const candidate = currentCandidate();
        const selected = candidate?.selection.find(item => item.subject === subject);
        if (!selected) return;
        if (appState.dirty) {
          showToast("Generate first so subject controls use the current settings.");
          return;
        }

        if (action === "lock") {
          pushHistory();
          if (appState.prefs.locks[subject]) {
            delete appState.prefs.locks[subject];
            showToast(`${selected.section} unlocked.`);
          } else {
            appState.prefs.locks[subject] = selected.section;
            showToast(`${selected.section} locked for future generations.`);
          }
          renderPreferenceSummary();
          savePreferences();
          renderApp();
        } else if (action === "remove") {
          startSwap(subject);
        } else if (action === "previous-section") {
          cycleSwap(subject, -1);
        } else if (action === "next-section") {
          cycleSwap(subject, 1);
        } else if (action === "cancel-swap") {
          appState.draftSwap = null;
          renderApp();
        } else if (action === "confirm-swap") {
          confirmSwap();
        }
      });

      ui.subjectControls.addEventListener("change", event => {
        const select = event.target.closest('select[data-action="choose-section"]');
        if (select) startSwap(select.dataset.subject, select.value);
      });

      ui.calendarShell.addEventListener("click", event => {
        const block = event.target.closest(".class-block");
        if (block && !block.classList.contains("draft")) startSwap(block.dataset.subject);
      });

      function updateRisk(section, input) {
        pushHistory();
        appState.prefs.risks[section] = Number(input.value);
        document.getElementById(`${section.toLowerCase()}RiskValue`).textContent = input.value;
        markDirty();
      }
      ui.tn45Risk.addEventListener("change", () => updateRisk("TN45", ui.tn45Risk));
      ui.tn48Risk.addEventListener("change", () => updateRisk("TN48", ui.tn48Risk));
      ui.tn45Risk.addEventListener("input", () => { ui.tn45RiskValue.textContent = ui.tn45Risk.value; });
      ui.tn48Risk.addEventListener("input", () => { ui.tn48RiskValue.textContent = ui.tn48Risk.value; });

      ui.generateButton.addEventListener("click", () => generateSchedules());
      ui.themeButton.addEventListener("click", toggleTheme);
      ui.undoButton.addEventListener("click", undoLastChange);
      ui.resetButton.addEventListener("click", resetPreferences);
      ui.previousOption.addEventListener("click", () => navigateOptions(-1));
      ui.nextOption.addEventListener("click", () => navigateOptions(1));
      ui.scheduleOption.addEventListener("change", () => {
        if (appState.dirty) return;
        appState.draftSwap = null;
        appState.selectedIndex = Number(ui.scheduleOption.value);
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
          } else if (appState.draftSwap) {
            appState.draftSwap = null;
            renderApp();
          }
        }
      });

      loadPreferences();
      loadTheme();
      syncPreferenceControls();
      initPanels();
      generateSchedules({ recordHistory: false, preferredSelection: appState.prefs.lastSelection });
})();
