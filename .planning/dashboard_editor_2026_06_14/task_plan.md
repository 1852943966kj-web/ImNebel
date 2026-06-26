# Dashboard Editor Integration Plan

## Goal
Build a usable dashboard editing flow that connects Dashboard Center to datasets from Data Center, verifies Excel data source import, and supports creating a first real visualization dashboard. The editor should be redesigned with reference to the Jiushuyun dashboard-building screenshots in `九数云截图`.

## Current Phase
Phase 4 complete: first usable dashboard editor integration implemented and verified end to end.

## Phases

### Phase 1: Product and Technical Audit
- [x] Inspect project structure and running scripts.
- [x] Inspect Data Center dataset/source code.
- [x] Inspect Excel import implementation and known failures.
- [x] Inspect Dashboard Center editor/list/preview code.
- [x] Inspect API contracts between frontend and backend.
- [x] Review Jiushuyun dashboard-building screenshots and extract UX requirements.
- Status: complete

### Phase 2: Product Plan and Acceptance Criteria
- [x] Define core user journey: import Excel -> create dataset -> open dashboard editor -> bind chart data -> configure chart -> save/preview.
- [x] Define editor information architecture: top toolbar, canvas, component/chart palette, data binding panel, chart/property panels.
- [x] Define dataset integration contract and failure states.
- [x] Define MVP acceptance criteria and test scenarios.
- Status: awaiting user review

### Phase 3: Implementation
- [x] Fix/complete Excel import if audit shows unresolved issues.
- [x] Connect dashboard editor dataset picker to Data Center datasets.
- [x] Add chart creation and data binding workflow.
- [x] Redesign editor UI based on product plan and Jiushuyun reference.
- [x] Improve property/chart configuration clarity.
- Status: complete

### Phase 4: Verification
- [x] Run backend/API checks for Excel import and dataset listing.
- [x] Run frontend type/build checks.
- [x] Use browser testing to verify editor workflow and screenshots.
- [x] Confirm one dashboard can be built from imported/sample data.
- Status: complete

## Initial Acceptance Criteria
- Excel file import succeeds or returns a clear actionable error.
- Imported or seeded datasets are visible in Data Center.
- Dashboard Center can select a Data Center dataset without mock-only gaps.
- A user can add at least one chart, bind dimensions/measures, configure display properties, and save the dashboard.
- The editor has a professional BI-builder layout: clear canvas, chart/data/property panels, selected-widget state, and predictable save/preview actions.

## Open Questions
- Whether the app should prioritize exact visual parity with Jiushuyun or use it as UX reference while keeping the current Ant Design Vue style.
- Whether V1 requires drag-resize layout, or a structured grid editor is acceptable for the first usable dashboard.

## Errors
| Error | Attempts | Resolution |
| --- | --- | --- |
| Existing root planning files render as mojibake in terminal | 1 | Created scoped UTF-8 planning files under `.planning/dashboard_editor_2026_06_14` |
| Playwright browser runtime missing | 2 | Avoided browser download and used installed Chrome via Playwright `executablePath`; browser verification passed |
| Node `spawn('npm.cmd')` failed with `EINVAL` on Windows | 1 | Started Vite through `cmd.exe /d /s /c npm.cmd ...` in the verification script |
