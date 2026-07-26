(() => {
  "use strict";
  const {
    DAYS, SECTIONS, FREE_DAY_CHOICES, SUBJECTS, offerings
  } = globalThis.FEUScheduler.data;

      function sectionRisk(section, prefs) {
        if (section === "TN45" || section === "TN48") return prefs.risks[section];
        if (section === "TN49" || section === "TN44") return 3;
        return 2;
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
          && selection.every(item => prefs.statuses[item.section] !== "full")
          && selection.every(item => item.meetings.every(meeting => meetingAllowed(meeting, prefs)))
          && !scheduleConflicts(selection)
          && satisfiesFreeDays(selection, prefs);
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
        const avoidedPicks = selection.filter(item => prefs.statuses[item.section] === "avoid").length;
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
          .filter(alt => prefs.statuses[alt.section] !== "full")
          .filter(alt => alt.meetings.every(meeting => meetingAllowed(meeting, prefs)))
          .filter(alt => validReplacement(candidate.selection, subjectCode, alt, prefs))
          .sort((a,b) => {
            const statusDelta = (prefs.statuses[a.section] === "avoid" ? 1 : 0)
              - (prefs.statuses[b.section] === "avoid" ? 1 : 0);
            const riskDelta = sectionRisk(a.section, prefs) - sectionRisk(b.section, prefs);
            return statusDelta || riskDelta || a.section.localeCompare(b.section);
          });
      }

      function attachFallbacks(candidate, prefs) {
        const fallbackMap = {};
        for (const selected of candidate.selection) {
          fallbackMap[selected.subject] = offerings[selected.subject]
            .filter(alt => alt.section !== selected.section)
            .filter(alt => prefs.statuses[alt.section] !== "full")
            .filter(alt => alt.meetings.every(meeting => meetingAllowed(meeting, prefs)))
            .filter(alt => validReplacement(candidate.selection, selected.subject, alt, prefs))
            .sort((a,b) => {
              const statusDelta = (prefs.statuses[a.section] === "avoid" ? 1 : 0)
                - (prefs.statuses[b.section] === "avoid" ? 1 : 0);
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
            .filter(item => prefs.statuses[item.section] !== "full")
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
            .filter(item => prefs.statuses[item.section] !== "full")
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
  };
})();
