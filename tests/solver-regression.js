const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

class ElementStub {
  constructor() {
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.disabled = false;
    this.hidden = false;
    this.checked = false;
    this.style = {};
    this.style.setProperty = function setProperty(name, value) { this[name] = value; };
    this.dataset = {};
    this.children = [];
    this.className = "";
    this.listeners = {};
    this.classList = {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; }
    };
  }
  addEventListener(type, handler) {
    this.listeners[type] = this.listeners[type] || [];
    this.listeners[type].push(handler);
  }
  dispatch(type, event = {}) {
    const payload = { target: this, ...event };
    for (const handler of this.listeners[type] || []) handler(payload);
  }
  appendChild(child) { this.children.push(child); }
  focus() {}
  remove() {}
  setAttribute() {}
  getBoundingClientRect() { return { height: 240 }; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  matches() { return false; }
  closest() { return null; }
}

const elements = new Map();
const documentStub = {
  documentElement: new ElementStub(),
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, new ElementStub());
    return elements.get(id);
  },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  createElement() { return new ElementStub(); },
  addEventListener() {}
};

const storage = new Map();
const context = {
  console,
  document: documentStub,
  localStorage: {
    getItem(key) { return storage.get(key) ?? null; },
    setItem(key, value) { storage.set(key, String(value)); }
  },
  requestAnimationFrame(callback) { callback(); },
  setTimeout() {},
  clearTimeout() {},
  Intl,
  Set,
  Map,
  Object,
  Array,
  Number,
  String,
  Math,
  JSON
};
context.globalThis = context;

const htmlPath = path.join(__dirname, "..", "Schedule_Optimizer.html");
const html = fs.readFileSync(htmlPath, "utf8");
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.ok(scripts.length, "The optimizer must include an inline script.");

const exposed = `
globalThis.__schedulerTest = {
  DAYS, SECTIONS, SUBJECTS, PORTAL_UNAVAILABLE, offerings, appState, defaultPreferences,
  enumerateSchedules, diversifySchedules,
  hardValid: globalThis.FEUScheduler.solver.hardValid,
  meetingAllowed: globalThis.FEUScheduler.solver.meetingAllowed,
  satisfiesFreeDays: globalThis.FEUScheduler.solver.satisfiesFreeDays,
  validReplacement: globalThis.FEUScheduler.solver.validReplacement,
  validateManualSelection, manualOptionAvailability,
  analyzeFreeDayFlexibility, offeringKey, offeringStatus, sectionRisk,
  applyTheme, applyManualChoice, applyPendingChanges,
  cacheLatestSchedule, readLatestSchedule, migrateLastSelectionToLatest, loadLatestSchedule, startManualSchedule,
  setOfferingStatus, setBlockStatus,
  saveCurrentSchedule, openSavedSchedule, copySavedSchedule,
  deleteSavedSchedule, renameSavedSchedule, loadSavedSchedules,
  openEasterEgg, closeEasterEgg, ui
};
`;
const script = scripts.at(-1)[1].replace(/\n\s*\}\)\(\);\s*$/, `${exposed}\n})();`);
vm.runInNewContext(script, context, { filename: "Schedule_Optimizer.html" });

const api = context.__schedulerTest;
assert.ok(api, "Test API exposure failed.");
assert.equal(api.appState.ranked.length, 0, "Startup must leave the schedule empty.");
assert.deepEqual(
  Object.keys(api.appState.prefs.locks),
  [],
  "Startup must not restore hidden subject locks into an empty schedule."
);

api.appState.theme = "dark";
api.applyTheme();
assert.equal(documentStub.documentElement.dataset.theme, "dark", "Dark theme must apply to the document root.");
assert.equal(api.ui.themeButtonLabel.textContent, "Light", "Theme button must describe the available opposite theme.");
api.ui.themeButton.dispatch("click");
assert.equal(documentStub.documentElement.dataset.theme, "light", "Theme button must toggle back to light mode.");
api.ui.easterEgg.hidden = true;
for (let click = 0; click < 66; click++) api.ui.easterEggTrigger.dispatch("click");
assert.equal(api.ui.easterEgg.hidden, true, "Easter egg must remain hidden before the 67th click.");
api.ui.easterEggTrigger.dispatch("click");
assert.equal(api.ui.easterEgg.hidden, false, "Easter egg overlay must open.");
assert.equal(api.ui.fireworks.children.length, 9, "Easter egg should build nine firework bursts.");
api.closeEasterEgg();
assert.equal(api.ui.easterEgg.hidden, true, "Easter egg overlay must close.");

