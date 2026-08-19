(() => {
  "use strict";
      const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      const SECTIONS = ["TN41", "TN42", "TN43", "TN44", "TN45", "TN46", "TN47", "TN48", "TN49", "TS41"];
      const FREE_DAY_CHOICES = ["Monday", "Wednesday", "Thursday", "Saturday"];

      // Pink rows in the August 19, 2026 FEU enrollment screenshots. These are
      // source-level facts, not user preferences, so saved browser settings must
      // never turn them back into selectable offerings.
      const PORTAL_UNAVAILABLE = {
        "CS0037|TN42": "Shown unavailable in the FEU enrollment portal.",
        "CS0039|TN42": "Shown unavailable in the FEU enrollment portal.",
        "CS0081|TN42": "Shown unavailable in the FEU enrollment portal.",
        "GED0047|TN42": "Shown unavailable in the FEU enrollment portal.",
        "GED0049|TN42": "Shown unavailable in the FEU enrollment portal.",
        "GED0065|TN42": "Shown unavailable in the FEU enrollment portal.",
        "GED0065|TN46": "Shown unavailable in the FEU enrollment portal."
      };

      const SUBJECTS = [
        { code: "GED0047", short: "Foreign Language", name: "Foreign Language", key: "foreign", room: "F612" },
        { code: "CS0037", short: "Social Issues", name: "Social Issues and Professional Practice", key: "social", room: "E603" },
        { code: "GED0065", short: "Environmental Science", name: "Environmental Science", key: "environment", room: "Online" },
        { code: "GED0049", short: "Life and Works of Rizal", name: "Life and Works of Rizal", key: "rizal", room: "Online" },
        { code: "CS0081", short: "Cybersecurity Essentials", name: "CS Elective - Introduction to Cybersecurity and Cybersecurity Essentials", key: "cyber", room: "Online" },
        { code: "CS0039", short: "CS Project 2", name: "CS Project 2", key: "project", room: "Hybrid" }
      ];

      const byCode = Object.fromEntries(SUBJECTS.map(subject => [subject.code, subject]));

      const BLOCKS = {
        TN41: {
          GED0047: [["Monday",7,9,"F612"],["Thursday",7,9,"F612"]],
          CS0037: [["Monday",9,11,"E603"],["Thursday",9,11,"E603"]],
          GED0065: [["Tuesday",7,9,"Online"],["Friday",7,9,"Online"]],
          GED0049: [["Tuesday",9,11,"Online"],["Friday",9,11,"Online"]],
          CS0081: [["Tuesday",15,17,"Online"],["Friday",15,17,"Online"]],
          CS0039: [["Monday",13,15,"FTIC Project Room"],["Tuesday",13,15,"Online"]]
        },
        TN42: {
          GED0047: [["Monday",9,11,"F612"],["Thursday",9,11,"F612"]],
          CS0037: [["Monday",11,13,"E603"],["Thursday",11,13,"E603"]],
          GED0065: [["Tuesday",9,11,"Online"],["Friday",9,11,"Online"]],
          GED0049: [["Tuesday",11,13,"Online"],["Friday",11,13,"Online"]],
          CS0081: [["Tuesday",17,19,"Online"],["Friday",17,19,"Online"]],
          CS0039: [["Monday",15,17,"FTIC Project Room"],["Tuesday",15,17,"Online"]]
        },
        TN43: {
          GED0047: [["Monday",11,13,"F612"],["Thursday",11,13,"F612"]],
          CS0037: [["Monday",7,9,"E603"],["Thursday",7,9,"E603"]],
          GED0065: [["Tuesday",11,13,"Online"],["Friday",11,13,"Online"]],
          GED0049: [["Tuesday",7,9,"Online"],["Friday",7,9,"Online"]],
          CS0081: [["Tuesday",17,19,"Online"],["Friday",17,19,"Online"]],
          CS0039: [["Monday",13,15,"FTIC Project Room"],["Tuesday",13,15,"Online"]]
        },
        TN44: {
          GED0047: [["Wednesday",13,15,"F612"],["Saturday",13,15,"F612"]],
          CS0037: [["Wednesday",15,17,"E603"],["Saturday",15,17,"E603"]],
          GED0065: [["Tuesday",13,15,"Online"],["Friday",13,15,"Online"]],
          GED0049: [["Tuesday",7,9,"Online"],["Friday",7,9,"Online"]],
          CS0081: [["Tuesday",9,11,"Online"],["Friday",9,11,"Online"]],
          CS0039: [["Tuesday",15,17,"Online"],["Thursday",15,17,"FTIC Project Room"]]
        },
        TN45: {
          GED0047: [["Wednesday",7,9,"F612"],["Saturday",7,9,"F612"]],
          CS0037: [["Wednesday",13,15,"E603"],["Saturday",13,15,"E603"]],
          GED0065: [["Tuesday",15,17,"Online"],["Friday",15,17,"Online"]],
          GED0049: [["Tuesday",13,15,"Online"],["Friday",13,15,"Online"]],
          CS0081: [["Tuesday",7,9,"Online"],["Friday",7,9,"Online"]],
          CS0039: [["Tuesday",9,11,"Online"],["Wednesday",9,11,"FTIC Project Room"]]
        },
        TN46: {
          GED0047: [["Monday",13,15,"F612"],["Thursday",13,15,"F612"]],
          CS0037: [["Monday",15,17,"E603"],["Thursday",15,17,"E603"]],
          GED0065: [["Tuesday",17,19,"Online"],["Friday",17,19,"Online"]],
          GED0049: [["Tuesday",11,13,"Online"],["Friday",11,13,"Online"]],
          CS0081: [["Tuesday",15,17,"Online"],["Friday",15,17,"Online"]],
          CS0039: [["Tuesday",9,11,"Online"],["Wednesday",9,11,"FTIC Project Room"]]
        },
        TN47: {
          GED0047: [["Monday",15,17,"F612"],["Thursday",15,17,"F612"]],
          CS0037: [["Monday",13,15,"E603"],["Thursday",13,15,"E603"]],
          GED0065: [["Tuesday",15,17,"Online"],["Friday",15,17,"Online"]],
          GED0049: [["Tuesday",7,9,"Online"],["Friday",7,9,"Online"]],
          CS0081: [["Tuesday",9,11,"Online"],["Friday",9,11,"Online"]],
          CS0039: [["Wednesday",13,15,"FTIC Project Room"],["Friday",13,15,"Online"]]
        },
        TN48: {
          GED0047: [["Monday",17,19,"F612"],["Thursday",17,19,"F612"]],
          CS0037: [["Monday",9,11,"F608"],["Thursday",9,11,"F608"]],
          GED0065: [["Tuesday",9,11,"Online"],["Friday",9,11,"Online"]],
          GED0049: [["Tuesday",17,19,"Online"],["Friday",17,19,"Online"]],
          CS0081: [["Tuesday",11,13,"Online"],["Friday",11,13,"Online"]],
          CS0039: [["Monday",15,17,"FTIC Project Room"],["Tuesday",15,17,"Online"]]
        },
        TN49: {
          GED0047: [["Wednesday",11,13,"F612"],["Saturday",11,13,"F612"]],
          CS0037: [["Wednesday",9,11,"E603"],["Saturday",9,11,"E603"]],
          GED0065: [["Tuesday",7,9,"Online"],["Friday",7,9,"Online"]],
          GED0049: [["Tuesday",9,11,"Online"],["Friday",9,11,"Online"]],
          CS0081: [["Tuesday",13,15,"Online"],["Friday",13,15,"Online"]],
          CS0039: [["Tuesday",15,17,"Online"],["Thursday",15,17,"FTIC Project Room"]]
        },
        TS41: {
          GED0047: [["Wednesday",9,11,"F612"],["Saturday",9,11,"F612"]],
          CS0037: [["Wednesday",7,9,"E603"],["Saturday",7,9,"E603"]],
          GED0065: [["Tuesday",17,19,"Online"],["Friday",17,19,"Online"]],
          GED0049: [["Tuesday",9,11,"Online"],["Friday",9,11,"Online"]],
          CS0081: [["Tuesday",15,17,"Online"],["Friday",15,17,"Online"]],
          CS0039: [["Wednesday",13,15,"FTIC Project Room"],["Friday",13,15,"Online"]]
        }
      };

      const offerings = {};
      for (const subject of SUBJECTS) {
        offerings[subject.code] = SECTIONS.map(section => ({
          subject: subject.code,
          section,
          meetings: BLOCKS[section][subject.code].map(([day,start,end,room]) => ({ day, start, end, room }))
        }));
      }

  globalThis.FEUScheduler = globalThis.FEUScheduler || {};
  globalThis.FEUScheduler.data = {
    DAYS, SECTIONS, FREE_DAY_CHOICES, PORTAL_UNAVAILABLE, SUBJECTS, byCode, BLOCKS, offerings
  };
})();
