// AURO REALTY - Pearl Handover Snag Inspection Application Logic
// 5-level hierarchy (Project -> Unit Type -> Tower -> Floor -> Flat),
// Parallel Civil QC + MEP QC inspection tracks, R0/R1/R2 revision tracking,
// Tower-level GPS geofencing (75m-500m), and Quality Head approval gating.

(function () {
  const STORAGE_KEY = "auro_handover_pearl_v6";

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

  function generateSimulatedPhoto(label, sublabel = "") {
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
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 220);
      ctx.stroke();
    }
    for (let y = 0; y < 220; y += 30) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(360, y);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(56, 189, 248, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(95, 45, 170, 95);

    ctx.fillStyle = "#ef4444";
    ctx.fillRect(14, 14, 56, 20);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11px sans-serif";
    ctx.fillText("LIVE", 24, 28);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 13px sans-serif";
    ctx.fillText(label.slice(0, 38), 14, 168);

    if (sublabel) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "11px sans-serif";
      ctx.fillText(sublabel.slice(0, 48), 14, 186);
    }

    ctx.fillStyle = "#38bdf8";
    ctx.font = "10px monospace";
    ctx.fillText(`AURO REALTY QA | ${new Date().toLocaleString()}`, 14, 206);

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
      note: "",
      siteDeclared: false,
      siteDeclaration: null,
      locationPhotos: {}, // { [`${track}_${locId}`]: { dataUrl, timestamp } }
      locationStates: {}, // { [locId]: { civil: {...}, mep: {...} } }
      responses: {}, // { [`${track}_${ptId}`]: { value, photos, comment, revision, issueDate, closureDate, issuedBy, siteRectificationStatus, ... } }
      qaHistory: []
    };
  }

  function getTrackState(insp, locId, track) {
    if (!insp.locationStates) insp.locationStates = {};
    if (!insp.locationStates[locId]) insp.locationStates[locId] = {};
    if (!insp.locationStates[locId][track]) {
      insp.locationStates[locId][track] = {
        status: "DRAFT", // DRAFT | ANOMALIES_SENT_TO_SITE | RECTIFIED_FOR_QA | APPROVED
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

  function createSeedApprovedInspection(pearlChecklist, tower, floor, flatNo, unitType) {
    const unitLocs = pearlChecklist[unitType] || [];
    const insp = createEmptyInspection(tower, floor, flatNo, unitType);
    insp.id = `insp_seed_${flatNo}_${tower.replace(/\s+/g, "")}`;
    insp.date = "2026-12-28";
    insp.completionDate = "2026-12-30";
    insp.siteDeclared = true;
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
        insp.locationPhotos[`${track}_${loc.id}`] = {
          dataUrl: generateSimulatedPhoto(`${track.toUpperCase()}: ${loc.name}`, `${tower} - ${flatNo}`),
          timestamp: "2026-12-28 10:15:00"
        };
        insp.locationStates[loc.id] = insp.locationStates[loc.id] || {};
        insp.locationStates[loc.id][track] = {
          status: "APPROVED",
          gpsVerification: {
            lat: 17.4436,
            lng: 78.3773,
            distanceMeters: 22,
            withinGeofence: true,
            timestamp: "2026-12-28 16:40:00",
            mode: "SIMULATED"
          },
          submittedAt: "2026-12-28T16:41:00",
          approvedAt: "2026-12-30T11:20:00"
        };
        loc.items.forEach((item) => {
          item.points.forEach((pt, pIdx) => {
            const key = getRespKey(track, pt.id);
            const isSampleSnag = (track === "civil" && lIdx === 0 && pIdx === 0) || (track === "mep" && lIdx === 0 && pIdx === 1);
            if (isSampleSnag) {
              insp.responses[key] = {
                value: "YES",
                hadAnomaly: true,
                issuedBy,
                issueDate: "2026-12-28T10:20:00",
                closureDate: "2026-12-30T11:20:00",
                revision: 1,
                photos: [
                  { dataUrl: generateSimulatedPhoto(`${track.toUpperCase()} Snag #${pt.sno}`, `${loc.name}`), timestamp: "2026-12-28 10:20:00" }
                ],
                comment: track === "civil" ? "Tile groove spacing uneven near sink." : "Grouting gap near plumbing outlet.",
                siteRectificationStatus: "Rectification Done",
                siteRectificationPhotos: [
                  { dataUrl: generateSimulatedPhoto(`Rectified #${pt.sno}`, `${loc.name}`), timestamp: "2026-12-29 15:10:00" }
                ],
                siteRectificationComment: "Re-grouted and cleaned uniformly.",
                siteRectified: true,
                qaStatus: "APPROVED",
                qaReinspectNote: "Verified on site. Closed."
              };
            } else {
              insp.responses[key] = {
                value: "YES",
                hadAnomaly: false,
                issuedBy,
                revision: 0,
                photos: [],
                comment: "",
                qaStatus: "APPROVED"
              };
            }
          });
        });
      });
    });

    insp.qaHistory = [
      { action: "SITE_DECLARED_READY", by: "Site Representative", at: "2026-12-28 09:30:00", note: `Declared ${tower} - ${flatNo} ready for Civil & MEP QC.` },
      { action: "APPROVED", by: "Civil & MEP QC", at: "2026-12-30 11:20:00", note: `All ${unitLocs.length} locations approved in both Civil & MEP tracks.` }
    ];
    return insp;
  }

  function buildInitialState() {
    const checklists = clone(window.PEARL_CHECKLIST);
    const draft = createEmptyInspection("Tower A", "Floor 14", "1402", "3 BHK");
    return {
      activeRoleId: "site_rep",
      roles: [
        {
          id: "site_rep",
          name: "Site Representative",
          code: "SITE_REP",
          description: "Declares & signs work completion to trigger parallel Civil + MEP QC, and rectifies anomalies (Done / Done Later).",
          builtIn: true
        },
        {
          id: "civil_qc",
          name: "Civil QC Representative",
          code: "CIVIL_QC",
          description: "Parallel Civil inspection track: All YES or iterative Raise Concern, R0/R1/R2 re-inspection & approval.",
          builtIn: true
        },
        {
          id: "mep_qc",
          name: "MEP QC Representative",
          code: "MEP_QC",
          description: "Parallel MEP inspection track (pressure tests, AC, electrical): All YES or Raise Concern, R0/R1/R2 re-inspection.",
          builtIn: true
        },
        {
          id: "tower_incharge",
          name: "Tower-In-Charge",
          code: "TOWER_INCHARGE",
          description: "Tower-scoped visibility, streamlined tabular snag PDF, and Trade-Wise Excel export.",
          assignedTowers: ["Tower A", "Tower B"],
          builtIn: true
        },
        {
          id: "quality_head",
          name: "Quality Head",
          code: "QUALITY_HEAD",
          description: "Approves/rejects new room/area folders & checklist point additions requested by Site Admin.",
          builtIn: true
        },
        {
          id: "site_admin",
          name: "Site Admin",
          code: "SITE_ADMIN",
          description: "Manages hierarchy, roles, tower-level GPS geofence (75m-500m), and requests room/checklist additions.",
          builtIn: true
        },
        {
          id: "dashboard",
          name: "📊 QMS Dashboard",
          code: "DASHBOARD",
          description: "Operational & Monthly KPI Dashboard: Civil vs MEP pending, TAT, First-Time-Right efficiency.",
          builtIn: true
        }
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
        "Tower A": { lat: 17.4435, lng: 78.3772, radiusMeters: 250 },
        "Tower B": { lat: 17.4442, lng: 78.3781, radiusMeters: 250 },
        "Tower C": { lat: 17.4429, lng: 78.3765, radiusMeters: 250 }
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
      if (raw) {
        return JSON.parse(raw);
      }
    } catch (e) {
      console.warn("Failed to parse saved state, resetting:", e);
    }
    const fresh = buildInitialState();
    saveState(fresh);
    return fresh;
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn("localStorage quota warning:", e);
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
    getTrackState,
    getRespKey,
    isTrackApprovedForFlat,
    isFlatFullyApproved,
    haversineMeters,
    generateSimulatedPhoto,
    uid,
    clone
  };
})();