function signature(candidate) {
  return api.SUBJECTS.map(subject => {
    const selected = candidate.selection.find(item => item.subject === subject.code);
    return `${subject.code}:${selected.section}`;
  }).join("|");
}

function solve(prefs) {
  return api.enumerateSchedules(prefs);
}

function assertValidSet(candidates, prefs, label) {
  assert.ok(candidates.length > 0, `${label} should return at least one schedule.`);
  for (const candidate of candidates.slice(0, 50)) {
    assert.equal(candidate.selection.length, 6, `${label}: every schedule needs six subjects.`);
    assert.equal(new Set(candidate.selection.map(item => item.subject)).size, 6, `${label}: subjects must be unique.`);
    assert.ok(api.hardValid(candidate.selection, prefs), `${label}: schedule violates a hard constraint.`);
  }
}

const defaults = api.defaultPreferences();
assert.equal(defaults.schemaVersion, 4, "Portal availability requires preference schema 4.");
assert.equal(Object.keys(api.PORTAL_UNAVAILABLE).length, 7, "Expected six TN42 offerings and GED0065 TN46 to be portal-unavailable.");
for (const subject of api.SUBJECTS) {
  assert.equal(api.offeringStatus(defaults, subject.code, "TN42"), "unavailable", `${subject.code} TN42 must stay unavailable.`);
}
assert.equal(api.offeringStatus(defaults, "GED0065", "TN46"), "unavailable", "GED0065 TN46 must stay unavailable.");
defaults.statuses[api.offeringKey("GED0049", "TN42")] = "available";
assert.equal(
  api.offeringStatus(defaults, "GED0049", "TN42"),
  "unavailable",
  "Stale saved preferences must not make a portal-unavailable offering selectable."
);
api.appState.prefs = api.defaultPreferences();
api.appState.history = [];
api.setBlockStatus("TN45", "full");
for (const subject of api.SUBJECTS) {
  assert.equal(api.offeringStatus(api.appState.prefs, subject.code, "TN45"), "full", `Entire-block rules must affect ${subject.code} TN45.`);
}
api.setBlockStatus("TN45", "available");
for (const subject of api.SUBJECTS) {
  assert.equal(api.offeringStatus(api.appState.prefs, subject.code, "TN45"), "available", `Removing an entire-block rule must restore ${subject.code} TN45.`);
}
api.setOfferingStatus("CS0037", "TN41", "unavailable");
assert.equal(api.offeringStatus(api.appState.prefs, "CS0037", "TN41"), "unavailable", "A specific course/block must be markable as unavailable.");
assert.equal(api.offeringStatus(api.appState.prefs, "CS0039", "TN41"), "available", "A specific course rule must not affect other courses in the block.");
api.setOfferingStatus("CS0037", "TN41", "available");
api.setBlockStatus("TN42", "available");
for (const subject of api.SUBJECTS) {
  assert.equal(api.offeringStatus(api.appState.prefs, subject.code, "TN42"), "unavailable", "Portal-recorded TN42 restrictions must remain protected.");
}
api.appState.prefs = api.defaultPreferences();
const editableRiskPrefs = api.defaultPreferences();
delete editableRiskPrefs.risks.TN45;
assert.equal(api.sectionRisk("TN45", editableRiskPrefs), 2, "Removing a demand-risk block should restore normal risk.");
editableRiskPrefs.risks.TN41 = 8;
assert.equal(api.sectionRisk("TN41", editableRiskPrefs), 8, "Added demand-risk blocks should use their selected value.");
const defaultResults = solve(defaults);
assertValidSet(defaultResults, defaults, "Auto");
assert.ok(defaultResults.every(candidate => candidate.selection.every(item => item.section !== "TN42")), "TN42 must never appear in generated schedules.");
assert.ok(defaultResults.every(candidate => candidate.selection.every(item => !(item.subject === "GED0065" && item.section === "TN46"))), "GED0065 TN46 must never appear in generated schedules.");
for (const candidate of defaultResults) {
  for (const alternatives of Object.values(candidate.fallbackMap)) {
    assert.ok(alternatives.every(item => item.section !== "TN42"), "TN42 must not appear as a fallback.");
    assert.ok(alternatives.every(item => !(item.subject === "GED0065" && item.section === "TN46")), "GED0065 TN46 must not appear as a fallback.");
  }
}
assert.equal(
  defaultResults[0].metrics.classDays,
  Math.min(...defaultResults.map(candidate => candidate.metrics.classDays)),
  "Auto must rank the minimum achievable class-day count first."
);
assert.equal(
  defaultResults[0].selection.some(item => item.section === "TN45" || item.section === "TN48"),
  false,
  "The first choice should avoid TN45 and TN48 when a strong non-avoided result exists."
);

