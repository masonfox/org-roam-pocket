# Spec Delta

## MODIFIED Requirements

### Requirement: Departures from the design on Today
The system SHALL keep the shipped Today behaviour in each scenario below where it departs from the design document. Each scenario names the finding (see `conformance-decisions.md`), the design page it supersedes, the reason and the decision that records it.

#### Scenario: Eyebrow names the day (C06, supersedes design p01)
- **WHEN** Today shows the current day
- **THEN** the eyebrow reads `TODAY`, and `JOURNAL` on any other day, where the design uses one journal label on every day
- **AND** the reason is that the label says whether the shown day is today, set when it moved above the title row; decision `batch9-decision.md:155-156`

#### Scenario: Segmented day stepper (C07, supersedes design p01, p02 and p19)
- **WHEN** the day header is shown
- **THEN** the day stepper is a segmented control (previous day, Today, next day) with 44px items, followed by the calendar button and, when the day has a journal file, a quiet "Open as note" (an icon below 640px), where the design draws an inline text stepper with only Today on a pill
- **AND** the reason is Mason's day header decision of 2026-12-16 (touch targets, one row at 390px); decisions `batch9-decision.md:260-266` and `batch9-decision.md:459` (Q122)

#### Scenario: Edit and add controls on every heading (C09, supersedes design p01)
- **WHEN** a day with headings at several levels is shown
- **THEN** every heading has a quiet edit pencil and a quiet add plus, each a 44px target, where the design draws one add action per top-level topic
- **AND** the reason is Mason's decision of 2026-12-16 that any heading can be edited in place or added under; decisions `batch9-decision.md:249-259` and the "Edit a heading in place" requirement above

#### Scenario: Heading hierarchy (C10, supersedes the earlier panel of design p18 and p19)
- **WHEN** a day or a note with `*`, `**` and `***` headings is shown
- **THEN** the headings follow the hierarchy proposed on design p18 and p19 (sizes, spacing and indent from the `--org-*` tokens, stars in the margin), on Today and in the read view alike
- **AND** the reason is Mason's heading hierarchy design task of 2026-12-16, which replaced the earlier heading style; decision `batch9-decision.md:218-234`

#### Scenario: Recently edited under the day (C11, supersedes design p01 and p02)
- **WHEN** Today shows any day, with or without recently opened notes
- **THEN** no "Recently edited" list is shown on Today at any screen width
- **AND** the reason is Mason's decision of 2026-12-20 (card t_d33df9c8): on desktop it duplicated the sidebar's Recent list, and phones list recent notes as Find's default list (`search`, "Recent notes by default"; the short-lived Recent tab was replaced by Tasks, `app-shell`, "Phone navigation")
