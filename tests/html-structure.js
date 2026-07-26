const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "Schedule_Optimizer.html"), "utf8");
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
const labels = [...html.matchAll(/<label[^>]+for="([^"]+)"/g)].map(match => match[1]);
const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
const missingLabelTargets = labels.filter(target => !ids.includes(target));

assert.deepEqual(duplicateIds, [], `Duplicate element IDs: ${duplicateIds.join(", ")}`);
assert.deepEqual(missingLabelTargets, [], `Labels without matching controls: ${missingLabelTargets.join(", ")}`);
assert.equal((html.match(/<script>/g) || []).length, 1, "The offline build should use one inline script.");
assert.ok(html.includes('class="workspace"'), "The fixed schedule/control workspace is missing.");
assert.ok(html.indexOf('class="schedule-stage"') < html.indexOf('class="control-rail"'), "Schedule must precede the control rail.");
assert.equal((html.match(/class="bento-card"/g) || []).length, 8, "Expected eight collapsible bento panels.");
assert.ok(
  html.includes('id="free-Monday"')
    && html.includes('id="free-Wednesday"')
    && html.includes('id="free-Thursday"')
    && html.includes('id="free-Saturday"'),
  "All four supported free-day checkboxes must be present."
);
assert.ok(html.includes('data-time-mode="grouped"') && html.includes('data-time-mode="daily"'));
assert.ok(html.includes('data-panel="subjects"') && html.includes('data-panel="section-status"'));
assert.ok(html.includes("Ctrl+Z"), "Undo shortcut guidance is missing.");
assert.ok(html.includes('id="resultFreshness"'), "Current/stale result feedback is missing.");
assert.ok(html.includes('id="preferenceSummary"'), "Active preference summary is missing.");
assert.equal(html.includes('id="previousOptionRail"'), false, "Generate panel must not duplicate schedule navigation.");
assert.equal(html.includes('id="nextOptionRail"'), false, "Generate panel must not duplicate schedule navigation.");
assert.equal(html.includes("const state ="), false, "Commented legacy application state should be removed.");
assert.ok(html.includes('id="themeButton"'), "Theme toggle is missing.");
assert.ok(html.includes('id="easterEggTrigger"') && html.includes('id="easterEgg"'), "67-click easter egg controls are missing.");
assert.ok(html.includes('id="dayOffAdvisor"'), "Matching day-off advisor is missing.");
assert.ok(html.includes('html[data-theme="dark"]'), "Dark theme styles are missing.");

console.log(`HTML structure checks passed: ${new Set(ids).size} unique IDs and 8 bento panels.`);