const defaultManualMap = Object.fromEntries(defaultResults[0].selection.map(item => [item.subject, item.section]));
const validManual = api.validateManualSelection(defaultManualMap, defaults);
assert.equal(validManual.complete, true, "A six-subject manual schedule should be complete.");
assert.equal(validManual.valid, true, "The optimizer's top schedule should pass manual validation.");
const partialManual = api.validateManualSelection({ [api.SUBJECTS[0].code]: defaultManualMap[api.SUBJECTS[0].code] }, defaults);
assert.equal(partialManual.complete, false, "A partial manual schedule must not be applicable.");
assert.equal(partialManual.missing.length, api.SUBJECTS.length - 1, "Manual validation should identify missing subjects.");

const fullManualPrefs = api.defaultPreferences();
const fullSubject = api.SUBJECTS[0].code;
fullManualPrefs.statuses[api.offeringKey(fullSubject, defaultManualMap[fullSubject])] = "full";
const fullManual = api.validateManualSelection(defaultManualMap, fullManualPrefs);
assert.ok(fullManual.issues.some(issue => issue.type === "full"), "Manual validation must reject a Full block.");
const fullAvailability = api.manualOptionAvailability(
  defaultManualMap,
  fullSubject,
  defaultManualMap[fullSubject],
  fullManualPrefs
);
assert.equal(fullAvailability.allowed, false);
assert.equal(fullAvailability.state, "full", "Full choices must use the red Full state.");

let overlappingManual = null;
let overlappingManualMap = null;
for (let first = 0; first < api.SUBJECTS.length && !overlappingManual; first++) {
  for (let second = first + 1; second < api.SUBJECTS.length && !overlappingManual; second++) {
    const leftSubject = api.SUBJECTS[first].code;
    const rightSubject = api.SUBJECTS[second].code;
    for (const left of api.offerings[leftSubject]) {
      for (const right of api.offerings[rightSubject]) {
        const candidateMap = { ...defaultManualMap, [leftSubject]: left.section, [rightSubject]: right.section };
        const validation = api.validateManualSelection(candidateMap, defaults);
        if (validation.issues.some(issue => issue.type === "overlap")) {
          overlappingManual = validation;
          overlappingManualMap = candidateMap;
          break;
        }
      }
      if (overlappingManual) break;
    }
  }
}
assert.ok(overlappingManual, "The fixture should contain an overlapping pair for manual-builder testing.");
assert.equal(overlappingManual.valid, false, "An overlapping manual schedule must be rejected.");
const overlapIssue = overlappingManual.issues.find(issue => issue.type === "overlap");
const conflictSubject = overlapIssue.subjects[0];
const conflictAvailability = api.manualOptionAvailability(
  overlappingManualMap,
  conflictSubject,
  overlappingManualMap[conflictSubject],
  defaults
);
assert.equal(conflictAvailability.allowed, false);
assert.equal(conflictAvailability.state, "conflict", "Overlapping choices must use the gray Conflict state.");
assert.ok(
  conflictAvailability.reasons.some(issue => issue.message.includes("conflicts with")),
  "Conflict choices should explain the other section."
);

const protectedDayPrefs = api.defaultPreferences();
const protectedSubject = api.SUBJECTS[0].code;
const protectedOffering = api.offerings[protectedSubject][0];
protectedDayPrefs.freeDays = [protectedOffering.meetings[0].day];
const protectedAvailability = api.manualOptionAvailability(
  defaultManualMap,
  protectedSubject,
  protectedOffering.section,
  protectedDayPrefs
);
assert.equal(protectedAvailability.allowed, false);
assert.equal(protectedAvailability.state, "constraint", "Protected-day choices must use the Constraint state.");
assert.ok(protectedAvailability.reasons.some(issue => issue.group === "day"));

