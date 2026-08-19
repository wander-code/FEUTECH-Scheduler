const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "Schedule_Optimizer.html"), "utf8");
const workspaceCss = fs.readFileSync(path.join(__dirname, "..", "src", "styles", "workspace.css"), "utf8");
const ids = [...html.matchAll(/(?:^|\s)id="([^"]+)"/g)].map(match => match[1]);
const labels = [...html.matchAll(/<label[^>]+for="([^"]+)"/g)].map(match => match[1]);
const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
const missingLabelTargets = labels.filter(target => !ids.includes(target));

assert.deepEqual(duplicateIds, [], `Duplicate element IDs: ${duplicateIds.join(", ")}`);
assert.deepEqual(missingLabelTargets, [], `Labels without matching controls: ${missingLabelTargets.join(", ")}`);
assert.equal((html.match(/<script>/g) || []).length, 1, "The offline build should use one inline script.");
assert.ok(html.includes('class="workspace"'), "The fixed schedule/control workspace is missing.");
assert.ok(html.indexOf('class="schedule-stage"') < html.indexOf('class="control-rail"'), "Schedule must precede the control rail.");
assert.equal((html.match(/class="bento-card(?: [^"]*)?"/g) || []).length, 7, "Expected seven focused bento panels.");
assert.ok(
  html.includes('id="free-Monday"')
    && html.includes('id="free-Wednesday"')
    && html.includes('id="free-Thursday"')
    && html.includes('id="free-Saturday"'),
  "All four supported free-day checkboxes must be present."
);
assert.ok(html.includes('data-time-mode="grouped"') && html.includes('data-time-mode="daily"'));
assert.ok(html.includes('data-panel="manual-builder"') && html.includes('data-panel="constraints"'));
assert.equal(html.includes('data-panel="subjects"'), false, "Subjects must be merged into Make a schedule.");
assert.equal(html.includes('data-panel="generate"'), false, "Generate must live in the top bar.");
assert.equal(html.includes('data-panel="free-days"'), false, "Free-day controls should live inside Constraints.");
assert.equal(html.includes('data-panel="time-window"'), false, "Time controls should live inside Constraints.");
assert.equal(html.includes('data-panel="section-status"'), false, "Section rules should live inside Constraints.");
assert.ok(
  html.includes('data-panel="availability"')
    && html.includes('id="availabilityScope"')
    && html.includes('id="availabilitySection"')
    && html.includes('id="availabilitySubject"')
    && html.includes('id="availabilityStatus"')
    && html.includes('id="applyAvailability"'),
  "The dedicated block/course Availability module is incomplete."
);
assert.ok(html.includes("Ctrl+Z"), "Undo shortcut guidance is missing.");
assert.ok(html.includes('id="resultFreshness"'), "Current/stale result feedback is missing.");
assert.ok(html.includes('id="preferenceSummary"'), "Active preference summary is missing.");
assert.equal(html.includes('id="previousOptionRail"'), false, "Generate panel must not duplicate schedule navigation.");
assert.equal(html.includes('id="nextOptionRail"'), false, "Generate panel must not duplicate schedule navigation.");
assert.equal(html.includes("const state ="), false, "Commented legacy application state should be removed.");
assert.ok(html.includes('id="themeButton"'), "Theme toggle is missing.");
assert.ok(html.includes('id="easterEggTrigger"') && html.includes('id="easterEgg"'), "67-click easter egg controls are missing.");
assert.ok(html.includes('id="dayOffAdvisor"') && html.includes("Most flexible day"), "Flexible-day analysis is missing.");
assert.equal(html.includes("Matching day-off advisor"), false, "The obsolete matching-day label should be removed.");
assert.ok(html.includes('html[data-theme="dark"]'), "Dark theme styles are missing.");
assert.ok(html.includes('id="boardEditor"') && html.includes("Click to customize"), "On-board class editing is missing.");
assert.ok(
  html.includes('name: "Social Issues and Professional Practice"')
    && html.includes('name: "CS Elective - Introduction to Cybersecurity and Cybersecurity Essentials"')
    && html.includes('class="class-course"'),
  "Course codes and official subject names must both be available in the schedule UI."
);
assert.ok(
  html.includes('id="manualBuilder"') && html.includes('data-manual-lock=') && html.includes('data-offering-status='),
  "The unified immediate schedule builder is missing."
);
assert.equal(html.includes('id="manualApply"'), false, "Immediate schedule choices must not require a redundant Apply button.");
assert.ok(html.includes("validateManualSelection"), "Manual schedules must use live solver validation.");
assert.ok(html.includes("manualOptionAvailability"), "Every manual choice should use centralized availability reasons.");
assert.ok(
  html.includes('data-legend="unavailable"') && html.includes('data-legend="full"') && html.includes('data-legend="conflict"'),
  "The Portal unavailable/Full/conflict legend is missing."
);
assert.ok(html.includes('id="portalAvailabilitySummary"'), "Known portal-unavailable offerings need a persistent visible summary.");
assert.ok(
  html.includes('class="manual-meeting-row"')
    && html.includes('<strong>${safeText(meeting.day)}</strong>')
    && html.includes('displayMeetingTime(meeting)'),
  "Manual section choices need aligned, full-day meeting rows with exact portal times."
);
assert.ok(
  html.indexOf('id="generateButton"') < html.indexOf('class="workspace"')
    && html.includes('id="generateMenuButton"')
    && html.includes('id="generatePopover"'),
  "Generate and its constraints dropdown must live in the top bar."
);
assert.ok(
  html.includes('id="shuffleRemainingButton"')
    && html.includes('id="applyPreferencesButton"'),
  "Generate must expose separate Shuffle remaining and Apply changes actions."
);
assert.ok(
  html.includes("Choose your path")
    && html.includes('data-empty-action="manual"')
    && html.includes('data-empty-action="generate"')
    && html.includes('data-empty-action="latest"'),
  "The application must start with clear manual, generate, and load-previous choices."
);
assert.ok(html.includes('id="loadLatestButton"') && html.includes("LATEST_SCHEDULE_KEY"), "Latest-schedule cache controls are missing.");
assert.equal(
  html.includes('generateSchedules({ recordHistory: false, preferredSelection: appState.prefs.lastSelection })'),
  false,
  "Startup must not generate or restore a schedule automatically."
);
assert.match(
  workspaceCss,
  /\.topbar\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*100;/s,
  "The Generate area must stay above the scrolling bento headings."
);
assert.match(
  workspaceCss,
  /\.generate-popover\s*\{[^}]*max-height:[^;}]+;[^}]*overflow-y:\s*auto;/s,
  "The Generate dropdown must remain usable on short viewports."
);
assert.match(
  workspaceCss,
  /\.workspace\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*0;/s,
  "The workspace and sticky bento headings must stay below the Generate overlay."
);
assert.ok(html.includes('id="riskControls"') && html.includes('id="addRiskBlock"'), "Dynamic demand-risk controls are missing.");
assert.ok(html.includes("offeringKey(subjectCode, section)"), "Availability must be stored per subject offering.");
assert.ok(
  html.includes('id="saveScheduleButton"')
    && html.includes('id="downloadScheduleButton"')
    && html.includes('id="savedScheduleList"'),
  "Saved schedule and PNG actions are missing."
);
assert.ok(
  html.includes("SAVED_SCHEDULES_KEY")
    && html.includes("saveCurrentSchedule")
    && html.includes("openSavedSchedule")
    && html.includes("copySavedSchedule")
    && html.includes("deleteSavedSchedule"),
  "Saved schedule persistence and version actions are incomplete."
);
assert.ok(
  html.includes("downloadSchedulePng")
    && html.includes('canvas.toBlob')
    && html.includes('"image/png"'),
  "Offline PNG schedule export is missing."
);

console.log(`HTML structure checks passed: ${new Set(ids).size} unique IDs and 7 focused bento panels.`);
