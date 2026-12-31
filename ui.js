// UI Controller for AURO REALTY - Pearl Handover Demo
(function () {
  const Store = window.HandoverStore;
  let state = Store.loadState();

  let ui = {
    selectedLocId: "",
    showQuestionnaire: false,
    paramFilter: "ALL",
    defectFilter: "ALL",
    siteFilter: "ALL", // ALL | RETURNED
    qaSelectedInspId: null,
    qaSelectedLocId: "",
    qaFilter: "NO", // NO | RETURNED | YES | NA | ALL
    adminTab: "locations", // locations | items | points | roles | geofence
    adminUnitType: "3 BHK",
    adminLocId: "",
    adminItemId: "",
    cameraCallback: null,
    cameraStream: null,
    cameraLabel: "",
    cameraSublabel: "",
    qaReturnTarget: null
  };

  function save() {
    Store.saveState(state);
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getActiveInspection() {
    let insp = state.inspections.find((i) => i.id === state.activeInspectionId);
    if (!insp) {
      insp = state.inspections[0];
      state.activeInspectionId = insp?.id || null;
    }
    return insp;
  }

  function getUnitChecklist(unitType) {
    return state.checklists[unitType || "3 BHK"] || [];
  }

  function getLocPoints(loc) {
    const list = [];
    (loc?.items || []).forEach((item) => {
      (item.points || []).forEach((pt) => list.push({ loc, item, pt }));
    });
    return list;
  }

  function getFlatPoints(insp) {
    const list = [];
    getUnitChecklist(insp.unitType).forEach((loc) => {
      list.push(...getLocPoints(loc));
    });
    return list;
  }

  function isPointValidFilled(resp) {
    if (!resp || !resp.value) return false;
    if (resp.value === "NO") {
      return Array.isArray(resp.photos) && resp.photos.length > 0 && (resp.comment || "").trim().length > 0;
    }
    return true;
  }

  function getLocationProgress(insp, loc) {
    let total = 0, filled = 0, yes = 0, no = 0, na = 0, qaApproved = 0, qaReturned = 0;
    (loc?.items || []).forEach((item) => {
      (item.points || []).forEach((pt) => {
        total++;
        const r = insp.responses[pt.id];
        if (isPointValidFilled(r)) filled++;
        if (r?.value === "YES") yes++;
        if (r?.value === "NO") no++;
        if (r?.value === "NA") na++;
        if (r?.qaStatus === "APPROVED") qaApproved++;
        if (r?.qaStatus === "RETURNED") qaReturned++;
      });
    });
    return { total, filled, yes, no, na, qaApproved, qaReturned, complete: total > 0 && filled === total };
  }

  function getInspectionStats(insp) {
    const unitLocs = getUnitChecklist(insp.unitType);
    let total = 0, filled = 0, yes = 0, no = 0, na = 0, qaApproved = 0, qaReturned = 0;
    let locsApproved = 0, locsSubmitted = 0, locsReturned = 0;

    unitLocs.forEach((loc) => {
      const st = Store.getLocationState(insp, loc.id).status;
      if (st === "APPROVED") locsApproved++;
      if (st === "SUBMITTED_TO_QA") locsSubmitted++;
      if (st === "RETURNED_TO_SITE") locsReturned++;
      const lp = getLocationProgress(insp, loc);
      total += lp.total;
      filled += lp.filled;
      yes += lp.yes;
      no += lp.no;
      na += lp.na;
      qaApproved += lp.qaApproved;
      qaReturned += lp.qaReturned;
    });

    return {
      total, filled, yes, no, na, qaApproved, qaReturned,
      totalLocs: unitLocs.length,
      locsApproved, locsSubmitted, locsReturned
    };
  }

  // ================= CAMERA MODAL =================
  function openCameraModal(title, desc, simLabel, simSublabel, onCapture) {
    ui.cameraCallback = onCapture;
    ui.cameraLabel = simLabel;
    ui.cameraSublabel = simSublabel;
    document.getElementById("camera-modal-title").textContent = title;
    document.getElementById("camera-modal-desc").textContent = desc;
    const errEl = document.getElementById("camera-error");
    const videoEl = document.getElementById("camera-video");
    const captureBtn = document.getElementById("camera-capture-btn");
    errEl.style.display = "none";
    captureBtn.disabled = true;

    document.getElementById("camera-modal").classList.add("open");

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode: "environment" } })
        .then((stream) => {
          ui.cameraStream = stream;
          videoEl.srcObject = stream;
          captureBtn.disabled = false;
        })
        .catch(() => {
          errEl.textContent = "Live webcam unavailable or permission denied in this browser. Use 'Simulate Live Photo (Demo)' below to capture a timestamped live photo.";
          errEl.style.display = "block";
        });
    } else {
      errEl.textContent = "Camera API unavailable in this context. Use 'Simulate Live Photo (Demo)' below.";
      errEl.style.display = "block";
    }
  }

  function closeCameraModal() {
    if (ui.cameraStream) {
      ui.cameraStream.getTracks().forEach((t) => t.stop());
      ui.cameraStream = null;
    }
    const videoEl = document.getElementById("camera-video");
    videoEl.srcObject = null;
    document.getElementById("camera-modal").classList.remove("open");
    ui.cameraCallback = null;
  }

  document.getElementById("camera-close-btn").onclick = closeCameraModal;
  document.getElementById("camera-capture-btn").onclick = () => {
    const video = document.getElementById("camera-video");
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 360;
    canvas.height = video.videoHeight || 220;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "rgba(15,23,42,0.7)";
    ctx.fillRect(10, canvas.height - 30, 260, 20);
    ctx.fillStyle = "#38bdf8";
    ctx.font = "10px monospace";
    ctx.fillText(`LIVE | ${new Date().toLocaleString()}`, 14, canvas.height - 16);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.6);
    const cb = ui.cameraCallback;
    closeCameraModal();
    if (cb) cb(dataUrl);
  };

  document.getElementById("camera-sim-btn").onclick = () => {
    const dataUrl = Store.generateSimulatedPhoto(ui.cameraLabel, ui.cameraSublabel);
    const cb = ui.cameraCallback;
    closeCameraModal();
    if (cb) cb(dataUrl);
  };

  // ================= PHOTO LIGHTBOX =================
  function openPhotoLightbox(title, src) {
    document.getElementById("photo-modal-title").textContent = title;
    document.getElementById("photo-modal-img").src = src;
    document.getElementById("photo-modal").classList.add("open");
  }
  document.getElementById("photo-close-btn").onclick = () => {
    document.getElementById("photo-modal").classList.remove("open");
  };

  // ================= TOPBAR & ROLE SWITCHER =================
  function renderTopbar() {
    const switcher = document.getElementById("role-switcher");
    let qaTriggerCount = 0;
    let siteActionCount = 0;
    state.inspections.forEach((insp) => {
      if (!insp.siteDeclared) {
        siteActionCount++;
      } else {
        const locs = getUnitChecklist(insp.unitType);
        const hasPendingQa = locs.some((loc) => {
          const st = Store.getLocationState(insp, loc.id).status;
          return st === "DRAFT" || st === "RECTIFIED_FOR_QA";
        });
        if (hasPendingQa) qaTriggerCount++;
        locs.forEach((loc) => {
          if (Store.getLocationState(insp, loc.id).status === "ANOMALIES_SENT_TO_SITE") siteActionCount++;
        });
      }
    });
    const qhPendingCount = state.changeRequests.filter((r) => r.status === "PENDING").length;

    switcher.innerHTML = state.roles
      .map((r) => {
        let badge = "";
        if (r.id === "quality_rep" && qaTriggerCount > 0) badge = `<span class="badge-count">${qaTriggerCount}</span>`;
        if (r.id === "quality_head" && qhPendingCount > 0) badge = `<span class="badge-count">${qhPendingCount}</span>`;
        if (r.id === "site_rep" && siteActionCount > 0) badge = `<span class="badge-count">${siteActionCount}</span>`;
        return `<button class="role-btn ${state.activeRoleId === r.id ? "active" : ""}" data-role-id="${esc(r.id)}">${esc(r.name)}${badge}</button>`;
      })
      .join("");

    switcher.querySelectorAll(".role-btn").forEach((btn) => {
      btn.onclick = () => {
        state.activeRoleId = btn.dataset.roleId;
        save();
        render();
      };
    });
  }

  document.getElementById("btn-reset-demo").onclick = () => {
    if (confirm("Reset all demo data, inspections, and settings to initial state?")) {
      state = Store.resetDemoState();
      ui.selectedLocId = "";
      ui.showQuestionnaire = false;
      ui.addingConcern = false;
      ui.pendingConcernPtId = "";
      ui.qaSelectedInspId = null;
      ui.qaSelectedLocId = "";
      render();
    }
  };

  // ================= 1. QUALITY REPRESENTATIVE VIEW (INSPECTS DECLARED FLATS) =================
  function renderQualityRep(root) {
    const declaredFlats = state.inspections.filter((i) => i.siteDeclared);
    if (!ui.qaSelectedInspId || !declaredFlats.find((i) => i.id === ui.qaSelectedInspId)) {
      const firstUnapproved = declaredFlats.find((i) => !Store.isFlatFullyApproved(i, getUnitChecklist(i.unitType)));
      ui.qaSelectedInspId = firstUnapproved?.id || declaredFlats[0]?.id || null;
    }

    const insp = declaredFlats.find((i) => i.id === ui.qaSelectedInspId) || null;

    if (!insp) {
      root.innerHTML = `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Quality Representative — Snag Inspection</h2>
          </div>
          <div class="alert alert-info">
            <strong>No Flats Declared Ready Yet:</strong> Waiting for <strong>Site Representative</strong> to declare, sign &amp; submit work completion to trigger QC inspection.
          </div>
        </div>
      `;
      return;
    }

    const unitChecklist = getUnitChecklist(insp.unitType);
    const stats = getInspectionStats(insp);

    let selectedLoc = unitChecklist.find((l) => l.id === ui.selectedLocId) || unitChecklist[0];
    if (selectedLoc) ui.selectedLocId = selectedLoc.id;

    const locState = selectedLoc ? Store.getLocationState(insp, selectedLoc.id) : { status: "DRAFT" };
    const isLocApproved = locState.status === "APPROVED";
    const isWaitingSite = locState.status === "ANOMALIES_SENT_TO_SITE";
    const isRectifiedReview = locState.status === "RECTIFIED_FOR_QA";
    const isLocLocked = isLocApproved || isWaitingSite;
    const hasLocPhoto = selectedLoc && Boolean(insp.locationPhotos[selectedLoc.id]);
    const locProgress = selectedLoc ? getLocationProgress(insp, selectedLoc) : { total: 0, filled: 0, yes: 0, no: 0, na: 0 };
    const flatApproved = Store.isFlatFullyApproved(insp, unitChecklist);

    let html = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Quality Representative — Snag Inspection Checklist</h2>
            <div class="muted">Triggered by Site Representative declaration (${esc(insp.siteDeclaration?.signature || "Signed")} at ${esc(
      insp.siteDeclaration?.declaredAt || "-"
    )}).</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <select id="qa-insp-select" style="width:auto; min-width:260px;">
              ${declaredFlats
                .map((i) => {
                  const s = getInspectionStats(i);
                  return `<option value="${esc(i.id)}" ${i.id === insp.id ? "selected" : ""}>${esc(i.tower)} - Flat ${esc(
                    i.flatNo
                  )} (${esc(i.unitType)}) [${s.locsApproved}/${s.totalLocs} Locs Approved]</option>`;
                })
                .join("")}
            </select>
            <span class="status-pill ${flatApproved ? "status-APPROVED" : "status-DRAFT"}">${stats.locsApproved}/${stats.totalLocs} Locs</span>
          </div>
        </div>

        <div class="grid-4">
          <div><span class="field-label">Project</span><strong>${esc(insp.project)}</strong></div>
          <div><span class="field-label">Unit Type</span><strong>${esc(insp.unitType)}</strong></div>
          <div><span class="field-label">Tower &amp; Flat</span><strong>${esc(insp.tower)} - Flat ${esc(insp.flatNo)}</strong></div>
          <div><span class="field-label">Flat Progress</span><strong>${stats.filled} / ${stats.total}</strong> (YES: ${stats.yes}, NO: ${stats.no}, N/A: ${stats.na})</div>
        </div>
      </div>
    `;

    // Locations Strip (NO Dropdown — all locations shown above as tiles)
    html += `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">1. Select Location (Parallel Workspace — ${esc(insp.unitType)})</h3>
          <span class="muted">Click any location tile above to inspect in parallel</span>
        </div>

        <div class="location-strip">
          ${unitChecklist
            .map((loc) => {
              const p = getLocationProgress(insp, loc);
              const st = Store.getLocationState(insp, loc.id).status;
              const badgeIcon = st === "APPROVED" ? "✓" : st === "RECTIFIED_FOR_QA" ? "⏳" : st === "ANOMALIES_SENT_TO_SITE" ? "↩" : p.complete ? "●" : "";
              return `<button class="loc-chip ${loc.id === selectedLoc?.id ? "active" : ""} ${st === "APPROVED" ? "completed" : ""}" data-loc-chip="${esc(loc.id)}">
                ${badgeIcon} ${esc(loc.name)} (${p.filled}/${p.total})
              </button>`;
            })
            .join("")}
        </div>

        <div style="margin-top:14px; display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between;">
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <button class="btn btn-success" id="btn-all-yes" ${!hasLocPhoto || isLocLocked ? "disabled" : ""}>
              ✓ All YES (All OK, No Concerns)
            </button>
            <button class="btn btn-warning" id="btn-raise-concern" ${!hasLocPhoto || isLocLocked ? "disabled" : ""}>
              ⚠ Raise Concern
            </button>
          </div>
          <span class="status-pill status-${esc(locState.status)}">${esc(locState.status)}</span>
        </div>
    `;

    // Mandatory Live Photo Gate
    if (selectedLoc) {
      if (!hasLocPhoto) {
        html += `
          <div class="photo-gate">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
              <div>
                <strong>Mandatory Live Photo Required for "${esc(selectedLoc.name)}"</strong>
                <div class="muted">Capture a live photo of this location to unlock <strong>All YES</strong> and <strong>Raise Concern</strong>.</div>
              </div>
              <button class="btn btn-warning" id="btn-capture-loc-photo" ${isLocLocked ? "disabled" : ""}>
                📷 Capture Live Location Photo
              </button>
            </div>
          </div>
        `;
      } else {
        const lp = insp.locationPhotos[selectedLoc.id];
        html += `
          <div class="photo-verified-box">
            <img src="${lp.dataUrl}" class="thumb-img" data-lightbox-title="Location: ${esc(selectedLoc.name)}" />
            <div style="flex:1;">
              <div style="font-weight:700; color:var(--success);">✓ Location Live Photo Captured (${esc(selectedLoc.name)})</div>
              <div class="muted">Captured at: ${esc(lp.timestamp)} | Questions: ${locProgress.filled}/${locProgress.total} (YES: ${locProgress.yes}, NO: ${locProgress.no}, N/A: ${locProgress.na})</div>
            </div>
            ${!isLocLocked ? `<button class="btn btn-outline btn-sm" id="btn-retake-loc-photo">Retake Photo</button>` : ""}
          </div>
        `;
      }
    }

    html += `</div>`;

    if (isWaitingSite) {
      html += `
        <div class="alert alert-warn">
          Anomalies for <strong>${esc(selectedLoc?.name)}</strong> have been sent to <strong>Site Representative</strong> for rectification.
        </div>
      `;
    } else if (isLocApproved) {
      html += `
        <div class="alert alert-success">
          Location <strong>${esc(selectedLoc?.name)}</strong> is <strong>APPROVED</strong>.
        </div>
      `;
    } else if (isRectifiedReview) {
      html += `
        <div class="alert alert-info">
          <strong>Rectifications Submitted by Site Representative:</strong> Review the rectified anomalies below. Click <strong>Approve</strong> or mark <strong>NO</strong> again to return.
        </div>
      `;
    }

    // Iterative Raise Concern Questionnaire (only NO & N/A options, + Concern, and Close, Rest All Are OK)
    if (selectedLoc && hasLocPhoto && (ui.showQuestionnaire || isRectifiedReview)) {
      const locPts = getLocPoints(selectedLoc);
      const raisedPts = locPts.filter(({ pt }) => {
        const r = insp.responses[pt.id];
        return r && (r.value === "NO" || r.value === "NA" || r.siteRectified);
      });

      const raisedIds = new Set(raisedPts.map((x) => x.pt.id));
      const remainingPts = locPts.filter(({ pt }) => !raisedIds.has(pt.id));

      const params = [...new Set(remainingPts.map((x) => x.item.name))];
      const defectCats = [
        ...new Set(
          remainingPts
            .filter((x) => ui.paramFilter === "ALL" || x.item.name === ui.paramFilter)
            .map((x) => x.pt.defectCategory)
            .filter(Boolean)
        )
      ];
      if (ui.defectFilter !== "ALL" && !defectCats.includes(ui.defectFilter)) {
        ui.defectFilter = "ALL";
      }
      const dropdownPts = remainingPts.filter(({ item, pt }) => {
        if (ui.paramFilter !== "ALL" && item.name !== ui.paramFilter) return false;
        if (ui.defectFilter !== "ALL" && pt.defectCategory !== ui.defectFilter) return false;
        return true;
      });

      const pendingItem = dropdownPts.find((x) => x.pt.id === ui.pendingConcernPtId) || null;

      html += `
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">${esc(selectedLoc.name)} — Raise Concern Questionnaire</h3>
              <div class="muted">Select a question, mark <strong>NO</strong> or <strong>N/A</strong>, click <strong>+ Concern</strong> for more, or click <strong>Close, Rest All Are OK</strong> to mark remaining as YES.</div>
            </div>
            <span class="status-pill status-PENDING">${raisedPts.length} Concern(s) Raised | ${remainingPts.length} Remaining</span>
          </div>
      `;

      // Render raised concerns (NO / NA / Rectified)
      if (raisedPts.length > 0) {
        raisedPts.forEach(({ item, pt }) => {
          html += renderConcernCard(insp, selectedLoc, item, pt, isLocLocked, isRectifiedReview);
        });
      } else {
        html += `<div class="muted" style="margin-bottom:12px;">No concerns raised yet for ${esc(selectedLoc.name)}. Select a question below to raise a concern.</div>`;
      }

      // Active "+ Concern" Question Picker Dropdown
      if (!isLocLocked && ui.addingConcern) {
        if (remainingPts.length === 0) {
          html += `<div class="alert alert-info">All ${locPts.length} questions in ${esc(selectedLoc.name)} have been addressed.</div>`;
        } else {
          html += `
            <div class="photo-gate" style="border-color:#3b82f6; background:#eff6ff;">
              <div style="font-weight:700; margin-bottom:8px;">Select Question to Raise Concern (${remainingPts.length} Remaining Questions)</div>
              <div class="grid-2" style="margin-bottom:10px;">
                <div>
                  <label class="field-label">Filter by Parameter (Excel)</label>
                  <select id="qa-param-filter">
                    <option value="ALL">All Parameters (${remainingPts.length})</option>
                    ${params.map((p) => `<option value="${esc(p)}" ${ui.paramFilter === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
                  </select>
                </div>
                <div>
                  <label class="field-label">Filter by Defect Category (Excel)</label>
                  <select id="qa-defect-filter">
                    <option value="ALL">All Defect Categories</option>
                    ${defectCats.map((d) => `<option value="${esc(d)}" ${ui.defectFilter === d ? "selected" : ""}>${esc(d)}</option>`).join("")}
                  </select>
                </div>
              </div>
              <label class="field-label">Select Question (${dropdownPts.length} matching)</label>
              <select id="qa-concern-q-select">
                <option value="">-- Choose a question to raise concern --</option>
                ${dropdownPts
                  .map(
                    ({ pt }) =>
                      `<option value="${esc(pt.id)}" ${pt.id === ui.pendingConcernPtId ? "selected" : ""}>#${pt.sno} [${esc(
                        pt.parameter
                      )} • ${esc(pt.defectCategory)}] ${esc(pt.text)}</option>`
                  )
                  .join("")}
              </select>
              ${
                pendingItem
                  ? `<div class="point-row" style="margin-top:12px; margin-bottom:0;">
                      <div class="point-top">
                        <div class="point-text">
                          <div class="tag-row">
                            <span class="tag-param">Parameter: ${esc(pendingItem.pt.parameter)}</span>
                            <span class="tag-defect">Defect Category: ${esc(pendingItem.pt.defectCategory)}</span>
                          </div>
                          <span class="sno-badge">#${pendingItem.pt.sno}</span>
                          ${esc(pendingItem.pt.text)}
                        </div>
                        <div class="toggle-group">
                          <button class="toggle-btn" data-pick-ans="NO" data-pt="${esc(pendingItem.pt.id)}">NO</button>
                          <button class="toggle-btn" data-pick-ans="NA" data-pt="${esc(pendingItem.pt.id)}">N/A</button>
                        </div>
                      </div>
                    </div>`
                  : ""
              }
            </div>
          `;
        }
      }

      // "+ Concern" and "Close, Rest All Are OK" action tiles
      if (!isLocLocked) {
        html += `
          <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:14px; padding-top:12px; border-top:1px solid var(--border);">
            <button class="btn btn-outline" id="btn-add-more-concern" ${remainingPts.length === 0 ? "disabled" : ""}>
              + Concern (Select Another Question)
            </button>
            <button class="btn btn-success" id="btn-close-rest-ok">
              ✓ Close, Rest All Are OK (Fill Remaining ${remainingPts.length} as YES)
            </button>
          </div>
        `;
      }

      html += `</div>`;
    }

    // Sticky Bottom Action Bar
    html += `
      <div class="sticky-bar">
        <div class="muted">
          <strong>${esc(selectedLoc?.name || "")}</strong> [${esc(locState.status)}] | Filled: <strong>${locProgress.filled}/${locProgress.total}</strong> | Anomalies (NO): <strong>${locProgress.no}</strong>
          ${locState.gpsVerification ? `| GPS: <span style="color:var(--success); font-weight:600;">Verified (${locState.gpsVerification.distanceMeters}m)</span>` : ""}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          ${
            !isLocLocked && selectedLoc
              ? `<button class="btn ${locProgress.no > 0 ? "btn-danger" : "btn-success"}" id="btn-gps-submit">
                   ${locProgress.no > 0 ? `📍 Verify GPS & Send ${locProgress.no} Anomaly(s) to Site Rep` : `📍 Verify GPS & Approve "${esc(selectedLoc.name)}"`}
                 </button>`
              : ""
          }
        </div>
      </div>
    `;

    root.innerHTML = html;
    bindQualityRepEvents(insp, selectedLoc, isLocLocked);
  }

  function renderConcernCard(insp, loc, item, pt, isLocked, isRectifiedReview) {
    const r = insp.responses[pt.id] || {};
    const val = r.value || "";
    const isNo = val === "NO";
    const isNa = val === "NA";
    const missingNoEvidence = isNo && (!r.photos?.length || !(r.comment || "").trim());

    return `
      <div class="point-row ${val ? `is-${val.toLowerCase()}` : ""} ${r.siteRectified ? "is-returned" : ""}" data-point-id="${esc(pt.id)}">
        <div class="point-top">
          <div class="point-text">
            <div class="tag-row">
              <span class="tag-param">Parameter: ${esc(pt.parameter || item.name)}</span>
              ${pt.defectCategory ? `<span class="tag-defect">Defect Category: ${esc(pt.defectCategory)}</span>` : ""}
            </div>
            <span class="sno-badge">#${pt.sno}</span>
            ${esc(pt.text)}
            ${r.siteRectified ? `<span class="status-pill status-RECTIFIED_FOR_QA" style="margin-left:8px;">✓ Rectified by Site Rep</span>` : ""}
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            <div class="toggle-group">
              ${isRectifiedReview ? `<button class="toggle-btn ${val === "YES" ? "selected-YES" : ""}" data-ans="YES" data-pt="${esc(pt.id)}" ${isLocked ? "disabled" : ""}>YES (Approve)</button>` : ""}
              <button class="toggle-btn ${val === "NO" ? "selected-NO" : ""}" data-ans="NO" data-pt="${esc(pt.id)}" ${isLocked ? "disabled" : ""}>NO</button>
              <button class="toggle-btn ${val === "NA" ? "selected-NA" : ""}" data-ans="NA" data-pt="${esc(pt.id)}" ${isLocked ? "disabled" : ""}>N/A</button>
            </div>
            ${!isLocked && !r.siteRectified ? `<button class="btn btn-outline btn-sm" data-clear-concern="${esc(pt.id)}" title="Remove concern">✕</button>` : ""}
          </div>
        </div>

        ${
          r.siteRectified
            ? `<div class="alert alert-info" style="margin-top:10px; margin-bottom:0;">
                <strong>Site Rep Rectification Comment:</strong> ${esc(r.siteRectificationComment || "-")}
                ${
                  r.siteRectificationPhotos?.length
                    ? `<div class="photo-gallery">${r.siteRectificationPhotos
                        .map((ph, idx) => `<img src="${ph.dataUrl}" class="thumb-img" data-lightbox-title="Rectification #${pt.sno} (${idx + 1})" />`)
                        .join("")}</div>`
                    : ""
                }
              </div>`
            : ""
        }

        ${
          isNo
            ? `<div class="point-extra">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                  <strong style="font-size:12px; color:var(--danger);">Mandatory Live Photo(s) &amp; Comment Required for NO</strong>
                  ${
                    !isLocked
                      ? `<button class="btn btn-outline btn-sm" data-add-no-photo="${esc(pt.id)}">📷 + Add Live Photo (${r.photos?.length || 0})</button>`
                      : ""
                  }
                </div>
                ${
                  r.photos?.length
                    ? `<div class="photo-gallery">
                        ${r.photos
                          .map(
                            (ph, idx) => `
                            <div class="photo-item">
                              <img src="${ph.dataUrl}" class="thumb-img" data-lightbox-title="Anomaly #${pt.sno} Photo ${idx + 1}" />
                              ${!isLocked ? `<button class="photo-remove" data-rm-photo="${esc(pt.id)}" data-idx="${idx}">×</button>` : ""}
                            </div>`
                          )
                          .join("")}
                      </div>`
                    : ""
                }
                <div style="margin-top:8px;">
                  <textarea rows="2" placeholder="Mandatory comment describing the anomaly..." data-pt-comment="${esc(pt.id)}" ${
                  isLocked ? "disabled" : ""
                }>${esc(r.comment || "")}</textarea>
                </div>
                ${missingNoEvidence ? `<div style="color:var(--danger); font-size:12px; margin-top:4px;">⚠ Please add at least 1 live photo and a comment.</div>` : ""}
              </div>`
            : ""
        }

        ${
          isNa
            ? `<div class="point-extra">
                <label class="field-label">Optional Comment (N/A)</label>
                <input type="text" placeholder="Optional reason why N/A..." value="${esc(r.comment || "")}" data-pt-comment="${esc(pt.id)}" ${
                isLocked ? "disabled" : ""
              } />
              </div>`
            : ""
        }
      </div>
    `;
  }

  function bindQualityRepEvents(insp, selectedLoc, isLocLocked) {
    document.getElementById("qa-insp-select").onchange = (e) => {
      ui.qaSelectedInspId = e.target.value;
      ui.selectedLocId = "";
      ui.showQuestionnaire = false;
      ui.addingConcern = false;
      ui.pendingConcernPtId = "";
      ui.paramFilter = "ALL";
      ui.defectFilter = "ALL";
      render();
    };

    document.querySelectorAll("[data-loc-chip]").forEach((el) => {
      el.onclick = () => {
        ui.selectedLocId = el.dataset.locChip;
        ui.paramFilter = "ALL";
        ui.defectFilter = "ALL";
        ui.pendingConcernPtId = "";
        render();
      };
    });

    const paramFilterEl = document.getElementById("qa-param-filter");
    if (paramFilterEl) {
      paramFilterEl.onchange = (e) => {
        ui.paramFilter = e.target.value;
        ui.defectFilter = "ALL";
        ui.pendingConcernPtId = "";
        render();
      };
    }

    const defectFilterEl = document.getElementById("qa-defect-filter");
    if (defectFilterEl) {
      defectFilterEl.onchange = (e) => {
        ui.defectFilter = e.target.value;
        ui.pendingConcernPtId = "";
        render();
      };
    }

    const qSelectEl = document.getElementById("qa-concern-q-select");
    if (qSelectEl) {
      qSelectEl.onchange = (e) => {
        ui.pendingConcernPtId = e.target.value;
        render();
      };
    }

    const captureLocBtn = document.getElementById("btn-capture-loc-photo") || document.getElementById("btn-retake-loc-photo");
    if (captureLocBtn && selectedLoc) {
      captureLocBtn.onclick = () => {
        openCameraModal(
          `Mandatory Live Photo — ${selectedLoc.name}`,
          `Capture a live photo of ${selectedLoc.name} (${insp.tower} - Flat ${insp.flatNo}) to unlock All YES & Raise Concern.`,
          `Location: ${selectedLoc.name}`,
          `${insp.tower} - Flat ${insp.flatNo}`,
          (dataUrl) => {
            insp.locationPhotos[selectedLoc.id] = {
              dataUrl,
              timestamp: new Date().toLocaleString()
            };
            save();
            render();
          }
        );
      };
    }

    const allYesBtn = document.getElementById("btn-all-yes");
    if (allYesBtn && selectedLoc && !isLocLocked) {
      allYesBtn.onclick = () => {
        const pts = getLocPoints(selectedLoc);
        const hasNos = pts.some(({ pt }) => insp.responses[pt.id]?.value === "NO");
        if (hasNos && !confirm("This location has NO concerns raised. Reset all questions to YES?")) {
          return;
        }
        pts.forEach(({ pt }) => {
          const existing = insp.responses[pt.id] || { photos: [], comment: "", qaStatus: "PENDING", history: [] };
          existing.value = "YES";
          existing.siteRectified = false;
          insp.responses[pt.id] = existing;
        });
        ui.showQuestionnaire = false;
        ui.addingConcern = false;
        save();
        render();
      };
    }

    const raiseBtn = document.getElementById("btn-raise-concern");
    if (raiseBtn) {
      raiseBtn.onclick = () => {
        ui.showQuestionnaire = true;
        ui.addingConcern = true;
        ui.pendingConcernPtId = "";
        render();
      };
    }

    const addMoreBtn = document.getElementById("btn-add-more-concern");
    if (addMoreBtn) {
      addMoreBtn.onclick = () => {
        ui.addingConcern = true;
        ui.pendingConcernPtId = "";
        render();
      };
    }

    const closeRestBtn = document.getElementById("btn-close-rest-ok");
    if (closeRestBtn && selectedLoc) {
      closeRestBtn.onclick = () => {
        getLocPoints(selectedLoc).forEach(({ pt }) => {
          const existing = insp.responses[pt.id];
          if (!existing || !existing.value) {
            insp.responses[pt.id] = {
              value: "YES",
              photos: [],
              comment: "",
              qaStatus: "PENDING",
              siteRectified: false,
              history: []
            };
          }
        });
        ui.showQuestionnaire = false;
        ui.addingConcern = false;
        ui.pendingConcernPtId = "";
        save();
        render();
      };
    }

    document.querySelectorAll("[data-pick-ans]").forEach((btn) => {
      btn.onclick = () => {
        const ptId = btn.dataset.pt;
        const ans = btn.dataset.pickAns;
        const existing = insp.responses[ptId] || { photos: [], comment: "", qaStatus: "PENDING" };
        existing.value = ans;
        existing.siteRectified = false;
        if (!existing.photos) existing.photos = [];
        insp.responses[ptId] = existing;
        ui.addingConcern = false;
        ui.pendingConcernPtId = "";
        save();
        render();
      };
    });

    document.querySelectorAll("[data-ans]").forEach((btn) => {
      btn.onclick = () => {
        const ptId = btn.dataset.pt;
        const ans = btn.dataset.ans;
        const existing = insp.responses[ptId] || { photos: [], comment: "", qaStatus: "PENDING" };
        existing.value = ans;
        if (ans === "NO") existing.siteRectified = false;
        if (!existing.photos) existing.photos = [];
        insp.responses[ptId] = existing;
        save();
        render();
      };
    });

    document.querySelectorAll("[data-clear-concern]").forEach((btn) => {
      btn.onclick = () => {
        delete insp.responses[btn.dataset.clearConcern];
        save();
        render();
      };
    });

    document.querySelectorAll("[data-add-no-photo]").forEach((btn) => {
      btn.onclick = () => {
        const ptId = btn.dataset.addNoPhoto;
        openCameraModal(
          "Capture Anomaly Live Photo",
          "You can add multiple live photos for this NO anomaly.",
          `Anomaly Photo (${ptId})`,
          `${insp.tower} - Flat ${insp.flatNo}`,
          (dataUrl) => {
            const existing = insp.responses[ptId] || { value: "NO", photos: [], comment: "", qaStatus: "PENDING" };
            existing.photos = existing.photos || [];
            existing.photos.push({ dataUrl, timestamp: new Date().toLocaleString() });
            insp.responses[ptId] = existing;
            save();
            render();
          }
        );
      };
    });

    document.querySelectorAll("[data-rm-photo]").forEach((btn) => {
      btn.onclick = () => {
        const ptId = btn.dataset.rmPhoto;
        const idx = Number(btn.dataset.idx);
        if (insp.responses[ptId]?.photos) {
          insp.responses[ptId].photos.splice(idx, 1);
          save();
          render();
        }
      };
    });

    document.querySelectorAll("[data-pt-comment]").forEach((el) => {
      el.oninput = () => {
        const ptId = el.dataset.ptComment;
        const existing = insp.responses[ptId] || { photos: [], comment: "", qaStatus: "PENDING" };
        existing.comment = el.value;
        insp.responses[ptId] = existing;
        save();
      };
    });

    document.querySelectorAll("[data-lightbox-title]").forEach((img) => {
      img.onclick = () => openPhotoLightbox(img.dataset.lightboxTitle, img.src);
    });

    const gpsSubmitBtn = document.getElementById("btn-gps-submit");
    if (gpsSubmitBtn && selectedLoc) {
      gpsSubmitBtn.onclick = () => openGpsVerificationModal(insp, selectedLoc, "QUALITY_REP");
    }
  }

  function openGpsVerificationModal(insp, loc, actorRole) {
    const lp = getLocationProgress(insp, loc);
    const modal = document.getElementById("gps-modal");
    const body = document.getElementById("gps-modal-body");

    if (actorRole === "QUALITY_REP") {
      if (!insp.locationPhotos[loc.id]) {
        body.innerHTML = `<div class="alert alert-danger">Please capture the mandatory live photo for <strong>${esc(loc.name)}</strong> first.</div>`;
        modal.classList.add("open");
        return;
      }
      if (lp.filled < lp.total) {
        body.innerHTML = `
          <div class="alert alert-danger">
            <strong>${esc(loc.name)} Incomplete:</strong> ${lp.filled} / ${lp.total} questions are validly filled.
            Click <strong>All YES</strong> or click <strong>Close, Rest All Are OK</strong> (and ensure every <strong>NO</strong> has at least 1 live photo &amp; mandatory comment) before submitting.
          </div>
        `;
        modal.classList.add("open");
        return;
      }
    }

    const geo = state.geofence;
    const isQualitySendingAnomalies = actorRole === "QUALITY_REP" && lp.no > 0;
    const isQualityApproving = actorRole === "QUALITY_REP" && lp.no === 0;
    const btnLabel = isQualitySendingAnomalies
      ? `Send ${lp.no} Anomaly(s) to Site Representative →`
      : isQualityApproving
      ? `Approve "${esc(loc.name)}" ✓`
      : `Submit Rectifications for "${esc(loc.name)}" to Quality Representative →`;

    body.innerHTML = `
      <div class="alert alert-info">
        <strong>Location:</strong> ${esc(loc.name)} (${esc(insp.tower)} - Flat ${esc(insp.flatNo)})<br/>
        <strong>Configured Geofence:</strong> ${esc(geo.projectName)} (<code>${geo.lat}, ${geo.lng}</code> | Radius: <strong>${geo.radiusMeters}m</strong>)
      </div>
      <div id="gps-result-box" class="muted" style="margin:12px 0;">Choose live browser GPS or a demo GPS test preset:</div>
      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        <button class="btn btn-primary" id="btn-gps-real">📡 Check Real GPS Location</button>
        <button class="btn btn-success btn-sm" id="btn-gps-sim-in">✓ Simulate Inside Geofence (~35m)</button>
        <button class="btn btn-danger btn-sm" id="btn-gps-sim-out">✕ Simulate Outside Geofence (~1.8km)</button>
      </div>
      <div id="gps-submit-confirm" style="margin-top:14px;"></div>
    `;
    modal.classList.add("open");

    function evaluateCoords(lat, lng, mode) {
      const dist = Store.haversineMeters(lat, lng, geo.lat, geo.lng);
      const inside = dist <= geo.radiusMeters;
      const resBox = document.getElementById("gps-result-box");
      const confirmBox = document.getElementById("gps-submit-confirm");

      if (inside) {
        resBox.innerHTML = `<div class="alert alert-success">✓ <strong>Location Verified!</strong> Coordinates: <code>${lat.toFixed(5)}, ${lng.toFixed(5)}</code> (${dist}m from site center).</div>`;
        confirmBox.innerHTML = `<button class="btn ${isQualitySendingAnomalies ? "btn-danger" : "btn-success"}" id="btn-final-submit-qa" style="width:100%;">${btnLabel}</button>`;
        document.getElementById("btn-final-submit-qa").onclick = () => {
          const locSt = Store.getLocationState(insp, loc.id);
          const nowStr = new Date().toLocaleString();
          locSt.gpsVerification = { lat, lng, distanceMeters: dist, withinGeofence: true, timestamp: nowStr, mode };

          if (isQualitySendingAnomalies) {
            locSt.status = "ANOMALIES_SENT_TO_SITE";
            locSt.submittedAt = nowStr;
            getLocPoints(loc).forEach(({ pt }) => {
              const r = insp.responses[pt.id];
              if (r && r.value === "NO") {
                r.qaStatus = "RETURNED";
                r.siteRectified = false;
              }
            });
            insp.qaHistory.push({
              action: "ANOMALIES_SENT_TO_SITE",
              by: "Quality Representative",
              at: nowStr,
              note: `[${loc.name}] Sent ${lp.no} anomaly(s) to Site Representative (GPS ${dist}m).`
            });
          } else if (isQualityApproving) {
            locSt.status = "APPROVED";
            locSt.approvedAt = nowStr;
            getLocPoints(loc).forEach(({ pt }) => {
              const r = insp.responses[pt.id];
              if (r) r.qaStatus = "APPROVED";
            });
            if (Store.isFlatFullyApproved(insp, getUnitChecklist(insp.unitType))) {
              insp.completionDate = new Date().toISOString().slice(0, 10);
            }
            insp.qaHistory.push({
              action: "LOCATION_APPROVED",
              by: "Quality Representative",
              at: nowStr,
              note: `[${loc.name}] All ${lp.total} checkpoints approved (GPS ${dist}m).`
            });
          } else {
            locSt.status = "RECTIFIED_FOR_QA";
            locSt.submittedAt = nowStr;
            insp.qaHistory.push({
              action: "RECTIFIED_FOR_QA",
              by: "Site Representative",
              at: nowStr,
              note: `[${loc.name}] Rectifications submitted to Quality Representative (GPS ${dist}m).`
            });
          }
          save();
          modal.classList.remove("open");
          render();
        };
      } else {
        resBox.innerHTML = `<div class="alert alert-danger">✕ <strong>Outside Geofence!</strong> You are <strong>${dist}m</strong> away (limit: ${geo.radiusMeters}m). Submission blocked.</div>`;
        confirmBox.innerHTML = "";
      }
    }

    document.getElementById("btn-gps-sim-in").onclick = () => evaluateCoords(geo.lat + 0.0002, geo.lng + 0.0002, "SIMULATED");
    document.getElementById("btn-gps-sim-out").onclick = () => evaluateCoords(geo.lat + 0.015, geo.lng + 0.008, "SIMULATED");
    document.getElementById("btn-gps-real").onclick = () => {
      if (!navigator.geolocation) {
        document.getElementById("gps-result-box").innerHTML = `<div class="alert alert-warn">Geolocation not supported. Use a simulated preset.</div>`;
        return;
      }
      document.getElementById("gps-result-box").textContent = "Acquiring GPS coordinates...";
      navigator.geolocation.getCurrentPosition(
        (pos) => evaluateCoords(pos.coords.latitude, pos.coords.longitude, "REAL"),
        (err) => {
          document.getElementById("gps-result-box").innerHTML = `<div class="alert alert-warn">GPS error (${esc(err.message)}). Use 'Simulate Inside Geofence' to test.</div>`;
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    };
  }

  document.getElementById("gps-close-btn").onclick = () => {
    document.getElementById("gps-modal").classList.remove("open");
  };

  // ================= 2. SITE REPRESENTATIVE VIEW (DECLARATION + ANOMALY RECTIFICATION) =================
  function renderSiteRep(root) {
    const insp = getActiveInspection();
    if (!insp) return;
    const unitChecklist = getUnitChecklist(insp.unitType);
    const stats = getInspectionStats(insp);

    const anomalyLocs = insp.siteDeclared
      ? unitChecklist.filter((loc) => {
          const st = Store.getLocationState(insp, loc.id).status;
          return st === "ANOMALIES_SENT_TO_SITE" || st === "RECTIFIED_FOR_QA" || st === "APPROVED";
        })
      : [];

    if (!ui.qaSelectedLocId || !anomalyLocs.find((l) => l.id === ui.qaSelectedLocId)) {
      const pendingLoc = anomalyLocs.find((l) => Store.getLocationState(insp, l.id).status === "ANOMALIES_SENT_TO_SITE");
      ui.qaSelectedLocId = pendingLoc?.id || anomalyLocs[0]?.id || "";
    }
    const selectedLoc = anomalyLocs.find((l) => l.id === ui.qaSelectedLocId) || null;

    let html = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Site Representative — Work Completion Declaration &amp; Anomaly Rectification</h2>
            <div class="muted">Step 1: Declare &amp; sign that all work is complete to trigger QC inspection. Step 2: Rectify any anomalies sent by QC.</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <select id="site-insp-select" style="width:auto; min-width:250px;">
              ${state.inspections
                .map((i) => {
                  const s = getInspectionStats(i);
                  return `<option value="${esc(i.id)}" ${i.id === insp.id ? "selected" : ""}>${esc(i.tower)} - Flat ${esc(
                    i.flatNo
                  )} (${esc(i.unitType)}) [${i.siteDeclared ? `${s.locsApproved}/${s.totalLocs} Approved` : "Pending Declaration"}]</option>`;
                })
                .join("")}
            </select>
            <button class="btn btn-outline btn-sm" id="btn-new-insp">+ New Flat Inspection</button>
          </div>
        </div>

        <div class="grid-4">
          <div>
            <label class="field-label">Project</label>
            <input type="text" id="hdr-project" value="${esc(insp.project)}" ${insp.siteDeclared ? "disabled" : ""} />
          </div>
          <div>
            <label class="field-label">Unit Type (3 BHK / 4 BHK)</label>
            <select id="hdr-unittype" ${insp.siteDeclared ? "disabled" : ""}>
              <option value="3 BHK" ${insp.unitType === "3 BHK" ? "selected" : ""}>3 BHK (13 Locations)</option>
              <option value="4 BHK" ${insp.unitType === "4 BHK" ? "selected" : ""}>4 BHK (18 Locations)</option>
            </select>
          </div>
          <div>
            <label class="field-label">Tower &amp; Flat No</label>
            <div style="display:flex; gap:6px;">
              <select id="hdr-tower" style="width:55%;" ${insp.siteDeclared ? "disabled" : ""}>
                ${state.towers.map((t) => `<option value="${esc(t)}" ${insp.tower === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
              </select>
              <input type="text" id="hdr-flat" value="${esc(insp.flatNo)}" style="width:45%;" ${insp.siteDeclared ? "disabled" : ""} />
            </div>
          </div>
          <div>
            <label class="field-label">Date &amp; Declaration Status</label>
            <div style="display:flex; gap:8px; align-items:center;">
              <input type="date" id="hdr-date" value="${esc(insp.date)}" ${insp.siteDeclared ? "disabled" : ""} />
              <span class="status-pill ${insp.siteDeclared ? "status-APPROVED" : "status-PENDING"}">${
      insp.siteDeclared ? "Declared" : "Not Declared"
    }</span>
            </div>
          </div>
        </div>
      </div>
    `;

    if (!insp.siteDeclared) {
      html += `
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Work Completion Declaration</h3>
            <span class="status-pill status-PENDING">Required to Trigger QC Inspection</span>
          </div>
          <div class="alert alert-info">
            <strong>Declaration Statement:</strong> "All the civil, finishing, electrical, plumbing, and handover works for <strong>${esc(
              insp.tower
            )} - Flat ${esc(insp.flatNo)} (${esc(insp.unitType)})</strong> are completed. I declare and submit this unit for Quality Representative inspection."
          </div>
          <div class="grid-2" style="margin-bottom:14px;">
            <div>
              <label class="field-label">Site Representative Name / Signature</label>
              <input type="text" id="decl-signature" placeholder="Type your full name as digital signature..." />
            </div>
            <div>
              <label class="field-label">Remarks (Optional)</label>
              <input type="text" id="decl-remarks" placeholder="Any handover readiness remarks..." />
            </div>
          </div>
          <label style="display:inline-flex; align-items:center; gap:8px; font-size:14px; font-weight:600; margin-bottom:14px; cursor:pointer;">
            <input type="checkbox" id="decl-checkbox" />
            I declare that all work is done and sign for Quality Representative inspection.
          </label>
          <div>
            <button class="btn btn-primary" id="btn-declare-submit">✍ Declare, Sign &amp; Submit to QC</button>
          </div>
        </div>
      `;
    } else {
      html += `
        <div class="alert alert-success">
          ✓ <strong>Work Completion Declared &amp; Signed</strong> by <strong>${esc(insp.siteDeclaration?.signature)}</strong> on ${esc(
        insp.siteDeclaration?.declaredAt
      )}. Trigger sent to <strong>Quality Representative</strong> (${stats.locsApproved}/${stats.totalLocs} locations approved).
        </div>
      `;

      if (anomalyLocs.length === 0) {
        html += `<div class="card"><div class="muted">No anomalies have been sent by Quality Representative for this flat yet. Switch to <strong>Quality Representative</strong> to inspect locations.</div></div>`;
      } else if (selectedLoc) {
        const locState = Store.getLocationState(insp, selectedLoc.id);
        const canRectify = locState.status === "ANOMALIES_SENT_TO_SITE";
        const locPts = getLocPoints(selectedLoc);
        const anomalies = locPts.filter(({ pt }) => {
          const r = insp.responses[pt.id];
          return r && (r.value === "NO" || r.qaStatus === "RETURNED" || r.siteRectified);
        });
        const pendingRectifyCount = anomalies.filter(({ pt }) => {
          const r = insp.responses[pt.id];
          return r.value === "NO" && !r.siteRectified;
        }).length;

        html += `
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Anomalies Sent by Quality Representative</h3>
            </div>
            <div class="location-strip" style="margin-bottom:14px;">
              ${anomalyLocs
                .map((loc) => {
                  const st = Store.getLocationState(insp, loc.id).status;
                  return `<button class="loc-chip ${loc.id === selectedLoc.id ? "active" : ""} ${st === "APPROVED" ? "completed" : ""}" data-site-loc="${esc(loc.id)}">
                    ${st === "APPROVED" ? "✓" : st === "RECTIFIED_FOR_QA" ? "⏳" : "↩"} ${esc(loc.name)} [${st}]
                  </button>`;
                })
                .join("")}
            </div>

            ${anomalies
              .map(({ item, pt }) => {
                const r = insp.responses[pt.id];
                const hasRectPhoto = r.siteRectificationPhotos && r.siteRectificationPhotos.length > 0;
                const hasRectComment = (r.siteRectificationComment || "").trim().length > 0;
                const readyToMark = hasRectPhoto && hasRectComment;

                return `
                  <div class="point-row ${r.siteRectified ? "is-yes" : "is-returned"}">
                    <div class="point-top">
                      <div class="point-text">
                        <div class="tag-row">
                          <span class="tag-param">Parameter: ${esc(pt.parameter || item.name)}</span>
                          ${pt.defectCategory ? `<span class="tag-defect">Defect Category: ${esc(pt.defectCategory)}</span>` : ""}
                        </div>
                        <span class="sno-badge">#${pt.sno}</span>
                        ${esc(pt.text)}
                        ${
                          r.siteRectified
                            ? `<span class="status-pill status-APPROVED" style="margin-left:8px;">✓ Rectified</span>`
                            : `<span class="status-pill status-ANOMALIES_SENT_TO_SITE" style="margin-left:8px;">⚠ Anomaly</span>`
                        }
                      </div>
                      ${
                        canRectify
                          ? `<button class="btn ${r.siteRectified ? "btn-outline" : "btn-success"} btn-sm" data-mark-rectified="${esc(pt.id)}" ${
                              !readyToMark && !r.siteRectified ? "disabled" : ""
                            }>${r.siteRectified ? "Undo Rectified" : "✓ Mark Rectified"}</button>`
                          : ""
                      }
                    </div>
                    <div class="qa-feedback-box">
                      <strong>Quality Rep Anomaly Comment:</strong> ${esc(r.comment || "-")}
                      ${
                        r.photos?.length
                          ? `<div class="photo-gallery">${r.photos
                              .map((ph, idx) => `<img src="${ph.dataUrl}" class="thumb-img" data-lightbox-title="QA Anomaly #${pt.sno} (${idx + 1})" />`)
                              .join("")}</div>`
                          : ""
                      }
                    </div>
                    <div class="point-extra">
                      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                        <strong style="font-size:12px;">Site Rep Rectification Photo(s) &amp; Comment</strong>
                        ${
                          canRectify
                            ? `<button class="btn btn-outline btn-sm" data-add-rect-photo="${esc(pt.id)}">📷 + Add Rectification Photo (${
                                r.siteRectificationPhotos?.length || 0
                              })</button>`
                            : ""
                        }
                      </div>
                      ${
                        r.siteRectificationPhotos?.length
                          ? `<div class="photo-gallery">${r.siteRectificationPhotos
                              .map((ph, idx) => `<img src="${ph.dataUrl}" class="thumb-img" data-lightbox-title="Rectification #${pt.sno} (${idx + 1})" />`)
                              .join("")}</div>`
                          : ""
                      }
                      <div style="margin-top:8px;">
                        <textarea rows="2" placeholder="Describe rectification completed..." data-rect-comment="${esc(pt.id)}" ${
                          !canRectify ? "disabled" : ""
                        }>${esc(r.siteRectificationComment || "")}</textarea>
                      </div>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        `;

        if (canRectify) {
          html += `
            <div class="sticky-bar">
              <div class="muted"><strong>${esc(selectedLoc.name)}:</strong> ${pendingRectifyCount} anomaly(s) remaining</div>
              <button class="btn btn-primary" id="btn-site-submit-rect" ${pendingRectifyCount > 0 ? "disabled" : ""}>
                📍 Verify GPS &amp; Submit Rectifications to Quality Rep
              </button>
            </div>
          `;
        }
      }
    }

    root.innerHTML = html;

    document.getElementById("site-insp-select").onchange = (e) => {
      state.activeInspectionId = e.target.value;
      ui.qaSelectedLocId = "";
      save();
      render();
    };
    document.getElementById("btn-new-insp").onclick = () => {
      const flat = prompt("Enter Flat No (e.g., 1503):", "1503");
      if (!flat) return;
      const newInsp = Store.createEmptyInspection(insp.tower, flat.trim(), insp.unitType);
      state.inspections.unshift(newInsp);
      state.activeInspectionId = newInsp.id;
      ui.qaSelectedLocId = "";
      save();
      render();
    };

    if (!insp.siteDeclared) {
      document.getElementById("hdr-project").oninput = (e) => { insp.project = e.target.value; save(); };
      document.getElementById("hdr-unittype").onchange = (e) => { insp.unitType = e.target.value; save(); render(); };
      document.getElementById("hdr-tower").onchange = (e) => { insp.tower = e.target.value; save(); };
      document.getElementById("hdr-flat").oninput = (e) => { insp.flatNo = e.target.value; save(); };
      document.getElementById("hdr-date").onchange = (e) => { insp.date = e.target.value; save(); };

      document.getElementById("btn-declare-submit").onclick = () => {
        const sig = document.getElementById("decl-signature").value.trim();
        const checked = document.getElementById("decl-checkbox").checked;
        const remarks = document.getElementById("decl-remarks").value.trim();
        if (!checked) { alert("Please check the declaration box."); return; }
        if (!sig) { alert("Please enter your name/signature."); return; }
        const nowStr = new Date().toLocaleString();
        insp.siteDeclared = true;
        insp.siteDeclaration = {
          declaredBy: "Site Representative",
          signature: sig,
          remarks,
          declaredAt: nowStr
        };
        insp.qaHistory.push({
          action: "SITE_DECLARED_READY",
          by: sig,
          at: nowStr,
          note: `Declared & signed work completion for ${insp.tower} - Flat ${insp.flatNo} (${insp.unitType}).`
        });
        ui.qaSelectedInspId = insp.id;
        save();
        render();
      };
    } else {
      document.querySelectorAll("[data-site-loc]").forEach((btn) => {
        btn.onclick = () => { ui.qaSelectedLocId = btn.dataset.siteLoc; render(); };
      });
      document.querySelectorAll("[data-lightbox-title]").forEach((img) => {
        img.onclick = () => openPhotoLightbox(img.dataset.lightboxTitle, img.src);
      });

      if (selectedLoc && Store.getLocationState(insp, selectedLoc.id).status === "ANOMALIES_SENT_TO_SITE") {
        document.querySelectorAll("[data-add-rect-photo]").forEach((btn) => {
          btn.onclick = () => {
            const ptId = btn.dataset.addRectPhoto;
            openCameraModal(
              "Capture Rectification Live Photo",
              "Capture live photo evidence of the rectified snag.",
              `Rectified (${ptId})`,
              `${insp.tower} - Flat ${insp.flatNo}`,
              (dataUrl) => {
                const r = insp.responses[ptId];
                r.siteRectificationPhotos = r.siteRectificationPhotos || [];
                r.siteRectificationPhotos.push({ dataUrl, timestamp: new Date().toLocaleString() });
                save();
                render();
              }
            );
          };
        });

        document.querySelectorAll("[data-rect-comment]").forEach((el) => {
          el.oninput = () => {
            const r = insp.responses[el.dataset.rectComment];
            r.siteRectificationComment = el.value;
            if (r.siteRectified && el.value.trim().length === 0) {
              r.siteRectified = false;
              r.value = "NO";
              save();
              render();
              return;
            }
            save();
            const btn = root.querySelector(`[data-mark-rectified="${el.dataset.rectComment}"]`);
            if (btn && !r.siteRectified) {
              btn.disabled = !(r.siteRectificationPhotos?.length > 0 && el.value.trim().length > 0);
            }
          };
        });

        document.querySelectorAll("[data-mark-rectified]").forEach((btn) => {
          btn.onclick = () => {
            const r = insp.responses[btn.dataset.markRectified];
            r.siteRectified = !r.siteRectified;
            r.value = r.siteRectified ? "YES" : "NO";
            save();
            render();
          };
        });

        const submitRectBtn = document.getElementById("btn-site-submit-rect");
        if (submitRectBtn) {
          submitRectBtn.onclick = () => openGpsVerificationModal(insp, selectedLoc, "SITE_REP");
        }
      }
    }
  }

  // ================= 3. TOWER-IN-CHARGE VIEW =================
  function renderTowerInCharge(root) {
    const role = state.roles.find((r) => r.id === "tower_incharge");
    const assigned = role?.assignedTowers || [];
    const visibleInspections = state.inspections.filter((i) => assigned.includes(i.tower));

    let html = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Tower-In-Charge — Assigned Tower Visibility &amp; PDF Download</h2>
            <div class="muted">PDF is generated once <strong>ALL locations</strong> in a flat are approved by Quality Representative.</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <span class="status-pill status-SUBMITTED_TO_QA">Assigned Towers: ${esc(assigned.join(", ") || "None")}</span>
          </div>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Project</th>
                <th>Tower</th>
                <th>Flat No</th>
                <th>Unit Type</th>
                <th>Locations Approved</th>
                <th>PDF Report</th>
              </tr>
            </thead>
            <tbody>
              ${
                visibleInspections.length === 0
                  ? `<tr><td colspan="6" class="muted">No inspections found for your assigned towers.</td></tr>`
                  : visibleInspections
                      .map((i) => {
                        const s = getInspectionStats(i);
                        const ready = s.locsApproved === s.totalLocs && s.totalLocs > 0;
                        return `
                          <tr>
                            <td>${esc(i.project)}</td>
                            <td><strong>${esc(i.tower)}</strong></td>
                            <td>${esc(i.flatNo)}</td>
                            <td>${esc(i.unitType)}</td>
                            <td>
                              <span class="status-pill ${ready ? "status-APPROVED" : "status-PENDING"}">
                                ${s.locsApproved} / ${s.totalLocs} Locations Approved
                              </span>
                            </td>
                            <td>
                              ${
                                ready
                                  ? `<button class="btn btn-primary btn-sm" data-pdf-insp="${esc(i.id)}">📄 Download PDF</button>`
                                  : `<span class="muted">PDF unlocks when all ${s.totalLocs} locations are approved</span>`
                              }
                            </td>
                          </tr>
                        `;
                      })
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    root.innerHTML = html;

    document.querySelectorAll("[data-pdf-insp]").forEach((btn) => {
      btn.onclick = () => {
        const insp = state.inspections.find((i) => i.id === btn.dataset.pdfInsp);
        if (insp) generateAndPrintPdf(insp);
      };
    });
  }

  function generateAndPrintPdf(insp) {
    const unitChecklist = getUnitChecklist(insp.unitType);
    const stats = getInspectionStats(insp);
    const firstLocState = unitChecklist[0] ? Store.getLocationState(insp, unitChecklist[0].id) : {};
    const pdfInsp = {
      ...insp,
      status: "APPROVED",
      approvedAt: firstLocState.approvedAt || new Date().toLocaleString(),
      gpsVerification: firstLocState.gpsVerification || null
    };
    const blob = window.HandoverPdf.generateHandoverPdfBlob(pdfInsp, unitChecklist, stats);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeTower = insp.tower.replace(/\s+/g, "_");
    const safeFlat = insp.flatNo.replace(/[^a-zA-Z0-9_-]/g, "_");
    a.href = url;
    a.download = `AURO_Pearl_${safeTower}_Flat_${safeFlat}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  // ================= 4. QUALITY HEAD VIEW =================
  function renderQualityHead(root) {
    const pending = state.changeRequests.filter((r) => r.status === "PENDING");
    const history = state.changeRequests.filter((r) => r.status !== "PENDING");

    let html = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Quality Head — Checklist Change Approval Queue</h2>
            <div class="muted">Additions or modifications to Checklist Items or Points requested by Site Admin require your approval before going live.</div>
          </div>
          <span class="status-pill status-PENDING">${pending.length} Pending</span>
        </div>

        ${
          pending.length === 0
            ? `<div class="muted">No pending checklist change requests from Site Admin.</div>`
            : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Unit / Location / Item</th>
                      <th>Old Value</th>
                      <th>Proposed New Value</th>
                      <th>Requested</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${pending
                      .map(
                        (req) => `
                        <tr>
                          <td><strong>${esc(req.type)}</strong></td>
                          <td>${esc(req.unitType || "3 BHK")} → ${esc(req.locationName)}${req.itemName ? ` → ${esc(req.itemName)}` : ""}</td>
                          <td class="muted">${esc(req.oldText || "—")}</td>
                          <td><strong>${esc(req.newText)}</strong></td>
                          <td>${esc(req.requestedAt)}</td>
                          <td style="white-space:nowrap;">
                            <button class="btn btn-success btn-sm" data-qh-approve="${esc(req.id)}">✓ Approve</button>
                            <button class="btn btn-danger btn-sm" data-qh-reject="${esc(req.id)}">✕ Reject</button>
                          </td>
                        </tr>`
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>`
        }
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Processed Change Requests (${history.length})</h3></div>
        ${
          history.length === 0
            ? `<div class="muted">No processed requests yet.</div>`
            : `<div class="table-wrap">
                <table>
                  <thead><tr><th>Type</th><th>Unit / Location / Item</th><th>New Value</th><th>Status</th><th>Reviewed At</th></tr></thead>
                  <tbody>
                    ${history
                      .map(
                        (req) => `
                        <tr>
                          <td>${esc(req.type)}</td>
                          <td>${esc(req.unitType || "3 BHK")} → ${esc(req.locationName)}${req.itemName ? ` → ${esc(req.itemName)}` : ""}</td>
                          <td>${esc(req.newText)}</td>
                          <td><span class="status-pill status-${esc(req.status)}">${esc(req.status)}</span></td>
                          <td>${esc(req.reviewedAt)}</td>
                        </tr>`
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;

    root.innerHTML = html;

    document.querySelectorAll("[data-qh-approve]").forEach((btn) => {
      btn.onclick = () => {
        const req = state.changeRequests.find((r) => r.id === btn.dataset.qhApprove);
        if (!req) return;
        applyChecklistChangeRequest(req);
        req.status = "APPROVED";
        req.reviewedAt = new Date().toLocaleString();
        save();
        render();
      };
    });

    document.querySelectorAll("[data-qh-reject]").forEach((btn) => {
      btn.onclick = () => {
        const req = state.changeRequests.find((r) => r.id === btn.dataset.qhReject);
        if (!req) return;
        req.status = "REJECTED";
        req.reviewedAt = new Date().toLocaleString();
        save();
        render();
      };
    });
  }

  function applyChecklistChangeRequest(req) {
    const unitList = getUnitChecklist(req.unitType || "3 BHK");
    const loc = unitList.find((l) => l.id === req.locationId);
    if (!loc) return;
    if (req.type === "ADD_ITEM") {
      loc.items.push({ id: Store.uid("item"), name: req.newText, points: [] });
    } else if (req.type === "EDIT_ITEM") {
      const it = loc.items.find((i) => i.id === req.itemId);
      if (it) it.name = req.newText;
    } else if (req.type === "ADD_POINT") {
      const it = loc.items.find((i) => i.id === req.itemId);
      if (it) {
        const maxSno = unitList.flatMap((l) => getLocPoints(l)).reduce((m, x) => Math.max(m, x.pt.sno), 0);
        it.points.push({ id: Store.uid("cp"), sno: maxSno + 1, parameter: it.name, defectCategory: "Custom", text: req.newText });
      }
    } else if (req.type === "EDIT_POINT") {
      const it = loc.items.find((i) => i.id === req.itemId);
      const pt = it?.points.find((p) => p.id === req.pointId);
      if (pt) pt.text = req.newText;
    }
  }

  // ================= 5. SITE ADMIN VIEW =================
  function renderSiteAdmin(root) {
    const pendingCount = state.changeRequests.filter((r) => r.status === "PENDING").length;
    const unitList = getUnitChecklist(ui.adminUnitType);

    let html = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Site Admin — Configuration &amp; Master Data</h2>
            <div class="muted">Manage Locations, Roles, Geofence, and request Parameter/Question changes (sent to Quality Head for approval).</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <select id="admin-unit-select" style="width:auto;">
              <option value="3 BHK" ${ui.adminUnitType === "3 BHK" ? "selected" : ""}>3 BHK Checklist</option>
              <option value="4 BHK" ${ui.adminUnitType === "4 BHK" ? "selected" : ""}>4 BHK Checklist</option>
            </select>
            ${pendingCount > 0 ? `<span class="status-pill status-PENDING">${pendingCount} Awaiting Quality Head</span>` : ""}
          </div>
        </div>

        <div class="tabs">
          <button class="tab-btn ${ui.adminTab === "locations" ? "active" : ""}" data-admin-tab="locations">Locations</button>
          <button class="tab-btn ${ui.adminTab === "items" ? "active" : ""}" data-admin-tab="items">Name of Items (QH Approval)</button>
          <button class="tab-btn ${ui.adminTab === "points" ? "active" : ""}" data-admin-tab="points">Checklist Points (QH Approval)</button>
          <button class="tab-btn ${ui.adminTab === "roles" ? "active" : ""}" data-admin-tab="roles">Roles &amp; Towers</button>
          <button class="tab-btn ${ui.adminTab === "geofence" ? "active" : ""}" data-admin-tab="geofence">Geofence Config</button>
        </div>
        <div id="admin-tab-content"></div>
      </div>
    `;

    root.innerHTML = html;
    document.getElementById("admin-unit-select").onchange = (e) => {
      ui.adminUnitType = e.target.value;
      ui.adminLocId = "";
      ui.adminItemId = "";
      render();
    };
    document.querySelectorAll("[data-admin-tab]").forEach((btn) => {
      btn.onclick = () => { ui.adminTab = btn.dataset.adminTab; render(); };
    });

    const content = document.getElementById("admin-tab-content");

    if (ui.adminTab === "locations") {
      content.innerHTML = `
        <div style="display:flex; gap:8px; margin-bottom:14px;">
          <input type="text" id="admin-new-loc" placeholder="New Location Name (e.g., Terrace Garden)" />
          <button class="btn btn-primary" id="btn-admin-add-loc">+ Add Location</button>
        </div>
        <table>
          <thead><tr><th>Location Name (${esc(ui.adminUnitType)})</th><th>Parameters</th><th>Questions</th><th>Action</th></tr></thead>
          <tbody>
            ${unitList
              .map(
                (loc) => `
                <tr>
                  <td><strong>${esc(loc.name)}</strong></td>
                  <td>${loc.items.length}</td>
                  <td>${getLocPoints(loc).length}</td>
                  <td><button class="btn btn-outline btn-sm" data-rename-loc="${esc(loc.id)}">Rename</button></td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
      document.getElementById("btn-admin-add-loc").onclick = () => {
        const name = document.getElementById("admin-new-loc").value.trim();
        if (!name) return;
        unitList.push({ id: Store.uid("loc"), name, items: [] });
        save();
        render();
      };
      content.querySelectorAll("[data-rename-loc]").forEach((btn) => {
        btn.onclick = () => {
          const loc = unitList.find((l) => l.id === btn.dataset.renameLoc);
          const next = prompt("Rename Location:", loc.name);
          if (next && next.trim()) {
            loc.name = next.trim();
            save();
            render();
          }
        };
      });
    } else if (ui.adminTab === "items") {
      const loc = unitList.find((l) => l.id === ui.adminLocId) || unitList[0];
      ui.adminLocId = loc?.id || "";
      content.innerHTML = `
        <div class="alert alert-info">Adding or modifying an Item / Parameter name sends an <strong>Approval Request to Quality Head</strong>.</div>
        <div class="grid-2" style="margin-bottom:14px;">
          <div>
            <label class="field-label">Select Location</label>
            <select id="admin-item-loc">
              ${unitList.map((l) => `<option value="${esc(l.id)}" ${l.id === loc?.id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="field-label">Propose New Item / Parameter Name</label>
            <div style="display:flex; gap:8px;">
              <input type="text" id="admin-new-item" placeholder="e.g., Smart Home Panel" />
              <button class="btn btn-primary" id="btn-admin-add-item">Request Add</button>
            </div>
          </div>
        </div>
        <table>
          <thead><tr><th>Item / Parameter</th><th>Checkpoints</th><th>Action</th></tr></thead>
          <tbody>
            ${(loc?.items || [])
              .map(
                (it) => `
                <tr>
                  <td><strong>${esc(it.name)}</strong></td>
                  <td>${it.points.length}</td>
                  <td><button class="btn btn-outline btn-sm" data-edit-item="${esc(it.id)}">Request Rename</button></td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
      document.getElementById("admin-item-loc").onchange = (e) => { ui.adminLocId = e.target.value; render(); };
      document.getElementById("btn-admin-add-item").onclick = () => {
        const name = document.getElementById("admin-new-item").value.trim();
        if (!name || !loc) return;
        state.changeRequests.unshift({
          id: Store.uid("req"),
          type: "ADD_ITEM",
          unitType: ui.adminUnitType,
          locationId: loc.id,
          locationName: loc.name,
          newText: name,
          status: "PENDING",
          requestedAt: new Date().toLocaleString()
        });
        save();
        alert("Request sent to Quality Head for approval!");
        render();
      };
      content.querySelectorAll("[data-edit-item]").forEach((btn) => {
        btn.onclick = () => {
          const it = loc.items.find((i) => i.id === btn.dataset.editItem);
          const next = prompt("Propose new Item Name (requires Quality Head approval):", it.name);
          if (next && next.trim() && next.trim() !== it.name) {
            state.changeRequests.unshift({
              id: Store.uid("req"),
              type: "EDIT_ITEM",
              unitType: ui.adminUnitType,
              locationId: loc.id,
              locationName: loc.name,
              itemId: it.id,
              itemName: it.name,
              oldText: it.name,
              newText: next.trim(),
              status: "PENDING",
              requestedAt: new Date().toLocaleString()
            });
            save();
            alert("Rename request sent to Quality Head!");
            render();
          }
        };
      });
    } else if (ui.adminTab === "points") {
      const loc = unitList.find((l) => l.id === ui.adminLocId) || unitList[0];
      ui.adminLocId = loc?.id || "";
      const item = loc?.items.find((i) => i.id === ui.adminItemId) || loc?.items[0];
      ui.adminItemId = item?.id || "";

      content.innerHTML = `
        <div class="alert alert-info">Adding or modifying Checklist Points sends an <strong>Approval Request to Quality Head</strong>.</div>
        <div class="grid-2" style="margin-bottom:12px;">
          <div>
            <label class="field-label">Location</label>
            <select id="admin-pt-loc">${unitList.map((l) => `<option value="${esc(l.id)}" ${l.id === loc?.id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select>
          </div>
          <div>
            <label class="field-label">Parameter / Item</label>
            <select id="admin-pt-item">${(loc?.items || []).map((i) => `<option value="${esc(i.id)}" ${i.id === item?.id ? "selected" : ""}>${esc(i.name)}</option>`).join("")}</select>
          </div>
        </div>
        <div style="display:flex; gap:8px; margin-bottom:14px;">
          <input type="text" id="admin-new-pt" placeholder="Propose new checklist question..." />
          <button class="btn btn-primary" id="btn-admin-add-pt">Request Add Point</button>
        </div>
        <table>
          <thead><tr><th>S.No</th><th>Checklist Question</th><th>Action</th></tr></thead>
          <tbody>
            ${(item?.points || [])
              .map(
                (pt) => `
                <tr>
                  <td>#${pt.sno}</td>
                  <td>${esc(pt.text)}</td>
                  <td><button class="btn btn-outline btn-sm" data-edit-pt="${esc(pt.id)}">Request Edit</button></td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
      document.getElementById("admin-pt-loc").onchange = (e) => { ui.adminLocId = e.target.value; ui.adminItemId = ""; render(); };
      document.getElementById("admin-pt-item").onchange = (e) => { ui.adminItemId = e.target.value; render(); };
      document.getElementById("btn-admin-add-pt").onclick = () => {
        const text = document.getElementById("admin-new-pt").value.trim();
        if (!text || !loc || !item) return;
        state.changeRequests.unshift({
          id: Store.uid("req"),
          type: "ADD_POINT",
          unitType: ui.adminUnitType,
          locationId: loc.id,
          locationName: loc.name,
          itemId: item.id,
          itemName: item.name,
          newText: text,
          status: "PENDING",
          requestedAt: new Date().toLocaleString()
        });
        save();
        alert("Checklist point addition sent to Quality Head!");
        render();
      };
      content.querySelectorAll("[data-edit-pt]").forEach((btn) => {
        btn.onclick = () => {
          const pt = item.points.find((p) => p.id === btn.dataset.editPt);
          const next = prompt("Propose updated checklist question (requires Quality Head approval):", pt.text);
          if (next && next.trim() && next.trim() !== pt.text) {
            state.changeRequests.unshift({
              id: Store.uid("req"),
              type: "EDIT_POINT",
              unitType: ui.adminUnitType,
              locationId: loc.id,
              locationName: loc.name,
              itemId: item.id,
              itemName: item.name,
              pointId: pt.id,
              oldText: pt.text,
              newText: next.trim(),
              status: "PENDING",
              requestedAt: new Date().toLocaleString()
            });
            save();
            alert("Checklist point edit sent to Quality Head!");
            render();
          }
        };
      });
    } else if (ui.adminTab === "roles") {
      const ticRole = state.roles.find((r) => r.id === "tower_incharge");
      content.innerHTML = `
        <div class="grid-2" style="margin-bottom:14px;">
          <div>
            <label class="field-label">Add New Custom Role</label>
            <div style="display:flex; gap:8px;">
              <input type="text" id="admin-new-role" placeholder="e.g., Project Director" />
              <button class="btn btn-primary" id="btn-admin-add-role">+ Add Role</button>
            </div>
          </div>
          <div>
            <label class="field-label">Tower-In-Charge Assigned Towers</label>
            <div style="display:flex; gap:12px; padding-top:6px;">
              ${state.towers
                .map(
                  (t) => `<label style="display:inline-flex; align-items:center; gap:5px; font-size:13px;">
                    <input type="checkbox" data-tic-tower="${esc(t)}" ${(ticRole?.assignedTowers || []).includes(t) ? "checked" : ""} /> ${esc(t)}
                  </label>`
                )
                .join("")}
            </div>
          </div>
        </div>
        <table>
          <thead><tr><th>Role Name</th><th>Description</th><th>Action</th></tr></thead>
          <tbody>
            ${state.roles
              .map(
                (r) => `
                <tr>
                  <td><strong>${esc(r.name)}</strong></td>
                  <td class="muted">${esc(r.description)}</td>
                  <td><button class="btn btn-outline btn-sm" data-rename-role="${esc(r.id)}">Modify</button></td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
      document.getElementById("btn-admin-add-role").onclick = () => {
        const name = document.getElementById("admin-new-role").value.trim();
        if (!name) return;
        state.roles.push({
          id: Store.uid("role"),
          name,
          code: name.toUpperCase().replace(/\s+/g, "_"),
          description: "Custom role added by Site Admin",
          builtIn: false
        });
        save();
        render();
      };
      content.querySelectorAll("[data-rename-role]").forEach((btn) => {
        btn.onclick = () => {
          const r = state.roles.find((x) => x.id === btn.dataset.renameRole);
          const next = prompt("Modify Role Name:", r.name);
          if (next && next.trim()) {
            r.name = next.trim();
            save();
            render();
          }
        };
      });
      content.querySelectorAll("[data-tic-tower]").forEach((cb) => {
        cb.onchange = () => {
          const t = cb.dataset.ticTower;
          ticRole.assignedTowers = ticRole.assignedTowers || [];
          if (cb.checked && !ticRole.assignedTowers.includes(t)) ticRole.assignedTowers.push(t);
          if (!cb.checked) ticRole.assignedTowers = ticRole.assignedTowers.filter((x) => x !== t);
          save();
        };
      });
    } else if (ui.adminTab === "geofence") {
      const g = state.geofence;
      content.innerHTML = `
        <div class="grid-2">
          <div>
            <label class="field-label">Project Name</label>
            <input type="text" id="geo-name" value="${esc(g.projectName)}" />
          </div>
          <div>
            <label class="field-label">Allowed Radius (meters)</label>
            <input type="number" id="geo-radius" value="${esc(g.radiusMeters)}" min="10" max="10000" />
          </div>
          <div>
            <label class="field-label">Target Latitude</label>
            <input type="number" step="0.0001" id="geo-lat" value="${esc(g.lat)}" />
          </div>
          <div>
            <label class="field-label">Target Longitude</label>
            <input type="number" step="0.0001" id="geo-lng" value="${esc(g.lng)}" />
          </div>
        </div>
        <div style="margin-top:14px;">
          <button class="btn btn-primary" id="btn-save-geo">Save Geofence Configuration</button>
        </div>
      `;
      document.getElementById("btn-save-geo").onclick = () => {
        state.geofence.projectName = document.getElementById("geo-name").value.trim() || "Auro Realty - Pearl";
        state.geofence.radiusMeters = Number(document.getElementById("geo-radius").value) || 250;
        state.geofence.lat = Number(document.getElementById("geo-lat").value) || 17.4435;
        state.geofence.lng = Number(document.getElementById("geo-lng").value) || 78.3772;
        save();
        alert("Geofence configuration saved!");
        render();
      };
    }
  }

  function render() {
    renderTopbar();
    const root = document.getElementById("main-app");
    const roleId = state.activeRoleId;

    if (roleId === "site_rep") renderSiteRep(root);
    else if (roleId === "quality_rep") renderQualityRep(root);
    else if (roleId === "tower_incharge") renderTowerInCharge(root);
    else if (roleId === "quality_head") renderQualityHead(root);
    else if (roleId === "site_admin") renderSiteAdmin(root);
    else {
      const custom = state.roles.find((r) => r.id === roleId);
      root.innerHTML = `<div class="card"><h2 class="card-title">${esc(custom?.name || "Custom Role")}</h2><p class="muted">${esc(
        custom?.description || ""
      )}</p></div>`;
    }
  }

  render();
})();
