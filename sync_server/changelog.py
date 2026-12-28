"""Release changelog for LifeLedger Sync Server."""

from __future__ import annotations

SERVER_CHANGELOG = [
    {
        "version": "10.14.0",
        "date": "2026-12-28",
        "channel": "release",
        "title": "Release v10.14.0 — Mobile Work & Gig: Full Desktop Parity + Mobile PWA v12.14.0",
        "highlights": [
            "Bundles Mobile PWA v12.14.0.",
            "See every Spark/gig entry with desktop stats, mileage deduction, $/hr and charts; tap to edit or delete",
            "Shifts, Jobs & Paystubs and Time Off on the phone, saved in the desktop format",
            "Fix: shifts added on the phone could stop desktop sync; Tax Center gig pay showed $0",
            "Transactions: Show more, search in every mode, month groups",
        ],
    },
    {
        "version": "10.13.0",
        "date": "2026-12-28",
        "channel": "release",
        "title": "Release v10.13.0 — Mobile Mail: Phone-Friendly Reader, Inbox & Composer + Mobile PWA v12.13.0",
        "highlights": [
            "Bundles Mobile PWA v12.13.0.",
            "Emails open full screen and fit the phone width, with Text size A-/A+ controls",
            "Cleaner inbox: bigger rows, sender names, short dates, compact toolbar, account options tucked away",
            "Compose is full screen and always shows Subject and Message (they were hidden in Basic mode)",
        ],
    },
    {
        "version": "10.12.0",
        "date": "2026-12-28",
        "channel": "release",
        "title": "Release v10.12.0 — Social rounds: a tab for every player, plus a notecard + Mobile PWA v12.12.0",
        "highlights": [
            "Bundles Mobile PWA v12.12.0.",
            "Group rounds: when several people played the same round (group lobby, or each recorded their own copy, auto-linked or linked by hand), opening it in Social now shows a 📋 Notecard (standings, combined scorecard, score-to-par chart, who has GPS) plus one tab per player with their own stats, map and shot list.",
            "Mixed data is fine: a player with full shot-by-shot GPS gets their own map, a player with only a scorecard gets a clear 'scorecard only' note, and a player without a LifeLedger account still appears from the card. Only people whose profile you can already see contribute data.",
            "Links made later count: linking or unlinking a player now republishes your rounds so friends see the right people on each card.",
            "Stale profiles are obvious: if a friend's profile only contains rounds you played together, the Rounds tab says they need to open LifeLedger once (v12.10 or newer) to publish their own games.",
            "Mobile People tab: your live-round 'You' and your own name (for example 'Dylan') are one person instead of two, and the Extra / Guest Players list opens by default when it has people.",
        ],
    },
    {
        "version": "10.11.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.11.0 — Friends' Rounds Use Your Cardmate's Scorecard & GPS + Mobile PWA v12.11.0",
        "highlights": [
            "Bundles Mobile PWA v12.11.0.",
            "Fixed: Friends you tag on a round (like Tristan and Tarin) now open with the full scorecard, shot list and GPS map. Their own app never recorded those rounds, so there was nothing for it to upload. The server now shows the scorecard & GPS from the cardmate who recorded the same round, only when it provably is the same round (same date and course, plus matching hole scores or player name).",
            "Clear Labelling: Rounds that borrow a cardmate's copy say whose copy it is, and the map shows that player's throws. Rounds still show the old 'hasn't uploaded' note only when nobody has a copy to share.",
            "Respects Privacy: Detail is only borrowed from people whose profile you can already see, and never for a player who turned round detail off.",
            "Fixed Profile Corruption Risk: A friend tagging you on a round could cut a large Social profile (over 64 KB) off mid-way and break it. Profiles are now size-trimmed safely, dropping the oldest round detail first, instead of being truncated.",
        ],
    },
    {
        "version": "10.10.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.10.0 — Friends' Rounds Open With Full Scorecard & GPS Map + Mobile PWA v12.10.0",
        "highlights": [
            "Bundles Mobile PWA v12.10.0.",
            "Fixed: Friends' rounds now open with the full scorecard, shot list and GPS map (same detail as your own rounds). Round detail was being rejected by the sync server's 16 KB request cap on profile uploads, so friends saw 'hasn't published the scorecard & GPS map'. The profile upload now accepts up to 3 MB and keeps detail for all 50 recent rounds, dropping the oldest first only if a profile is truly huge.",
            "On By Default For Everyone: Share round detail (and rounds + player names) is switched on for every existing account once by the server. You can still turn it off in Privacy afterwards and that choice sticks.",
            "Open LifeLedger Once: Rounds are end-to-end encrypted, so each person's app uploads its own detail. It re-sends automatically the next time they open the updated app (desktop or mobile).",
            "No More Silent Failures: A rejected Social upload is now logged, and shows an error toast when you tap sync, instead of failing quietly. The feed also carries the reason a round has no detail.",
        ],
    },
    {
        "version": "10.9.1",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.9.1 — Spark earnings no longer double-counted + Mobile PWA v12.9.1",
        "highlights": [
            "Bundles Mobile PWA v12.9.1.",
            "Bank/OnePay deposits that fall inside a week you already logged by hand are no longer added again",
            "New 'Fix double-counted earnings' button on the Spark page previews and removes auto-logged duplicate rows (bank transactions and manual entries are never touched)",
        ],
    },
    {
        "version": "10.9.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.9.0 — Disc golf rounds now sync to friends automatically + Mobile PWA v12.9.0",
        "highlights": [
            "Bundles Mobile PWA v12.9.0.",
            "Saving a round (or ending a live round) sends it to the friends on it when their names match Social members; one toast lists anyone it couldn't match",
            "Rounds friends tag you on are added to your Disc Golf automatically (duplicates skipped), with an 'Added from @friend' note; both are opt-out toggles in Disc Golf settings and Social privacy",
            "Server: new auto_accept_round_tags privacy flag (on for everyone, opt out any time); round detail is kept for 20 rounds and viewers now see why a scorecard is missing",
        ],
    },
    {
        "version": "10.8.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.8.0 — Shortcuts: paste your own ready-made Shortcut links + Mobile PWA v12.8.0",
        "highlights": [
            "Bundles Mobile PWA v12.8.0.",
            "Settings → iPhone & Automations (and More → Shortcuts on mobile) has a Ready-made Shortcut links section. Build a Shortcut once, share it as an iCloud link, paste it here, and the guided setup shows a one-tap Get Shortcut button. Links are checked, saved with your settings so desktop and phone agree, and nothing is shipped in the app",
        ],
    },
    {
        "version": "10.7.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.7.0 — Mobile calendar: clearer week and upcoming views + Mobile PWA v12.7.0",
        "highlights": [
            "Bundles Mobile PWA v12.7.0.",
            "Week view marks today, shows the rest of the week's events below the selected day and folds empty days into one line",
            "Upcoming view always shows a Today card and notes how many quiet days are hidden",
        ],
    },
    {
        "version": "10.6.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.6.0 — Plans Roadmap: finish or add steps in place, plus effort bars + Mobile PWA v12.6.0",
        "highlights": [
            "Bundles Mobile PWA v12.6.0.",
            "The Roadmap card now has a Done button on the next step and an Add a step link on every plan, so you can keep a plan moving without opening it (desktop and mobile)",
            "Workout lists show a small effort bar next to the effort number; mobile also shows your 7 and 30 day average effort",
        ],
    },
    {
        "version": "10.5.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.5.0 — Trends: compare to previous period, custom windows, reorder, and a friendly first run + Mobile PWA v12.5.0",
        "highlights": [
            "Bundles Mobile PWA v12.5.0.",
            "Advanced and Analyst modes can overlay the previous period as a dashed line on any line trend, and type any number of days as the window",
            "Reorder trend cards with up and down arrows; first visit shows a 'Pick your trends' starter prompt",
            "People using more than one module get the Trends page turned on once (it only adds a menu item; switch it off in Settings and it stays off)",
            "Mobile Trends can now chart estimated net worth from your saved balance snapshots",
        ],
    },
    {
        "version": "10.4.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.4.0 — Mail: private draft autosave, send status, simpler Basic inbox + Mobile PWA v12.4.0",
        "highlights": [
            "Bundles Mobile PWA v12.4.0.",
            "Mail drafts are now saved encrypted with your Mail passphrase (never as readable text, never on the server). Reopen Compose to Restore or Discard; sending clears it. Fixes a leak where the generic form-draft feature stored compose text unencrypted in the browser, and removes any old copies",
            "Compose shows Sending / Sent / Couldn't send with the plain-language reason right in the window",
            "Basic and Simple mode keep the inbox clean: Compose, Unlock and search, with Clear RAM, Settings and technical counters moved to Advanced. Mobile hides its cache options the same way and gives a clearer empty-inbox message",
        ],
    },
    {
        "version": "10.3.2",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.3.2 — Wiping data now also clears merged-transaction history + Mobile PWA v12.3.2",
        "highlights": [
            "Bundles Mobile PWA v12.3.2.",
            "Clearing all data now also removes the 'recently merged' history (it keeps copies of merged transactions), and it is included in the finance lock group so locked records can't be merged around",
        ],
    },
    {
        "version": "10.3.1",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.3.1 — Semester Setup Wizard no longer jumps to the top when you tap a weekday + Mobile PWA v12.3.1",
        "highlights": [
            "Bundles Mobile PWA v12.3.1.",
            "Tapping a weekday (or a toggle) while adding classes in the setup wizard keeps your scroll position, on desktop and mobile",
        ],
    },
    {
        "version": "10.3.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.3.0 — Trends, Plans and effort polish: more metrics, plan suggestions, average effort + Mobile PWA v12.3.0",
        "highlights": [
            "Bundles Mobile PWA v12.3.0.",
            "Trends can now chart disc golf score vs par, grade average and estimated net worth (each only appears when its module is on; turning a module off hides it and never deletes data)",
            "Plans Roadmap: when a plan is slightly or fully behind, it suggests roughly what monthly amount would reach the target date (simple math that ignores interest, so treat it as a guide)",
            "Workouts show your average effort for the last 7 and 30 days",
        ],
    },
    {
        "version": "10.2.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.2.0 — Mail: plain-language errors, tidier compose, friendlier empty inbox + Mobile PWA v12.2.0",
        "highlights": [
            "Bundles Mobile PWA v12.2.0.",
            "Mail errors now explain themselves: a rejected login, an app-password requirement, a wrong server name, a timeout, a secure-connection mismatch, a full mailbox, a bad recipient or a locked account each get a plain title, what it means and what to do (with provider-specific app-password steps for Gmail, iCloud, Outlook and Yahoo). The raw technical text stays available under Technical detail",
            "Used for Test Connection, loading mail and sending, on desktop and mobile",
            "Compose hides Cc and Bcc behind a + Add Cc / Bcc link unless they are already filled in",
            "An empty inbox now says what to do next instead of a bare 'no messages matched'. Passwords are still never stored in plain text and the relay is unchanged",
        ],
    },
    {
        "version": "10.1.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.1.0 — Calendar: quick add, 'What shows here' switches and a color legend + Mobile PWA v12.1.0",
        "highlights": [
            "Bundles Mobile PWA v12.1.0.",
            "Type a line like 'Dentist Tue 3pm' or 'Rent due 1/2' and press Add to create an appointment; understands today/tomorrow, weekday names, dates like 3/14 or Mar 14, 'in 2 weeks' and times like 3pm or 15:30. If it can't find a date it opens the full form with your text",
            "A 'What shows here' panel (desktop) and sheet (mobile) puts the Integrations switches right in the calendar, so you can hide bills, school, workouts and more without leaving it. Hiding never deletes anything",
            "A short color/icon legend explains what each kind of date is",
        ],
    },
    {
        "version": "10.0.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v10.0.0 — Duplicates: Merge into one with Undo, tighter matching, synced 'not a duplicate' + Mobile PWA v12.0.0",
        "highlights": [
            "Bundles Mobile PWA v12.0.0.",
            "Possible double charges can now be merged into one with a single tap: the first transaction is kept, any category or notes it was missing are filled in from the second, and the second is removed. Nothing merges on its own",
            "Every merge is saved in a new log (schema 35, additive table) and shows under Recently merged with an Undo button that restores the removed transaction exactly, on desktop and mobile",
            "Tighter matching: a charge that was pending and then posted is no longer flagged, and two rows from the same place only count as doubles on the same or next day",
            "Mobile: 'They're different' answers are now saved in a synced setting so they survive a reinstall and carry across devices",
        ],
    },
    {
        "version": "9.9.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v9.9.0 — Social is opt-out: auto-share rounds, clickable profile rounds, duplicate-people fix + Mobile PWA v11.9.0",
        "highlights": [
            "Bundles Mobile PWA v11.9.0.",
            "Social sharing now starts ON for everyone, including existing accounts (one-time server migration): rounds, round detail, players, bag, courses, runs, PRs and wellness. Every privacy toggle is still there and anything you turn off stays off",
            "Rounds on a player's profile can now be tapped to open the full round (scorecard, shots, map when they share detail), on desktop and mobile",
            "Existing rounds are re-sent once with full detail so friends can open them",
            "Mobile: 'Clean Up' for duplicate saved people now sticks; the extra rows are deactivated instead of being re-imported by sync on the next launch",
        ],
    },
    {
        "version": "9.8.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v9.8.0 — Mobile Calendar simplified to match desktop + Mobile PWA v11.8.0",
        "highlights": [
            "Bundles Mobile PWA v11.8.0.",
            "Mobile calendar opens with a one-line explanation and plain names (Upcoming, Appointments, Bills & work)",
            "In Basic and Simple modes only the All filter shows, with a Fine-tune button that reveals the other groups; Advanced and Analyst keep every filter",
            "No data or setting changes",
        ],
    },
    {
        "version": "9.7.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v9.7.0 — Mail setup made simple: 3 steps, auto-detected provider, hidden server details + Mobile PWA v11.7.0",
        "highlights": [
            "Bundles Mobile PWA v11.7.0.",
            "Adding a mail account opens with a plain 3-step guide (type your email, paste an app password, test and add) on desktop and mobile",
            "Typing your email address picks the right provider automatically (Gmail, iCloud, Outlook, Yahoo, Fastmail, Zoho, GMX) and fills in the server settings",
            "Server host/port/TLS details are folded away for known providers and open automatically for Custom. Nothing about how passwords are stored or relayed changed (still encrypted, never stored in plain text)",
        ],
    },
    {
        "version": "9.6.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v9.6.0 — Calendar made friendlier for beginners + Mobile PWA v11.6.0",
        "highlights": [
            "Bundles Mobile PWA v11.6.0.",
            "Calendar tabs use plain names (Month, Week, Day, Upcoming list) and open with a short explanation of where calendar dates come from and where to change it (Settings, Integrations)",
            "In Basic and Simple modes the 17 type filter chips are folded away behind a Fine-tune button; the Money / Fitness / School & Life groups stay one tap away. Advanced and Analyst keep everything visible",
            "No data or setting changes; mobile calendar is unchanged for now",
        ],
    },
    {
        "version": "9.5.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v9.5.0 — Plans Roadmap: on-track status, next step and milestone timeline + Mobile PWA v11.5.0",
        "highlights": [
            "Bundles Mobile PWA v11.5.0.",
            "Financial Plans now open with a Roadmap card: every plan shows On track, Slightly behind, Behind or Done against its target date, with a plain-language reason (for example projected finish month vs your target)",
            "Each plan shows its next step (the next unfinished milestone) and a Coming up list of dated milestones, with overdue ones flagged; works on desktop and mobile, tap a plan to open it",
            "Plans with no target date prompt you to add one; plans that can't finish at the current monthly amount say so. No data or schema changes",
        ],
    },
    {
        "version": "9.4.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v9.4.0 — Trends page: configurable changes over time across your modules + Mobile PWA v11.4.0",
        "highlights": [
            "Bundles Mobile PWA v11.4.0.",
            "New Trends page (desktop sidebar, mobile More menu), off by default; turn it on in Settings. Pick which trends to watch from spending, income, steps, sleep, weight, water, mood, energy, workout minutes and effort, running miles and study time",
            "Each card shows the total or average for 7 days, 30 days, 90 days, 1 year or all time, a trending up/down/steady arrow, and the change versus the period before; choose line, bars or a plain number",
            "Only modules you have turned on appear; turning one off hides its trends and never deletes data. Your choices are saved in one setting (trends_config), with a small starter set to begin",
            "Adds a read-only /api/trends/data endpoint that returns only dates and numbers (no notes or descriptions)",
        ],
    },
    {
        "version": "9.3.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v9.3.0 — Workout effort slider (1-10) like Apple Fitness + Mobile PWA v11.3.0",
        "highlights": [
            "Bundles Mobile PWA v11.3.0.",
            "Logging a workout now has an Effort slider from 1 to 10 with plain labels (easy, moderate, hard, all out) on desktop and mobile",
            "The older low/moderate/high/max intensity is kept in step automatically, so existing lists and charts keep working; effort shows in workout lists",
            "Adds an optional effort column to workouts (additive, backward compatible)",
        ],
    },
    {
        "version": "9.2.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v9.2.0 — Smart Detectors made plain: clear names, what each looks for, double-charge compare + Mobile PWA v11.2.0",
        "highlights": [
            "Bundles Mobile PWA v11.2.0.",
            "Every detector now has a plain-language name and a one-line 'what this looks for', on desktop and mobile (Repeating charges, Possible double charges, Fees & surprises, Sort my spending, Money in & cushion, Reminders from your data)",
            "A short intro explains that detectors only look and never change anything on their own",
            "Double charges now show a verdict (probably the same purchase recorded twice, could be two real purchases, or a pending charge that settled) with a side-by-side First/Second table showing date, shop and where each came from",
            "Buttons are clearer: 'Remove the second one' (saves a backup first) and 'They're different, keep both' (remembered)",
        ],
    },
    {
        "version": "9.1.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v9.1.0 — School Manager B6: Overview at a glance + Mobile PWA v11.1.0",
        "highlights": [
            "Bundles Mobile PWA v11.1.0.",
            "The School Overview now opens with a quick row: current grade average, degree progress, study time this week and open assignments (desktop and mobile), each tappable through to its tab",
        ],
    },
    {
        "version": "9.0.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v9.0.0 — School Manager B5: study timer and lab logs (schema 34) + Mobile PWA v11.0.0",
        "highlights": [
            "Bundles Mobile PWA v11.0.0.",
            "New Study & Labs tab in School on desktop and mobile: a study timer (survives reloads) per class, last-7-days summary with a daily bar strip, and manual time logging",
            "Lab and project logs with date, partners and results",
            "Analyst mode adds study time vs. current grade per class",
            "Schema 34 adds two tables (study sessions and lab logs); included in backups, sync and Lockdown, and a deleted class keeps its logs",
        ],
    },
    {
        "version": "8.0.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v8.0.0 — School Manager B4: degree planner (schema 33) + Mobile PWA v10.0.0",
        "highlights": [
            "Bundles Mobile PWA v10.0.0.",
            "New Degree tab in School on desktop and mobile: group your degree requirements (math, physics, electives...), add the courses in each, and see credits done, in progress and left",
            "Prerequisite warnings when a class is planned before (or without) its prerequisite, plus a plan-by-term view",
            "Paste-in CSV import and a one-tap sample engineering plan to try it",
            "Schema 33 adds two tables (requirements and plan courses); included in backups, sync and Lockdown",
        ],
    },
    {
        "version": "7.1.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v7.1.0 — School Manager B3: exam countdown, grade sync, syllabus weights + Mobile PWA v9.1.0",
        "highlights": [
            "Bundles Mobile PWA v9.1.0.",
            "Upcoming Exams & Quizzes card on the School Overview (desktop and mobile) with days remaining",
            "A numeric grade on an assignment (like 88 or 45/50) now also lands in that class's Grades, matched to the right category",
            "Importing a syllabus now creates the class's grade categories and weights automatically",
        ],
    },
    {
        "version": "7.0.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v7.0.0 — School Manager B2: grades, GPA and what-do-I-need (schema 32) + Mobile PWA v9.0.0",
        "highlights": [
            "Bundles Mobile PWA v9.0.0.",
            "New Grades tab in School on desktop and mobile: set what each kind of work is worth (homework, exams...), enter scores, and see your current weighted grade and letter per class",
            "'What do I need?' calculator: tells you the score needed on the next exam or final to finish with the grade you want",
            "One-tap 'typical categories' starter, drop-lowest-scores option, and 'use this as my final grade' to feed GPA",
            "Schema 32 adds two tables (grade categories and scores); they are included in backups, sync and Lockdown, and deleting a class removes its grades",
        ],
    },
    {
        "version": "6.13.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.13.0 — School Manager B1: one app or separate apps + Mobile PWA v8.15.0",
        "highlights": [
            "Bundles Mobile PWA v8.15.0.",
            "New School layout setting: bundle School and Assignments into one app with a tab strip (default in Basic and Simple), or keep them as separate sidebar apps (default in Advanced and Analyst); switch any time with the link at the top of the School pages",
            "Nothing is deleted when you switch layouts; it only changes how the same screens are arranged",
        ],
    },
    {
        "version": "6.12.1",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.12.1 — Release tool: promote ALPHA to Beta to main + Mobile PWA v8.14.1",
        "highlights": [
            "Bundles Mobile PWA v8.14.1.",
            "release.py promote ALPHA Beta and promote Beta main fast-forward both repos, run the checks, then push (never force-pushes)",
        ],
    },
    {
        "version": "6.12.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.12.0 — Overhaul phase 4: step-by-step iPhone widget setup + Mobile PWA v8.14.0",
        "highlights": [
            "Bundles Mobile PWA v8.14.0.",
            "The iPhone Home Screen Widget sheet is now four numbered steps: install Scriptable, pick a look, copy the script, paste it and add the widget",
            "Title, size and slot controls moved into a Customize section (open by default in Advanced and Analyst modes)",
        ],
    },
    {
        "version": "6.11.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.11.0 — Overhaul: full round detail for your own Disc Golf rounds on mobile + Mobile PWA v8.13.0",
        "highlights": [
            "Bundles Mobile PWA v8.13.0.",
            "Tapping one of your own Disc Golf rounds on mobile now shows all round data, not just the scorecard: course info with weather, wind and format, players with aces, birdies, bogeys and OB, the full scorecard with Out/In and +/-, highlights, score breakdown, score-to-par line, GPS map with shots and pins, and shot analytics by disc",
            "Your private round notes stay in the sheet (never shared); Edit and Delete are unchanged; every mode sees all the data",
            "Rounds that only have a total score still open fine, and very old score-only rounds keep the previous simple view",
        ],
    },
    {
        "version": "6.10.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.10.0 — Overhaul phase 3: iPhone & Automations on desktop + Mobile PWA v8.12.0",
        "highlights": [
            "Bundles Mobile PWA v8.12.0.",
            "New Settings tab 📱 iPhone & Automations on desktop with the same guided goals, one-step-at-a-time wizard, private link and automatic test as mobile; the Sync tab card now links to it",
            "Guide and wizard content now lives in one shared file used by both desktop and the mobile app, so they can't drift apart",
            "Desktop pull now files Health Shortcut data into Wellness (it used to become a note) and dates undated items by the local day they were sent",
            "Wellness daily saves no longer blank the day's notes when a later update arrives without notes",
        ],
    },
    {
        "version": "6.9.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.9.0 — Overhaul phase 2: step-by-step iPhone Shortcuts setup + Mobile PWA v8.11.0",
        "highlights": [
            "Bundles Mobile PWA v8.11.0.",
            "Mobile Settings → iPhone Shortcuts & Apple Health is now a guided wizard: pick a goal (Health history, nightly steps, Apple Pay, meds with Siri, workouts, and more), then follow one short step at a time with a progress bar",
            "One private link replaces the token header and the date step: create it with a tap, copy it once, paste it into the Shortcut's URL; the link can only add data, never read it",
            "Built-in Test step watches for your Shortcut's data, confirms it ('We got it: 8,420 steps') and imports it automatically; a sample button checks the link without building a Shortcut",
            "Shortcut data without a date is filed under the local day it was sent (mobile and desktop pull), not the day it was pulled or the UTC day",
            "Status card at the top shows setup and waiting items; the old token list, classic guides and FAQ moved under a technical reference that opens by default in Advanced and Analyst modes",
            "Optional ready-made iCloud Shortcut slots are in place and stay hidden until generic links are added",
        ],
    },
    {
        "version": "6.8.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.8.0 — Overhaul phase 1: Settings is its own app on mobile, easier Settings page + Mobile PWA v8.10.0",
        "highlights": [
            "Bundles Mobile PWA v8.10.0.",
            "Mobile Home: the Settings tile now opens Settings directly instead of the whole More screen",
            "Mobile More: Settings is its own app tile at the top; the old System & Settings group is gone and Help, Updates and Admin sit in a footer; More search also finds individual settings",
            "Mobile Settings page: a Most used group first, then iPhone & Automations (Shortcuts, widget, bank sync) with plain-language descriptions; Advanced & Developer settings stay tucked away unless Advanced detail is on (still found by search)",
        ],
    },
    {
        "version": "6.7.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.7.0 — Social round popup shows full round data + Mobile PWA v8.9.0",
        "highlights": [
            "Bundles Mobile PWA v8.9.0.",
            "Clicking a Disc Golf round in the Social feed (yours or a friend's, desktop and mobile) now shows the whole round: course info with layout, weather, wind and format, a per-player breakdown (score, +/-, aces, birdies, pars, bogeys, doubles, OB), the scorecard with Out/In and +/-, round highlights, a score breakdown, a score-to-par line, and shot analytics by disc",
            "Your own rounds in the feed get an Open full round button (desktop) that opens the complete local round with notes and analytics",
            "Sync server: shared round detail now also carries weather, wind, format and per-player OB (older clients and servers still work; private round notes are never shared)",
        ],
    },
    {
        "version": "6.6.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.6.0 — Vehicles: log past service, car-only module; Home Upkeep joins Routines + Mobile PWA v8.8.0",
        "highlights": [
            "Bundles Mobile PWA v8.8.0.",
            "Vehicles: new Log Past Service (desktop + mobile): record work from the past (e.g. CVT fluid 15,000 miles ago, oil 3 months ago) and the matching maintenance item resets its next-due from that point; only newer services update an item, so back-filling never makes it look more overdue, and your car's odometer is never lowered",
            "Maintenance forms and Check Off accept 'N months/miles ago'; mobile Done now asks for date and mileage and shows service history",
            "Vehicles is now car-only: the Upkeep & Home tab moved out; Home Upkeep lives in Routines as a Home upkeep tab (standalone page when Routines is off) on desktop and mobile, toggled by the Home Upkeep section",
            "One-time migration moves car-looking upkeep items (car wash, tires, oil...) into vehicle maintenance with a backup and a Put them back button; items that can't be matched to one car stay put",
        ],
    },
    {
        "version": "6.5.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.5.0 — Check-In redesign: guided Wrap-up + modular sections + Mobile PWA v8.7.0",
        "highlights": [
            "Bundles Mobile PWA v8.7.0.",
            "Daily Check-In (Wrap-up): Basic/Simple get a guided step-by-step flow with autosave and a done screen; Advanced/Analyst get one page with collapsible sections that remember their state",
            "Check-In sections (mood, energy, sleep, water, steps, weight, shift, reflection) can be switched on/off in Settings or Customize; desktop and mobile now share the same setting; hiding never deletes data",
            "Check-In no longer repeats Plan content (bills, assignments); compact Quick log and a link to Plan instead; fixed doubled minus on transaction amounts",
            "Mobile: guided Check-In stepper for Basic/Simple, new Energy field, sections sync with desktop",
        ],
    },
    {
        "version": "6.4.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.4.0 — Unified Today: faster My Day, Plan | Wrap-up switch, reminders in My Day + Mobile PWA v8.6.0",
        "highlights": [
            "Bundles Mobile PWA v8.6.0.",
            "My Day is rebuilt as the Plan half of one Today experience: mode-aware (Basic = a single what-needs-me list, Simple = non-empty cards, Advanced/Analyst = KPIs, paid-early bills and tomorrow previews), empty sections collapse into one 'all clear' line, and a shared Plan | Wrap-up switch connects it with Daily Check-In",
            "Native Reminders (due today/overdue, snoozed ones excluded) now appear in My Day on desktop and phone, controlled by the Integrations hub; gig earnings due also show on desktop",
            "Speed: Life Hub no longer computes My Day twice and loads ~25% faster; My Day stops writing to the database on every page view (early-payment matching now re-runs only when transactions or subscriptions change)",
            "Life Hub's Today card now lists your top due items with a Start Wrap-up button; mobile Today tab uses the same reminder rules and shared styling",
        ],
    },
    {
        "version": "6.3.1",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.3.1 — Notes auto-save on desktop and mobile (no more lost notes) + Mobile PWA v8.5.1",
        "highlights": [
            "Bundles Mobile PWA v8.5.1.",
            "Desktop notes now save automatically ~1s after you stop typing, and are flushed before switching notes/views or closing the window; a status line shows 'Auto-saved ✓'",
            "Mobile notes save as you type (a new note is created on the first keystroke), and closing the editor any way (Done, ✕, Esc, tapping outside) saves and syncs it",
            "Untitled notes get a default title instead of blocking the save",
        ],
    },
    {
        "version": "6.3.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.3.0 — Integrations hub: choose what shows on Calendar, Reminders, My Day & Notifications + Mobile PWA v8.5.0",
        "highlights": [
            "Bundles Mobile PWA v8.5.0.",
            "New Settings → Integrations hub (desktop) and More → Integrations (mobile): toggle every cross-module feed per destination, with Show everything / Finance-focused / Minimal presets, plain-English descriptions, 'module off' hints and an Advanced/Analyst source × destination grid",
            "Bank transactions can now appear on the desktop Calendar (on by default, matching mobile; hidden from the Planner) and every Calendar layer is now a real toggle that works on desktop and phone",
            "Calendar setup wizard layers (bills, subscriptions, paydays, transactions, shifts, school, workouts) were dead switches; they now control the Calendar",
            "My Day and Reminders feeds are driven by the same shared catalog; synced to the phone; defaults unchanged; no data is ever deleted when a feed is hidden",
            "release.py now validates the integrations catalog before every release",
        ],
    },
    {
        "version": "6.2.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.2.0 — Reminders revamp: duplicate lists fixed, Calendar integration, cleaner layouts + Mobile PWA v8.4.0",
        "highlights": [
            "Bundles Mobile PWA v8.4.0.",
            "Duplicate reminder lists fixed: same-name lists are merged automatically (with a safety backup first), default lists now use fixed ids so devices can never double them, and sync merges collapse duplicates on both desktop and mobile. Creating a list with an existing name is refused.",
            "Reminders now appear on the Calendar (new Reminders filter chip; toggle cal_show_reminders, on by default).",
            "Desktop Reminders: tidier rows with a ⋯ menu (snooze, change icon, delete with confirmation), edit and delete lists, data-mode aware detail (Basic, Simple, Advanced and Analyst), and a narrow-screen layout that shows your reminders before the sidebar.",
            "Mobile Reminders: filter chips (All, Today, Upcoming, Flagged and per list), overdue highlighting, list labels, and List, Repeat and Flag fields in the editor.",
            "Fixed repeating reminders on mobile never creating the next occurrence; completing an overdue repeating reminder now schedules the next future date on desktop and mobile.",
            "Reminders no longer re-run the bank transfer and loan matchers on every page load (throttled to once per 2 minutes).",
        ],
    },
    {
        "version": "6.1.0",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.1.0 — Accurate schema version everywhere, precise chart axes, one-command releases + Mobile PWA v8.3.0",
        "highlights": [
            "Bundles Mobile PWA v8.3.0.",
            "Schema: the app, diagnostics, vault backups and mobile exports now report the real schema version (v31) instead of a hardcoded v28, so sync no longer shows false 'older schema' warnings.",
            "Charts: y-axis labels gain decimals on narrow ranges so ticks like 22.0k-22.4k no longer all read 22k.",
            "Releases: new release.py bumps both repos, changelogs and READMEs, rebundles the PWA, runs checks and pushes. Versioning is now semver (patch = fixes, minor = features, major = schema/sync changes).",
        ],
    },
    {
        "version": "6.0.131",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.0.131 — Maintenance: Mobile PWA v8.2.131 + Docs Refresh",
        "highlights": [
            "Bundles Mobile PWA v8.2.131 (maintenance release, no behavior changes).",
            "Refreshed ARCHITECTURE.md companion version and pairing.",
        ],
    },
    {
        "version": "6.0.130",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.0.130 — Shared Round Detail For The Community Feed (Opt-In) + Mobile PWA v8.2.130",
        "highlights": [
            "New opt-in community privacy flag share_dg_round_detail (default off; additive DB migration, existing profiles unaffected). When on, a member's recent rounds can carry a validated, size-capped detail block (scorecard, shot GPS, pin/tee positions) that the feed serves so friends can open the round.",
            "Server-side enforcement: detail is stripped on read when the flag is off, only the latest 12 rounds keep it, cardmate names are anonymised unless the member also shares names, coordinates and counts are range-checked, and the 256 KB summary cap drops detail first. Run routes are never stored.",
            "Admin member list and admin profile update understand the new flag.",
            "Bundled Mobile PWA v8.2.130: tap a feed round or run to open it with a full GPS map, plus a closer-zoomed live-round map.",
        ],
    },
    {
        "version": "6.0.129",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.0.129 — Bundle Mobile PWA v8.2.129 (Disc Golf Cleanup & Par Fix)",
        "highlights": [
            "Bundled Mobile PWA v8.2.129: easier per-hole par fix in live rounds and a cleaner Disc Golf Courses, Bag, Stats and Settings. No server, data or sync changes.",
        ],
    },
    {
        "version": "6.0.128",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.0.128 — Bundle Mobile PWA v8.2.128 (Disc Golf Layout)",
        "highlights": [
            "Bundled Mobile PWA v8.2.128: cleaner Disc Golf Rounds tab and a faster live-round layout. No server, data or sync changes.",
        ],
    },
    {
        "version": "6.0.127",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.0.127 — Bundle Mobile PWA v8.2.127 (Desktop Settings Overhaul)",
        "highlights": [
            "Bundled Mobile PWA v8.2.127. The desktop app's Settings were reorganized by task with sub-tabs; no server, data or sync changes.",
        ],
    },
    {
        "version": "6.0.126",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.0.126 — Bundle Mobile PWA v8.2.126 (View-First Disc Golf)",
        "highlights": [
            "Bundled Mobile PWA v8.2.126: tapping a disc golf round or disc opens a read-only view first, with Edit/Delete as buttons. No data or sync changes.",
        ],
    },
    {
        "version": "6.0.125",
        "date": "2026-12-27",
        "channel": "release",
        "title": "Release v6.0.125 — Bundle Mobile PWA v8.2.125",
        "highlights": [
            "Bundled Mobile PWA v8.2.125 (version bump only for mobile). Pairs with the Desktop app's new Social page and layout overhaul. No data or sync changes.",
        ],
    },
    {
        "version": "6.0.124",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.124 — Bundle Mobile PWA v8.2.124 (Touch Targets & Quick Add)",
        "highlights": [
            "Bundled Mobile PWA v8.2.124: thumb-sized buttons and checkboxes, wrapped medication names, and a two-column Quick Add menu. No data or sync changes.",
        ],
    },
    {
        "version": "6.0.123",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.123 — Bundle Mobile PWA v8.2.123 (Disc Golf, Social & Settings Polish)",
        "highlights": [
            "Bundled Mobile PWA v8.2.123: correct headers on Disc Golf and Settings pages, scrolling tab strips that follow the active tab, a one-row Disc Golf action bar, and a clear message when Social is off. No data or sync changes.",
        ],
    },
    {
        "version": "6.0.122",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.122 — Bundle Mobile PWA v8.2.122 (Calendar Toolbar & Planner)",
        "highlights": [
            "Bundled Mobile PWA v8.2.122: tidier Calendar toolbar and a Planner that now includes appointments, synced calendar events, upkeep and planner blocks, plus an Overdue card. No data or sync changes.",
        ],
    },
    {
        "version": "6.0.121",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.121 — Bundle Mobile PWA v8.2.121 (UI Polish)",
        "highlights": [
            "Bundled Mobile PWA v8.2.121: cleaner Home hub footer, larger tap targets, wrapped screen titles, and a single back button on sub-pages. No data or sync changes.",
        ],
    },
    {
        "version": "6.0.120",
        "date": "2026-12-26",
        "channel": "alpha",
        "title": "Release v6.0.120 — Keystore Create-Only Guard, Safer Credential Reset & Bundle Mobile PWA v8.2.120",
        "highlights": [
            "Keystore Create-Only Guard (PUT /sync/v1/keystore): Clients doing first-time vault setup send X-LifeLedger-Keystore-Create-Only: 1; if a keystore already exists the server answers HTTP 409 (code: 'keystore_exists') and logs keystore_create_blocked, so a failed or racing keystore lookup can never replace your real encryption key.",
            "Recovery Credential Reset Hardening (POST /sync/v1/me/recovery-update-auth): Now requires an existing keystore (404 otherwise) and revokes every other signed-in device session when the login credential is reset.",
            "Permission & Clamp Consistency: GET /sync/v1/blobs/latest now honors the can_sync permission like the other blob routes, and auth-mode switching clamps keystore KDF iterations to the same 100k-1M range as PUT /keystore.",
            "Bundled Mobile PWA v8.2.120: no plaintext password fallback when login parameters cannot be read, create-only keystore header on first-time setup, and recovery keys typed with spaces always recognized.",
        ],
    },
    {
        "version": "6.0.119",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.119 — Bundle Mobile PWA v8.2.119 (Check-In Workouts Fix)",
        "highlights": [
            "Bundled Mobile PWA v8.2.119 paired with Desktop v8.2.119 so logged workouts, runs with timestamped dates, and disc golf rounds show up accurately in Mobile Check-In, Calendar, Planner, and Social profiles.",
        ],
    },
    {
        "version": "6.0.118",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.118 — Bundle Mobile PWA v8.2.118 (Full Mobile Calendar Rebuild)",
        "highlights": [
            "Bundled Mobile PWA v8.2.118 paired with Desktop v8.2.118 (Month, Week, 30-day Agenda, and Appointments tabs, category filters, month jump picker, full data parity including appointments/external events/upkeep/planner/paydays/bills, and quick-add Appointment sheet).",
        ],
    },
    {
        "version": "6.0.117",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.117 — Bundle Mobile PWA v8.2.114 (Appointments in Calendar)",
        "highlights": [
            "Bundled Mobile PWA v8.2.114 paired with Desktop v8.2.114 (Appointments routed into Calendar, Upkeep merged into Vehicles & Upkeep, and improved global search routing).",
        ],
    },
    {
        "version": "6.0.116",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.116 — Confirmed Shared Rounds Appear Immediately on Social Profiles",
        "highlights": [
            "Immediate Social Profile Update on Round Confirm: Confirming a shared round in Social Admin (or via auto-confirm or user approval) now immediately merges that complete round into the recipient's social profile summary, stats, and recent rounds — without waiting for them to open their app.",
            "Automatic Backfill for Previously Confirmed Rounds: Refreshing Social Admin or opening the Social Hub now automatically backfills any already-approved shared rounds that were missing from a member's profile summary, while keeping partial rounds out of social stats and bests.",
        ],
    },
    {
        "version": "6.0.115",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.115 — Deduplicate Browser & Device Sessions",
        "highlights": [
            "Automatic Session Deduplication on Sign-In: Signing in again from the same device ID or browser (such as Web Console, Safari, or Chrome) now automatically revokes older duplicate sessions instead of piling up dozens of entries.",
            "Accurate Active Device Counts & Clean Up Button: Devices list, Admin Overview, and Users table now group and count unique active devices (instead of raw session rows). Added POST /sync/v1/devices/cleanup and a Clean Up Duplicates button in My Devices & Sessions, plus persistent Web Console device IDs.",
            "Bundled Mobile PWA v8.2.113 paired with Desktop v8.2.113 (stable Mobile device ID, cleaner Online Account & Sync card, separate Social & Sharing card, and collapsed Advanced Account settings).",
        ],
    },
    {
        "version": "6.0.114",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.114 — Full Social Admin Console & Shared Round Auto-Confirm",
        "highlights": [
            "New Social Admin Tab on Server Admin Console: See every approved sync user's social profile status (Public/Private, Has Data vs No Data Yet), latest sync revision and timestamp, published Disc Golf and Running counts, visibility dropdown, and clickable per-user sharing toggles with one-click Enable Defaults and Repair Off Profiles.",
            "Shared Rounds Queue & Auto-Confirm Controls: Added server-wide Auto-confirm shared rounds setting (no recipient approval needed), plus a full Shared Rounds Queue to filter, force-confirm individually, Confirm All Pending, decline, or delete shared round tags.",
            "Automatic Sync Tracking for Confirmed Rounds: Added client sync tracking so recipient Desktop and Mobile apps automatically import admin-confirmed and auto-confirmed shared rounds on next load without duplicating them.",
            "Bundled Mobile PWA v8.2.112 paired with Desktop v8.2.112.",
        ],
    },
    {
        "version": "6.0.113",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.113 — Bundle Mobile PWA v8.2.111 (Medication Dose Slot Fix)",
        "highlights": [
            "Bundled Mobile PWA v8.2.111 paired with Desktop v8.2.111 (tapping Log Dose on a medication plan now marks off the closest remaining pending scheduled dose slot instead of creating an unlinked entry, and older unslotted doses match remaining pending slots automatically).",
        ],
    },
    {
        "version": "6.0.112",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.112 — Bundle Mobile PWA v8.2.110 (Separate Profile & Compare)",
        "highlights": [
            "Bundled Mobile PWA v8.2.110 paired with Desktop v8.2.110 (separate View Profile and Compare buttons across Disc Golf and Running Social, removed redundant Link/Unlink buttons from member detail headers, and streamlined Disc Golf tab labels).",
        ],
    },
    {
        "version": "6.0.111",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.111 — Fix Legacy Default-Off Social Profile Rows",
        "highlights": [
            "Fixed Missing Rounds & Profiles for Friends on Existing Servers: SQLite kept old default-off column values on existing community_profiles tables, so newly registered accounts could silently start with sharing turned off even after v6.0.102. Profile creation and directory listing now explicitly set Disc Golf and Running sharing ON by default (still never overriding accounts explicitly set to Private or Hidden).",
            "Automatic One-Time Repair Migration: Repairs untouched approved accounts whose profile rows had empty summaries and default-off flags from the legacy schema.",
            "Bundled Mobile PWA v8.2.109 paired with Desktop v8.2.109 (auto-publishes imported rounds on Social load).",
        ],
    },
    {
        "version": "6.0.110",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.110 — Bundle Mobile PWA v8.2.108 (Tabbed School Hub & Schedule)",
        "highlights": [
            "Bundled Mobile PWA v8.2.108 paired with Desktop v8.2.108 (Overview, Weekly Schedule, Classes, Homework, and Terms tabs on Mobile School, plus tap-to-edit class schedule sheet).",
        ],
    },
    {
        "version": "6.0.109",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.109 — Bundle Mobile PWA v8.2.107 (Visual Class Schedules & Calendar)",
        "highlights": [
            "Bundled Mobile PWA v8.2.107 paired with Desktop v8.2.107 (visual day pills, time pickers, Online / Async toggle, and automatic recurring class meetings on the Mobile Calendar).",
        ],
    },
    {
        "version": "6.0.108",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.108 — Bundle Mobile PWA v8.2.106 (Expanded Home Overlay & Widgets)",
        "highlights": [
            "Bundled Mobile PWA v8.2.106 paired with Desktop v8.2.106 (21 customizable Mobile Home widgets, Cards/Large/Pills/Scroll layouts, Glass/Accent/Minimal/Solid styles, presets, reorder controls, progress bars, and pinned focus note banner).",
        ],
    },
    {
        "version": "6.0.107",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.107 — Bundle Mobile PWA v8.2.105 (Home & Sections Connected)",
        "highlights": [
            "Bundled Mobile PWA v8.2.105 paired with Desktop v8.2.105 (connects Home Screen and Sections settings so any disabled section or feature can be re-enabled directly from Home, and enabling in Settings auto-unhides on Home).",
        ],
    },
    {
        "version": "6.0.106",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.106 — Fix Windows DevTools Freeze & White Window",
        "highlights": [
            "Fixed DevTools Freeze & White Window on Windows: View → Toggle Developer Tools (and F12 / Ctrl+Shift+I) now opens DevTools in a detached window on Windows and disables problematic GPU compositing (override with SYNC_DESKTOP_HW_ACCEL=1 if needed).",
            "Crash Recovery & Diagnostics: Added renderer/GPU crash logging to server-desktop.log plus a Reload recovery prompt if the window ever stops responding.",
            "Bundled Mobile PWA v8.2.104 paired with Desktop v8.2.104.",
        ],
    },
    {
        "version": "6.0.105",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.105 — Bundle Mobile PWA v8.2.103 (Remove Bulk Link & Easy Unlink)",
        "highlights": [
            "Bundled Mobile PWA v8.2.103 paired with Desktop v8.2.103 (removes bulk multi-select linking, adds safe single-name overrides, inline remove buttons, Remove All per account, and Clear All Overrides).",
        ],
    },
    {
        "version": "6.0.104",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.104 — Bundle Mobile PWA v8.2.102 (Unified People & Social Hub)",
        "highlights": [
            "Bundled Mobile PWA v8.2.102 paired with Desktop v8.2.102 (merges Disc Golf People and Social into one unified People & Social hub with social accounts auto-linked by name and separate Extra / Guest Players).",
        ],
    },
    {
        "version": "6.0.103",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.103 — Bundle Mobile PWA v8.2.101 (Social Error & Retry Fix)",
        "highlights": [
            "Bundled Mobile PWA v8.2.101 paired with Desktop v8.2.101 (stops showing a false sign-in message in Disc Golf and Running Social when already signed in, shows real server errors, and auto-retries transient failures).",
        ],
    },
    {
        "version": "6.0.102",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.102 — Enable Disc Golf & Running Social by Default",
        "highlights": [
            "Disc Golf & Running Social On by Default: New and untouched approved member profiles now automatically enable public server directory visibility, Disc Golf stats/rounds, Running stats/runs, leaderboards, and auto-publish (existing accounts explicitly set to Private or Hidden are never overridden).",
            "Auto-Creates Default Profile Rows: Approved accounts that have never edited their social settings now automatically get a default profile row so friends immediately see them under People and Members.",
            "Bundled Mobile PWA v8.2.100 paired with Desktop v8.2.100 (People tabs auto-populate from server social members).",
        ],
    },
    {
        "version": "6.0.101",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.101 — Bundle Mobile PWA v8.2.99 (Vehicle Database & Schedules)",
        "highlights": [
            "Bundled Mobile PWA v8.2.99 paired with Desktop v8.2.99 (offline vehicle specs and maintenance database, quick-fill picker, schedule checklist, overdue badges, and one-tap maintenance completion).",
        ],
    },
    {
        "version": "6.0.100",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.100 — Bundle Mobile PWA v8.2.98 (Round Scorecards Always Visible)",
        "highlights": [
            "Bundled Mobile PWA v8.2.98 paired with Desktop v8.2.98 (shows hole-by-hole scorecards across Round Details, Desktop round cards, and Mobile Rounds cards in Basic/Simple/Advanced modes, with accurate skipped-hole alignment).",
        ],
    },
    {
        "version": "6.0.99",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.99 — Fix Mobile GPS Blocked by Permissions-Policy Header",
        "highlights": [
            "Fixed Location Denied Error on Mobile Disc Golf Live Rounds: Changed the server Permissions-Policy header from blocking all geolocation to allowing same-origin geolocation only, while keeping microphone, camera, and USB blocked. Previously browsers rejected live round GPS with a Location denied error even when phone permissions were turned on.",
            "Bundled Mobile PWA v8.2.97 paired with Desktop v8.2.97 (clearer location permission guidance and policy-block detection).",
        ],
    },
    {
        "version": "6.0.98",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.98 — Bundle Mobile PWA v8.2.96 (Lock Linked Social Accounts)",
        "highlights": [
            "Bundled Mobile PWA v8.2.96 paired with Desktop v8.2.96 (prevents marking, editing, merging, or deleting another member's real linked social account outside dedicated Server Admin panels).",
        ],
    },
    {
        "version": "6.0.97",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.97 — Bundle Mobile PWA v8.2.95 (Practice / Multi-Disc Mode)",
        "highlights": [
            "Bundled Mobile PWA v8.2.95 paired with Desktop v8.2.95 (optional Practice / Multi-Disc live round toggle, OFF by default, with tee-to-landing distance tracking and one-tap Play or Pick Up controls).",
        ],
    },
    {
        "version": "6.0.96",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.96 — Bundle Mobile PWA v8.2.94 (Live Round Par Override Fix)",
        "highlights": [
            "Bundled Mobile PWA v8.2.94 paired with Desktop v8.2.94 (fixes live round per-hole par overrides reverting on save, defaults Link Par to Pin unchecked for true round-only overrides, moves Apply below Par buttons, and makes Scorecard Par cells tappable).",
        ],
    },
    {
        "version": "6.0.95",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.95 — Collab Skipped Holes & Bundle Mobile PWA v8.2.93",
        "highlights": [
            "Collab Shared Rounds Preserve Skipped Holes: Unrecorded holes in collaborative disc golf rooms now stay empty instead of storing zero, cleanly marking partial rounds and keeping skipped holes out of bests and averages.",
            "Bundled Mobile PWA v8.2.93 paired with Desktop v8.2.93 (skipped holes stay skipped on live finish and scorecard edits, and all Disc Golf prompt popups replaced with inline in-app inputs).",
        ],
    },
    {
        "version": "6.0.94",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.94 — Challenge Tee Merge & Bundle Mobile PWA v8.2.92",
        "highlights": [
            "Challenge Tee Merge Support: Shared course merges now preserve optional named challenge/extra tees per hole with static first-write-wins GPS coordinates.",
            "Bundled Mobile PWA v8.2.92 paired with Desktop v8.2.92 (optional unobtrusive challenge tees in Adjust Hole and satellite Map Picker).",
        ],
    },
    {
        "version": "6.0.93",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.93 — Per-Pin Par Merge & Bundle Mobile PWA v8.2.91",
        "highlights": [
            "Per-Pin Par Merge Support: Shared course merges now preserve explicitly linked per-pin pars (so linking Pin B to Par 4 syncs to every device while keeping unlinked pins at Par 3).",
            "Bundled Mobile PWA v8.2.91 paired with Desktop v8.2.91 (per-pin par linking, new pins defaulting to Par 3, and synced Disc Golf house rules).",
        ],
    },
    {
        "version": "6.0.92",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.92 — Bundle Mobile PWA v8.2.90 (Disc Golf Live Fixes & Tree Reshoot)",
        "highlights": [
            "Bundled Mobile PWA v8.2.90 paired with Desktop v8.2.90 (live Shot tab score colors, round-only Par override with reset, Tee/Pin overwrite confirmations, Stuck in Tree free reshoot house rule, and delete-shot score recalculation).",
        ],
    },
    {
        "version": "6.0.91",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.91 — Bundle Mobile PWA v8.2.89 (Auto-Link Loan Codes on Save)",
        "highlights": [
            "Bundled Mobile PWA v8.2.89 paired with Desktop v8.2.89 (immediately back-links existing Loan # / Auto-Pay payments and clears matching reminders right when you save an account match code).",
        ],
    },
    {
        "version": "6.0.90",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.90 — Daily & Post-Update Auto Repo Archive Refresh",
        "highlights": [
            "Automatic Daily & On-Update Repo Archiving: When server-side Git repo archiving is enabled, the server now automatically checks configured repositories once every 24 hours and right after applying an update, writing a new bundle only if branches, tags, or commits actually changed.",
            "Toggle Control in Admin Console: Added an Auto-check daily & on updates checkbox under Repo Archives (ON by default whenever archiving is enabled, toggleable anytime).",
        ],
    },
    {
        "version": "6.0.89",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.89 — Bundle Mobile PWA v8.2.88 & Balance Shortcut Ingest",
        "highlights": [
            "Added balance as an accepted Shortcut ingest kind so iPhone Shortcuts can queue one-tap Apple Card or account balance updates.",
            "Bundled Mobile PWA v8.2.88 paired with Desktop v8.2.88 (fixed iPhone Widgets sheet crash, Shortcut card-to-account mapping with running balance updates, and Set Balance Shortcut guide).",
        ],
    },
    {
        "version": "6.0.88",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.88 — Bundle Mobile PWA v8.2.87 (Auto-Pay Loan # Match & Reminder Clear)",
        "highlights": [
            "Bundled Mobile PWA v8.2.87 paired with Desktop v8.2.87 (auto-upgrade Checking to Credit Card/Loan transfers as payments, optional Auto-Pay / Loan # match codes like 0220, and automatic clearing/advancing of matching payment reminders and auto-pays).",
        ],
    },
    {
        "version": "6.0.87",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.87 — Bundle Mobile PWA v8.2.86 (Experimental 2nd Plaid Dev Account)",
        "highlights": [
            "Bundled Mobile PWA v8.2.86 paired with Desktop v8.2.86 (experimental second Plaid developer account toggle off by default, up to 20 linked banks, per-slot routing, step-by-step instructions, and E2EE bundle support). The existing stateless Plaid proxy already relays per-request keys with zero storage.",
        ],
    },
    {
        "version": "6.0.86",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.86 — Bundle Mobile PWA v8.2.84 (Priority Health Import Push & Diagnostics)",
        "highlights": [
            "Bundled Mobile PWA v8.2.84 paired with Desktop v8.2.84 (automatic non-destructive priority push after Apple Health imports, 365-day scan window, newline-safe XML tags, and exact zero-import diagnostics).",
        ],
    },
    {
        "version": "6.0.85",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.85 — Bundle Mobile PWA v8.2.83 (Rescue & Fix Apple Health Imports)",
        "highlights": [
            "Bundled Mobile PWA v8.2.83 paired with Desktop v8.2.83 (auto-migrates previously imported wellness_logs/workouts rows into wellness_daily/wellness_workouts and aligns weight_lbs, title, workout_type, duration_mins, and intensity fields).",
        ],
    },
    {
        "version": "6.0.84",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.84 — Bundle Mobile PWA v8.2.82 (Supplements Default, Weight Quick-Log & Search)",
        "highlights": [
            "Bundled Mobile PWA v8.2.82 paired with Desktop v8.2.82 (supplements OFF by default, desktop sidebar dropdown fix, reliable mobile settings search bar, inline Wellness weight logging with lb/kg units, Apple Health wellness_daily table fix, and compact global search spyglass).",
        ],
    },
    {
        "version": "6.0.83",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.83 — Bundle Mobile PWA v8.2.81 (2+ GB Apple Health Progress HUD)",
        "highlights": [
            "Bundled Mobile PWA v8.2.81 paired with Desktop v8.2.81 (floating top progress HUD with MB/GB, speed, ETA, Cancel, 4 MB chunks, FileReader fallback, 20-second read timeout, and clear error banners for large Apple Health export.xml imports).",
        ],
    },
    {
        "version": "6.0.82",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.82 — Bundle Mobile PWA v8.2.80 (Fix Satellite Overzoom Placeholder Tiles)",
        "highlights": [
            "Bundled Mobile PWA v8.2.80 paired with Desktop v8.2.80 (caps Esri satellite requests at zoom 18 and smoothly overzooms up to zoom 21 to eliminate 'Map data not yet available' gray tiles).",
        ],
    },
    {
        "version": "6.0.81",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.81 — Bundle Mobile PWA v8.2.79 (Overhauled Satellite Pin & Tee Picker)",
        "highlights": [
            "Bundled Mobile PWA v8.2.79 paired with Desktop v8.2.79 (fixes hidden hole indicator in Simple Mode and adds hole strip, pin switcher, separate Clear Tee/Clear Pin/Undo buttons, Fit all holes, and keyboard hole cycling).",
        ],
    },
    {
        "version": "6.0.80",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.80 — Static Tee/Pin First-Write-Wins Merging & Live Collab Sync (PWA v8.2.78)",
        "highlights": [
            "Static-After-Placement Merging: Server course merging is now strictly fill-only by default so existing tees and pin coordinates can never be overwritten during automatic or collab syncs — only missing tees and additional pin letters can be added.",
            "Live Collab Room Pin Sync: Submitting a collab score or tee/pin update merges newly placed tees and pins directly into the active collab room and mirrors them to shared courses automatically when enabled.",
            "Bundled Mobile PWA v8.2.78 paired with Desktop v8.2.78.",
        ],
    },
    {
        "version": "6.0.79",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.79 — Automatic Shared Course Sync & Unified Pin Merging (PWA v8.2.77)",
        "highlights": [
            "New Server Setting (ON by Default): Added the Auto-sync Disc Golf course edits, tees & pins toggle in Server Admin Settings (Web & Mobile). When ON and Community is enabled, course edits, tees, and pins merge automatically across all accounts unless disabled by the admin.",
            "Fixed Pin & Position Merging: Server course merging now reads both pins and positions structures and normalizes merged holes under pins so live-round tee and pin drops from Mobile merge cleanly with Desktop presets and starter courses without losing coordinates.",
            "Bundled Mobile PWA v8.2.77 paired with Desktop v8.2.77.",
        ],
    },
    {
        "version": "6.0.78",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.78 — Bundle Mobile PWA v8.2.76 (Interactive Disc Golf GPS Map & Filters)",
        "highlights": [
            "Bundled Mobile PWA v8.2.76 including the shared satellite and street GPS map module paired with Desktop v8.2.76 (inline round detail maps, live round and collab room GPS tab, layer toggles for Shots, Tees, Pins, All Pins, Distances, and Disc/Lie/Player filters).",
        ],
    },
    {
        "version": "6.0.77",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.77 — Bundle Mobile PWA v8.2.75 (Clear All Notifications)",
        "highlights": [
            "Bundled Mobile PWA v8.2.75 paired with Desktop v8.2.75 (adds a prominent Clear All button, persistent clearing of server alerts across polls, and per-item remove buttons inside the mobile bell Notification Center).",
        ],
    },
    {
        "version": "6.0.76",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.76 — Dedup & Clear Repeated Easter Egg Notifications (PWA v8.2.74)",
        "highlights": [
            "Collapsed Existing Duplicate Alert Backlogs: Server startup automatically collapses duplicate Easter egg notification rows down to at most one latest row per user without touching real admin announcements.",
            "Single-Row Replacement & Push Throttling: Rapid Easter egg clicks now replace the user's single existing row with a shorter 2-hour expiry instead of inserting hundreds of rows into the 200-row table, and throttle Web Push dispatches to once every 5 seconds per user.",
            "Clear Endpoint & Deduplicated Polling: Added a clear endpoint for Easter egg alerts and deduplicated repeated alerts in notification list responses, paired with Mobile PWA v8.2.74 and Desktop v8.2.74.",
        ],
    },
    {
        "version": "6.0.75",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.75 — Bundle Mobile PWA v8.2.73 (Streaming Apple Health Importer)",
        "highlights": [
            "Bundled Mobile PWA v8.2.73 paired with Desktop v8.2.73 (fixes mobile crashes when importing 100+ MB Apple Health export.xml files using a 1 MB streaming chunk reader with live progress bar, sleep import, and unit conversion).",
        ],
    },
    {
        "version": "6.0.74",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.74 — Bundle Mobile PWA v8.2.72 (Clearer Apple Health Setup)",
        "highlights": [
            "Bundled Mobile PWA v8.2.72 paired with Desktop v8.2.72 (step-by-step Apple Health guides, exact JSON field table, separate header key/value copy buttons, live test button, Workouts guide, and troubleshooting FAQ).",
        ],
    },
    {
        "version": "6.0.73",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.73 — Bundle Mobile PWA v8.2.71 (Live GPS Out of Dev Settings)",
        "highlights": [
            "Bundled Mobile PWA v8.2.71 paired with Desktop v8.2.71 (moves Live GPS pin data and CSV import out of Developer Settings into normal Disc Golf settings for solo and room rounds).",
        ],
    },
    {
        "version": "6.0.72",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.72 — Bundle Mobile PWA v8.2.70 (Fix Developer Settings Bounce)",
        "highlights": [
            "Bundled Mobile PWA v8.2.70 paired with Desktop v8.2.70 (fixes Mobile Developer Mode sheet reopening after taps, clears stale dev_settings routes on tab switch, fixes Legacy Vault toggle truthiness, and keeps Desktop background service alive alongside Full App autostart).",
        ],
    },
    {
        "version": "6.0.71",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.71 — Expose Push Scheduler Status & Bundle Mobile PWA v8.2.67",
        "highlights": [
            "Push Status Exposes Server Scheduler Switch: The push status endpoint now includes scheduler_enabled and push limits so Desktop and Mobile automatically respect whether the server allows scheduled phone pings.",
            "Bundled Mobile PWA v8.2.67 paired with Desktop v8.2.67 (phone pings enabled by default for new and existing users when enabled on server, with instant reminder auto-sync).",
        ],
    },
    {
        "version": "6.0.70",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.70 — Bundle Mobile PWA v8.2.66 (Simple Guided Settings & 1-Password Sync Default)",
        "highlights": [
            "Bundled Mobile PWA v8.2.66 paired with Desktop v8.2.66 (Simple Guided Settings default, Classic Power-User Settings toggle in Developer Mode, Single-Password Sync default with Simplify to 1 Password prompt, and combined Plaid Save & Test Connection).",
        ],
    },
    {
        "version": "6.0.69",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.69 — Bundle Mobile PWA v8.2.65 (Paired with Deeper AI Assistant)",
        "highlights": [
            "Bundled Mobile PWA v8.2.65 paired with Desktop v8.2.65 (rich AI Data Guide, Live Analytics Digest, scalable Context Depth presets up to 200k chars, 45 actions, and high-risk guards for critical loan/bill terms).",
        ],
    },
    {
        "version": "6.0.68",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.68 — Bundle Mobile PWA v8.2.64 (Urgent Sync-Server Offline Warning)",
        "highlights": [
            "Bundled Mobile PWA v8.2.64 paired with Desktop v8.2.64 (urgent server-offline warning recommending immediate backup, temporary snooze only, and Dev-only permanent mute toggle).",
        ],
    },
    {
        "version": "6.0.67",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.67 — Fix Git Repo Archiver Save/Archive & Add Keep-All / Max Space Cap",
        "highlights": [
            "Fixed broken Save Settings and Archive Now buttons: Moved the repo-archives settings, run, and verify handlers into POST (they were accidentally placed inside GET and PUT), removing the 404 failures when saving settings or archiving from the Admin Panel.",
            "Keep entire repo history: Added a Keep all snapshots checkbox that disables count-based pruning so every archived bundle and full Git history is retained.",
            "Max disk space cap: Added a Max space (MB, 0 = unlimited) limit that automatically prunes the oldest bundles when over the cap while always preserving at least the newest complete bundle per repository. Live status now also shows mirror disk usage.",
            "Clearer error reporting: Archive Now now surfaces exact per-repo error details if git fails or is missing.",
        ],
    },
    {
        "version": "6.0.66",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.66 — Bundle Mobile PWA v8.2.63 (Everything Search Navigation Fix)",
        "highlights": [
            "Bundled Mobile PWA v8.2.63 paired with Desktop v8.2.63 (fixes dead clicks in Everything Search and opens matching Disc Golf courses, rounds, discs, notes, vehicles, and transactions directly).",
        ],
    },
    {
        "version": "6.0.65",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.65 — Cleaner, Easier-to-Read Changelog",
        "highlights": [
            "Removed raw formatting noise: Stripped markdown asterisks, backticks, and file-path dumps across all 191 server changelog entries.",
            "Better readability: Server Admin Panel changelog bullets now bold each short heading cleanly and match Desktop v8.2.62.",
        ],
    },
    {
        "version": "6.0.64",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.64 — Bundle Mobile PWA v8.2.61 (Clean Classic Sidebar)",
        "highlights": [
            "Bundled Mobile PWA v8.2.61 paired with Finance_manager v8.2.61 (hides redundant Home Apps button from classic sidebar-only mode).",
        ],
    },
    {
        "version": "6.0.63",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.63 — Bundle Mobile PWA v8.2.60 (Auto-Recognize Spark / OnePay Deposits)",
        "highlights": [
            "Bundled Mobile PWA v8.2.60 paired with Finance_manager v8.2.60 (auto-recognizes incoming Spark, OnePay, direct deposit & enabled gig payouts on Desktop and Mobile).",
        ],
    },
    {
        "version": "6.0.62",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.62 — Bundle Mobile PWA v8.2.59 (My Day Auto-Detects Paid Plaid Bills)",
        "highlights": [
            "Bundled Mobile PWA v8.2.59 paired with Finance_manager v8.2.59 (My Day recognizes loans/bills already paid via Plaid and blocks duplicate manual transactions).",
        ],
    },
    {
        "version": "6.0.61",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.61 — Bundle Mobile PWA v8.2.58 (Early Bill Payments & Anchored Due Dates)",
        "highlights": [
            "Bundled Mobile PWA v8.2.58 paired with Finance_manager v8.2.58 (recognizes early bill/car payments without shifting anchored due dates and prompts to set missing due dates).",
        ],
    },
    {
        "version": "6.0.60",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.60 — Bundle Mobile PWA v8.2.57 (Transaction-Backed Balance History Charts)",
        "highlights": [
            "Bundled Mobile PWA v8.2.57 paired with Finance_manager v8.2.57 (fixes blank desktop Balance History chart and backfills Desktop + Mobile account history graphs from transactions and current balance).",
        ],
    },
    {
        "version": "6.0.59",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.59 — Bundle Mobile PWA v8.2.56 (Paired with Non-Fullscreen Desktop Scaling Fix)",
        "highlights": [
            "Bundled Mobile PWA v8.2.56 paired with Finance_manager v8.2.56 (responsive Accounts & Debts cards, wrapping topbar/card headers, Simple Mode button sizing fix, and narrow-desktop grid breakpoints).",
        ],
    },
    {
        "version": "6.0.58",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.58 — Bundle Mobile PWA v8.2.55 (Auto-Clean Bank/OFX/Plaid Names)",
        "highlights": [
            "Bundled Mobile PWA v8.2.55 paired with Finance_manager v8.2.55 (auto-clean verbose OFX/bank/Plaid names ON by default, strips bare Withdrawal/action prefixes, adds auto lenders, and fixes Subscriptions card overflow).",
        ],
    },
    {
        "version": "6.0.57",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.57 — Bundle Mobile PWA v8.2.54 (Paired with Customizable Desktop Graphs)",
        "highlights": [
            "Bundled Mobile PWA v8.2.54 paired with Finance_manager v8.2.54 (reconstructed timeframe-responsive finance charts, multi-series overlays, and per-chart field/style customization).",
        ],
    },
    {
        "version": "6.0.56",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.56 — Bundle Mobile PWA v8.2.53 (Extra-Hole 21H+ Layout Separation)",
        "highlights": [
            "Bundled Mobile PWA v8.2.53 paired with Finance_manager v8.2.53 (keeps extra-hole 21H+ & non-18 layouts separate from standard 18-hole hole stats, averages, and Social course bests).",
        ],
    },
    {
        "version": "6.0.55",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.55 — Canonical Starter Course Dedup (+ PWA v8.2.52)",
        "highlights": [
            "Starter Community Course Dedup: seed_starter_community_courses now checks normalized suffix-stripped course names before inserting so starter courses never duplicate existing friend-shared courses (e.g. Jackson Park DGC vs Jackson Park).",
            "Bundled Mobile PWA v8.2.52 paired with Finance_manager v8.2.52 (auto-merges duplicate starter & user courses while preserving user-mapped GPS pins).",
        ],
    },
    {
        "version": "6.0.54",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.54 — Bundle Mobile PWA v8.2.51 (Unified Leaderboard Name Merging)",
        "highlights": [
            "Bundled Mobile PWA v8.2.51 paired with Finance_manager v8.2.51 (merges You + your real name and case/space variants into single rows on Player & Team Leaderboards).",
        ],
    },
    {
        "version": "6.0.53",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.53 — Social Hub My Profile & Compare (+ is_self flag, PWA v8.2.50)",
        "highlights": [
            "Added is_self & user_id Flags: /sync/v1/community/members now flags your own profile with is_self: true, and /sync/v1/community/status returns user_id so Desktop & Mobile always separate My Profile from followable players.",
            "Bundled Mobile PWA v8.2.50 paired with Finance_manager v8.2.50 (My Profile tab, advanced Players filters, Compare view, and no Follow button on self/unclaimed placeholders).",
        ],
    },
    {
        "version": "6.0.52",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.52 — Unclaimed Placeholder Players & Admin Claim/Link Panel (+ PWA v8.2.49)",
        "highlights": [
            "Unclaimed Placeholder (👻) Players: Added isolated dummy_players and dummy_round_tags tables (strictly separate from users — zero login, session, or E2EE key surface). Clients can auto-match or create placeholders via POST /sync/v1/community/dummy-players/ensure, compare stats immediately via /sync/v1/community/members (negative synthetic IDs), and queue round tags until claimed.",
            "Admin Panel → Unclaimed Players Tab: New tab for admins/staff to pre-create placeholders, Link any unclaimed placeholder to a real signed-up user (automatically migrating queued round tags into their Approvals inbox), Unlink, Merge, Edit/Rename, or Delete placeholders (strictly 0 inline style= attributes).",
            "Bundled Mobile PWA v8.2.49 paired with Finance_manager v8.2.49 (automated social linking, claimed-placeholder auto-upgrades, and auto-scramble conversion).",
        ],
    },
    {
        "version": "6.0.51",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.51 — Bundle Mobile PWA v8.2.48 (People Deduplication & Merge)",
        "highlights": [
            "Bundled Mobile PWA v8.2.48 paired with Finance_manager v8.2.48: canonical People deduplication, scramble team splitting, alias/You folding, one-tap Cleanup & Merge on Mobile, and duplicate prevention across Desktop & Backend.",
        ],
    },
    {
        "version": "6.0.50",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.50 — Bundle Mobile PWA v8.2.47 (Paired with Desktop Import & Theme Toggle Fix)",
        "highlights": [
            "Bundled Mobile PWA v8.2.47 paired with Finance_manager v8.2.47 (fixes Desktop Simple Home ⇪ Import navigation and Light/Dark toggle normalization for obsidian → dark).",
        ],
    },
    {
        "version": "6.0.49",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.49 — Bundle Mobile PWA v8.2.46 (Paired with Desktop Startup Hotfix)",
        "highlights": [
            "Bundled Mobile PWA v8.2.46 paired with Finance_manager v8.2.46 hotfix (fixes missing import threading in Desktop backend/server.py).",
        ],
    },
    {
        "version": "6.0.48",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.48 — Bundle Mobile PWA v8.2.45 (iOS-Safe Offline Backups & Risk Notice)",
        "highlights": [
            "Bundled Mobile PWA v8.2.45 paired with Finance_manager v8.2.45: defers offline backups off UI, adds iOS storage quota pre-checks (ring of 2 on iOS), and pushes clear data-risk notices if storage is tight or running in a non-standalone Safari tab.",
        ],
    },
    {
        "version": "6.0.47",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.47 — Bundle Mobile PWA v8.2.44 (Auto Offline Backups)",
        "highlights": [
            "Bundled Mobile PWA v8.2.44 paired with Finance_manager v8.2.44: encrypted automatic offline backups in IndexedDB (last 5, every 24h, ON by default) with a one-time upgrade notice.",
        ],
    },
    {
        "version": "6.0.46",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.46 — Bundle Mobile PWA v8.2.43 (Universal Quick Add)",
        "highlights": [
            "Bundled Mobile PWA v8.2.43 paired with Finance_manager v8.2.43: expands Quick Add to cover enabled modules while automatically omitting disabled tabs.",
        ],
    },
    {
        "version": "6.0.45",
        "date": "2026-12-26",
        "channel": "release",
        "title": "Release v6.0.45 — Optional Server-Only Full Git Repository Archive (OFF by Default)",
        "highlights": [
            "Server-Only Full Git Repo Archiving: Optional admin/dev feature (OFF by default) that creates complete portable.bundle archives (all commits, branches & tags) of Server (Life_Ledger_Server), App (Finance_manager), or Both strictly inside DATA_DIR/repo_archives/ so history survives if GitHub ever disappears. Never ships in client app downloads.",
            "Integrated into Database Analytics: Added repo_archives metadata to /sync/v1/admin/database and a Full Git Repository Archives card inside Database with Archive Now, Verify, Download, Delete, repository target selector, and retention pruning (zero inline style=).",
        ],
    },
    {
        "version": "6.0.44",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.44 — Bundle Mobile PWA v8.2.42 (Dev Integration Simulator Lab)",
        "highlights": [
            "Bundled Mobile PWA v8.2.42 (32 assets incl. dev_sims.js) paired with Finance_manager v8.2.42: adds the 10-test Integration Simulator & Verification Lab to Developer Mode on both Desktop and Mobile.",
        ],
    },
    {
        "version": "6.0.43",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.43 — Plaid Investments Relay Endpoints & Mobile PWA v8.2.41",
        "highlights": [
            "Plaid Proxy Investments Support: Whitelisted /investments/holdings/get, /investments/transactions/get, and /accounts/balance/get (with sanitized start_date, end_date, and options forwarding) so Robinhood, Fidelity, Vanguard, Schwab, IRAs, and 401(k)s work cleanly over the zero-storage stateless Plaid relay.",
            "Bundled Mobile PWA v8.2.41 paired with Finance_manager v8.2.41.",
        ],
    },
    {
        "version": "6.0.42",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.42 — Bundle Mobile PWA v8.2.40 (Minimal-First Defaults)",
        "highlights": [
            "Bundled Mobile PWA v8.2.40 paired with Finance_manager v8.2.40: starts fresh accounts minimal (core basics only) and auto-disables unused non-essential tabs on existing accounts with zero data loss, plus adds a 🌱 Minimal preset.",
        ],
    },
    {
        "version": "6.0.41",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.41 — Bundle Mobile PWA v8.2.39 (Collab Rooms Auth Fix)",
        "highlights": [
            "Bundled Mobile PWA v8.2.39 paired with Finance_manager v8.2.39: fixes the false sign-in prompt in Mobile Disc Golf Collab Rooms (state.auth.token).",
        ],
    },
    {
        "version": "6.0.40",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.40 — Disc Golf Collaboration Rooms API & Mobile PWA v8.2.38",
        "highlights": [
            "Collab Rooms Backend: Added dg_collab_rooms & dg_collab_room_members SQLite tables and /sync/v1/dg-rooms endpoints (list, create, get, join, join-by-code, decline, ready, invite, settings, start, score, finalize, claim, cancel). Auto-completes when every joined player finishes, builds a canonical shared round snapshot, and enforces owner-only track_others_mode (OFF by default always) with hole-by-hole discrepancy comparison.",
            "Bundled Mobile PWA v8.2.38 paired with Finance_manager v8.2.38.",
        ],
    },
    {
        "version": "6.0.39",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.39 — Strip Partial Disc Golf Rounds Server-Side & Bundle Mobile PWA v8.2.37",
        "highlights": [
            "Server-Side Partial Round Stripping: _serialize_community_row, update_community_profile, and build_community_feed now automatically strip any is_partial, exclude_from_stats, or 0 < played_holes < holes_count rounds so incomplete rounds never pollute Social Feed, Member Profiles, or older cached payloads.",
            "Bundled Mobile PWA v8.2.37 paired with Finance_manager v8.2.37.",
        ],
    },
    {
        "version": "6.0.38",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.38 — Bundle Mobile PWA v8.2.36 (Show All Rounds & Partial Filter)",
        "highlights": [
            "Bundled Mobile PWA v8.2.36 paired with Finance_manager v8.2.36: removes the 30-round display cap on Mobile, adds ⚠ Partial / 🚫 Excluded filter chips, and labels partial rounds honestly across Rounds & Social Hub.",
        ],
    },
    {
        "version": "6.0.37",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.37 — Bundle Mobile PWA v8.2.35 (Honest Solo Best/Avg Comparison Math)",
        "highlights": [
            "Bundled Mobile PWA v8.2.35 paired with Finance_manager v8.2.35: removes friend-score fallback and excludes scrambles, team rounds, partial rounds, and non-18H mixing from solo best/avg comparisons & H2H records.",
        ],
    },
    {
        "version": "6.0.36",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.36 — Preserve Shared Rounds/Runs Migration, my_user_id & Auto-Publish Default",
        "highlights": [
            "Safe Migration (comm_v2_migrated_defaults): Existing public profiles with share_disc_golf=1 or share_running=1 now keep share_dg_rounds=1, share_runs_detail=1, and share_auto_publish=1 enabled instead of dropping to 0 after upgrading to Social Hub v2.",
            "Status Metadata: Added my_user_id to GET /sync/v1/community/status so clients reliably exclude your own account from round-tag recipients, and defaulted share_auto_publish to true.",
            "Bundled Mobile PWA v8.2.34 paired with Finance_manager v8.2.34.",
        ],
    },
    {
        "version": "6.0.35",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.35 — Bundle Mobile PWA v8.2.33 (Home Screen Edit Mode Freeze Fixes)",
        "highlights": [
            "Bundled Mobile PWA v8.2.33 paired with Finance_manager v8.2.33: eliminates stuck drag ghosts, frozen pointer capture, leaked long-press timers, and interrupted drag lockups in Edit Home.",
        ],
    },
    {
        "version": "6.0.34",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.34 — Social Hub v2 Backend (Follows, Feed, Leaderboards, Bags, Reactions, Comments & Privacy)",
        "highlights": [
            "Expanded community_profiles (Additive Migration): Added 15 server-enforced privacy columns (visibility_mode, share_dg_bag, share_dg_extras, share_dg_rounds, share_dg_round_players, share_dg_courses, share_runs_detail, share_running_shoes, share_prs, share_goals_habits, show_on_leaderboards, allow_follows, hide_from_directory, allow_round_tags, share_auto_publish), raised summary_json limit to 256 KB, and enforced server-side stripping of disabled sub-fields, photos, prices, and notes.",
            "New Social Tables & APIs: Added community_follows, community_reactions, and community_comments tables with /community/feed, /community/leaderboards, /community/follow/<id>, /community/follows, /community/reactions, and /community/comments endpoints. Enforced allow_round_tags on round tagging.",
            "Bundled Mobile PWA v8.2.32 paired with Finance_manager v8.2.32.",
        ],
    },
    {
        "version": "6.0.33",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.33 — Bundle Mobile PWA v8.2.31 ('Extras' Label in Disc Golf My Bag)",
        "highlights": [
            "Bundled Mobile PWA v8.2.31 paired with Finance_manager v8.2.31: renamed the Disc Golf My Bag backup status display label to Extras (underlying DB value unchanged).",
        ],
    },
    {
        "version": "6.0.32",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.32 — Bundle Mobile PWA v8.2.30 (Fixed Admin Database Page & Parity)",
        "highlights": [
            "Bundled Mobile PWA v8.2.30 paired with Finance_manager v8.2.30: fixed Database Inspector payload mapping (db, totals, table_counts, disk, users, archived_vaults), surfaced errors cleanly, and added Mobile 🧾 Whitelists, Backup Schedule, and Community / Starter Courses toggles.",
        ],
    },
    {
        "version": "6.0.31",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.31 — Bundle Mobile PWA v8.2.29 (Loan Subsidy, Deferred Dates & Balance History)",
        "highlights": [
            "Bundled Mobile PWA v8.2.29 paired with Finance_manager v8.2.29: Subsidized / Unsubsidized loan types, future monthly payment start dates / deferment flags, automatic balance_snapshots recording on Mobile account edits, and an inline SVG Balance History Graph & Fixer sheet.",
        ],
    },
    {
        "version": "6.0.30",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.30 — User-Scoped Easter Egg Notification Relay & Mobile PWA v8.2.28",
        "highlights": [
            "User-Scoped Relay Endpoint (POST /sync/v1/easter-egg/gulp): Authenticated endpoint that delivers \"*gulp gulp gulp*\" strictly to the calling user's own devices (audience=\"user\", target_user_id=uid) via in-app notification + Web Push — never broadcasts to other accounts.",
            "Bundled Mobile PWA v8.2.28 paired with Finance_manager v8.2.28 (strictly opt-in Dev Settings Easter Egg module beside Hunter Tracker).",
        ],
    },
    {
        "version": "6.0.29",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.29 — Bundle Mobile PWA v8.2.27 (Home/More Switching & Apple-Style Folders)",
        "highlights": [
            "Bundled Mobile PWA v8.2.27 paired with Finance_manager v8.2.27: move apps between Home Screen, More Apps, and custom Apple-style Folders/Groups (📁 + Group, 2×2 mini-icon preview, drag-and-drop zones & Placement selector in Personalize).",
        ],
    },
    {
        "version": "6.0.28",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.28 — Sync Bundled Mobile PWA v8.2.26 Parity",
        "highlights": [
            "Locked bundled Mobile PWA v8.2.26 to match Finance_manager v8.2.26 (Desktop Home & Global Search Changelog visibility + live version subtitle).",
        ],
    },
    {
        "version": "6.0.27",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.27 — Force Restart Mobile Clients in Admin Controls & PWA v8.2.25",
        "highlights": [
            "Server Admin Controls: Added ↻ Force Restart Mobile Clients right inside the Mobile PWA Access Control card as well (sharing the same safe handler as the Server Updater button).",
            "Bundled Mobile PWA v8.2.25 paired with Finance_manager v8.2.25 (Desktop & Mobile Server Admin panels now both include Force Restart Mobile Clients).",
        ],
    },
    {
        "version": "6.0.26",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.26 — Starter Disc Golf Courses (Rapid City SD, Sioux Falls SD, Casper WY) & Admin Toggle",
        "highlights": [
            "Verified Regional Starter Courses: Additively seeds 8 real courses into Community Courses on startup (Jackson Park, Robbinsdale Park, Tuthill Park, Spencer Park, Tomar Park, Big Sioux Recreation Area, Casper Main Course, Bullsnake Alley) with verified PDGA Hole 1 Tee / park entrance GPS pins — never overwrites friend-mapped pins.",
            "Admin Toggle (auto_import_starter_courses, ON by default): Disablable anytime in Server Admin Settings (#adm-auto-starter-courses).",
            "Bundled Mobile PWA v8.2.24 paired with Finance_manager v8.2.24 (fuzzy course auto-matching on UDisc import + starter course seeding).",
        ],
    },
    {
        "version": "6.0.25",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.25 — Bundle Mobile PWA v8.2.23 (No weight listed checkmark in Disc Golf My Bag)",
        "highlights": [
            "Bundled Mobile PWA v8.2.23 paired with Finance_manager v8.2.23: adds No weight listed checkbox directly below the Weight input when creating or editing discs.",
        ],
    },
    {
        "version": "6.0.24",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.24 — Force Restart Mobile Clients Button in Server Updater (Zero Data Loss)",
        "highlights": [
            "Admin Force Reload (POST /sync/v1/admin/updates/force-reload-mobile): New 📱 Force Restart Mobile Clients button in the Server Updater header broadcasts a unique pwa_force_reload_token via /sync/v1/health so connected phones clear stale static caches, update their Service Worker, and reload safely — never touching encrypted data, unsynced edits, or sign-in sessions.",
            "Audit Logging: Logs admin_mobile_force_reload whenever triggered.",
            "Bundled Mobile PWA v8.2.22 paired with Finance_manager v8.2.22.",
        ],
    },
    {
        "version": "6.0.23",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.23 — Bundle Mobile PWA v8.2.21 (Fix Disc Golf Course Best Score Fallback)",
        "highlights": [
            "Bundled Mobile PWA v8.2.21 paired with Finance_manager v8.2.21: stops Disc Golf Courses & Stats from falling back to another player's score (scs[0]), excludes team/partial rounds, and separates 18-hole vs non-18 rounds.",
        ],
    },
    {
        "version": "6.0.22",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.22 — Bundle Mobile PWA v8.2.20 (Toggleable Configurable Home Overview Strip)",
        "highlights": [
            "Bundled Mobile PWA v8.2.20 paired with Finance_manager v8.2.20: adds a ⚙ Overview toggle & field picker (ON by default) at the top of the Home Hub (Net Worth, Cash, Debt, Check-In, Run 7d, Disc Golf, Reminders, Sync).",
        ],
    },
    {
        "version": "6.0.21",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.21 — Bundle Mobile PWA v8.2.19 (Social-Style Community Courses Feed)",
        "highlights": [
            "Bundled Mobile PWA v8.2.19 paired with Finance_manager v8.2.19: redesigned Shared Server Courses into a friendly social-style Community Courses feed with contributor avatars, status badges, stat pills, plain-English buttons, and tidy More ▾ options.",
        ],
    },
    {
        "version": "6.0.20",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.20 — Bundle Mobile PWA v8.2.18 (Theme & Layout Sync ON by Default)",
        "highlights": [
            "Bundled Mobile PWA v8.2.18 paired with Finance_manager v8.2.18: theme, mode & layout sync is now ON by default across devices (syncing theme, light/dark mode, layout, density, card style & Home Hub customizations unless explicitly disabled).",
        ],
    },
    {
        "version": "6.0.19",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.19 — Hidden Windows Auto-Restart Subprocess & PWA v8.2.17 Parity",
        "highlights": [
            "Windows Console Suppression: Added CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP and DEVNULL stdio on Windows self-restart Popen so background updates never flash a terminal window.",
            "Locked bundled Mobile PWA v8.2.17 to match Finance_manager v8.2.17.",
        ],
    },
    {
        "version": "6.0.18",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.18 — Bundle Mobile PWA v8.2.16 (Home Hub Edit Mode, Drag Reorder & Icon Personalization)",
        "highlights": [
            "Bundled Mobile PWA v8.2.16 paired with Finance_manager v8.2.16: adds iOS-style Edit Mode on the Home Hub with touch drag-and-drop reordering, top-right red × hide badges, + Hidden restore sheet, and 🎨 Personalize (custom name, emoji/photo icon, and tile color).",
        ],
    },
    {
        "version": "6.0.17",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.17 — Bundle Mobile PWA v8.2.15 (Repo-Style Shared Course Merge/Overwrite/Push)",
        "highlights": [
            "Bundled Mobile PWA v8.2.15 paired with Finance_manager v8.2.15: adds tee/pin count comparison plus Merge Pins, Overwrite, and Push Overwrite (replace_all: true) inside Shared Server Courses, with error handling on overwrite pushes.",
        ],
    },
    {
        "version": "6.0.16",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.16 — Native macOS Support (Apple Silicon & Intel.dmg /.zip + Electron macOS Fixes)",
        "highlights": [
            "Native macOS Installers (installers/build_macos_dmg.sh + GitHub Actions): Added automated CI builds producing LifeLedger-Server-macOS-arm64.{dmg,zip} and LifeLedger-Server-macOS-x64.{dmg,zip} with generated AppIcon.icns and ad-hoc signing.",
            "Electron macOS Polish: Added Homebrew/system python3 detection (/opt/homebrew/bin/python3, /usr/local/bin/python3), writable ~/Library/Application Support/LifeLedger Server/data default when launched from /Applications, Dock icon, and activate window reopen handler.",
        ],
    },
    {
        "version": "6.0.15",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.15 — Bundle Mobile PWA v8.2.13 (Safe Recipient Matching on Incoming Round Approvals)",
        "highlights": [
            "Bundled Mobile PWA v8.2.13 paired with Finance_manager v8.2.13: prevents incoming round tag approval from ever flipping is_me onto the sender when is_recipient is missing.",
        ],
    },
    {
        "version": "6.0.14",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.14 — Fix False-Positive Sync Rate-Limit Lockouts During PWA Reloads & Photo Uploads",
        "highlights": [
            "Exempt Static PWA Shell Assets from API Rate Limit: GET /m/* (31+ assets per reload/update) and root static files no longer consume the per-IP sync/API rate-limit bucket (active flood blocks still apply).",
            "Realistic Household / Multi-Device Ceiling: Raised general_limiter from 120 → 360 req / 60s and auto_block_strikes from 10 → 25, preventing false 15-minute lockouts when refreshing Mobile PWA or uploading disc/shoe photos across shared Wi-Fi.",
            "Instant Unblock: clear_blocks now also clears _hits so clicking Clear Rate Limits / Unblock in the Admin Security tab restores sync access immediately without waiting for the 60s sliding window to drain.",
        ],
    },
    {
        "version": "6.0.13",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.13 — Bundle Mobile PWA v8.2.11 (Social Approve All / Decline All & Opt-In Auto-Approve)",
        "highlights": [
            "Bundled Mobile PWA v8.2.11 paired with Finance_manager v8.2.11: adds ✓ Approve All / Decline All buttons for incoming social round/match approvals, brings pending match approvals to Running → Social, and adds opt-in Auto-Approve Incoming Matches (strictly OFF by default).",
        ],
    },
    {
        "version": "6.0.12",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.12 — Bundle Mobile PWA v8.2.10 (Optional Disc Golf Flight Path & Range Helper)",
        "highlights": [
            "Bundled Mobile PWA v8.2.10 paired with Finance_manager v8.2.10: adds opt-in Flight Path & Range Helper (off by default) showing first/second flight directions (Turn → Fade), mini SVG arc, and est. distance range in My Bag and live-round disc pickers with RHBH / LHBH / RHFH / LHFH mirroring and stability_override support.",
        ],
    },
    {
        "version": "6.0.11",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.11 — Bundle Mobile PWA v8.2.9 (Optional / Blank Disc Golf Flight #s & Weight, Schema v31)",
        "highlights": [
            "Bundled Mobile PWA v8.2.9 paired with Finance_manager v8.2.9 (Schema v31): allows discs with blank/partial flight numbers and weight (null instead of forced 5/4/0/1), displays unlisted specs cleanly in My Bag, and skips unlisted discs from stability/speed charts.",
        ],
    },
    {
        "version": "6.0.10",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.10 — Bundle Mobile PWA v8.2.8 (Fix Negative Numbers on iOS / Mobile)",
        "highlights": [
            "Bundled Mobile PWA v8.2.8 paired with Finance_manager v8.2.8: fixes negative number entry on iOS/Android numeric keypads for Disc Golf My Bag (Turn, Fade, Stability), Account Current Balance, and Starting Checking via type=\"text\" + 1-tap ± sign toggle buttons and safe parseSigned parsing.",
        ],
    },
    {
        "version": "6.0.9",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.9 — Bundle Mobile PWA v8.2.7 (Universal In-Page Search Across Every Module)",
        "highlights": [
            "Bundled Mobile PWA v8.2.7 paired with Finance_manager v8.2.7: adds compact, typo-tolerant 🔍 in-page list filter bars across Disc Golf (My Bag, Rounds, Courses, People, PBs), Running, Accounts, Bills, Goals, Tasks, Routines, Medications, Workouts, Wellness, Shopping, School, Work, Vehicles, Investments, Planner, and Calendar.",
        ],
    },
    {
        "version": "6.0.8",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.8 — Bundle Mobile PWA v8.2.6 (Smarter Fuzzy Search & Mode Switcher Discovery)",
        "highlights": [
            "Bundled Mobile PWA v8.2.6 paired with Finance_manager v8.2.6: adds ranked, typo-tolerant search (incl. transposition typos like anaylst) across Mobile Settings and More menus, adds dedicated Simple / Basic / Advanced / Analyst Modes search entry, exposes Global Detail Depth (Mode) directly in Module Presets, and indexes Scramble/Doubles, Bulk Link, Medication Dose Changes, Scriptable Widgets, and Whitelists.",
        ],
    },
    {
        "version": "6.0.7",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.7 — Fix Mobile PWA Infinite Update Loop (no-store Headers + Bundled v8.2.5)",
        "highlights": [
            "Served /m/index.html, /m/sw.js, and /m/pwa_version.json with Cache-Control: no-store, must-revalidate (and no-cache, must-revalidate for app.js/styles.css/manifest.webmanifest) so iOS Safari never re-serves stale PWA shells.",
            "Bundled Mobile PWA v8.2.5 paired with Finance_manager v8.2.5 (fixes hardcoded PWA_VERSION = \"8.0.0\" loop inside app.js, unregisters stale SWs before reload, and adds ?_ll_r= cache-busting).",
        ],
    },
    {
        "version": "6.0.6",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.6 — Bundle Mobile PWA v8.2.4 (Fix Live Round Tee & Pin GPS Saving)",
        "highlights": [
            "Bundled Mobile PWA v8.2.4 paired with Finance_manager v8.2.4: fixes ReferenceError: markDirty is not defined inside _dgSavePinToPreset / _dgBackfillTeeDistances, adds localStorage tee GPS fallback mirroring pins, captures hole index at tap time, guards double-taps, and adds automatic coarse GPS retry.",
        ],
    },
    {
        "version": "6.0.5",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.5 — Bundle Mobile PWA v8.2.3 (Disc Golf 'E' Formatting & Separate 9-Hole Stats)",
        "highlights": [
            "Bundled Mobile PWA v8.2.3 paired with Finance_manager v8.2.3: formats all 0/0.0 to-par scores as E (Even), separates 18-hole stats & averages from 9-hole / non-18 layouts (preventing fake progression dips), and adds 18H / 9H / Other filters.",
        ],
    },
    {
        "version": "6.0.4",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.4 — Bundle Mobile PWA v8.2.2 (Revamped Social Linking & Privacy Separation)",
        "highlights": [
            "Bundled Mobile PWA v8.2.2 paired with Finance_manager v8.2.2: separates Members & Compare, My Privacy Settings (own account only), Link Imported Players, and admin-only Server Admin navigation.",
        ],
    },
    {
        "version": "6.0.3",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.3 — Bundle Mobile PWA v8.2.1 (Fuzzy Bulk Social Linking)",
        "highlights": [
            "Bundled Mobile PWA v8.2.1 paired with Finance_manager v8.2.1: upgrades community.js with canonical/fuzzy/alias matching (Tristan, tristan, TRISTN, Tristan M., Tristän, Dylan + Tristan) and adds 1-click Bulk Link & Send sheets across People, People Manager, and Round Edit views.",
        ],
    },
    {
        "version": "6.0.2",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.2 — Bundle Mobile PWA v8.2.0 (Disc Golf Scramble / Doubles Mode & UDisc Backfill)",
        "highlights": [
            "Bundled Mobile PWA v8.2.0 paired with Finance_manager v8.2.0 (Schema v30): adds UDisc Player A + Player B scramble auto-detection & automatic legacy backfill, built-in Scramble / Alt Shot / Worst Shot / Best Score live scoring with Team Builder & Cali rule, hole-by-hole Drive / Approach / Putt attribution (CTP / Parked / Long Putt), live Drive/Putt % bars, All / Solo / Scramble filters, solo PB separation, and Partner Synergy analytics.",
        ],
    },
    {
        "version": "6.0.1",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v6.0.1 — Bundle Mobile PWA v8.1.0 (Advanced Medication Dose Changes, Titration & History)",
        "highlights": [
            "Bundled Mobile PWA v8.1.0 paired with Finance_manager v8.1.0 (Schema v29): adds ↗ Dose change sheet (Schedule Future 2-step titration/taper plan, Change Right Now, or Multi-Step Ramp), Hist sheet, 14-day Upcoming Dose Changes banner, live active-step dose override + ∞ Ongoing maintenance holds, spacing_note warning chip, per-step pills_per_dose, GLP-1 & SSRI Ramp+Hold templates, and updated about_catalog.js (93 core tables).",
        ],
    },
    {
        "version": "6.0.0",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Major Release v6.0.0 — Full Security Hardening, E2EE Safeguards & Complete Alignment (+ PWA v8.0.0)",
        "highlights": [
            "Security Audit & Hardening (Zero Backdoors / Zero Hardcoded Secrets Verified): Authenticated sessions before buffering large upload bodies (closes pre-auth OOM DoS); fixed HTTP verb confusion on Teller/Plaid/Mail proxy routes (POST no longer executes DELETE); enforced per-user can_sync and can_backup permissions across blobs, backups, keystores & linked-blob pushes; added atomic BEGIN IMMEDIATE SHA-256 verification & pruning on POST /sync/v1/links/:id/blobs; blocked cross-user Web Push subscription hijacking and hardened SSRF fail-closed/IPv4-mapped checks in webpush.py; added TOTP replay tracking (totp_last_step), 5-attempt cap (pending_auth_tokens.attempts), atomic 2FA consumption, and IP ban checks; refused silent plaintext SMTP downgrade when STARTTLS is unsupported; replaced regex HTML sanitization with a strict stdlib HTMLParser allowlist in mail_proxy.py; clamped kdf_iterations to [100k, 1M]; fixed DELETE /community/courses/:id admin check; scoped bug-report counts for non-admins; blocked non-admins from deleting roles holding manage_roles; added zip-bomb/symlink checks in updater.py; enforced 0700/0600 POSIX permissions on data/ and sync_server.db; added /server-icon.svg to STATIC_FILES, missing CORS headers, and danger→critical notification mapping.",
            "Web Console & Electron Hardening: Blocked Single-Password users from sending raw master passwords in plaintext from web/app.js login (checks /sync/v1/auth/params first); hardened Server Electron with sandbox: true, will-navigate origin allowlist, full HTML escaping in promptLiveUrl, and 0.0.0.0→127.0.0.1 normalization.",
            "Efficiency & Complete Version Alignment: Untracked rebuilt lifeledger-server-portable.zip from git (still published on every GitHub Release with AppImages,.pkg.tar.zst,.deb,.exe,.tar.gz, and Docker), aligned electron/package.json (4.18.2 → 6.0.0), updater/proxy User-Agents, installer fallbacks, README.md, ARCHITECTURE.md, and bundled Mobile PWA v8.0.0.",
        ],
    },
    {
        "version": "5.7.59",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.59 — Bundle Mobile PWA v7.10.51 (iPhone Scriptable Custom Widget Builder)",
        "highlights": [
            "Bundled Mobile PWA v7.10.51 paired with Finance_manager v7.10.51 (adds customizable iPhone Home Screen Widget builder for Scriptable inside Mobile Settings, matching the 26-field customizer for Linux KDE Plasma 6 and Windows Rainmeter).",
        ],
    },
    {
        "version": "5.7.58",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.58 — Add Server Linux AppImages (Ubuntu & CachyOS/Arch),.deb,.pkg.tar.zst & Windows Setup EXE",
        "highlights": [
            "Full Native Server Releases (installers/,.github/workflows/build-release.yml): Added automated GitHub Actions builds for LifeLedger-Server-Ubuntu-x86_64.AppImage, LifeLedger-Server-CachyOS-Arch-x86_64.AppImage, LifeLedger-Server-Ubuntu-amd64.deb, LifeLedger-Server-CachyOS-Arch-x86_64.pkg.tar.zst, and LifeLedger-Server-Setup.exe (Windows NSIS installer with bundled Electron runtime), alongside the portable ZIP, Linux tarball, Windows ZIP, and Docker image.",
            "Persistent Data Outside AppImage: AppRun stores server data cleanly under ~/.local/share/lifeledger-server/data via SYNC_SERVER_DATA_DIR, and LifeLedger-Server.nsi preserves data/ and.env across upgrades and uninstall.",
            "Bundled Mobile PWA v7.10.50.",
        ],
    },
    {
        "version": "5.7.57",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.57 — Sync Bundled Mobile PWA Version Label (v7.10.49)",
        "highlights": [
            "Synced bundled Mobile PWA version label with Finance_manager v7.10.49 (Desktop universal Simple/Basic/Advanced/Analyst differentiation across Home Apps, all 32 layouts, and every page).",
        ],
    },
    {
        "version": "5.7.56",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.56 — Dedicated Feature Whitelists Tab on Server Console + PWA v7.10.48",
        "highlights": [
            "Server Console Whitelists Tab: Added a dedicated Whitelists tab (visible to staff with manage_users or manage_roles) featuring KPI cards (Total Accounts, Hunter Sync Allowed, Shared Crash Outs), ↻ Refresh, and a centered per-account feature whitelist matrix controlling Hunter Sync, Shared Plaid, Core Sync, Mobile, and Backups with zero inline styles.",
            "Bundled Mobile PWA v7.10.48: Paired with Finance_manager v7.10.48 (Desktop Server Admin Whitelists tab).",
        ],
    },
    {
        "version": "5.7.55",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.55 — Master-Whitelisted Shared Hunter Crash Out Counter Sync + PWA v7.10.47",
        "highlights": [
            "Server Master Whitelist (users.can_hunter_sync, OFF by default): Added a per-user Hunter Sync checkbox in the Admin Console User Permissions editor (plus hunter-sync badge in the Users table and GET/POST /sync/v1/admin/hunter-sync). Only explicitly whitelisted accounts can read, push, resolve, or delete shared Hunter Crash Out entries (HTTP 403 otherwise).",
            "Shared Hunter Logs Table & Endpoints: Added shared_hunter_logs with (created_by_user_id, client_uid) deduplication and summary counts (total, unresolved, top_topic, by_topic, by_user), plus GET /sync/v1/hunter/status, GET/POST /sync/v1/hunter/logs, /toggle-resolved, and /delete.",
            "Bundled Mobile PWA v7.10.47: Includes Mobile ↻ Sync Shared and ↑ Push Mine inside Hunter Tracker (Crash Outs tab).",
        ],
    },
    {
        "version": "5.7.54",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Hotfix v5.7.54 — Bundle Mobile PWA v7.10.46 (Fix Dev Settings × Close Button)",
        "highlights": [
            "Bundled Mobile PWA v7.10.46 paired with Finance_manager v7.10.46 (pins the sheet close bar outside the scrolling.m-sheet-body so × and Close stay reliably tappable on tall menus like Developer Mode on iPhone/PWA).",
        ],
    },
    {
        "version": "5.7.53",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Hotfix v5.7.53 — Bundle Mobile PWA v7.10.45 (Fixes 'Loading LifeLedger…' Crash)",
        "highlights": [
            "Bundled Mobile PWA v7.10.45 paired with Finance_manager v7.10.45 (fixes startup TDZ ReferenceError inside applyAppearancePrefs that left /m/ stuck on 'Loading LifeLedger…'; verified both unauth and auth Hub boots in Node VM).",
        ],
    },
    {
        "version": "5.7.52",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.52 — Sync Bundled Mobile PWA Version Label (v7.10.44)",
        "highlights": [
            "Synced bundled Mobile PWA version label with Finance_manager v7.10.44 (Desktop Simple Home + Sidebar hybrid layout and cleaner collapsible Themes/Layouts customization UI).",
        ],
    },
    {
        "version": "5.7.51",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.51 — Bundle Mobile PWA v7.10.43 (Simple Mode Default, Admin Tile & Theme Sync)",
        "highlights": [
            "Bundled Mobile PWA v7.10.43 paired with Finance_manager v7.10.43 (Simple Mode home icon default, Admin & gated tiles on Home View, one-time Fresh Start popup with Keep Current Setup bypass, and two-way theme sync on clean pulls/edits).",
        ],
    },
    {
        "version": "5.7.50",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.50 — Zero-Knowledge Server Shrink Guard + Mobile PWA v7.10.42",
        "highlights": [
            "Zero-Knowledge Shrink Overwrite Protection (POST /sync/v1/blobs): Checks encrypted blob size_bytes without inspecting any plaintext. If cur_rev >= 1, cur_size > 8 KB, and an incoming push is under 25% of the latest blob's size (without X-LifeLedger-Allow-Shrink: 1), the server blocks the overwrite with HTTP 409 (code: 'shrink_blocked') and logs blob_shrink_blocked so opening /m/ on a fresh desktop/browser cannot accidentally wipe real synced data.",
            "Bundled Mobile PWA v7.10.42: Awaits initial server pull on fresh login/unlock, blocks unpulled pushes, detects client-side blank/shrink overwrites, and displays a clear Sync Protected banner with Retry Pull.",
        ],
    },
    {
        "version": "5.7.49",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.49 — Bundle Mobile PWA v7.10.41 (App Icon Hub Default & Split Settings)",
        "highlights": [
            "Bundled Mobile PWA v7.10.41 paired with Finance_manager v7.10.41 (defaults Mobile to the Simple App Icon Hub launcher with glossy 60px squircle icons, and cleanly separates Themes & Style, App Layout, and Module Presets into dedicated Settings pages).",
        ],
    },
    {
        "version": "5.7.48",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.48 — Bundle Mobile PWA v7.10.40 (Disc Golf iPhone Safe Area & Live Round Cleanup)",
        "highlights": [
            "Bundled Mobile PWA v7.10.40 paired with Finance_manager v7.10.40 (fixes iPhone top safe-area inset blocking live round top buttons with a frosted sticky header, puts player scorecards above the fold, adds segmented tabs and compact GPS/disc strips, and slims the Disc Golf mobile tab header).",
        ],
    },
    {
        "version": "5.7.47",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.47 — Bundle Mobile PWA v7.10.39 (Layout Chrome & Simple Mode Parity)",
        "highlights": [
            "Bundled Mobile PWA v7.10.39 paired with Finance_manager v7.10.39 (hides unused desktop hamburger button on simple/topbar/dock layouts, fixes right-sidebar collapse direction, adds Escape/click-outside drawer close, and adds Mobile data-depth='simple' parity).",
        ],
    },
    {
        "version": "5.7.46",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.46 — Bundle Mobile PWA v7.10.38 (Quieter Setups, Settings & Menu Polish)",
        "highlights": [
            "Bundled Mobile PWA v7.10.38 paired with Finance_manager v7.10.38 (opt-in guided setup prompts & compact banner, streamlined Mobile Settings quick bar and subtitles, tighter Main Menu rows/tiles with Daily Hub expanded by default).",
        ],
    },
    {
        "version": "5.7.45",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.45 — Sync Bundled Mobile PWA Version Label (v7.10.37)",
        "highlights": [
            "Synced bundled Mobile PWA version label with Finance_manager v7.10.37 (Desktop topbar, floating dock, and drawer sidebar fixes).",
        ],
    },
    {
        "version": "5.7.44",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.44 — Bundle Mobile PWA v7.10.36 (Show / Hide All Tabs Menu)",
        "highlights": [
            "Bundled Mobile PWA v7.10.36 paired with Finance_manager v7.10.36 (surfaces grouped Show / Hide Entire Tabs menu in Settings, Features & Modules, and Search, including all Disc Golf & Running subtabs).",
        ],
    },
    {
        "version": "5.7.43",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.43 — Sync Bundled Mobile PWA Version Label (v7.10.35)",
        "highlights": [
            "Synced bundled Mobile PWA version label with Finance_manager v7.10.35 (Personal Best is_me matching, partial leak fix, and clickable source round).",
        ],
    },
    {
        "version": "5.7.42",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.42 — Sync Bundled Mobile PWA Version Label (v7.10.34)",
        "highlights": [
            "Synced bundled Mobile PWA version label with Finance_manager v7.10.34 (Desktop always-visible Satellite Map buttons & inline Round Shot Route Map).",
        ],
    },
    {
        "version": "5.7.41",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.41 — Bundle Mobile PWA v7.10.33 (UDisc Partial/Eagle Fixes & Repair Tool)",
        "highlights": [
            "Bundled Mobile PWA v7.10.33 paired with Finance_manager v7.10.33 (fixes UDisc partial-round par math, eliminates hole-shifting / fake eagles from 0/blank holes, preserves same-day rounds, and adds Repair Imported Rounds tool).",
        ],
    },
    {
        "version": "5.7.40",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.40 — Bundle Mobile PWA v7.10.32 (Disc Golf Analytics & Settings Tabs)",
        "highlights": [
            "Bundled Mobile PWA v7.10.32 paired with Finance_manager v7.10.32 (adds dedicated Analytics & Settings tabs in Disc Golf, Score Distribution, Disc Distance bars, Lie Breakdown, and GPS coverage bars).",
        ],
    },
    {
        "version": "5.7.39",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.39 — Sync Bundled Mobile PWA Version Label (v7.10.31)",
        "highlights": [
            "Synced bundled Mobile PWA version label with Finance_manager v7.10.31 (Desktop Satellite Map Pin & Tee Picker).",
        ],
    },
    {
        "version": "5.7.38",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.38 — Bundle Mobile PWA v7.10.30 (Optional Plaid Parser)",
        "highlights": [
            "Bundled Mobile PWA v7.10.30 paired with Finance_manager v7.10.30 (adds optional Plaid description parser for BHFCU/credit-union strings with raw text preservation and retroactive Clean Existing button).",
        ],
    },
    {
        "version": "5.7.37",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.37 — Bundle Mobile PWA v7.10.29 (Don't Count Rounds)",
        "highlights": [
            "Bundled Mobile PWA v7.10.29 paired with Finance_manager v7.10.29 (adds 'Don't count in stats' toggle on Disc Golf rounds, excluding skewed/bad imports from stats, PBs, leaderboards, and Social summaries).",
        ],
    },
    {
        "version": "5.7.36",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.36 — Bundle Mobile PWA v7.10.28 (Disc Picker, Shots Tab & Tee Backfill)",
        "highlights": [
            "Bundled Mobile PWA v7.10.28 paired with Finance_manager v7.10.28 (pre-round disc picker with + More Discs, dedicated Score | Shots | Card live round tabs, Recent Discs First toggle, ignorable Missing Tee GPS warnings, and automatic retroactive tee-shot distance backfill).",
        ],
    },
    {
        "version": "5.7.35",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Minor v5.7.35 — Opt-In Social Round Tag Approval Queue & PWA v7.10.27",
        "highlights": [
            "New shared_round_tags Approval Queue: Added POST /sync/v1/community/rounds/tag, GET /sync/v1/community/rounds/pending, GET /sync/v1/community/rounds/sent, and POST /sync/v1/community/rounds/<id>/respond (all gated by community_enabled). Zero auto-injection — rounds wait until the tagged recipient explicitly approves or declines.",
            "Fixed POST /sync/v1/community/courses Routing: Moved POST /sync/v1/community/courses and POST /sync/v1/community/profile out of _handle_GET into _handle_POST so course sharing via POST works cleanly alongside PUT.",
            "Bundled Mobile PWA v7.10.27: Dedicated 📍 Courses & 👥 People tabs, opt-in round tagging, and Pending Round Approvals banner.",
        ],
    },
    {
        "version": "5.7.34",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.34 — Bundle Mobile PWA v7.10.26 (Tee/Pin GPS & Auto Distance)",
        "highlights": [
            "Bundled Mobile PWA v7.10.26 paired with Finance_manager v7.10.26 (Mark Tee badges/fix, auto hole distance calculation from Tee→Pin GPS, manual Tee & Pin GPS sheet, and preset lookup fallback).",
        ],
    },
    {
        "version": "5.7.33",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.33 — Bundle Mobile PWA v7.10.25 (Triple, Fly Bogey & Shot Analytics)",
        "highlights": [
            "Bundled Mobile PWA v7.10.25 paired with Finance_manager v7.10.25 (adds Triple Bogey +3 and Fly Bogey +4+ score categories/badges + saves doubles/triples/fly_bogeys on rounds).",
        ],
    },
    {
        "version": "5.7.32",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.32 — Bundle Mobile PWA v7.10.24 (Eliminate Live Round Overflow)",
        "highlights": [
            "Bundled Mobile PWA v7.10.24 paired with Finance_manager v7.10.24 (replaced 520px-wide.m-hstat bar with 4-col.dg-stats-4 grid, added html/body overflow-x:clip, WebKit flex-scroll containment, and !important mobile layout overrides).",
        ],
    },
    {
        "version": "5.7.31",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.31 — Bundle Mobile PWA v7.10.23 (Live Round Layout & GPS Fix)",
        "highlights": [
            "Bundled Mobile PWA v7.10.23 paired with Finance_manager v7.10.23 (zero-overflow responsive live disc golf scorecard, always-visible Prev/Next hole nav, 2-col action grids, one-shot GPS pin/tee fix with error messages/retry & manual lat/lng fallback).",
        ],
    },
    {
        "version": "5.7.30",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.30 — Social Shared Disc Golf Courses & Smart Pin/GPS Merge",
        "highlights": [
            "Added shared_courses table + GET/POST/PUT/DELETE /sync/v1/community/courses endpoints (gated by community_enabled).",
            "Smart server-side hole_pins_json merge preserves every friend's mapped tee & rotating pin GPS coordinates (A/B/C/D/E) with version tracking and creator/admin-only delete.",
            "Bundled Mobile PWA v7.10.22 paired with Finance_manager v7.10.22.",
        ],
    },
    {
        "version": "5.7.29",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.29 — Bundle Mobile PWA v7.10.21 (Rotating Pins, GPS & Shots)",
        "highlights": [
            "Bundled Mobile PWA v7.10.21 paired with Finance_manager v7.10.21 (per-hole rotating A/B/C/D/E pin positions, live pin/tee GPS mapping, disc-to-shot linking, Classic vs Shot-by-Shot modes, and optional Water/Penalty/Mulligan/Provisional rule toggles off by default).",
        ],
    },
    {
        "version": "5.7.28",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.28 — Bundle Mobile PWA v7.10.20 (Disc Golf Schema Fix)",
        "highlights": [
            "Bundled Mobile PWA v7.10.20 paired with Finance_manager v7.10.20 (auto-migrates legacy disc_golf_courses columns including layout + hardens Mobile preset updates).",
        ],
    },
    {
        "version": "5.7.27",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.27 — Bundle Mobile PWA v7.10.19 (Disc Golf Course Presets & Live Adjust)",
        "highlights": [
            "Bundled Mobile PWA v7.10.19 paired with Finance_manager v7.10.19 (hole-by-hole Advanced course preset editor, Edit/Duplicate/Play presets, and mid-round on-the-fly par/distance/hole adjustments with optional preset update).",
        ],
    },
    {
        "version": "5.7.26",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.26 — Bundle Mobile PWA v7.10.18 (Supplements & 64-Item DB)",
        "highlights": [
            "Bundled Mobile PWA v7.10.18 paired with Finance_manager v7.10.18 (dedicated Supplements Tracker separate from Medications + 64-item offline catalog including Sodium Bicarbonate / Bicarb, Beetroot, Electrolytes, Creatine & more).",
        ],
    },
    {
        "version": "5.7.25",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.25 — Bundle Mobile PWA v7.10.17 (Hydration Presets & Switches)",
        "highlights": [
            "Bundled Mobile PWA v7.10.17 paired with Finance_manager v7.10.17 (1-tap custom water bottle/drink presets with oz/mL & Undo, plus individual Hydration/Sleep/Steps/Weight/Mood enable/disable toggles).",
        ],
    },
    {
        "version": "5.7.24",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.24 — Bundle Mobile PWA v7.10.16 (Easter Egg, Crash Outs & Late Tracker)",
        "highlights": [
            "Bundled Mobile PWA v7.10.16 paired with Finance_manager v7.10.16 (renamed Anger Management & Hunter Tracker to Easter Egg features, added Crash Outs tab with Disc Golf / Tarin / Bed Wars presets, and added Late Tracker tab with % late & avg overage).",
        ],
    },
    {
        "version": "5.7.23",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.23 — Bundle Mobile PWA v7.10.15 (iPadOS PWA Layout)",
        "highlights": [
            "Bundled Mobile PWA v7.10.15 paired with Finance_manager v7.10.15 (iPadOS rotation, safe areas, centered modals, tablet/landscape responsive layouts).",
        ],
    },
    {
        "version": "5.7.22",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.22 — Bundle Mobile PWA v7.10.14 (Dev-Gated Anger/Hunter & Mood Est.)",
        "highlights": [
            "Bundled Mobile PWA v7.10.14 paired with Finance_manager v7.10.14 (Mobile Anger/Hunter tabs off by default in Dev Settings, Hunter Anger Counter + Reason, Estimated Current Mood & extra fields).",
        ],
    },
    {
        "version": "5.7.21",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Critical Fix v5.7.21 — Bundle Mobile PWA v7.10.13 (Blank Sync Guard & Revision Rollback)",
        "highlights": [
            "Bundled Mobile PWA v7.10.13 paired with Finance_manager v7.10.13 (blocks blank overwrites, fixes revision count, adds 1-click preview & rollback with Promote-to-Latest).",
        ],
    },
    {
        "version": "5.7.20",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.20 — Bundle Mobile PWA v7.10.12",
        "highlights": [
            "Bundled Mobile PWA v7.10.12 paired with Finance_manager v7.10.12 (optional 5th disc flight number toggle in My Bag).",
        ],
    },
    {
        "version": "5.7.19",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.19 — Bundle Mobile PWA v7.10.11",
        "highlights": [
            "Bundled Mobile PWA v7.10.11 paired with Finance_manager v7.10.11 (Desktop AI Basic/Advanced modes, Presets Studio, set_budget & Automations).",
        ],
    },
    {
        "version": "5.7.18",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.18 — Bundle Mobile PWA v7.10.10",
        "highlights": [
            "Bundled Mobile PWA v7.10.10 paired with Finance_manager v7.10.10 (Desktop AI loaded-model, thinking trace & optional telemetry).",
        ],
    },
    {
        "version": "5.7.17",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Patch v5.7.17 — Bundle Mobile PWA v7.10.9",
        "highlights": [
            "Bundled Mobile PWA v7.10.9 paired with Finance_manager v7.10.9 (permanent sample_data/ removal across updates).",
        ],
    },
    {
        "version": "5.7.16",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.16 — Toggleable Audit Log (ON by Default) & PWA v7.10.8",
        "highlights": [
            "Added audit_log_enabled server setting (ON by default), is_audit_log_enabled check in log_event (with force=True for pause/resume transitions), and clear_audit_log.",
            "Added POST /sync/v1/admin/audit/toggle, POST /sync/v1/admin/audit/clear, and included enabled in GET /sync/v1/admin/audit.",
            "Added live Recording/Paused badge, Record Audit Log checkbox, and Clear Log button in the Admin Console Audit Log card (0 inline styles). Bundled Mobile PWA v7.10.8.",
        ],
    },
    {
        "version": "5.7.15",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.15 — Privacy Subheader & PWA v7.10.7 (Privacy Center)",
        "highlights": [
            "Added Privacy & Sign-Up Visibility section header in Admin Console settings (CSP-safe, 0 inline styles).",
            "Bundled Mobile PWA v7.10.7 with dedicated Privacy section & Privacy Center.",
        ],
    },
    {
        "version": "5.7.14",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.14 — Distinct Server Icon Suite & PWA v7.10.6",
        "highlights": [
            "Added distinct sky-blue server-rack icon suite (electron/icon.{svg,png,ico}, web/server-icon.svg, web/apple-touch-icon.png) differentiating Sync Server from main LifeLedger app.",
            "Bundled Mobile PWA v7.10.6 (dynamic icon picker + opt-in Theme Sync).",
        ],
    },
    {
        "version": "5.7.13",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.13 — Bug Reports Disabled by Default + Admin Push Alert & PWA v7.10.5",
        "highlights": [
            "Disabled Bug Reports by default (bug_reports_enabled=False; returns 403 when off) and wired category='bug_report' admin push notifications on new submissions.",
            "Bundled Mobile PWA v7.10.5.",
        ],
    },
    {
        "version": "5.7.12",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.12 — Personal Bug Reports Tab/API & PWA v7.10.4",
        "highlights": [
            "Added bug_reports SQLite table, /sync/v1/bug-reports & /sync/v1/admin/bug-reports/* endpoints, and CSP-safe Bug Reports tab in Admin Console.",
            "Bundled Mobile PWA v7.10.4.",
        ],
    },
    {
        "version": "5.7.11",
        "date": "2026-12-25",
        "channel": "release",
        "title": "Release v5.7.11 — Push Scheduler Grace Window, Tab Routing & PWA v7.10.3",
        "highlights": [
            "Updated sync_server/push_scheduler.py with 5-minute grace window, exact /m/#tab=... deep-link routing, retry on transient failure, and last_push_error diagnostics.",
            "Bundled Mobile PWA v7.10.3 (comprehensive mobile notification fixes).",
        ],
    },
    {
        "version": "5.7.6–5.7.10",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Releases v5.7.6–v5.7.10 — Bundled PWA Sync Releases",
        "highlights": [
            "Bundled Mobile PWA v7.9.9–v7.10.2: OFX/BHFCU parser overhaul & import batch delete, Hunter/Anger Dev gating, 3-mode Autostart, KDE Plasma 6 suite & Rainmeter skins, and Global Search bar.",
        ],
    },
    {
        "version": "5.7.0–5.7.5",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Releases v5.7.0–v5.7.5 — Server Members API, Updater Polish & PWA v7.9.3–v7.9.8",
        "highlights": [
            "v5.7.5: Bundled PWA v7.9.8 (Mobile Mail promoted to main feature).",
            "v5.7.4: Bundled PWA v7.9.7 (promoted normal Settings & search indexing).",
            "v5.7.3: Bundled PWA v7.9.6 (Disc Golf & Running Social tabs, Mini Markers/Gear).",
            "v5.7.2: Bundled PWA v7.9.5 (Syllabus Importer & Semester Prep Setup Wizard).",
            "v5.7.1: Added server-gated opt-in Member Profiles & Compare API (/sync/v1/community/*, zero financial/private data shared).",
            "v5.7.0: Polished Server Updater with Simple/Advanced mode and bundled PWA v7.9.3.",
        ],
    },
    {
        "version": "4.18.0",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Release v4.18.0 — Closed-App iOS Push (pywebpush), Scheduler & Limits, Deps GUI, Electron App & PWA v6.18.0",
        "highlights": [
            "Added optional pywebpush>=2.0.0 W3C Web Push (VAPID/APNs/FCM) in sync_server/webpush.py with graceful fallback, 0600 VAPID key generation, HTTPS/SSRF endpoint validation, and 404/410 pruning.",
            "Added opt-in background push reminder scheduler, push_schedules + push_usage_daily tables, bandwidth tracking, and enforceable Admin limits (schedules/user, pushes/user/day, global/day, payload bytes).",
            "Added System Dependencies & Environment card in Admin Console (Python, pip, Git CLI, pywebpush) with 1-click install + allowlisted fallback script downloads (.sh/.bat/requirements.txt).",
            "Added zero-dependency Electron desktop app wrapper (electron/main.js, run-server-desktop.sh/.bat, install-server-desktop.sh) supporting both Local Server and Live Website URL modes.",
            "Added auto-installing install-server.sh / install-server.bat scripts, updated Dockerfile (requirements.txt + pwa/), and bundled Mobile PWA v6.18.0.",
        ],
    },
    {
        "version": "4.17.0",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Server v4.17.0 — Bundle Mobile PWA v6.17.0 (Type-First Vault & Full-Screen Notes Editor)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.17.0 (/m/) featuring type-first Safe & Vault item entry with '+' All-Fields toggle, full-screen edge-to-edge Notes Editor with live word count, and fixed #m-modal-host.m-sheet detection.",
            "Paired with Finance_manager v6.17.0.",
        ],
    },
    {
        "version": "4.16.0",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Server v4.16.0 — Bundle Mobile PWA v6.16.0 (Local Mail Cache Risks & E2EE Plaid Key/Bank Sync)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.16.0 (/m/) with clear Local Mail Storage risk disclosures and opt-in E2EE Plaid key & bank enrollment sync (client-side AES-256-GCM only; server never sees plaintext keys or tokens).",
            "Paired with Finance_manager v6.16.0.",
        ],
    },
    {
        "version": "4.15.2",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Hotfix v4.15.2 — Bundle Mobile PWA v6.15.2 (Fix Account-Linked Mail Unlock)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.15.2 (/m/) fixing Online-Account-linked Mail detection (even on rows where cred_enc_mode was previously clobbered to 'none'), hardening base64 decoding, and replacing raw atob 'Invalid character' errors with clear guidance.",
            "Paired with Finance_manager v6.15.2.",
        ],
    },
    {
        "version": "4.15.1",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Patch v4.15.1 — Bundle Mobile PWA v6.15.1 (All 26 Feature Wizards & Non-Destructive Auto-Prompts)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.15.1 (/m/) with all 26 dedicated multi-step feature wizards, first-visit walkthrough auto-prompts for existing accounts (setup_v2_done_*), global disable toggle in Advanced, and guaranteed zero data overwrite.",
            "Paired with Finance_manager v6.15.1.",
        ],
    },
    {
        "version": "4.15.0",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Server v4.15.0 — Updated About Hub & Bundle Mobile PWA v6.15.0 (Interactive Guided Setup Studio)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.15.0 (/m/) featuring the 6-step Full Guided Setup Studio, 15 independent multi-step per-feature wizards with live previews, live per-section layouts/densities/accent colors, and Region/Units/Locale Hub.",
            "Mirrored updated about_catalog.js to Server Admin Console About tab (zero inline styles, strict CSP).",
            "Paired with Finance_manager v6.15.0.",
        ],
    },
    {
        "version": "4.14.1",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Patch v4.14.1 — Bundle Mobile PWA v6.14.1 (Updates & Version Status Page)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.14.1 (/m/) with the dedicated Updates & Version Status page, Server + GitHub branch comparison (main/Beta/ALPHA), safe Refresh App Shell, recent changelog viewer, and honest PWA rollback note.",
            "Paired with Finance_manager v6.14.1.",
        ],
    },
    {
        "version": "4.14.0",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Server v4.14.0 — Full About & Feature Hub Tab + Bundle Mobile PWA v6.14.0",
        "highlights": [
            "Added a full-fledged, searchable About tab at the end of the Server Admin Console navigation powered by shared about_catalog.js (zero inline styles, strict CSP), documenting every server, desktop, and mobile feature plus live version/PWA metadata and disclaimers.",
            "Added /about_catalog.js to STATIC_FILES in sync_server/app.py.",
            "Bundled LifeLedger Mobile PWA v6.14.0 (/m/) with Guided Feature Setup Wizards for every major feature and the full About & Features tab.",
            "Paired with Finance_manager v6.14.0.",
        ],
    },
    {
        "version": "4.13.0",
        "date": "2026-12-24",
        "channel": "release",
        "title": "Server v4.13.0 — Bundle Mobile PWA v6.13.0 (Mail Account Key Linking & Offline Device Keys)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.13.0 (/m/) with Online Account key linking for Mail (zero extra password when signed in), plus non-extractable local key saving for Mail and Safe & Password Vault even with no sync account connected.",
            "Paired with Finance_manager v6.13.0.",
        ],
    },
    {
        "version": "4.12.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Patch v4.12.1 — Bundle Mobile PWA v6.12.1 (Quiet-by-Default Sync)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.12.1 (/m/): background syncs stay completely silent, logging and backing up all non-critical overrides automatically and prompting only on ambiguous encrypted password/vault secret clashes.",
            "Paired with Finance_manager v6.12.1.",
        ],
    },
    {
        "version": "4.12.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.12.0 — Bundle Mobile PWA v6.12.0 (Smart Auto-Merge, Encrypted Pre-Merge Backups & Sync Log)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.12.0 (/m/) with smart row-level auto-merge, encrypted IndexedDB pre-merge backups (zero plaintext), redacted conflict field diffs, and a Sync Change Log viewer inside My Data & Storage.",
            "Paired with Finance_manager v6.12.0.",
        ],
    },
    {
        "version": "4.11.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.11.0 — Bundle Mobile PWA v6.11.0 (iOS Notifications ON by Default & Deep-Linking)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.11.0 (/m/) with Mobile Notifications ON by default, Today tab iOS setup card, Service Worker ready fallback, live iOS diagnostics, and tap-to-open tab deep-linking.",
            "Paired with Finance_manager v6.11.0.",
        ],
    },
    {
        "version": "4.10.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Hotfix v4.10.1 — Bundle Mobile PWA v6.10.1 (8-Tab Mail Fix & Settings Scope Fix)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.10.1 (/m/) fixing 6/8-tab Mail bounce-back to Today, promoting sFlag globally to fix Settings/Household/Interface Wizard crashes, and passing full 28-tab / 18-sub-page / 56-theme VM test sweep (0 issues).",
            "Paired with Finance_manager v6.10.1.",
        ],
    },
    {
        "version": "4.10.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.10.0 — Bundle Mobile PWA v6.10.0 (Overhauled Settings & Redo Interface Setup)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.10.0 (/m/) featuring the overhauled Settings layout, always-visible 'Advanced & More Settings' hub, quick Light/Dark toggle, and non-destructive 'Redo Interface Setup' wizard.",
            "Paired with Finance_manager v6.10.0.",
        ],
    },
    {
        "version": "4.9.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Hotfix v4.9.1 — Bundle Mobile PWA v6.9.1 (Startup Hang Fix)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.9.1 (/m/) fixing the applyTheme Temporal Dead Zone boot crash that stalled the app on 'Loading LifeLedger…'.",
            "Paired with Finance_manager v6.9.1.",
        ],
    },
    {
        "version": "4.9.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.9.0 — Bundle Mobile PWA v6.9.0 (Reworked Household Hub & Linked Accounts)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.9.0 (/m/) featuring the reworked Household & Shared hub (Solo / Local / Online / Both modes, Edit & Remove members, Bills/Accounts/Jobs assignment, and Decline/Accept/Revoke on same-server linked online accounts).",
            "Paired with Finance_manager v6.9.0.",
        ],
    },
    {
        "version": "4.8.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.8.0 — Bundle Mobile PWA v6.8.0 (My Data & Storage Page) & Windows Git Auto-Install",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.8.0 (/m/) featuring the new 'My Data & Storage' page for ALL users (even non-admins) showing exact IndexedDB / Cache Storage / localStorage / Sync Server locations, category & table breakdowns, backup count + export history, and safe draft/cache cleanup.",
            "Added Windows Git CLI path detection, CREATE_NO_WINDOW flags, 1-click winget 'Auto-Install Git (Windows)' button (POST /sync/v1/admin/updates/install-git), and step-by-step Windows Git setup guide in the Admin Updater.",
            "Paired with Finance_manager v6.8.0.",
        ],
    },
    {
        "version": "4.7.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.7.0 — Bundle Mobile PWA v6.7.0 (Per-Theme Light/Dark & Windows Themes)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.7.0 (/m/) with per-theme Light (☀) & Dark (☾) mode toggles on every theme chip (plus the ⋯ quick options sheet) and all 6 new Windows Era themes (11, 10, 8, 7 Aero, XP Luna, 98 Classic) + Vista Dark.",
            "Paired with Finance_manager v6.7.0.",
        ],
    },
    {
        "version": "4.6.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.6.0 — Bundle Mobile PWA v6.6.0 (Vault Account Linking & Short PINs)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.6.0 (/m/) allowing Safe & Password Vault to link directly to your Online Account key (no separate Vault password) and allowing 4+ char short PINs with fair offline brute-force warnings.",
            "Paired with Finance_manager v6.6.0.",
        ],
    },
    {
        "version": "4.5.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.5.0 — Bundle Mobile PWA v6.5.0 (Disc Golf Live Round Mode & Dev GPS)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.5.0 (/m/) featuring full-focus UDisc-style Live Disc Golf Round Mode (preset courses, multi-player scorecard, live stats & leaderboard, resume banner) and optional Developer Mode GPS pin mapper / distance tracker.",
            "Paired with Finance_manager v6.5.0.",
        ],
    },
    {
        "version": "4.4.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.4.0 — Bundle Mobile PWA v6.4.0 (Variable Bills, Dev Everything & 10m Updates)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.4.0 (/m/) featuring variable bills with auto-averaged display & tap-to-pay actual amount sheet, Everything tab moved into Developer Mode, and toggleable 10-minute automatic update checking.",
            "Paired with Finance_manager v6.4.0.",
        ],
    },
    {
        "version": "4.3.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.3.0 — Bundle Mobile PWA v6.3.0 (Form Draft Auto-Save & Credit Helper)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.3.0 (/m/) featuring automatic temporary form draft saving across all Add/New/Log/Compose sheets and the optional Developer Mode Credit Monitoring Helper.",
            "Paired with Finance_manager v6.3.0.",
        ],
    },
    {
        "version": "4.2.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.2.1 — Bundle Mobile PWA v6.2.1 (Mobile Mail in Developer Mode)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.2.1 (/m/) surfacing the Mobile Mail client toggle inside Developer Mode with live Mobile Mail Relay status check, Open Mail shortcut, and offline cached-email reading fix.",
            "Paired with Finance_manager v6.2.1.",
        ],
    },
    {
        "version": "4.2.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.2.0 — Bundle Mobile PWA v6.2.0 (Smart Forms & Sync-Overwrite Protection)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v6.2.0 (/m/) featuring smart type-aware Account & Transaction forms (Type first, installments only on Pay in 4, full 14-type Edit Account sheet) and balance/transaction sync-overwrite protection with Developer overrides.",
            "Paired with Finance_manager v6.2.0 (Schema v27: accounts.balance_locked & transactions.manual_override).",
        ],
    },
    {
        "version": "4.1.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.1.1 — Clear Per-User Relay Status Badge & Direct Plaid /trial-plan Guide",
        "highlights": [
            "Admin Dashboard Bank Sync badge now accurately shows green PER-USER RELAY ON out of the box (instead of misleading OFF) even when no optional host key is configured, and distinguishes RELAY + HOST KEY ON / HOST KEY ONLY / OFF.",
            "Updated built-in Plaid setup guide & README with exact Sandbox-to-Trial step (https://dashboard.plaid.com/trial-plan), production vs. sandbox secret warning, and /item/remove 10-Item cap notice.",
            "Bundled Mobile PWA v6.1.1 with matching updated setup guide.",
        ],
    },
    {
        "version": "4.1.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.1.0 — Per-User Plaid Keys Relay & Per-User Shared Key Permissions",
        "highlights": [
            "Upgraded Plaid proxy (/api/plaid-proxy/*) so each user can send their OWN free Plaid keys (X-Plaid-Client-Id / X-Plaid-Secret) per request over HTTPS — zero server storage, zero logging, and 0 of the host's 10-bank quota used (6 friends = 60 free live banks!).",
            "Added global Admin toggles: Allow Per-User Key Relay (default ON) and Share Host Key Globally (default OFF — allowlist only).",
            "Added can_shared_plaid column & Shared Plaid Key checkbox in Admin → Edit User Permissions so you decide exactly which users can borrow the host's 10-bank key.",
            "Bundled Mobile PWA v6.1.0 with full per-user Plaid keys, Plaid Link popup, local bank mapping, and incremental /transactions/sync right on phone.",
        ],
    },
    {
        "version": "4.0.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v4.0.0 — Overhaul Bank Sync: Plaid Free Tier Proxy ($0/mo, No Certs) & Deprecate Teller.io",
        "highlights": [
            "Added stateless zero-storage Plaid Free Tier Proxy (sync_server/plaid_proxy.py, /api/plaid-proxy/*) with live Admin Dashboard Control (GET/PUT /sync/v1/admin/plaid-proxy) — $0/mo, up to 10 live US/Canada banks on Plaid's Trial Plan, zero.pem cert files required, secret masked & never exposed to clients.",
            "Marked Teller.io proxy clearly as Legacy / Deprecated (collapsed section) since Teller.io discontinued its developer API.",
            "Updated PWA CSP to allow https://cdn.plaid.com and https://*.plaid.com for Plaid Link, added redacted /api/plaid-proxy/[redacted] request logging, and bundled Mobile PWA v6.0.0.",
        ],
    },
    {
        "version": "3.8.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.8.1 — Built-In Teller.io Setup Guide in Admin Dashboard",
        "highlights": [
            "Added collapsible Step-by-Step Setup & Troubleshooting Guide directly inside Admin Dashboard → Bank Sync (Teller.io Proxy) Control (0 inline styles).",
            "Bundled Mobile PWA v5.8.2 with built-in Teller.io server & phone setup guides.",
        ],
    },
    {
        "version": "3.8.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.8.0 — Live Admin Dashboard Control for Bank Sync (Teller.io Proxy)",
        "highlights": [
            "Added Bank Sync (Teller.io Proxy) Control card directly in the Admin Dashboard (GET/PUT /sync/v1/admin/teller-proxy) — toggle Bank Sync ON/OFF live and configure TELLER_APP_ID, TELLER_ENV, certificate.pem, and private_key.pem paths without editing.env or restarting the server.",
            "Fixed PUT /sync/v1/admin/mobile-access to accept both blocked and mobile_blocked payload keys.",
            "Strictly preserves zero-inline-style CSP on the Admin Console and never exposes cert/key paths to non-admin clients.",
        ],
    },
    {
        "version": "3.7.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.7.1 — Auto-Load.env on Windows/Linux & Safe Teller Proxy Diagnostics",
        "highlights": [
            "Added pure-stdlib _load_dotenv_file on server startup so Windows (run-server.bat), systemd, and direct python -m launches load TELLER_*, SMTP_*, MAIL_PROXY_*, and SYNC_* from.env automatically.",
            "Added safe boolean diagnostics & human-readable reason message to GET /api/teller-proxy/config (never leaks cert/key file paths or secrets) when Teller proxy is not enabled yet.",
            "Bundled Mobile PWA v5.8.1.",
        ],
    },
    {
        "version": "3.7.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.7.0 — Bundled Mobile PWA v5.8.0 (Gig Work Presets & Expanded Notification Center)",
        "highlights": [
            "Bundled Mobile PWA v5.8.0 with multi-platform Gig Work presets & custom schedules (Spark, DoorDash, Instacart, Uber, Lyft, Stride…) and the expanded Mobile Notification Center Inbox, snooze, digest mode, haptic patterns & multi-platform.ics alarm export.",
        ],
    },
    {
        "version": "3.6.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.6.0 — Bundled Mobile PWA v5.7.0 (Mode-Aware Lockdown Messaging)",
        "highlights": [
            "Bundled Mobile PWA v5.7.0 with updated Lockdown Ledger Mode A (auto-unlock via Online Account key) vs. Mode B (separate Master Passphrase) security status.",
        ],
    },
    {
        "version": "3.5.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.5.0 — Bundled Mobile PWA v5.6.0 with Admin Server Updater & Live Switches",
        "highlights": [
            "Bundled Mobile PWA v5.6.0 adding an admin-only Server Updates & Admin screen directly inside the phone app (Git pull, branch switching across master / Beta / ALPHA, Direct Cloud Update,.zip package upload, restart with auto health polling, commit rollback, and live Mobile Mail Relay / Mobile Access toggles).",
            "Works seamlessly alongside the existing admin-only /sync/v1/admin/updates/* endpoints, Admin Web Console (/), and Desktop App Sync Admin updater.",
        ],
    },
    {
        "version": "3.4.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.4.0 — Live Admin Toggle for Mobile Mail Relay & Remote Image CSP",
        "highlights": [
            "Added live Admin Dashboard control card (Mobile Mail Relay Control, GET/PUT /sync/v1/admin/mail-proxy) persisted in server_settings — allow or disable Mobile Mail immediately without editing.env or restarting the server.",
            "Updated PWA Content-Security-Policy img-src to 'self' data: https: so opt-in HTML email remote images render cleanly inside sandboxed iframes (strict CSP 'self' on Admin Console untouched).",
            "Bundled Mobile PWA v5.5.0 with opt-in local mail cache, Auto-load remote images toggle, and per-message Load Images button.",
        ],
    },
    {
        "version": "3.3.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.3.0 — Opt-In Stateless Mobile Mail Relay & Mobile PWA v5.4.0",
        "highlights": [
            "Added opt-in, zero-storage stateless IMAP/SMTP relay (sync_server/mail_proxy.py, /api/mail-proxy/*, MAIL_PROXY_ENABLED=1) so the Mobile PWA can read, search, manage, and send email using TLS-only ports (993/143 IMAP, 465/587 SMTP).",
            "Enforces strict SSRF protection (blocks loopback, RFC1918 private, link-local/metadata, multicast, and reserved IPs across all resolved A/AAAA records), Bearer auth, Cache-Control: no-store, path redaction in request logs, and metadata-only counters.",
            "Bundled Mobile PWA v5.4.0 with 1–8 customizable bottom bar tabs, new bar layout styles, Desktop-parity categorized More hub, and full Mobile Mail reader/composer.",
        ],
    },
    {
        "version": "3.2.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.2.0 — Two-Mode E2EE Auth, SMTP Mailer, 2FA (TOTP/Email OTP/Backup Codes), Email Reset & Multi-Branch Updater",
        "highlights": [
            "Two-Mode E2EE Auth: Mode B (Two-Password Mode, default) and Mode A (Single-Password Mode verifying client-derived auth_hash double-hashed at rest — plaintext passwords never sent to or stored on the server), plus atomic /sync/v1/me/auth-mode switching and anti-enumeration /sync/v1/auth/params.",
            "Pure-stdlib SMTP Email Service (sync_server/mailer.py via SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, SMTP_USE_SSL, SYNC_PUBLIC_BASE_URL) that gracefully disables Email OTP & Reset when unset while keeping TOTP fully active.",
            "Pure-stdlib RFC 6238 TOTP with Encrypt-then-MAC secret storage (data/.totp_key, 0600) and ISO/IEC 18004 QR Code SVG data-URI generator (strict CSP, 0 inline styles).",
            "Email OTP (6-digit hashed, 10m expiry, max 5 attempts, 60s resend cooldown), 8 single-use hashed backup codes, 5m pending_auth_tokens 2FA challenge, and single-use 15m Email Password Reset (revokes all sessions without touching encrypted vault blobs).",
            "Multi-Branch Auto Updater (master / Beta / ALPHA): fetches all remote branches even on single-branch clones, switches cleanly across diverged histories without touching data/ or.env, and displays live status chips for all 3 branches.",
            "Bundled Mobile PWA v5.3.0 (independent Mobile Display Layout setting,.m-focus-grid collision fix, de-cluttered Settings & Account/Security, zero duplicate IDs).",
        ],
    },
    {
        "version": "3.2.0-beta.2",
        "date": "2026-12-23",
        "channel": "beta",
        "title": "Server v3.2.0-beta.2 — Multi-Branch Auto Updater Fix (master / Beta / ALPHA)",
        "highlights": [
            "Fixed single-branch clone trap: Git fetch now fetches all remote branches (+refs/heads/*:refs/remotes/origin/*) so master, Beta, and ALPHA always appear in the updater.",
            "Fixed clean branch switching (git checkout -B <branch> origin/<branch>) when switching between master, Beta, and ALPHA or recovering from detached HEAD rollbacks — without wiping data/ or.env.",
            "Added live All-3-Branches overview bar in the Admin Updater UI showing exact tip commit, date, subject, and ahead/behind status for master, Beta, and ALPHA (strict CSP, 0 inline styles).",
            "Fixed diverged-branch status messages, case-variant resolution on Direct Cloud Update, and false 'Update check complete' banner when fetch fails.",
        ],
    },
    {
        "version": "3.2.0-beta.1",
        "date": "2026-12-23",
        "channel": "beta",
        "title": "Server v3.2.0-beta.1 — Beta Promotion (Two-Mode E2EE, 2FA, Email Reset & Mobile PWA v5.3.0-beta.1)",
        "highlights": [
            "Promoted Two-Mode E2EE Auth (Single-Password / Two-Password), pure-stdlib SMTP mailer, RFC 6238 TOTP + QR SVG generator, Email OTP, 8 single-use backup codes, and Email Password Reset to Beta.",
            "Bundled Mobile PWA v5.3.0-beta.1 featuring the independent Mobile Display Layout setting, fixed.m-focus-grid collision, and de-cluttered Settings & Account screens.",
        ],
    },
    {
        "version": "3.2.0-alpha.2",
        "date": "2026-12-23",
        "channel": "alpha",
        "title": "Server v3.2.0-alpha.2 — SMTP Email Service, 2FA (TOTP + Email OTP + Backup Codes) & Password Reset (Phase 2)",
        "highlights": [
            "Added pure-stdlib SMTP email sender via SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, SMTP_USE_SSL, and optional SYNC_PUBLIC_BASE_URL — gracefully disables Email OTP & Email Reset if unset while keeping TOTP fully functional.",
            "Added pure-stdlib RFC 6238 TOTP module with at-rest Encrypt-then-MAC secret sealing (data/.totp_key, chmod 0600) and a built-in pure-Python QR Code SVG data-URI generator (strict CSP 'self' + data:, 0 inline styles).",
            "Added Email OTP (cryptographically random 6-digit codes stored PBKDF2-hashed, 10-min expiry, max 5 attempts, 60s resend cooldown) and 8 single-use hashed backup codes.",
            "Added short-lived 5-min pending_auth_tokens 2FA login challenge (/sync/v1/auth/2fa/verify & /send-email-otp) keeping Single-Password Mode vault_key strictly in client RAM until 2FA succeeds.",
            "Added single-use 15-min Email Password Reset (/sync/v1/auth/password-reset/request, /inspect, /confirm) that updates auth_hash/password and revokes all active sessions without ever touching encrypted vault blobs.",
            "Added verified wipe cleanup for backup_codes, email_otp_codes, pending_auth_tokens, and password_reset_tokens inside permanently_delete_user.",
            "Bundled Mobile PWA v5.3.0-alpha.2.",
        ],
    },
    {
        "version": "3.2.0-alpha.1",
        "date": "2026-12-23",
        "channel": "alpha",
        "title": "Server v3.2.0-alpha.1 — Two-Mode E2EE Auth (Single/Two-Password) & Keystore Wrapping API (Phase 1)",
        "highlights": [
            "Added additive users columns (auth_mode, auth_salt, auth_iters, email) with zero-downtime migration; existing users default to two_password mode.",
            "Added GET /sync/v1/auth/params with HMAC-derived deterministic dummy salt for unknown/Mode B usernames (anti-enumeration).",
            "Updated /sync/v1/auth/register and /sync/v1/auth/login to support client-derived auth_hash in Mode A (Single-Password Mode) so plaintext passwords are never sent to or stored on the server; auth_hash is double-hashed with PBKDF2 + random salt at rest.",
            "Added atomic POST /sync/v1/me/auth-mode (switches Mode A ↔ Mode B and updates wrapped keystore in one SQLite transaction) and POST /sync/v1/me/recovery-update-auth.",
            "Updated PUT /sync/v1/keystore to allow PBKDF2-HKDF-SHA256 alongside PBKDF2-SHA256 and /sync/v1/me/delete to accept auth_hash in Single-Password Mode.",
            "Bundled Mobile PWA v5.3.0-alpha.1.",
        ],
    },
    {
        "version": "3.1.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.1.1 — Bundle Mobile PWA v5.2.0 (Expanded Hunter Tracker)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v5.2.0 (/m/) with the expanded 8-category Hunter Tracker sheet (Spark, Electrician School, Crashout, Smoke Sesh, Drinks/Party, Unhinged Lore, Late, Showed Up) and chaos rating.",
        ],
    },
    {
        "version": "3.1.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.1.0 — Metadata-Only Teller Proxy Usage Counters (Phase 5)",
        "highlights": [
            "Added thread-safe in-memory metadata-only counters (requests_total, requests_ok, requests_err, last_request_at — zero tokens, account IDs, IPs, or payloads) inside sync_server/teller_proxy.py.",
            "Displayed live proxied request counts right on the Admin Updates card Teller Proxy status line (strict CSP 'self', 0 inline styles preserved).",
        ],
    },
    {
        "version": "3.0.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v3.0.0 — Stateless Teller.io Proxy, Beta/Alpha Updater Channels & Mobile PWA v5.0.0",
        "highlights": [
            "Optional zero-storage, zero-logging stateless Teller.io mTLS proxy at /api/teller-proxy/* (strict endpoint whitelist, query sanitizer, Bearer auth gate default ON, redacted RAM request logs, Cache-Control: no-store).",
            "Full Stable (master) / Beta / Alpha branch channel selector in the Admin Auto Updater for Git pull, Connect to GitHub, and Direct Cloud ZIP updates (never silently falls back when Beta/ALPHA is chosen).",
            "Live Teller.io Proxy status readout inside the Admin Updates tab (Admin Console CSP strictly locked to 'self', 0 inline styles; PWA CSP scoped to allow on-demand Teller Connect widget).",
            "Bundled LifeLedger Mobile PWA v5.0.0 (/m/) with Basic/Advanced Bank Sync, transfer badges/exclusions, symmetric transfer matcher, Help guide, and quiet Needs Reconnect banner.",
        ],
    },
    {
        "version": "3.0.0-beta.2",
        "date": "2026-12-23",
        "channel": "beta",
        "title": "Server v3.0.0-beta.2 — Bundle Mobile PWA v5.0.0-beta.2 & Docs (Phase 3)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v5.0.0-beta.2 (/m/) featuring Basic (default) vs Advanced Bank Sync views, Easy 3-Step Guide, simple bank list cards, 1-click + Add Missing Accounts, and Edit/Relink bottom sheet.",
            "Updated README with Stateless Teller.io Proxy setup instructions and Beta/Alpha updater channels.",
        ],
    },
    {
        "version": "3.0.0-beta.1",
        "date": "2026-12-23",
        "channel": "beta",
        "title": "Server v3.0.0-beta.1 — Beta/Alpha Updater Channels & Mobile Bank Sync Support (Phase 2)",
        "highlights": [
            "Added full Stable (master) / Beta / Alpha branch channel selector to the Admin Auto Updater for Git pull, Connect to GitHub, and Direct Cloud ZIP updates (explicit Beta/ALPHA requests never silently fall back to master).",
            "Updated PWA_CSP_HEADER strictly for /m/ to allow on-demand Teller Connect JS widget loading (Admin Console CSP_HEADER stays locked down to 'self' with 0 inline styles).",
            "Added live Teller.io Stateless Proxy status indicator inside the Admin Updates section (zero secrets exposed).",
            "Bundled LifeLedger Mobile PWA v5.0.0-beta.1 (/m/) with transfer badges, exclusions, client-side transfer matcher, and optional Mode B Stateless Proxy bank sync.",
        ],
    },
    {
        "version": "3.0.0-alpha.1",
        "date": "2026-12-23",
        "channel": "alpha",
        "title": "Server v3.0.0-alpha.1 — Optional Stateless Teller.io Proxy (Phase 1)",
        "highlights": [
            "Added optional zero-storage, zero-logging stateless Teller.io mTLS proxy at /api/teller-proxy/* (configured via TELLER_APP_ID, TELLER_ENV, TELLER_CERT_PATH, TELLER_KEY_PATH, and TELLER_PROXY_REQUIRE_AUTH=1 in server.env).",
            "Strictly whitelists Teller read/disconnect endpoints (zero SSRF risk), forwards user's X-Teller-Access-Token per request without logging/caching tokens or transaction payloads, scrubs proxy sub-paths from RAM request logs, and returns Cache-Control: no-store.",
            "Exposed safe teller_proxy capability metadata (enabled, app_id, env, require_auth — never cert/key paths) on /sync/v1/health and /api/teller-proxy/config.",
            "Added X-Teller-Access-Token to CORS allowed headers in preparation for future mobile PWA support.",
        ],
    },
    {
        "version": "2.13.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.13.0 — Bundle Mobile PWA v4.13.0 (Deep Search & 5-Level Focus System)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v4.13.0 (/m/) featuring live deep Settings Search across all toggles/guides and the 5-Level Focus / Interactivity system (Silent → Calm → Balanced → Active → High Focus) with configurable reminder cooldowns, Today Focus Banner, and quick-switcher pill.",
        ],
    },
    {
        "version": "2.12.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.12.0 — Bundle Mobile PWA v4.12.0 (Offline Backup Reminders & Email Guides)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v4.12.0 (/m/) with calm offline backup reminders for mobile-only users, Backup Health status in Account & Security, Active Risks entries for missing backups / browser-tab eviction, and searchable Help guides for Mobile-Only Backups and Email App Passwords (Gmail, iCloud, Yahoo, Outlook, Proton Bridge, Fastmail, Zoho).",
        ],
    },
    {
        "version": "2.11.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.11.0 — Forgotten Vault Archive & Multi-Hurdle Verified Account Deletion",
        "highlights": [
            "Added POST /sync/v1/keystore/reset-archive (requires typed 'RESET KEY'): moves user's opaque encrypted revisions, backups, attachments, and old keystore safely into data/forgotten_vaults/<user>__<ts>/ (never deleted!) and clears active keystore so users can start fresh on the same account.",
            "Added Forgotten / Archived Vaults table and per-archive Delete button inside the Admin Database tab (zero inline styles, strict CSP).",
            "Added multi-hurdle permanent account deletion with verified 0-row wipe receipt: self-service POST /sync/v1/me/delete (password + exact username + 'DELETE MY ACCOUNT' + optional forgotten_vaults/ purge) and admin Database tab POST /sync/v1/admin/users/<id>/delete (admin password + target username + 'DELETE USER', protects last active admin).",
            "Bundled LifeLedger Mobile PWA v4.11.0 (/m/).",
        ],
    },
    {
        "version": "2.10.2",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.10.2 — Bundle Mobile PWA v4.10.2 (Fixes Login/Checkbox/Settings Click Bug)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v4.10.2 (/m/) fixing the root cause where target.closest('[data-app-layout]') matched <html data-app-layout>, triggering render on every click across Login, Unlock, Settings, Notifications, and checkboxes.",
        ],
    },
    {
        "version": "2.10.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.10.1 — No-Cache PWA Shell & Mobile Touch/Input Fix (PWA v4.10.1)",
        "highlights": [
            "Updated /m/ server handler to serve app.js and styles.css with Cache-Control: no-cache so iPhone Home Screen PWAs and Cloudflare-proxied browsers always receive the latest fixes immediately.",
            "Bundled LifeLedger Mobile PWA v4.10.1 (/m/) fixing iOS checkbox taps, passphrase/input focus on Lock & Sign-In screens, Show/Hide passphrase toggle, and focus-safe background re-renders.",
        ],
    },
    {
        "version": "2.10.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.10.0 — Bundle Mobile PWA v4.10.0 (Multi-Dose Meds & Check-In Hub)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v4.10.0 (/m/) featuring expanded multi-dose Medications (Twice Daily AM/PM independent slot tracking, Edit/Delete, PRN, +30 refill) and dedicated uncluttered Daily Check-In tab (meds, shifts, bills, assignments, routines, reminders, workouts & vitals).",
        ],
    },
    {
        "version": "2.9.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.9.1 — Bundle Mobile PWA v4.9.1 (Full Delegated Settings Touch Fix)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v4.9.1 (/m/) with full document-level event delegation across Settings, Advanced Preferences, and Notifications plus network-first SW shell updates.",
        ],
    },
    {
        "version": "2.9.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.9.0 — Bundle Mobile PWA v4.9.0 (Full Parity & On-Demand Sample Packs)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v4.9.0 (/m/) featuring 7-Day Planner, Work & Spark, School & Assignments, Vehicles, Investments/401(k)/Credit, and on-demand GitHub Sample Data Packs inside Developer Mode (packs stay strictly on GitHub — zero extra PWA bundle size).",
        ],
    },
    {
        "version": "2.8.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.8.0 — Public Sign-Up Toggle, Max Users Limit & Bundle Mobile PWA v4.8.0",
        "highlights": [
            "Added public_signup_enabled toggle (OFF by default — approval-gated) and customizable max_users limit (default 10, 0 = unlimited) inside Admin Console & /sync/v1/health.",
            "Added Security Posture check warning when public sign-up is turned ON, plus signup_limit_hit security events and admin alert for public sign-ups.",
            "Bundled LifeLedger Mobile PWA v4.8.0 (/m/) featuring the new interactive Calendar tab and delegated touch-safe Settings controls.",
        ],
    },
    {
        "version": "2.7.1",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.7.1 — Root Server iPhone Home Screen Support, Risks Docs & PWA v4.7.1",
        "highlights": [
            "Added root /manifest.webmanifest, /apple-touch-icon.png, and iOS meta tags so adding the Server Admin Console (/) directly to iPhone Home Screen displays the proper icon and standalone layout.",
            "Added responsive mobile layout polish for the Server Console on iPhone (safe-area insets, scrollable tabs, 2-column KPIs, 16px inputs to prevent iOS zoom).",
            "Added inline risk note on Keep me signed in (90 days) and Risks section in README.md.",
            "Bundled LifeLedger Mobile PWA v4.7.1 (/m/) featuring the red Active Risks summary card at the bottom of Settings.",
        ],
    },
    {
        "version": "2.7.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.7.0 — In-Depth Security & Traffic Monitor + Bundle Mobile PWA v4.7.0",
        "highlights": [
            "Added Admin-only Security & Traffic Monitor tab: plain-English posture checklist, 8 live KPIs, status breakdown bar, Top Client IPs with 1-click Ban IP, flagged path/probe tracker, active temp auto-block manager, filterable 500-request ring buffer, persistent SQLite security_events log (bounded 1,000 rows), JSON export, auto-refresh, and beginner cybersecurity glossary.",
            "Added automatic admin alert toggle for suspicious probes/traversal attempts (notif_on_probe_spike). Zero passwords, tokens, or encrypted payloads are ever logged.",
            "Bundled LifeLedger Mobile PWA v4.7.0 (/m/) with subtle header '⋯' Advanced options sheet & rounded Pill/Dock bottom bar fixes.",
        ],
    },
    {
        "version": "2.6.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.6.0 — Automated Linux/Windows/Docker Releases & Bundle Mobile PWA v4.6.0",
        "highlights": [
            "Added GitHub Actions release workflow (.github/workflows/build-release.yml) publishing Portable ZIP, Linux.tar.gz, Windows.zip, and Docker GHCR images (ghcr.io/dylabp/life_ledger_server) on v* tags or manual runs.",
            "Bundled LifeLedger Mobile PWA v4.6.0 (/m/) featuring Slate Indigo & Warm Sand themes, mobile touch fixes, password-verified Recovery Key rotation, and password-gated Sync Conflict comparison.",
        ],
    },
    {
        "version": "2.5.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.5.0 — Bundle Mobile PWA v4.5.0 (Auto Med Check-Ins, Update Popup & Settings Cleanup)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v4.5.0 (/m/) with unified Daily Check-In (meds due today + auto med-time alerts + custom prompts), launch update pop-up (Update / Ignore / Don't Show Again), and de-duplicated settings.",
        ],
    },
    {
        "version": "2.4.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.4.0 — External Server Privacy Notice & Bundle Mobile PWA v4.4.0",
        "highlights": [
            "Added clear External Server & Zero-Knowledge Privacy Notice on the Web Console sign-in card.",
            "Bundled LifeLedger Mobile PWA v4.4.0 (/m/) featuring searchable Help & Import Guides (banks, budgeting apps, 401k, Garmin/Strava, UDisc, Stride/Spark), expanded Advanced Preferences, External Server privacy warnings, and sw.js Web Push readiness.",
        ],
    },
    {
        "version": "2.3.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.3.0 — Security & DDoS Hardening, Admin Notifications & PWA v4.3.0",
        "highlights": [
            "Hardened HTTP stack: bounded concurrency (64 slots), global per-IP rate limiting (120 req/60s) with 15-minute flood auto-blocks, strict registration throttling (3/hr/IP, max 25 pending), login brute-force auto-blocks, and 15s socket timeout.",
            "Eliminated attack surfaces: URL-decoded path traversal/dotfile/DB-extension blocking on /m/, chunked/oversized/malformed JSON rejection (16 KB cap on non-blob routes), generic 500 errors, and generic Server: LifeLedger header.",
            "Added full HTTP security headers: nosniff, DENY, no-referrer, Permissions-Policy, CORP, COOP, and conditional HSTS behind HTTPS reverse proxies.",
            "Added Admin Notifications & Security Alerts system (GET /sync/v1/notifications, Admin CRUD & auto-alert toggles for pending users, login abuse, flood blocks, and 85% quota warnings).",
            "Bundled Mobile PWA v4.3.0 (/m/) featuring ultra-customizable notifications (delivery style, quiet hours, priority filter, 8 category toggles, server alert polling, and iOS.ics alarm export).",
        ],
    },
    {
        "version": "2.2.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.2.0 — Bundle Mobile PWA v4.2.0 (Apple Health Wellness & Reorganized Nav)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v4.2.0 (/m/) featuring the Apple Health–style Health Summary (only meds due today), med_id log fix, and reorganized Health & Fitness menu.",
        ],
    },
    {
        "version": "2.1.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.1.0 — Bundle Mobile PWA v4.1.0 (Workouts & Running Hub)",
        "highlights": [
            "Bundled LifeLedger Mobile PWA v4.1.0 (/m/) promoting Workouts out of Wellness with Combined, Separate, Workouts Only, and Running Only fitness layouts.",
        ],
    },
    {
        "version": "2.0.0",
        "date": "2026-12-23",
        "channel": "release",
        "title": "Server v2.0.0 — Milestone Release, Built-In Changelog, Strict CSP Fix & PWA v4.0.0",
        "highlights": [
            "Added built-in Server Changelog tab in the Web Console (public read-only GET /sync/v1/changelog endpoint) with All / Releases / Updates filtering.",
            "Fixed the last 2 inline style= attributes in web/index.html so strict CSP style-src 'self' enforcement is 100% clean across the entire Web Console.",
            "Overhauled README.md with a clear, non-technical quick start at the top and a deep developer & security architecture guide below.",
            "Bundled LifeLedger Mobile PWA v4.0.0 (/m/) featuring expanded Master Feature Switches, custom Check-In schedules, iOS.ics alarms, full focus presets, and hardened importers.",
            "Updated Connect & Info guidance to point cleanly to LifeLedger Desktop v4.0.0 and accurate session persistence wording.",
        ],
    },
    {
        "version": "1.7.4",
        "date": "2026-12-23",
        "channel": "update",
        "title": "Server v1.7.4 — Bundle Mobile PWA v3.20.0",
        "highlights": [
            "Bundled Mobile PWA v3.20.0 with custom Check-In schedules (Morning/Midday/Evening/Split), smart 'Sleep — last night' labels, and iOS Notification/.ics alarm export.",
        ],
    },
    {
        "version": "1.7.3",
        "date": "2026-12-23",
        "channel": "update",
        "title": "Server v1.7.3 — Bundle Mobile PWA v3.19.0",
        "highlights": [
            "Bundled Mobile PWA v3.19.0 with sticky header Back & sheet Close controls, safe Transaction Detail/Edit/Delete sheet, getPref crash fix, and 12 clean focus presets.",
        ],
    },
    {
        "version": "1.7.2",
        "date": "2026-12-23",
        "channel": "update",
        "title": "Server v1.7.2 — Bundle Mobile PWA v3.18.0",
        "highlights": [
            "Bundled Mobile PWA v3.18.0 with master feature visibility, Jobs joint assignment, Linked Accounts inside Household & Joint, and non-blocking version/schema mismatch warnings.",
        ],
    },
    {
        "version": "1.7.1",
        "date": "2026-12-23",
        "channel": "update",
        "title": "Server v1.7.1 — Bundle Mobile PWA v3.17.0",
        "highlights": [
            "Bundled Mobile PWA v3.17.0 promoting Daily Check-In to the #1 hero card on Today plus configurable Spark weekly reminder.",
        ],
    },
    {
        "version": "1.7.0",
        "date": "2026-12-22",
        "channel": "release",
        "title": "Server v1.7.0 — E2EE Linked Accounts Relay",
        "highlights": [
            "Added account_links & link_shared_blobs tables plus /sync/v1/links/* endpoints so two separate logins can share an opaque client-encrypted space without exposing plaintext.",
        ],
    },
    {
        "version": "1.6.6",
        "date": "2026-12-22",
        "channel": "update",
        "title": "Server v1.6.6 — Extended 90-Day Sessions & Remember Sign-In",
        "highlights": [
            "Added optional keep_signed_in (90-day session TTL) on login and bundled Mobile PWA v3.15.0.",
        ],
    },
    {
        "version": "1.6.0",
        "date": "2026-12-22",
        "channel": "release",
        "title": "Server v1.6.0 — Admin Charts, User Permissions, Bans & IP Bans",
        "highlights": [
            "Added Admin Database visual charts (14-day activity, SVG donut, per-user stacked bars), granular per-user permissions, user bans, IP bans, and terminal mobile-access kill switch.",
        ],
    },
    {
        "version": "1.3.0",
        "date": "2026-12-22",
        "channel": "release",
        "title": "Server v1.3.0 — Configurable Auto-Backups & Biometric Support",
        "highlights": [
            "Added automatic scheduled SQLite database backups with Admin UI controls and retention limits.",
        ],
    },
    {
        "version": "1.0.0",
        "date": "2026-12-22",
        "channel": "release",
        "title": "Server v1.0.0 — Full Bundled Mobile PWA (/m/) & Database Inspector",
        "highlights": [
            "Shipped standalone zero-knowledge Mobile PWA (/m/) with 6 focus presets, offline cache, Face ID/Touch ID lock, client-side imports, Shopping List, and Admin Database inspector up to 100 GB quotas.",
        ],
    },
    {
        "version": "0.3.0",
        "date": "2026-12-21",
        "channel": "release",
        "title": "Server v0.3.0 — Admin Auto-Updater & Cloud Backups",
        "highlights": [
            "Added Admin-only updater supporting Git, Cloud ZIP, and local ZIP upload, plus customizable max upload size, max revisions (FIFO pruning), and up to 3 cloud backups per user.",
        ],
    },
    {
        "version": "0.1.0",
        "date": "2026-12-21",
        "channel": "release",
        "title": "Server v0.1.0 — Initial Zero-Knowledge E2EE Sync Relay",
        "highlights": [
            "Initial pure-stdlib Python + SQLite relay with approval-gated accounts, PBKDF2-SHA256 login hashing, SHA-256 session tokens, wrapped DEK envelopes, optimistic revision locking, and metadata-only Admin Console.",
        ],
    },
]
