# FEU Tech Schedule Optimizer

This is an offline tool that helps you build a class schedule by mixing subject
sections from TN41–TN49 and TS41.

It can:

- prevent conflicting class times;
- keep selected days free;
- find schedules with fewer class days;
- avoid or remove unavailable sections;
- lock subjects you do not want changed;
- show backup sections; and
- let you hover and edit classes directly on the timetable;
- let you make a custom schedule from real listed sections with live conflict checks; and
- save, rename, copy, reopen, and delete schedule versions on your device;
- download the timetable as a PNG image; and
- compare Monday, Wednesday, Thursday, and Saturday as possible days off.

## How to use it

1. Keep `INSTALLER.bat` and `Schedule_Optimizer.html` in the same folder.
2. Double-click `INSTALLER.bat`.
3. Choose to install the optimizer.
4. Open the Desktop shortcut it creates.

Run `INSTALLER.bat` again if you want to update, launch, or remove the installed
copy.

You may also open `Schedule_Optimizer.html` directly in Chrome, Edge, Firefox,
or Brave. The app works without an internet connection.

## Basic controls

- **Make a schedule** is the only subject editor. Open a subject and choose a real section; the timetable updates immediately.
- Red choices are **Full**. Gray choices have a time conflict with another selected subject. Yellow choices are blocked by another constraint, such as a protected day, allowed time, or lock.
- Every unavailable choice includes the specific reason and the other section when there is a conflict.
- Availability belongs to one subject offering. For example, `CS0037 TN45` can be Full while another subject’s `TN45` remains available.
- **Constraints** keeps days to keep free and allowed class times together.
- **Generate** is always in the top bar. Hover it or open its arrow to review protected days, locks, Full/Avoid offerings, time mode, and demand-risk blocks.
- **Days to keep free** makes every checked day a required day off.
- If no day is checked, the optimizer prioritizes fewer class days.
- **Available** uses a section normally.
- **Avoid** keeps a section as a backup but does not recommend it first.
- **Full** removes only that subject and block combination.
- **Unavailable** removes an offering the portal will not let you choose. Pink
  rows captured from the portal are recorded this way and cannot be restored by
  older saved browser settings.
- The dedicated **Availability** panel can apply Available, Avoid, Full, or
  Unavailable to one course offering or every editable course in an entire
  block. Active rules are listed with Remove buttons; portal-recorded rules are
  shown as pinned.
- **Lock** keeps a subject unchanged when generating again.
- **Demand risk** lets you add or remove any block and set its risk from 1–10.
- **Most flexible day** recalculates when an individual offering is marked Full.
- Hover a timetable class to highlight all meetings for that subject.
- Click a timetable class to switch, lock, avoid, or mark that subject offering Full.
- Press **Save** above the timetable to create or update a local version.
- Every complete valid timetable is also cached automatically as **Latest
  schedule**. The app still opens empty; use **Load previous** when you want to
  restore it.
- **Choose manually** starts with an empty timetable and clears protected-day
  and allowed-time rules so every portal-available offering can be considered.
  Officially unavailable and Full offerings remain blocked.
- Open **Saved schedules** to rename, copy, reopen, export, or delete a version.
- **Download PNG** saves the timetable currently on screen as an image.
- Use **Undo** or `Ctrl+Z` to reverse a change.

The timetable was copied from provided schedule screenshots. Always verify
official section availability, rooms, class format, and cross-block enrollment
rules before registering.