const lockedAvailabilityPrefs = api.defaultPreferences();
const lockedChoiceSubject = api.SUBJECTS[0].code;
const lockedChoices = api.offerings[lockedChoiceSubject].filter(choice =>
  api.offeringStatus(lockedAvailabilityPrefs, lockedChoiceSubject, choice.section) === "available"
);
lockedAvailabilityPrefs.locks[lockedChoiceSubject] = lockedChoices[0].section;
const lockedAvailability = api.manualOptionAvailability(
  defaultManualMap,
  lockedChoiceSubject,
  lockedChoices[1].section,
  lockedAvailabilityPrefs
);
assert.equal(lockedAvailability.state, "locked", "A non-locked choice must explain the active lock.");

const avoidAvailabilityPrefs = api.defaultPreferences();
avoidAvailabilityPrefs.statuses[api.offeringKey(fullSubject, defaultManualMap[fullSubject])] = "avoid";
const avoidAvailability = api.manualOptionAvailability(
  defaultManualMap,
  fullSubject,
  defaultManualMap[fullSubject],
  avoidAvailabilityPrefs
);
assert.equal(avoidAvailability.allowed, true, "Avoid must remain selectable.");
assert.equal(avoidAvailability.state, "avoid", "Avoid should use a soft-warning state.");

const dayFlexibility = api.analyzeFreeDayFlexibility(defaults);
assert.equal(
  [...dayFlexibility.map(item => item.day)].sort().join("|"),
  "Monday|Saturday|Thursday|Wednesday",
  "The day-off advisor must compare Monday, Wednesday, Thursday, and Saturday."
);
assert.ok(dayFlexibility.every(item => Number.isInteger(item.count) && item.count > 0));
assert.ok(dayFlexibility.every(item => Number.isInteger(item.minClassDays) && item.minClassDays > 0));
assert.ok(dayFlexibility[0].count >= dayFlexibility[1].count, "The recommended day must have the most valid combinations.");

const avoidPrefs = api.defaultPreferences();
for (const subject of api.SUBJECTS) {
  const tn49 = api.offerings[subject.code].find(item => item.section === "TN49");
  if (tn49) avoidPrefs.statuses[api.offeringKey(subject.code, "TN49")] = "avoid";
}
const avoidResults = solve(avoidPrefs);
assertValidSet(avoidResults, avoidPrefs, "Avoid TN49");
assert.equal(
  avoidResults[0].metrics.avoidedPicks,
  0,
  "An Avoid section must not appear in the first choice when a valid schedule without it exists."
);
assert.ok(
  avoidResults.some(candidate =>
    candidate.selection.some(item => item.section === "TN49")
  ),
  "Avoid should keep the section eligible rather than treating it as Full."
);

for (const day of ["Monday", "Wednesday", "Thursday", "Saturday"]) {
  const prefs = api.defaultPreferences();
  prefs.freeDays = [day];
  const results = solve(prefs);
  assertValidSet(results, prefs, `${day}-free`);
  assert.ok(results.slice(0, 50).every(candidate => !candidate.metrics.activeDays.includes(day)));
}

for (const days of [["Monday", "Wednesday"], ["Monday", "Thursday"], ["Wednesday", "Thursday"], ["Wednesday", "Saturday"]]) {
  const prefs = api.defaultPreferences();
  prefs.freeDays = days;
  const results = solve(prefs);
  for (const candidate of results.slice(0, 50)) {
    assert.ok(days.every(day => !candidate.metrics.activeDays.includes(day)), `${days.join("+")} must keep every checked day free.`);
  }
}

const nineAmPrefs = api.defaultPreferences();
nineAmPrefs.groupedTimes.tf.start = 9;
const nineAmResults = solve(nineAmPrefs);
assert.ok(
  nineAmResults.some(candidate => candidate.selection.some(item =>
    item.meetings.some(meeting =>
      (meeting.day === "Tuesday" || meeting.day === "Friday") && meeting.start === 9
    )
  )),
  "Tuesday/Friday 9:00 AM meetings should be allowed at the 9:00 AM threshold."
);

const lateStartPrefs = api.defaultPreferences();
lateStartPrefs.groupedTimes.other.start = 13;
const lateStartResults = solve(lateStartPrefs);
assertValidSet(lateStartResults, lateStartPrefs, "Other-days-at-1PM");
assert.ok(lateStartResults.slice(0, 50).every(candidate =>
  candidate.selection.every(item => item.meetings.every(meeting =>
    meeting.day === "Tuesday" || meeting.day === "Friday" || meeting.start >= 13
  ))
));

