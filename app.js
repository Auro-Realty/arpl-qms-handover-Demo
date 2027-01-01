// AURO REALTY - Pearl Handover Snag Inspection Application Logic
// 5-level hierarchy, Parallel Civil QC + MEP QC tracks,
// Immutable inspection_cycles (R0, R1, ... Rn) with Start/End GPS & TAT tracking,
// Tower-level GPS geofencing, and Quality Head approval gating.

(function () {
  const STORAGE_KEY = "auro_handover_pearl_v9";

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function uid(prefix = "id") {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  function formatDurationSec(sec) {
    if (sec === null || sec === undefined || isNaN(sec) || sec < 0) return "-";
    const s = Math.round(sec);
    if (s < 60) return `${s}s`;
    const mins = Math.floor(s / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    if (hrs < 24) return remM > 0 ? `${hrs}h ${remM}m` : `${hrs}h`;
    const days = Math.floor(hrs / 24);
    const remH = hrs % 24;
    return remH > 0 ? `${days}d ${remH}h` : `${days}d`;
  }

  function generateSimulatedPhoto(label, sublabel = "", gpsText = "") {
    const canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = 220;
    const ctx = canvas.getContext("2d");

    const grad = ctx.createLinearGradient(0, 0, 360, 220);
    grad.addColorStop(0, "#1e293b");
    grad.addColorStop(0.5, "#334155");
    grad.addColorStop(1, "#0f172a");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 360, 220);

    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    for (let x = 0; x < 360; x += 30) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 220); ctx.stroke();
    }
    for (let y = 0; y < 220; y += 30) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(360, y); ctx.stroke();
    }

    ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(95, 38, 170, 92);

    ctx.fillStyle = "#ef4444";
    ctx.fillRect(14, 12, 56, 20);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText("LIVE", 24, 26);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 13px sans-serif";
    ctx.fillText(label.slice(0, 38), 14, 158);

    if (sublabel) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "11px sans-serif";
      ctx.fillText(sublabel.slice(0, 48), 14, 175);
    }

    ctx.fillStyle = "#38bdf8";
    ctx.font = "9.5px monospace";
    ctx.fillText(`AURO QMS | ${new Date().toLocaleString()}${gpsText ? " | " + gpsText : ""}`.slice(0, 56), 14, 198);

    return canvas.toDataURL("image/jpeg", 0.55);
  }

  function createEmptyInspection(tower = "Tower A", floor = "Floor 14", flatNo = "1402", unitType = "3 BHK") {
    return {
      id: uid("insp"),
      project: "Auro Realty - Pearl",
      unitType,
      tower,
      floor,
      flatNo,
      date: new Date().toISOString().slice(0, 10),
      completionDate: "",
      towerInChargeApprovedAt: null,
      towerInChargeApprovedBy: null,
      note: "",
      siteDeclared: false,
      siteDeclaration: null,
      checklistSnapshot: null,
      photoStore: {}, // Deduplicated { [photoId]: dataUrl }
      locationPhotos: {},
      locationStates: {},
      inspectionCycles: [], // Immutable array of completed/active cycles across all locations & revisions
      responses: {},
      qaHistory: []
    };
  }

  function storePhoto(insp, dataUrl) {
    if (!dataUrl) return null;
    if (!dataUrl.startsWith("data:")) return dataUrl; // already a photoId
    if (!insp.photoStore) insp.photoStore = {};
    for (const [k, v] of Object.entries(insp.photoStore)) {
      if (v === dataUrl) return k;
    }
    const id = uid("ph");
    insp.photoStore[id] = dataUrl;
    return id;
  }

  function getPhoto(insp, ref) {
    if (!ref) return null;
    if (typeof ref === "string" && ref.startsWith("data:")) return ref;
    return insp?.photoStore?.[ref] || null;
  }

  function getInspChecklist(state, insp) {
    if (insp?.checklistSnapshot && Array.isArray(insp.checklistSnapshot)) return insp.checklistSnapshot;
    return state?.checklists?.[insp?.unitType || "3 BHK"] || [];
  }

  function getTrackState(insp, locId, track) {
    if (!insp.locationStates) insp.locationStates = {};
    if (!insp.locationStates[locId]) insp.locationStates[locId] = {};
    if (!insp.locationStates[locId][track]) {
      insp.locationStates[locId][track] = {
        status: "DRAFT", // DRAFT | ANOMALIES_SENT_TO_SITE | RECTIFIED_FOR_QA | APPROVED
        activeRevisionIndex: 0,
        activeCycleId: null,
        activeStartTimestamp: null,
        activeStartGps: null,
        activeStartPhoto: null,
        gpsVerification: null,
        submittedAt: null,
        approvedAt: null
      };
    }
    return insp.locationStates[locId][track];
  }

  function getRespKey(track, ptId) {
    return `${track}_${ptId}`;
  }

  function isTrackApprovedForFlat(insp, unitChecklist, track) {
    if (!unitChecklist || unitChecklist.length === 0) return false;
    return unitChecklist.every((loc) => getTrackState(insp, loc.id, track).status === "APPROVED");
  }

  function isFlatFullyApproved(insp, unitChecklist) {
    return isTrackApprovedForFlat(insp, unitChecklist, "civil") && isTrackApprovedForFlat(insp, unitChecklist, "mep");
  }

  function computeOverallTats(insp, unitChecklist) {
    const cycles = insp.inspectionCycles || [];
    const civilCycles = cycles.filter((c) => c.track === "civil" && c.startTimestamp);
    const mepCycles = cycles.filter((c) => c.track === "mep" && c.startTimestamp);

    const minCivilStart = civilCycles.length ? Math.min(...civilCycles.map((c) => new Date(c.startTimestamp).getTime())) : null;
    const minMepStart = mepCycles.length ? Math.min(...mepCycles.map((c) => new Date(c.startTimestamp).getTime())) : null;
    const minAllStart = minCivilStart && minMepStart ? Math.min(minCivilStart, minMepStart) : minCivilStart || minMepStart;

    let maxCivilApp = null;
    let maxMepApp = null;
    if (isTrackApprovedForFlat(insp, unitChecklist, "civil")) {
      const times = unitChecklist.map((l) => getTrackState(insp, l.id, "civil").approvedAt).filter(Boolean).map((t) => new Date(t).getTime());
      if (times.length) maxCivilApp = Math.max(...times);
    }
    if (isTrackApprovedForFlat(insp, unitChecklist, "mep")) {
      const times = unitChecklist.map((l) => getTrackState(insp, l.id, "mep").approvedAt).filter(Boolean).map((t) => new Date(t).getTime());
      if (times.length) maxMepApp = Math.max(...times);
    }

    const overallCivilSec = minCivilStart && maxCivilApp ? Math.max(0, Math.round((maxCivilApp - minCivilStart) / 1000)) : null;
    const overallMepSec = minMepStart && maxMepApp ? Math.max(0, Math.round((maxMepApp - minMepStart) / 1000)) : null;
    const finalEndMs = insp.towerInChargeApprovedAt
      ? new Date(insp.towerInChargeApprovedAt).getTime()
      : (maxCivilApp && maxMepApp ? Math.max(maxCivilApp, maxMepApp) : null);
    const finalUnitSec = minAllStart && finalEndMs ? Math.max(0, Math.round((finalEndMs - minAllStart) / 1000)) : null;

    return { overallCivilSec, overallMepSec, finalUnitSec };
  }

  function createSeedApprovedInspection(pearlChecklist, tower, floor, flatNo, unitType) {
    const unitLocs = pearlChecklist[unitType] || [];
    const insp = createEmptyInspection(tower, floor, flatNo, unitType);
    insp.id = `insp_seed_${flatNo}_${tower.replace(/\s+/g, "")}`;
    insp.date = "2026-12-28";
    insp.completionDate = "2026-12-30";
    insp.towerInChargeApprovedAt = "2026-12-30T12:00:00";
    insp.towerInChargeApprovedBy = "Tower-In-Charge";
    insp.siteDeclared = true;
    insp.checklistSnapshot = clone(unitLocs);
    insp.siteDeclaration = {
      declaredBy: "Site Representative",
      signatureDataUrl: null,
      signatureName: "Site Rep (Verified)",
      remarks: "All works complete except customer-arrival meter fittings.",
      declaredAt: "2026-12-28T09:30:00"
    };

    ["civil", "mep"].forEach((track) => {
      const issuedBy = track === "civil" ? "Civil QC Representative" : "MEP QC Representative";
      unitLocs.forEach((loc, lIdx) => {
        const r0Start = "2026-12-28T10:00:00";
        const r0End = "2026-12-28T10:45:00"; // 45m
        const r1Start = "2026-12-30T11:00:00";
        const r1End = "2026-12-30T11:30:00"; // 30m

        const startPhoto = generateSimulatedPhoto(`${track.toUpperCase()} Start: ${loc.name}`, `${tower} - ${flatNo}`, "17.4436, 78.3773");
        insp.locationPhotos[`${track}_${loc.id}`] = { dataUrl: startPhoto, timestamp: "2026-12-28 10:00:00" };

        const hasSnagInLoc = lIdx === 0;
        insp.inspectionCycles.push({
          cycleId: uid("cyc"),
          locationId: loc.id,
          locationName: loc.name,
          revisionIndex: 0,
          track,
          startTimestamp: r0Start,
          startGps: { lat: 17.4436, lng: 78.3773, accuracy: 12, distanceMeters: 18 },
          startPhotoUrl: startPhoto,
          endTimestamp: r0End,
          endGps: { lat: 17.4436, lng: 78.3773, accuracy: 10, distanceMeters: 18 },
          calculatedTatSeconds: 2700, // 45m
          inspectorUserId: issuedBy,
          status: hasSnagInLoc ? "ANOMALIES_SENT_TO_SITE" : "APPROVED"
        });

        if (hasSnagInLoc) {
          insp.inspectionCycles.push({
            cycleId: uid("cyc"),
            locationId: loc.id,
            locationName: loc.name,
            revisionIndex: 1,
            track,
            startTimestamp: r1Start,
            startGps: { lat: 17.4436, lng: 78.3773, accuracy: 11, distanceMeters: 16 },
            startPhotoUrl: startPhoto,
            endTimestamp: r1End,
            endGps: { lat: 17.4436, lng: 78.3773, accuracy: 9, distanceMeters: 16 },
            calculatedTatSeconds: 1800, // 30m
            inspectorUserId: issuedBy,
            status: "APPROVED"
          });
        }

        insp.locationStates[loc.id] = insp.locationStates[loc.id] || {};
        insp.locationStates[loc.id][track] = {
          status: "APPROVED",
          activeRevisionIndex: hasSnagInLoc ? 1 : 0,
          activeCycleId: null,
          activeStartTimestamp: null,
          gpsVerification: { lat: 17.4436, lng: 78.3773, distanceMeters: 16, withinGeofence: true, timestamp: "2026-12-30 11:30:00", mode: "SIMULATED" },
          submittedAt: hasSnagInLoc ? r1End : r0End,
          approvedAt: hasSnagInLoc ? r1End : r0End
        };

        loc.items.forEach((item) => {
          item.points.forEach((pt, pIdx) => {
            const key = getRespKey(track, pt.id);
            const isSampleSnag = (track === "civil" && lIdx === 0 && pIdx === 0) || (track === "mep" && lIdx === 0 && pIdx === 1);
            if (isSampleSnag) {
              const anomPhoto = generateSimulatedPhoto(`${track.toUpperCase()} Snag #${pt.sno}`, `${loc.name}`, "17.4436, 78.3773");
              const rectPhoto = generateSimulatedPhoto(`Rectified #${pt.sno}`, `${loc.name}`, "17.4436, 78.3773");
              const qcComment = track === "civil" ? "Tile groove spacing uneven near sink." : "Grouting gap near plumbing outlet.";
              insp.responses[key] = {
                value: "YES",
                hadAnomaly: true,
                issuedBy,
                issueDate: r0Start,
                closureDate: r1End,
                revision: 1,
                photos: [{ dataUrl: anomPhoto, timestamp: "2026-12-28 10:20:00" }],
                comment: qcComment,
                siteRectificationStatus: "Rectification Done",
                siteRectificationPhotos: [{ dataUrl: rectPhoto, timestamp: "2026-12-29 15:10:00" }],
                siteRectificationComment: "Re-grouted and cleaned uniformly.",
                siteRectified: true,
                qaStatus: "APPROVED",
                qaReinspectNote: "Verified on site. Closed.",
                revisionHistory: [
                  {
                    revision: 0,
                    startTimestamp: r0Start,
                    endTimestamp: r0End,
                    tatSeconds: 2700,
                    status: "Rejected (NO)",
                    inspector: issuedBy,
                    startGps: { lat: 17.4436, lng: 78.3773 },
                    geofenceVerified: true,
                    comment: qcComment,
                    anomalyPhotoDataUrl: anomPhoto,
                    rectificationPhotoDataUrl: null,
                    photoDataUrl: anomPhoto
                  },
                  {
                    revision: 1,
                    startTimestamp: r1Start,
                    endTimestamp: r1End,
                    tatSeconds: 1800,
                    status: "Closed (YES)",
                    inspector: issuedBy,
                    startGps: { lat: 17.4436, lng: 78.3773 },
                    geofenceVerified: true,
                    comment: "Re-grouted and cleaned uniformly. Verified on site.",
                    anomalyPhotoDataUrl: anomPhoto,
                    rectificationPhotoDataUrl: rectPhoto,
                    photoDataUrl: rectPhoto
                  }
                ]
              };
            } else {
              insp.responses[key] = {
                value: "YES",
                hadAnomaly: false,
                issuedBy,
                revision: 0,
                photos: [],
                comment: "",
                qaStatus: "APPROVED",
                revisionHistory: []
              };
            }
          });
        });
      });
    });

    insp.qaHistory = [
      { action: "SITE_DECLARED_READY", by: "Site Representative", at: "2026-12-28 09:30:00", note: `Declared ${tower} - ${flatNo} ready for Civil & MEP QC.` },
      { action: "APPROVED", by: "Civil & MEP QC", at: "2026-12-30 11:30:00", note: `All ${unitLocs.length} locations approved in both Civil & MEP tracks.` }
    ];
    return insp;
  }

  function buildInitialState() {
    const checklists = clone(window.PEARL_CHECKLIST);
    const draft = createEmptyInspection("Tower A", "Floor 14", "1402", "3 BHK");
    return {
      activeRoleId: "site_rep",
      roles: [
        { id: "site_rep", name: "Site Representative", code: "SITE_REP", description: "Declares & signs work completion, and rectifies anomalies.", builtIn: true },
        { id: "civil_qc", name: "Civil QC Representative", code: "CIVIL_QC", description: "Geofenced Start Inspection + live photo, R0/R1/R2 TAT tracking.", builtIn: true },
        { id: "mep_qc", name: "MEP QC Representative", code: "MEP_QC", description: "Parallel MEP inspection track with geofenced TAT tracking.", builtIn: true },
        { id: "tower_incharge", name: "Tower-In-Charge", code: "TOWER_INCHARGE", description: "Tower-scoped visibility, multi-revision PDF & normalized Excel export.", assignedTowers: ["Tower A", "Tower B"], builtIn: true },
        { id: "quality_head", name: "Quality Head", code: "QUALITY_HEAD", description: "Approves/rejects new room/area folders & checklist additions.", builtIn: true },
        { id: "site_admin", name: "Site Admin", code: "SITE_ADMIN", description: "Manages hierarchy, roles, tower geofence (<=50m to 500m), and additions.", builtIn: true },
        { id: "dashboard", name: "📊 QMS Dashboard", code: "DASHBOARD", description: "KPI Dashboard: Overall Civil/MEP/Final TAT & First-Time-Right R0 efficiency.", builtIn: true }
      ],
      projects: ["Auro Realty - Pearl", "Auro Realty - Kohinoor"],
      towers: ["Tower A", "Tower B", "Tower C"],
      floors: ["Floor 11", "Floor 12", "Floor 13", "Floor 14", "Floor 15"],
      flatsByFloor: {
        "Floor 11": ["1101", "1102", "1103", "1104"],
        "Floor 12": ["1201", "1202", "1203", "1204"],
        "Floor 13": ["1301", "1302", "1303", "1304"],
        "Floor 14": ["1401", "1402", "1403", "1404"],
        "Floor 15": ["1501", "1502", "1503", "1504"]
      },
      towerGeofences: {
        "Tower A": { lat: 17.4435, lng: 78.3772, radiusMeters: 50 },
        "Tower B": { lat: 17.4442, lng: 78.3781, radiusMeters: 50 },
        "Tower C": { lat: 17.4429, lng: 78.3765, radiusMeters: 50 }
      },
      checklists,
      changeRequests: [],
      inspections: [
        draft,
        createSeedApprovedInspection(checklists, "Tower A", "Floor 12", "1204", "3 BHK"),
        createSeedApprovedInspection(checklists, "Tower C", "Floor 11", "1102", "4 BHK")
      ],
      activeInspectionId: draft.id
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.warn("Corrupted saved state detected, preserving backup before reset:", e);
      try {
        const bad = localStorage.getItem(STORAGE_KEY);
        if (bad) localStorage.setItem(`${STORAGE_KEY}_corrupt_backup`, bad);
      } catch (_) {}
    }
    const fresh = buildInitialState();
    saveState(fresh);
    return fresh;
  }

  function saveState(state) {
    try {
      const json = JSON.stringify(state);
      localStorage.setItem(STORAGE_KEY, json);
      return { ok: true, sizeKB: Math.round(json.length / 1024) };
    } catch (e) {
      console.warn("localStorage quota warning:", e);
      return { ok: false, error: e.message || "Storage quota exceeded", sizeKB: 0 };
    }
  }

  function resetDemoState() {
    localStorage.removeItem(STORAGE_KEY);
    return loadState();
  }

  window.HandoverStore = {
    loadState,
    saveState,
    resetDemoState,
    createEmptyInspection,
    storePhoto,
    getPhoto,
    getInspChecklist,
    getTrackState,
    getRespKey,
    isTrackApprovedForFlat,
    isFlatFullyApproved,
    computeOverallTats,
    formatDurationSec,
    haversineMeters,
    generateSimulatedPhoto,
    uid,
    clone
  };
})();
