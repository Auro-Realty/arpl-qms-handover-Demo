// AURO REALTY - Pearl Handover Snag Inspection Application Logic
// Supports 3 BHK & 4 BHK room checklists, parallel per-location status & submission,
// 5-role RBAC, live/simulated camera capture, GPS geofencing, and Quality Head approvals.

(function () {
  const STORAGE_KEY = "auro_handover_pearl_v5";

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

  function createEmptyInspection(tower = "Tower A", flatNo = "1402", unitType = "3 BHK") {
    return {
      id: uid("insp"),
      project: "Auro Realty - Pearl",
      tower,
      flatNo,
      unitType,
      date: new Date().toISOString().slice(0, 10),
      completionDate: "",
      note: "",
      siteDeclared: false,
      siteDeclaration: null,
      locationPhotos: {},
      locationStates: {},
      responses: {},
      qaHistory: []
    };
  }

  function getLocationState(insp, locId) {
    if (!insp.locationStates) insp.locationStates = {};
    if (!insp.locationStates[locId]) {
      insp.locationStates[locId] = {
        status: "DRAFT",
        gpsVerification: null,
        submittedAt: null,
        approvedAt: null
      };
    }
    return insp.locationStates[locId];
  }

  function isFlatFullyApproved(insp, unitChecklist) {
    if (!unitChecklist || unitChecklist.length === 0) return false;
    return unitChecklist.every((loc) => getLocationState(insp, loc.id).status === "APPROVED");
  }

  function createSeedApprovedInspection(pearlChecklist, tower, flatNo, unitType) {
    const unitLocs = pearlChecklist[unitType] || [];
    const insp = createEmptyInspection(tower, flatNo, unitType);
    insp.id = `insp_seed_${flatNo}_${tower.replace(/\s+/g, "")}`;
    insp.date = "2026-12-28";
    insp.completionDate = "2026-12-29";
    insp.siteDeclared = true;
    insp.siteDeclaration = {
      declaredBy: "Site Representative",
      signature: "Site Rep (Verified)",
      declaredAt: "2026-12-28 09:30:00",
      statement: "All the work is done. I declare and submit this unit for Quality Inspection."
    };
    insp.note = `All ${unitLocs.length} locations (${unitType}) inspected and approved by QA/QC.`;

    unitLocs.forEach((loc, lIdx) => {
      insp.locationPhotos[loc.id] = {
        dataUrl: generateSimulatedPhoto(`Loc: ${loc.name}`, `${tower} - Flat ${flatNo}`),
        timestamp: "2026-12-28 10:15:00"
      };
      insp.locationStates[loc.id] = {
        status: "APPROVED",
        gpsVerification: {
          lat: 17.4436,
          lng: 78.3773,
          distanceMeters: 18,
          withinGeofence: true,
          timestamp: "2026-12-28 16:40:00",
          mode: "SIMULATED"
        },
        submittedAt: "2026-12-28 16:41:00",
        approvedAt: "2026-12-29 14:20:00"
      };
      loc.items.forEach((item) => {
        item.points.forEach((pt, pIdx) => {
          const isSampleSnag = lIdx === 0 && pIdx === 0;
          insp.responses[pt.id] = {
            value: "YES",
            photos: isSampleSnag
              ? [{ dataUrl: generateSimulatedPhoto(`Rectified Snag #${pt.sno}`, `${loc.name} - ${item.name}`), timestamp: "2026-12-28 11:05:00" }]
              : [],
            comment: isSampleSnag ? "Initial snag rectified and verified." : "",
            qaStatus: "APPROVED",
            qaPhoto: null,
            qaComment: isSampleSnag ? "Verified rectification on site. Approved." : "Approved",
            history: []
          };
        });
      });
    });

    insp.qaHistory = [
      { action: "APPROVED", by: "Quality Representative", at: "2026-12-29 14:20:00", note: `All ${unitLocs.length} locations approved.` }
    ];
    return insp;
  }

  function buildInitialState() {
    const checklists = clone(window.PEARL_CHECKLIST);
    const draft = createEmptyInspection("Tower A", "1402", "3 BHK");
    return {
      activeRoleId: "site_rep",
      roles: [
        {
          id: "site_rep",
          name: "Site Representative",
          code: "SITE_REP",
          description: "Declares & signs work completion to trigger QC inspection, and rectifies anomalies sent back by QC.",
          builtIn: true
        },
        {
          id: "quality_rep",
          name: "Quality Representative",
          code: "QUALITY_REP",
          description: "Inspects declared flats per location in parallel (All YES or iterative Raise Concern with NO/N/A), verifies GPS & sends anomalies or approves.",
          builtIn: true
        },
        {
          id: "tower_incharge",
          name: "Tower-In-Charge",
          code: "TOWER_INCHARGE",
          description: "Visibility restricted to assigned tower(s) with PDF download once all locations in a flat are approved.",
          assignedTowers: ["Tower A", "Tower B"],
          builtIn: true
        },
        {
          id: "quality_head",
          name: "Quality Head",
          code: "QUALITY_HEAD",
          description: "Reviews and approves/rejects checklist item & point additions/modifications requested by Site Admin.",
          builtIn: true
        },
        {
          id: "site_admin",
          name: "Site Admin",
          code: "SITE_ADMIN",
          description: "Manages locations, roles, item names, checklist points (subject to Quality Head approval), and geofence config.",
          builtIn: true
        }
      ],
      towers: ["Tower A", "Tower B", "Tower C"],
      geofence: {
        projectName: "Auro Realty - Pearl",
        lat: 17.4435,
        lng: 78.3772,
        radiusMeters: 250
      },
      checklists,
      changeRequests: [],
      inspections: [
        draft,
        createSeedApprovedInspection(checklists, "Tower A", "1204", "3 BHK"),
        createSeedApprovedInspection(checklists, "Tower C", "802", "4 BHK")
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
    getLocationState,
    isFlatFullyApproved,
    haversineMeters,
    generateSimulatedPhoto,
    uid,
    clone
  };
})();
