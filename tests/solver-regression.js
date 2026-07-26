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
  DAYS, SECTIONS, SUBJECTS, offerings, appState, defaultPreferences,
  enumerateSchedules, diversifySchedules, hardValid, meetingAllowed,
  satisfiesFreeDays, validReplacement, analyzeFreeDayFlexibility,
  applyTheme, openEasterEgg, closeEasterEgg, ui
};
`;
const script = scripts.at(-1)[1].replace(/\n\s*\}\)\(\);\s*$/, `${exposed}\n})();`);
vm.runInNewContext(script, context, { filename: "Schedule_Optimizer.html" });

const api = context.__schedulerTest;
assert.ok(api, "Test API exposure failed.");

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
assert.ok(
  Object.values(defaults.statuses).every(status => status === "available"),
  "Section statuses should default to Available; TN45/TN48 risk is handled separately."
);
const defaultResults = solve(defaults);
assertValidSet(defaultResults, defaults, "Auto");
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
avoidPrefs.statuses.TN49 = "avoid";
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
  for (const section of fullSections) prefs.statuses[section] = "full";
  const results = solve(prefs);
  assertValidSet(results, prefs, `${fullSections.join("+")}-full`);
  for (const candidate of results.slice(0, 50)) {
    assert.ok(candidate.selection.every(item => !fullSections.includes(item.section)));
    for (const alternatives of Object.values(candidate.fallbackMap)) {
      assert.ok(alternatives.every(item => !fullSections.includes(item.section)));
    }
  }
}

const lockedPrefs = api.defaultPreferences();
const lockedSubject = api.SUBJECTS[0].code;
const lockedSection = defaultResults[0].selection.find(item => item.subject === lockedSubject).section;
lockedPrefs.locks[lockedSubject] = lockedSection;
const lockedResults = solve(lockedPrefs);
assertValidSet(lockedResults, lockedPrefs, "Locked subject");
assert.ok(lockedResults.every(candidate =>
  candidate.selection.find(item => item.subject === lockedSubject).section === lockedSection
));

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