const latestPrefs = api.defaultPreferences();
latestPrefs.groupedTimes.tf.end = 17;
latestPrefs.groupedTimes.other.end = 17;
const latestResults = solve(latestPrefs);
for (const candidate of latestResults.slice(0, 50)) {
  assert.ok(candidate.selection.every(item => item.meetings.every(meeting => meeting.end <= 17)));
}

for (const fullSections of [["TN45"], ["TN48"], ["TN45", "TN48"]]) {
  const prefs = api.defaultPreferences();
  for (const subject of api.SUBJECTS) {
    for (const option of api.offerings[subject.code]) {
      if (fullSections.includes(option.section)) {
        prefs.statuses[api.offeringKey(subject.code, option.section)] = "full";
      }
    }
  }
  const results = solve(prefs);
  assertValidSet(results, prefs, `${fullSections.join("+")}-full`);
  for (const candidate of results.slice(0, 50)) {
    assert.ok(candidate.selection.every(item => !fullSections.includes(item.section)));
    for (const alternatives of Object.values(candidate.fallbackMap)) {
      assert.ok(alternatives.every(item => !fullSections.includes(item.section)));
    }
  }
}

const singleOfferingPrefs = api.defaultPreferences();
const singleFullSubject = api.SUBJECTS[0].code;
const singleFullSection = defaultManualMap[singleFullSubject];
singleOfferingPrefs.statuses[api.offeringKey(singleFullSubject, singleFullSection)] = "full";
const otherSubjectWithBlock = api.SUBJECTS.find(subject =>
  subject.code !== singleFullSubject
    && api.offerings[subject.code].some(option => option.section === singleFullSection)
);
assert.ok(otherSubjectWithBlock, "The fixture should share blocks across subjects.");
assert.equal(
  api.offeringStatus(singleOfferingPrefs, otherSubjectWithBlock.code, singleFullSection),
  "available",
  "Marking one subject/block Full must not mark the same block Full for another subject."
);
const singleOfferingResults = solve(singleOfferingPrefs);
assertValidSet(singleOfferingResults, singleOfferingPrefs, "One subject offering full");
assert.ok(singleOfferingResults.every(candidate =>
  candidate.selection.find(item => item.subject === singleFullSubject).section !== singleFullSection
));
const singleOfferingFlexibility = api.analyzeFreeDayFlexibility(singleOfferingPrefs);
assert.ok(
  singleOfferingFlexibility.some(item => {
    const baseline = dayFlexibility.find(day => day.day === item.day);
    return baseline && item.count < baseline.count;
  }),
  "Most flexible day counts must update when one subject offering becomes Full."
);

const lockedPrefs = api.defaultPreferences();
const lockedSubject = api.SUBJECTS[0].code;
const lockedSection = defaultResults[0].selection.find(item => item.subject === lockedSubject).section;
lockedPrefs.locks[lockedSubject] = lockedSection;
const lockedResults = solve(lockedPrefs);
assertValidSet(lockedResults, lockedPrefs, "Locked subject");
assert.ok(lockedResults.every(candidate =>
  candidate.selection.find(item => item.subject === lockedSubject).section === lockedSection
));
assert.ok(
  lockedResults.every(candidate => candidate.fallbackMap[lockedSubject].length === 0),
  "A locked subject must not advertise replacement choices elsewhere in the app."
);

for (const candidate of defaultResults.slice(0, 30)) {
  for (const subject of api.SUBJECTS) {
    for (const alternative of candidate.fallbackMap[subject.code]) {
      assert.ok(
        api.validReplacement(candidate.selection, subject.code, alternative, defaults),
        `Fallback ${subject.code}/${alternative.section} must preserve every hard constraint.`
      );
    }
  }
}

const immediateCandidate = defaultResults[0];
const immediateSubject = api.SUBJECTS.find(subject => immediateCandidate.fallbackMap[subject.code].length);
const immediateAlternative = immediateCandidate.fallbackMap[immediateSubject.code][0];
api.appState.prefs = api.defaultPreferences();
api.appState.ranked = [immediateCandidate];
api.appState.selectedIndex = 0;
api.appState.manualDraft = Object.fromEntries(immediateCandidate.selection.map(item => [item.subject, item.section]));
api.appState.history = [];
api.appState.dirty = false;
api.applyManualChoice(immediateSubject.code, immediateAlternative.section);
assert.equal(
  api.appState.ranked[0].selection.find(item => item.subject === immediateSubject.code).section,
  immediateAlternative.section,
  "Clicking an available Make a schedule choice must update the timetable candidate immediately."
);
assert.equal(api.appState.dirty, false, "An immediately applied valid choice should remain current.");
assert.equal(api.appState.history.length, 1, "Immediate section changes must remain undoable.");
assert.equal(
  api.appState.prefs.locks[immediateSubject.code],
  immediateAlternative.section,
  "Every manual section choice must lock automatically."
);
const appliedSignature = signature(api.appState.ranked[0]);
api.appState.dirty = true;
api.applyPendingChanges();
assert.equal(
  signature(api.appState.ranked[0]),
  appliedSignature,
  "Apply changes must preserve the configured schedule instead of generating a replacement."
);
assert.equal(api.appState.dirty, false, "Apply changes must clear the pending state.");

