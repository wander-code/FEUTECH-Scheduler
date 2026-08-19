(() => {
  "use strict";
  const {
    DAYS, SECTIONS, FREE_DAY_CHOICES, PORTAL_UNAVAILABLE, SUBJECTS, offerings
  } = globalThis.FEUScheduler.data;

      function sectionRisk(section, prefs) {
        if (Object.prototype.hasOwnProperty.call(prefs.risks, section)) return Number(prefs.risks[section]);
        return 2;
      }

      function offeringKey(subjectCode, section) {
        return `${subjectCode}|${section}`;
      }

      function offeringStatus(prefs, subjectCode, section) {
        const key = offeringKey(subjectCode, section);
        if (PORTAL_UNAVAILABLE[key]) return "unavailable";
        return prefs.statuses[key] || "available";
      }

      function offeringIsBlocked(prefs, subjectCode, section) {
        return ["full", "unavailable"].includes(offeringStatus(prefs, subjectCode, section));
      }

      function timeWindowFor(day, prefs) {
        if (prefs.timeMode === "daily") return prefs.dailyTimes[day];
        return day === "Tuesday" || day === "Friday"
          ? prefs.groupedTimes.tf
          : prefs.groupedTimes.other;
      }

      function meetingAllowed(meeting, prefs) {
        const window = timeWindowFor(meeting.day, prefs);
        return meeting.start >= Number(window.start) && meeting.end <= Number(window.end);
      }

      function overlaps(a, b) {
        return a.day === b.day && a.start < b.end && b.start < a.end;
      }

      function offeringConflicts(offering, selected) {
        for (const chosen of selected) {
          for (const a of offering.meetings) {
            for (const b of chosen.meetings) {
              if (overlaps(a, b)) return true;
            }
          }
        }
        return false;
      }

      function activeDaysFor(selection) {
        return new Set(selection.flatMap(item => item.meetings.map(meeting => meeting.day)));
      }

      function satisfiesFreeDays(selection, prefs) {
        const active = activeDaysFor(selection);
        if (prefs.freeDays.length) return prefs.freeDays.every(day => !active.has(day));
        return true;
      }

      function scheduleConflicts(selection) {
        const meetings = selection.flatMap(item => item.meetings);
        for (let i = 0; i < meetings.length; i++) {
          for (let j = i + 1; j < meetings.length; j++) {
            if (overlaps(meetings[i], meetings[j])) return true;
          }
        }
        return false;
      }

      function hardValid(selection, prefs) {
        if (selection.length !== SUBJECTS.length) return false;
        return new Set(selection.map(item => item.subject)).size === SUBJECTS.length
          && selection.every(item => !offeringIsBlocked(prefs, item.subject, item.section))
          && selection.every(item => item.meetings.every(meeting => meetingAllowed(meeting, prefs)))
          && !scheduleConflicts(selection)
          && satisfiesFreeDays(selection, prefs);
      }

      function offeringConstraintIssues(chosen, subjectCode, prefs) {
        const issues = [];
        const status = offeringStatus(prefs, subjectCode, chosen.section);
        if (status === "unavailable") {
          issues.push({
            type: "unavailable",
            group: "section",
            subjects: [subjectCode],
            message: PORTAL_UNAVAILABLE[offeringKey(subjectCode, chosen.section)] || `${chosen.section} is marked Unavailable.`
          });
        } else if (status === "full") {
          issues.push({
            type: "full",
            group: "section",
            subjects: [subjectCode],
            message: `${chosen.section} is marked Full in Constraints.`
          });
        }
        if (prefs.locks[subjectCode] && prefs.locks[subjectCode] !== chosen.section) {
          issues.push({
            type: "lock",
            group: "section",
            subjects: [subjectCode],
            message: `${subjectCode} is locked to ${prefs.locks[subjectCode]}.`
          });
        }
        for (const meeting of chosen.meetings) {
          if (!meetingAllowed(meeting, prefs)) {
            const window = timeWindowFor(meeting.day, prefs);
            issues.push({
              type: "time",
              group: "time",
              subjects: [subjectCode],
              message: `${meeting.day} ${meeting.start}:00–${meeting.end}:00 is outside the allowed ${window.start}:00–${window.end}:00 window.`
            });
          }
          if (prefs.freeDays.includes(meeting.day)) {
            issues.push({
              type: "free-day",
              group: "day",
              subjects: [subjectCode],
              message: `${meeting.day} is set as a day to keep free.`
            });
          }
        }
        return issues;
      }

      function overlapIssue(a, b) {
        for (const left of a.meetings) {
          const right = b.meetings.find(item => overlaps(left, item));
          if (right) {
            return {
              type: "overlap",
              group: "schedule",
              subjects: [a.subject, b.subject],
              message: `${a.subject} ${a.section} conflicts with ${b.subject} ${b.section} on ${left.day} ${left.start}:00–${Math.min(left.end, right.end)}:00.`
            };
          }
        }
        return null;
      }

      function optionAvailabilityForSelection(selection, subjectCode, chosen, prefs) {
        const reasons = offeringConstraintIssues(chosen, subjectCode, prefs);
        for (const other of selection) {
          if (other.subject === subjectCode) continue;
          const issue = overlapIssue(chosen, other);
          if (issue) reasons.push(issue);
        }
        let state = "available";
        if (reasons.some(issue => issue.type === "unavailable")) {
          state = "unavailable";
        } else if (reasons.some(issue => issue.type === "full")) {
          state = "full";
        } else if (reasons.some(issue => issue.type === "overlap")) {
          state = "conflict";
        } else if (reasons.some(issue => issue.type === "lock")) {
          state = "locked";
        } else if (reasons.length) {
          state = "constraint";
        } else if (offeringStatus(prefs, subjectCode, chosen.section) === "avoid") {
          state = "avoid";
        }
        return { allowed: reasons.length === 0, state, reasons };
      }

      function validateManualSelection(selectionMap, prefs) {
        const selection = [];
        const missing = [];
        const issues = [];

        for (const subject of SUBJECTS) {
          const section = selectionMap?.[subject.code];
          if (!section) {
            missing.push(subject.code);
            continue;
          }
          const chosen = offerings[subject.code].find(item => item.section === section);
          if (!chosen) {
            issues.push({
              type: "unknown",
              subjects: [subject.code],
              message: `${subject.code} does not have a ${section} offering.`
            });
            continue;
          }
          selection.push(chosen);
          issues.push(...offeringConstraintIssues(chosen, subject.code, prefs));
        }

        for (let first = 0; first < selection.length; first++) {
          for (let second = first + 1; second < selection.length; second++) {
            const issue = overlapIssue(selection[first], selection[second]);
            if (issue) issues.push(issue);
          }
        }

        const complete = missing.length === 0 && selection.length === SUBJECTS.length;
        return {
          complete,
          valid: complete && issues.length === 0,
          selection,
          missing,
          issues
        };
      }

      function manualOptionAvailability(selectionMap, subjectCode, section, prefs) {
        const nextSelection = { ...(selectionMap || {}), [subjectCode]: section };
        const chosen = offerings[subjectCode]?.find(item => item.section === section);
        if (!chosen) {
          return {
            allowed: false,
            state: "constraint",
            reasons: [{
              type: "unknown",
              group: "section",
              subjects: [subjectCode],
              message: `${subjectCode} does not have a ${section} offering.`
            }],
            selection: nextSelection
          };
        }
        const selection = SUBJECTS
          .map(subject => offerings[subject.code].find(item => item.section === nextSelection[subject.code]))
          .filter(Boolean);
        const availability = optionAvailabilityForSelection(selection, subjectCode, chosen, prefs);
        return {
          ...availability,
          selection: nextSelection
        };
      }

      function calculateMetrics(selection, prefs) {
        const active = activeDaysFor(selection);
        const freePreferred = FREE_DAY_CHOICES.filter(day => !active.has(day));
        const freeAll = DAYS.filter(day => !active.has(day));
        let gapHours = 0;
        let earlyStarts = 0;

        for (const day of DAYS) {
          const meetings = selection
            .flatMap(item => item.meetings)
            .filter(meeting => meeting.day === day)
            .sort((a,b) => a.start - b.start);
          if (!meetings.length) continue;
          if (meetings[0].start === 9) earlyStarts++;
          for (let i = 1; i < meetings.length; i++) {
            gapHours += Math.max(0, meetings[i].start - meetings[i - 1].end);
          }
        }

        const sectionCounts = {};
        for (const item of selection) {
          sectionCounts[item.section] = (sectionCounts[item.section] || 0) + 1;
        }

        const riskExposure = selection.reduce((sum, item) => sum + sectionRisk(item.section, prefs), 0);
        const avoidedPicks = selection.filter(item => offeringStatus(prefs, item.subject, item.section) === "avoid").length;
        const concentration = Object.entries(sectionCounts).reduce((sum, [section, count]) => {
          return sum + ((section === "TN45" || section === "TN48") && count > 1 ? (count - 1) * 2 : 0);
        }, 0);

        return {
          activeDays: [...active],
          freePreferred,
          freeAll,
          classDays: active.size,
          gapHours,
          earlyStarts,
          riskExposure,
          avoidedPicks,
          concentration
        };
      }

      function validReplacement(selection, subjectCode, alternative, prefs) {
        const replaced = selection.map(item => item.subject === subjectCode ? alternative : item);
        return hardValid(replaced, prefs);
      }

      function compatibleAlternatives(candidate, subjectCode, prefs) {
        if (!candidate) return [];
        const selected = candidate.selection.find(item => item.subject === subjectCode);
        if (!selected) return [];
        return offerings[subjectCode]
          .filter(alt => alt.section !== selected.section)
          .filter(alt => optionAvailabilityForSelection(candidate.selection, subjectCode, alt, prefs).allowed)
          .sort((a,b) => {
            const statusDelta = (offeringStatus(prefs, a.subject, a.section) === "avoid" ? 1 : 0)
              - (offeringStatus(prefs, b.subject, b.section) === "avoid" ? 1 : 0);
            const riskDelta = sectionRisk(a.section, prefs) - sectionRisk(b.section, prefs);
            return statusDelta || riskDelta || a.section.localeCompare(b.section);
          });
      }

      function attachFallbacks(candidate, prefs) {
        const fallbackMap = {};
        for (const selected of candidate.selection) {
          fallbackMap[selected.subject] = offerings[selected.subject]
            .filter(alt => alt.section !== selected.section)
            .filter(alt => optionAvailabilityForSelection(candidate.selection, selected.subject, alt, prefs).allowed)
            .sort((a,b) => {
              const statusDelta = (offeringStatus(prefs, a.subject, a.section) === "avoid" ? 1 : 0)
                - (offeringStatus(prefs, b.subject, b.section) === "avoid" ? 1 : 0);
              const riskDelta = sectionRisk(a.section, prefs) - sectionRisk(b.section, prefs);
              return statusDelta || riskDelta || a.section.localeCompare(b.section);
            });
        }

        const counts = Object.values(fallbackMap).map(items => items.length);
        candidate.fallbackMap = fallbackMap;
        candidate.totalBackups = counts.reduce((sum, count) => sum + count, 0);
        candidate.minBackups = Math.min(...counts);
        candidate.maxBackups = Math.max(...counts);
        candidate.metrics = calculateMetrics(candidate.selection, prefs);
        candidate.score =
          candidate.minBackups * 1300 +
          candidate.totalBackups * 115 +
          candidate.metrics.freePreferred.length * 170 +
          candidate.metrics.freeAll.length * 35 -
          candidate.metrics.riskExposure * 28 -
          candidate.metrics.concentration * 80 -
          candidate.metrics.gapHours * 8 -
          candidate.metrics.classDays * 12 -
          candidate.metrics.earlyStarts * 4;
        return candidate;
      }

      function enumerateSchedules(prefs) {
        const options = {};
        for (const subject of SUBJECTS) {
          const lockedSection = prefs.locks[subject.code];
          options[subject.code] = offerings[subject.code]
            .filter(item => !offeringIsBlocked(prefs, subject.code, item.section))
            .filter(item => !lockedSection || item.section === lockedSection)
            .filter(item => item.meetings.every(meeting => meetingAllowed(meeting, prefs)));
        }

        const orderedSubjects = [...SUBJECTS].sort((a,b) => options[a.code].length - options[b.code].length);
        if (orderedSubjects.some(subject => options[subject.code].length === 0)) {
          return [];
        }

        const valid = [];
        function walk(index, selected) {
          if (index === orderedSubjects.length) {
            if (satisfiesFreeDays(selected, prefs)) valid.push({ selection: [...selected] });
            return;
          }
          const subject = orderedSubjects[index];
          for (const option of options[subject.code]) {
            if (!offeringConflicts(option, selected)) {
              selected.push(option);
              walk(index + 1, selected);
              selected.pop();
            }
          }
        }
        walk(0, []);

        for (const candidate of valid) attachFallbacks(candidate, prefs);
        valid.sort((a,b) =>
          a.metrics.avoidedPicks - b.metrics.avoidedPicks ||
          (prefs.freeDays.length === 0 ? a.metrics.classDays - b.metrics.classDays : 0) ||
          b.score - a.score ||
          b.minBackups - a.minBackups ||
          b.totalBackups - a.totalBackups ||
          a.metrics.riskExposure - b.metrics.riskExposure
        );
        return valid;
      }

      function analyzeOneFreeDay(day, prefs) {
        const options = {};
        for (const subject of SUBJECTS) {
          const lockedSection = prefs.locks[subject.code];
          options[subject.code] = offerings[subject.code]
            .filter(item => !offeringIsBlocked(prefs, subject.code, item.section))
            .filter(item => !lockedSection || item.section === lockedSection)
            .filter(item => item.meetings.every(meeting => meeting.day !== day))
            .filter(item => item.meetings.every(meeting => meetingAllowed(meeting, prefs)));
        }

        const orderedSubjects = [...SUBJECTS].sort((a,b) => options[a.code].length - options[b.code].length);
        if (orderedSubjects.some(subject => options[subject.code].length === 0)) {
          return { day, count: 0, minClassDays: null };
        }

        let count = 0;
        let minClassDays = Infinity;
        function walk(index, selected) {
          if (index === orderedSubjects.length) {
            count++;
            minClassDays = Math.min(minClassDays, activeDaysFor(selected).size);
            return;
          }
          const subject = orderedSubjects[index];
          for (const option of options[subject.code]) {
            if (!offeringConflicts(option, selected)) {
              selected.push(option);
              walk(index + 1, selected);
              selected.pop();
            }
          }
        }
        walk(0, []);
        return { day, count, minClassDays: Number.isFinite(minClassDays) ? minClassDays : null };
      }

      function analyzeFreeDayFlexibility(prefs) {
        return FREE_DAY_CHOICES
          .map(day => analyzeOneFreeDay(day, prefs))
          .sort((a,b) => b.count - a.count || (a.minClassDays ?? 99) - (b.minClassDays ?? 99) || a.day.localeCompare(b.day));
      }

      function scheduleTimeSignature(candidate) {
        return candidate.selection
          .flatMap(item => item.meetings.map(meeting => `${meeting.day}:${meeting.start}-${meeting.end}`))
          .sort()
          .join("|");
      }

      function diversifySchedules(candidates, limit = 8) {
        const seen = new Set();
        const result = [];
        for (const candidate of candidates) {
          const signature = scheduleTimeSignature(candidate);
          if (!seen.has(signature)) {
            seen.add(signature);
            result.push(candidate);
          }
          if (result.length === limit) break;
        }
        return result;
      }

  globalThis.FEUScheduler.solver = {
    sectionRisk,
    offeringKey,
    offeringStatus,
    offeringIsBlocked,
    timeWindowFor,
    meetingAllowed,
    overlaps,
    offeringConflicts,
    activeDaysFor,
    satisfiesFreeDays,
    scheduleConflicts,
    hardValid,
    offeringConstraintIssues,
    validateManualSelection,
    manualOptionAvailability,
    calculateMetrics,
    validReplacement,
    compatibleAlternatives,
    attachFallbacks,
    enumerateSchedules,
    analyzeOneFreeDay,
    analyzeFreeDayFlexibility,
    scheduleTimeSignature,
    diversifySchedules
  };
})();
