# AURO REALTY — Pearl Pre-Delivery Handover Snag Inspection Demo

Interactive 5-role Pre-Delivery Snag Inspection web application built for **Auro Realty — Pearl** (`Format No: AR/QA/CL/03/77`, `Revision: 00`), powered by the 3 BHK (13 locations) & 4 BHK (18 locations) Excel checklist (**5,726** applicable checkpoints).

## Roles & Workflow

1. **Site Representative**:
   - Declares and digitally signs work completion (`Declare, Sign & Submit to QC`) to trigger QC inspection.
   - Receives anomalies sent by Quality Representative, uploads rectification live photo(s) and comments, verifies GPS, and submits back to QC.
2. **Quality Representative (QC)**:
   - Inspects declared flats across all locations in parallel.
   - Captures mandatory live location photo, then chooses **`All YES`** or **`Raise Concern`** (selecting questions from the remaining dropdown, marking `NO` or `N/A`, iterating via **`+ Concern`**, and finishing with **`Close, Rest All Are OK`**).
   - Verifies GPS geofence and sends anomalies to Site Representative or approves the location.
3. **Tower-In-Charge**:
   - Visibility restricted to assigned towers.
   - Downloads the generated binary **PDF** (with embedded location & snag/rectification JPEG photos) once all locations in a flat are approved.
4. **Site Admin & Quality Head**:
   - Site Admin manages locations, roles, tower assignments, geofence configuration, and proposes Item/Question changes.
   - Quality Head approves or rejects checklist change requests.

## Running Locally

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```
Then open `http://localhost:8080/`.

## GitHub Pages Deployment

All assets (`index.html`, `styles.css`, `checklist-data.js`, `app.js`, `pdf-generator.js`, `ui.js`) use relative paths and run 100% client-side with `localStorage`, requiring no build step or backend. Enable **Settings → Pages → Deploy from a branch (`main` / `/ (root)`)**.