storage.delete("feutech-scheduler-latest-v1");
api.appState.prefs.lastSelection = Object.fromEntries(api.appState.ranked[0].selection.map(item => [item.subject, item.section]));
assert.equal(api.migrateLastSelectionToLatest(), true, "A valid pre-update last selection should migrate into the latest cache.");
assert.equal(api.cacheLatestSchedule(), true, "A complete valid schedule should be cached automatically.");
const cachedSignature = signature(api.appState.ranked[0]);
assert.ok(api.readLatestSchedule(), "The latest schedule cache should be readable.");
api.appState.ranked = [];
api.appState.manualDraft = {};
api.loadLatestSchedule();
assert.equal(signature(api.appState.ranked[0]), cachedSignature, "Load previous must restore the cached schedule.");
api.appState.prefs.freeDays = ["Monday"];
api.startManualSchedule();
assert.equal(api.appState.ranked.length, 0, "Manual mode must start from an empty schedule.");
assert.deepEqual([...api.appState.prefs.freeDays], [], "Manual mode must clear protected-day constraints.");
assert.equal(api.appState.prefs.groupedTimes.tf.start, 7, "Manual mode must allow all listed Tuesday/Friday start times.");
assert.equal(api.appState.prefs.groupedTimes.other.start, 7, "Manual mode must allow all listed start times on other days.");
assert.ok(api.readLatestSchedule(), "Starting manually must not delete the latest cached schedule.");
api.loadLatestSchedule();
assert.equal(signature(api.appState.ranked[0]), cachedSignature, "The cached schedule must remain loadable after starting manual mode.");

api.appState.savedSchedules = [];
api.appState.activeSavedId = null;
api.saveCurrentSchedule();
assert.equal(api.appState.savedSchedules.length, 1, "Save must create a local schedule version.");
const originalSavedId = api.appState.savedSchedules[0].id;
api.renameSavedSchedule(originalSavedId, "Thursday plan");
assert.equal(api.appState.savedSchedules[0].name, "Thursday plan", "Saved schedules must be renameable.");
api.copySavedSchedule(originalSavedId);
assert.equal(api.appState.savedSchedules.length, 2, "Copy must create an independent schedule version.");
const copiedSavedId = api.appState.activeSavedId;
assert.notEqual(copiedSavedId, originalSavedId, "A copied version needs its own stable ID.");
api.openSavedSchedule(originalSavedId);
assert.equal(api.appState.activeSavedId, originalSavedId, "Open must make the selected saved version editable.");
api.deleteSavedSchedule(copiedSavedId);
assert.equal(api.appState.savedSchedules.length, 1, "Delete must remove only the selected saved version.");
api.appState.savedSchedules = [];
api.loadSavedSchedules();
assert.equal(api.appState.savedSchedules.length, 1, "Saved schedule versions must reload from browser storage.");

assert.equal(api.SUBJECTS.some(subject => subject.code === "GED0085"), false, "Gender and Society must remain excluded.");
assert.equal(signature(solve(api.defaultPreferences())[0]), signature(solve(api.defaultPreferences())[0]), "Ranking must be deterministic.");

const top = defaultResults[0];
console.log("Solver regression checks passed.");
console.log(`Default top: ${signature(top)}`);
console.log(`Default free days: ${top.metrics.freeAll.join(", ")}`);
console.log(`Default class days: ${top.metrics.classDays}`);
console.log(`Default fallbacks: ${top.totalBackups} total, minimum ${top.minBackups}`);
console.log(`Default valid combinations: ${defaultResults.length}`);
console.log(`Day-off flexibility: ${dayFlexibility.map(item => `${item.day} ${item.count.toLocaleString()} mixes / min ${item.minClassDays} class days`).join(" · ")}`);
