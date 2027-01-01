# AURO REALTY — Pearl Pre-Delivery Handover QMS Demo

Interactive Pre-Delivery Snag Inspection & Quality Management System (QMS) web application built for **Auro Realty — Pearl** (`Format No: AR/QA/CL/03/77`, `Revision: 00`), powered by the 3 BHK (13 locations) and 4 BHK (18 locations) Excel checklist (**5,726** applicable checkpoints).

## Key Capabilities

- **5-Level Location Hierarchy**: `Project → Unit Type (3 BHK / 4 BHK) → Tower → Floor → Flat Number`.
- **Initiator Declaration & Digital Signature**: Site Representative signs on an HTML5 signature pad with optional exclusion remarks before triggering parallel inspections.
- **Parallel Civil QC & MEP QC Tracks**: Independent inspection lifecycles for Civil QC and MEP QC using the same checklist, preventing cross-discipline blocking.
- **Geofenced "Start Inspection" & Live TAT Engine**:
  - Enforces tower-level GPS proximity check before unlocking **Start Inspection** for each room/location.
  - Requires live hardware camera capture (`capture="environment"`, gallery uploads disabled) with watermarked timestamp/GPS metadata.
  - Runs a persistent live timer across reloads and locks end timestamps on submission to calculate exact per-cycle and overall Turnaround Time (TAT).
- **Multi-Revision Audit Loop (`R0`, `R1`, `R2`...)**:
  - **Initial Inspection**: QC chooses **`All YES`** or **`Raise Concern`** (with Parameter & Defect Category tagging, live anomaly photos, **`+ Concern`**, and **`Close, Rest All Are OK`**).
  - **Site Rectification**: Site Representative selects **`Rectification Done`** (mandatory live photo + comment) or **`Rectification Done Later`** (deferred without blocking other completed items), plus **`✓ Confirm All Ready`** bulk action.
  - **QC Re-Inspection**: Supports **`Yes (Approved)`**, **`Not Applicable (NA)`**, **`Deferred (Possession)`**, **`No (Not Complied)`**, and **`✓ Approve All Rectified (Done)`** bulk approval while preserving every historical revision cycle immutably.
- **Normalized Multi-Revision PDF & Excel Exports**:
  - **PDF Report**: Landscape tabular report matching `Inspection_Revision_Logs` with one row per revision cycle (`R0`, `R1`, `R2`...), showing Snag ID, Location/Track, Revision, Start → End timestamps, calculated TAT, GPS & geofence status, Inspector, Status, full Comments & Defect Category, and embedded Anomaly & Rectification JPEG photos.
  - **Trade-Wise Excel (`.xlsx`)**: Pure-JS OOXML two-sheet workbook (`Unit_Summary` + `Inspection_Revision_Logs`) with styled headers, column widths, numeric TAT minutes, formatted TAT, GPS coordinates, and sanitized `evidence://` references.
  - **Interim Exports**: Tower-In-Charge can download interim or final PDF/Excel reports at any stage.
- **Centralized QMS Analytics Dashboard**:
  - Tracks Overall MEP TAT, Overall Civil QC TAT, Final Inspection TAT, Average Revisions/Location, Location-wise MEP/QC TAT, Revision-wise TAT (`R0`/`R1`/`R2`), and First-Time-Right efficiency.
  - Includes Tower Progress Matrix, Trade/Parameter Snag Breakdown, Deferred Snags Register, Portfolio CSV export, and Searchable/Paginated Audit History.
- **Reliability & Admin Controls**:
  - `localStorage` photo deduplication (`photoStore`), `checklistSnapshot` isolation for active/approved flats, quota-exceeded warning banner, and JSON Backup/Restore in Site Admin.
  - Quality Head approval gate for Site Admin checklist/location modifications.

## Roles

1. **Site Representative**: Declares & signs work readiness; rectifies raised snags with live photos/comments or marks items deferred.
2. **Civil QC Representative**: Executes geofenced Civil QC inspections, raises snags, and performs multi-revision re-inspections.
3. **MEP QC Representative**: Executes parallel geofenced MEP QC inspections, raises snags, and performs multi-revision re-inspections.
4. **Tower-In-Charge**: Views assigned towers, approves completed flats, and downloads interim/final PDF & Excel reports.
5. **Quality Head**: Reviews and approves/rejects checklist and location change requests proposed by Site Admin.
6. **Site Admin**: Configures locations, roles, tower assignments, geofence coordinates/radius, checklist items, and JSON Backup/Restore.

## Running Locally

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```
Then open `http://localhost:8080/`.

## GitHub Pages Deployment

All assets (`index.html`, `styles.css`, `checklist-data.js`, `app.js`, `pdf-generator.js`, `xlsx-generator.js`, `ui.js`) use relative paths and run 100% client-side with `localStorage`, requiring no build step or backend. Enable **Settings → Pages → Deploy from a branch (`main` / `/ (root)`)**.
