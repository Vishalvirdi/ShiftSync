# ShiftSync design reference

The source of truth is the images in [images/](images/). This file writes them down so code can follow them.
The tokens below are also in `client/src/index.css` as the Tailwind theme, so use the token names (`bg-primary`, `text-job-cafe-rosa`), not raw hex.

## Colour tokens (17)

| Token | Hex | Use |
|---|---|---|
| primary | #4338CA | Buttons, active tab, FAB, links |
| primary-container | #E0E7FF | Selected nav item, selected chip, soft icon backgrounds |
| surface | #F8FAFC | Page background |
| surface-card | #FFFFFF | Cards |
| outline | #E2E8F0 | Card borders, dividers |
| outline-strong | #CBD5E1 | Input borders, stronger dividers |
| success | #DCFCE7 | "Matches your shifts" badge background (text green-700) |
| warning | #FEF3C7 | "2 h short" badge, payslip check banner (text amber-700) |
| error | #DC2626 | Error text and icons |
| error-container | #FEE2E2 | "We couldn't read this payslip" panel |
| job-cafe-rosa | #0D9488 | Job colour 1 (teal) |
| job-freshmart | #EA580C | Job colour 2 (orange) |
| job-kingsway | #64748B | Job colour 3 (slate, past job) |
| pension-you | #4338CA | Pension chart: your contribution |
| pension-employer | #0D9488 | Pension chart: employer |
| pension-relief | #D97706 | Pension chart: tax relief |

Job colours are a palette given to jobs in order, not names baked into code. The demo jobs are Café Rosa, FreshMart and Kingsway Cinema.

## Type: Inter

| Style | Weight | Use |
|---|---|---|
| Display LG | 700 | Big money figure ("£1,233.60") |
| Title MD | 600 | Page titles ("Hi Alex", "Payslips"), card titles |
| Label SM | 500 | Labels, chips, nav labels, meta text |

Text colour is slate-900 for headings and slate-500 for secondary text.

## Components

- **Card**: white, 1px outline border, rounded-2xl, padding about 16px. For example "December so far / £1,233.60 / 96.5 h · about £1,074 take-home (estimate)".
- **Button (primary)**: primary background, white text, rounded-xl, semibold. Disabled is a slate-200 background with slate-500 text.
- **FAB**: "+ Shift" pill, primary, bottom-right above the tab bar on mobile.
- **Badge**: pill with an icon and text. Success is a green tint with a check-circle ("Matches your shifts"). Warning is an amber tint with a triangle ("2 h short").
- **Segmented control**: Week / Month / Tax year, with the selected item on a white pill over a slate-100 track.
- **Chips**: job filters with a coloured dot and the name. The selected chip has a primary-container fill and primary border.
- **Toggle**: primary when on (task alarms).
- **Stepper**: − / value / + for the unpaid break ("30 min").
- **Job dot**: 8px circle in the job colour, next to every job name.
- **Banner (warning)**: amber background, warning icon, text and a white "See details" button.

## Layout

- **Mobile** (< 768px): bottom tab bar with Home, Shifts, Payslips, Jobs and More (icon above the label, active item in primary). The FAB "+ Shift" floats bottom-right. Add Shift is a bottom sheet.
- **Desktop** (≥ 768px): left sidebar about 220px wide. It has the logo "ShiftSync" (clock icon in a primary square), a full-width "+ Shift" button, nav items (selected one on primary-container), and a footer with the user avatar, name and "2 active jobs". Content sits on the surface background.

## Screens

1. **Home (mobile and desktop)**: "Hi Alex", the period switch, a Shift mode button, the payslip check warning banner, a "December so far" card (gross, hours across N jobs, take-home estimate), a Next payday card (job dot, date, job, "about £381 gross"), a "Hours per week" stacked bar chart by job (8 weeks), and "Coming up" shifts (date · job, times, hours) with an "All shifts" link.
2. **Home (empty)**: calendar icon in a primary-container circle, "No shifts logged yet", help text, and the "+ Add your first shift" button.
3. **Shifts (week view)**: "Copy last week" link, ‹ 1–7 Dec › week picker, shifts grouped by day (job dot and name, times · break, hours, £pay), and a sticky footer showing "Week total 29.5 h · £375.95".
4. **Add shift (sheet)**: Workplace chips, Date, Start and End time, a night-shift hint ("Night shift — ends next day", moon icon) when end < start, an unpaid break stepper, optional Notes, a live "Estimated pay 7 h · £88.97", and Save shift.
5. **Jobs**: "+ Add job", Current jobs cards (name, role · since, Rate, Pay cycle, This month hours, Edit), and Past jobs as a timeline (dates, hours · earned · avg rate).
6. **Job detail**: back arrow, job dot and name, role · rate, and tabs for Details, Pay rates and Tasks. Pay rates shows the role, frequency (with arrears), start date and tax code; then the rate history (the current one marked Active, older ones "Starting rate"); then "Change rate from date…"; then the task list with toggles and "+ Add task".
7. **Payslips (mobile)**: tax year dropdown, "Upload payslip" button, job filter chips, and cards (job, date, gross, net, status badge).
8. **Payslips (desktop)**: subtitle "Checked automatically against your logged shifts and stored encrypted.", and a table with date, job, gross, net and status.
9. **Payslip reading**: card with a scan icon, "Reading your payslip…", a progress bar, and "filename · Encrypted locally".
10. **Payslip unreadable**: error-container panel saying "We couldn't read this payslip", with "Try again" (primary) and "Enter figures by hand" (secondary).
