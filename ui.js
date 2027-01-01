// UI Controller for AURO REALTY - Pearl Handover Demo
(function () {
  const Store = window.HandoverStore;
  let state = Store.loadState();

  let ui = {
    selectedLocId: "",
    showQuestionnaire: false,
    addingConcern: false,
    pendingConcernPtId: "",
    paramFilter: "ALL",
    defectFilter: "ALL",
    qaSelectedInspId: null,
    siteLocId: "",
    ticTradeFilter: "ALL",
    adminTab: "locations", // locations | points | roles | geofence
    adminUnitType: "3 BHK",
    adminLocId: "",
    adminItemId: "",
    cameraCallback: null,
    cameraStream: null,
    cameraLabel: "",
    cameraSublabel: "",
    sigHasStroke: false,
    sigDataUrl: null,
    saveError: null,
    dashPage: 1,
    dashSearch: "",
    siteSnagFilter: "ALL",
    qcReinspectFilter: "ALL"
  };

  let timerInterval = null;

  function formatTimer(startIso) {
    if (!startIso) return "00:00:00";
    const sec = Math.max(0, Math.floor((Date.now() - new Date(startIso).getTime()) / 1000));
    const h = String(Math.floor(sec / 3600)).padStart(2, "0");
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${h}:${m}:${s}`;
  }

  function startLiveTimerTick() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (document.querySelectorAll("[data-live-timer]").length === 0) return;
    timerInterval = setInterval(() => {
      const els = document.querySelectorAll("[data-live-timer]");
      if (els.length === 0) { clearInterval(timerInterval); timerInterval = null; return; }
      els.forEach((el) => {
        el.textContent = formatTimer(el.dataset.liveTimer);
      });
    }, 1000);
  }

  function save() {
    const res = Store.saveState(state);
    ui.saveError = res && !res.ok ? (res.error || "LocalStorage quota exceeded. Please export a JSON backup.") : null;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function xmlEsc(str) {
    return esc(String(str ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, " "));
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

  function getFlatChecklist(insp) {
    return Store.getInspChecklist(state, insp);
  }

  function getLocPoints(loc) {
    const list = [];
    (loc?.items || []).forEach((item) => {
      (item.points || []).forEach((pt) => list.push({ loc, item, pt }));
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

  function getLocationProgress(insp, loc, track) {
    let total = 0, filled = 0, yes = 0, no = 0, na = 0;
    (loc?.items || []).forEach((item) => {
      (item.points || []).forEach((pt) => {
        total++;
        const r = insp.responses[Store.getRespKey(track, pt.id)];
        if (isPointValidFilled(r)) filled++;
        if (r?.value === "YES") yes++;
        if (r?.value === "NO") no++;
        if (r?.value === "NA") na++;
      });
    });
    return { total, filled, yes, no, na, complete: total > 0 && filled === total };
  }

  function getTrackStats(insp, track) {
    const unitLocs = getFlatChecklist(insp);
    let total = 0, filled = 0, yes = 0, no = 0, na = 0, deferred = 0, locsApproved = 0;
    unitLocs.forEach((loc) => {
      if (Store.getTrackState(insp, loc.id, track).status === "APPROVED") locsApproved++;
      const lp = getLocationProgress(insp, loc, track);
      total += lp.total;
      filled += lp.filled;
      yes += lp.yes;
      no += lp.no;
      na += lp.na;
      (loc?.items || []).forEach((it) => (it.points || []).forEach((pt) => {
        if (insp.responses[Store.getRespKey(track, pt.id)]?.value === "DEFERRED") deferred++;
      }));
    });
    return { total, filled, yes, no, na, deferred, locsApproved, totalLocs: unitLocs.length };
  }

  function getInspectionStats(insp) {
    const civil = getTrackStats(insp, "civil");
    const mep = getTrackStats(insp, "mep");
    return {
      civil,
      mep,
      totalLocs: civil.totalLocs,
      bothApprovedLocs: getFlatChecklist(insp).filter(
        (l) => Store.getTrackState(insp, l.id, "civil").status === "APPROVED" && Store.getTrackState(insp, l.id, "mep").status === "APPROVED"
      ).length
    };
  }

  // ================= LIVE CAMERA MODAL (NO GALLERY UPLOAD) =================
  function openCameraModal(title, desc, simLabel, simSublabel, onCapture) {
    ui.cameraCallback = onCapture;
    ui.cameraLabel = simLabel;
    ui.cameraSublabel = simSublabel;
    document.getElementById("camera-modal-title").textContent = title;
    document.getElementById("camera-modal-desc").textContent = desc + " (Live Camera Capture only — gallery uploads disabled)";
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
          errEl.textContent = "Live webcam unavailable in this browser. Use 'Simulate Live Photo (Demo)' to capture a timestamped live camera frame.";
          errEl.style.display = "block";
        });
    } else {
      errEl.textContent = "Camera API unavailable. Use 'Simulate Live Photo (Demo)' below.";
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
    ctx.fillStyle = "rgba(15,23,42,0.75)";
    ctx.fillRect(10, canvas.height - 30, 270, 20);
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
    let civilBadge = 0, mepBadge = 0, siteBadge = 0;

    state.inspections.forEach((insp) => {
      if (!insp.siteDeclared) {
        siteBadge++;
      } else {
        const locs = getFlatChecklist(insp);
        if (locs.some((l) => ["DRAFT", "RECTIFIED_FOR_QA"].includes(Store.getTrackState(insp, l.id, "civil").status))) civilBadge++;
        if (locs.some((l) => ["DRAFT", "RECTIFIED_FOR_QA"].includes(Store.getTrackState(insp, l.id, "mep").status))) mepBadge++;
        locs.forEach((l) => {
          if (Store.getTrackState(insp, l.id, "civil").status === "ANOMALIES_SENT_TO_SITE") siteBadge++;
          if (Store.getTrackState(insp, l.id, "mep").status === "ANOMALIES_SENT_TO_SITE") siteBadge++;
        });
      }
    });
    const qhPending = state.changeRequests.filter((r) => r.status === "PENDING").length;

    switcher.innerHTML = state.roles
      .map((r) => {
        let badge = "";
        if (r.id === "site_rep" && siteBadge > 0) badge = `<span class="badge-count">${siteBadge}</span>`;
        if (r.id === "civil_qc" && civilBadge > 0) badge = `<span class="badge-count">${civilBadge}</span>`;
        if (r.id === "mep_qc" && mepBadge > 0) badge = `<span class="badge-count">${mepBadge}</span>`;
        if (r.id === "quality_head" && qhPending > 0) badge = `<span class="badge-count">${qhPending}</span>`;
        return `<button class="role-btn ${state.activeRoleId === r.id ? "active" : ""}" data-role-id="${esc(r.id)}">${esc(r.name)}${badge}</button>`;
      })
      .join("");

    switcher.querySelectorAll(".role-btn").forEach((btn) => {
      btn.onclick = () => {
        state.activeRoleId = btn.dataset.roleId;
        ui.selectedLocId = "";
        ui.showQuestionnaire = false;
        ui.addingConcern = false;
        ui.pendingConcernPtId = "";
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
      ui.siteLocId = "";
      ui.sigHasStroke = false;
      ui.sigDataUrl = null;
      render();
    }
  };

  // ================= 1. SITE REPRESENTATIVE VIEW (5-LEVEL HIERARCHY + SIGNATURE PAD + RECTIFICATION) =================
  function renderSiteRep(root) {
    const insp = getActiveInspection();
    if (!insp) return;
    const unitChecklist = getFlatChecklist(insp);
    const stats = getInspectionStats(insp);

    const floorFlats = state.flatsByFloor[insp.floor] || ["1401", "1402", "1403", "1404"];
    if (!floorFlats.includes(insp.flatNo)) floorFlats.unshift(insp.flatNo);

    // Collect locations with anomalies in EITHER Civil or MEP track
    const anomalyEntries = [];
    if (insp.siteDeclared) {
      unitChecklist.forEach((loc) => {
        ["civil", "mep"].forEach((track) => {
          const st = Store.getTrackState(insp, loc.id, track).status;
          if (st === "ANOMALIES_SENT_TO_SITE" || st === "RECTIFIED_FOR_QA" || st === "APPROVED") {
            const hasSnags = getLocPoints(loc).some(({ pt }) => {
              const r = insp.responses[Store.getRespKey(track, pt.id)];
              return r && (r.value === "NO" || r.hadAnomaly || r.siteRectified);
            });
            if (st === "ANOMALIES_SENT_TO_SITE" || hasSnags) {
              anomalyEntries.push({ key: `${track}_${loc.id}`, track, loc, status: st });
            }
          }
        });
      });
    }

    if (!ui.siteLocId || !anomalyEntries.find((e) => e.key === ui.siteLocId)) {
      const pending = anomalyEntries.find((e) => e.status === "ANOMALIES_SENT_TO_SITE");
      ui.siteLocId = pending?.key || anomalyEntries[0]?.key || "";
    }
    const activeEntry = anomalyEntries.find((e) => e.key === ui.siteLocId) || null;

    let html = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Site Representative — Declaration &amp; Anomaly Rectification</h2>
            <div class="muted">Select 5-level location hierarchy, sign digitally to trigger Civil QC &amp; MEP QC in parallel, and rectify raised snags.</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <select id="site-insp-select" style="width:auto; min-width:260px;">
              ${state.inspections
                .map((i) => {
                  const s = getInspectionStats(i);
                  return `<option value="${esc(i.id)}" ${i.id === insp.id ? "selected" : ""}>${esc(i.tower)} | ${esc(i.floor)} | Flat ${esc(
                    i.flatNo
                  )} (${esc(i.unitType)}) [${i.siteDeclared ? `C:${s.civil.locsApproved}/${s.totalLocs} M:${s.mep.locsApproved}/${s.totalLocs}` : "Pending Declaration"}]</option>`;
                })
                .join("")}
            </select>
            <button class="btn btn-outline btn-sm" id="btn-new-insp">+ New Flat Inspection</button>
          </div>
        </div>

        <div class="grid-4" style="grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));">
          <div>
            <label class="field-label">1. Project <span class="req-star">*</span></label>
            <select id="hdr-project" ${insp.siteDeclared ? "disabled" : ""}>
              ${state.projects.map((p) => `<option value="${esc(p)}" ${insp.project === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="field-label">2. Unit Type <span class="req-star">*</span></label>
            <select id="hdr-unittype" ${insp.siteDeclared ? "disabled" : ""}>
              ${Object.keys(state.checklists)
                .map((ut) => `<option value="${esc(ut)}" ${insp.unitType === ut ? "selected" : ""}>${esc(ut)} (${getUnitChecklist(ut).length} Rooms)</option>`)
                .join("")}
            </select>
          </div>
          <div>
            <label class="field-label">3. Tower <span class="req-star">*</span></label>
            <select id="hdr-tower" ${insp.siteDeclared ? "disabled" : ""}>
              ${state.towers.map((t) => `<option value="${esc(t)}" ${insp.tower === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="field-label">4. Floor <span class="req-star">*</span></label>
            <select id="hdr-floor" ${insp.siteDeclared ? "disabled" : ""}>
              ${state.floors.map((f) => `<option value="${esc(f)}" ${insp.floor === f ? "selected" : ""}>${esc(f)}</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="field-label">5. Flat Number <span class="req-star">*</span></label>
            <select id="hdr-flat" ${insp.siteDeclared ? "disabled" : ""}>
              ${floorFlats.map((fl) => `<option value="${esc(fl)}" ${insp.flatNo === fl ? "selected" : ""}>Flat ${esc(fl)}</option>`).join("")}
            </select>
          </div>
        </div>
      </div>
    `;

    if (!insp.siteDeclared) {
      html += `
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Initiator Declaration &amp; Digital Sign-Off</h3>
            <span class="status-pill status-PENDING">Triggers Civil QC + MEP QC in Parallel</span>
          </div>
          <div class="alert alert-info">
            "All civil, finishing, and MEP works for <strong>${esc(insp.project)} → ${esc(insp.unitType)} → ${esc(insp.tower)} → ${esc(
        insp.floor
      )} → Flat ${esc(insp.flatNo)}</strong> are completed. I declare and submit this unit for parallel Civil &amp; MEP Quality Inspection."
          </div>
          <div class="grid-2" style="margin-bottom:14px;">
            <div>
              <label class="field-label">Site Representative Name <span class="req-star">*</span></label>
              <input type="text" id="decl-name" placeholder="Enter your full name..." />
              <label class="field-label" style="margin-top:10px;">Digital Signature Pad <span class="req-star">*</span></label>
              <div class="sig-pad-wrap">
                <canvas id="sig-canvas" class="sig-pad" width="460" height="130"></canvas>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px;">
                  <span class="muted" style="font-size:11px;">Sign above using mouse or touch</span>
                  <button class="btn btn-outline btn-sm" id="btn-clear-sig" type="button">Clear Signature</button>
                </div>
              </div>
            </div>
            <div>
              <label class="field-label">Initiator Remarks (Optional — e.g., planned exclusions like gas/water meters or VDP)</label>
              <textarea id="decl-remarks" rows="6" placeholder="Optional: Note any planned exclusions (e.g., Gas meter / Video Door Phone to be fixed upon customer arrival)..."></textarea>
            </div>
          </div>
          <label style="display:inline-flex; align-items:center; gap:8px; font-size:14px; font-weight:600; margin-bottom:14px; cursor:pointer;">
            <input type="checkbox" id="decl-checkbox" />
            I declare that all work is complete and submit for parallel Civil &amp; MEP QC inspection. <span class="req-star">*</span>
          </label>
          <div>
            <button class="btn btn-primary" id="btn-declare-submit">✍ Sign &amp; Trigger Civil + MEP QC</button>
          </div>
        </div>
      `;
    } else {
      html += `
        <div class="alert alert-success" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <div>
            ✓ <strong>Declared &amp; Signed</strong> by <strong>${esc(insp.siteDeclaration?.signatureName)}</strong> on ${esc(
        new Date(insp.siteDeclaration?.declaredAt).toLocaleString()
      )}.
            ${insp.siteDeclaration?.remarks ? `<div class="muted">Remarks: ${esc(insp.siteDeclaration.remarks)}</div>` : ""}
            <div>Parallel QC Progress — <strong>Civil QC:</strong> ${stats.civil.locsApproved}/${stats.totalLocs} Locs | <strong>MEP QC:</strong> ${stats.mep.locsApproved}/${stats.totalLocs} Locs</div>
          </div>
          ${
            insp.siteDeclaration?.signatureDataUrl
              ? `<img src="${insp.siteDeclaration.signatureDataUrl}" style="height:46px; background:#fff; border:1px solid #cbd5e1; border-radius:4px; padding:2px;" />`
              : ""
          }
        </div>
      `;

      if (anomalyEntries.length === 0) {
        html += `<div class="card"><div class="muted">No anomalies raised by Civil QC or MEP QC yet. Switch to <strong>Civil QC Representative</strong> or <strong>MEP QC Representative</strong> to start parallel inspections.</div></div>`;
      } else if (activeEntry) {
        const { track, loc, status } = activeEntry;
        const trackLabel = track === "civil" ? "Civil QC" : "MEP QC";
        const canRectify = status === "ANOMALIES_SENT_TO_SITE";
        const anomalies = getLocPoints(loc).filter(({ pt }) => {
          const r = insp.responses[Store.getRespKey(track, pt.id)];
          return r && (r.value === "NO" || r.hadAnomaly || r.siteRectified);
        });
        const pendingCount = anomalies.filter(({ pt }) => {
          const r = insp.responses[Store.getRespKey(track, pt.id)];
          return r.value === "NO" && !r.siteRectified;
        }).length;

        html += `
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Anomalies Sent to Site Representative</h3>
            </div>
            <div class="location-strip" style="margin-bottom:14px;">
              ${anomalyEntries
                .map(
                  (e) => `<button class="loc-chip ${e.key === activeEntry.key ? "active" : ""} ${e.status === "APPROVED" ? "completed" : ""}" data-site-loc="${esc(e.key)}">
                    ${e.status === "APPROVED" ? "✓" : e.status === "RECTIFIED_FOR_QA" ? "⏳" : "↩"} [${e.track.toUpperCase()}] ${esc(e.loc.name)}
                  </button>`
                )
                .join("")}
            </div>

            ${anomalies
              .map(({ item, pt }) => {
                const respKey = Store.getRespKey(track, pt.id);
                const r = insp.responses[respKey];
                const rectStatus = r.siteRectificationStatus || "Rectification Done";
                const needsPhoto = rectStatus === "Rectification Done";
                const hasPhoto = r.siteRectificationPhotos && r.siteRectificationPhotos.length > 0;
                const hasComment = (r.siteRectificationComment || "").trim().length > 0;
                const readyToMark = needsPhoto ? hasPhoto && hasComment : true;

                return `
                  <div class="point-row ${r.siteRectified ? "is-yes" : "is-returned"}">
                    <div class="point-top">
                      <div class="point-text">
                        <div class="tag-row">
                          <span class="tag-param">${trackLabel}</span>
                          <span class="tag-param">Parameter: ${esc(pt.parameter || item.name)}</span>
                          ${pt.defectCategory ? `<span class="tag-defect">Defect: ${esc(pt.defectCategory)}</span>` : ""}
                          <span class="status-pill status-PENDING">R${r.revision || 0}</span>
                        </div>
                        <span class="sno-badge">#${pt.sno}</span>
                        ${esc(pt.text)}
                        ${
                          r.qaStatus === "NOT_COMPLIED"
                            ? `<span class="status-pill status-NOT_COMPLIED" style="margin-left:8px;">Not Complied (R${r.revision})</span>`
                            : ""
                        }
                        ${
                          r.siteRectified
                            ? `<span class="status-pill status-APPROVED" style="margin-left:8px;">✓ ${esc(rectStatus)}</span>`
                            : ""
                        }
                      </div>
                      ${
                        canRectify
                          ? `<button class="btn ${r.siteRectified ? "btn-outline" : "btn-success"} btn-sm" data-mark-rectified="${esc(respKey)}" ${
                              !readyToMark && !r.siteRectified ? "disabled" : ""
                            }>${r.siteRectified ? "Undo" : "✓ Confirm"}</button>`
                          : ""
                      }
                    </div>

                    <div class="qa-feedback-box">
                      <strong>${trackLabel} Anomaly (R${r.revision || 0}):</strong> ${esc(r.comment || "-")}
                      ${r.qaReinspectNote ? `<div><strong>QC Re-Inspection Note:</strong> ${esc(r.qaReinspectNote)}</div>` : ""}
                      ${
                        r.photos?.length
                          ? `<div class="photo-gallery">${r.photos
                              .map((ph, idx) => `<img src="${Store.getPhoto(insp, ph.dataUrl)}" class="thumb-img" data-lightbox-title="${trackLabel} Anomaly #${pt.sno} (${idx + 1})" />`)
                              .join("")}</div>`
                          : ""
                      }
                    </div>

                    <div class="point-extra">
                      <div class="grid-2" style="margin-bottom:8px;">
                        <div>
                          <label class="field-label">Rectification Status <span class="req-star">*</span></label>
                          <select data-rect-status="${esc(respKey)}" ${!canRectify || r.siteRectified ? "disabled" : ""}>
                            <option value="Rectification Done" ${rectStatus === "Rectification Done" ? "selected" : ""}>1. Rectification Done (Photo + Comment Mandatory)</option>
                            <option value="Rectification Done Later" ${rectStatus === "Rectification Done Later" ? "selected" : ""}>2. Rectification Done Later (Bypasses Mandatory Photo)</option>
                          </select>
                        </div>
                        <div style="display:flex; align-items:flex-end; justify-content:flex-end;">
                          ${
                            canRectify && needsPhoto
                              ? `<button class="btn btn-outline btn-sm" data-add-rect-photo="${esc(respKey)}">📷 Capture Live Rectification Photo (${
                                  r.siteRectificationPhotos?.length || 0
                                })</button>`
                              : `<span class="muted">${needsPhoto ? "" : "Photo bypassed (Deferred to possession)"}</span>`
                          }
                        </div>
                      </div>
                      ${
                        r.siteRectificationPhotos?.length
                          ? `<div class="photo-gallery">${r.siteRectificationPhotos
                              .map((ph, idx) => `<img src="${Store.getPhoto(insp, ph.dataUrl)}" class="thumb-img" data-lightbox-title="Rectification #${pt.sno} (${idx + 1})" />`)
                              .join("")}</div>`
                          : ""
                      }
                      <div style="margin-top:8px;">
                        <textarea rows="2" placeholder="${
                          needsPhoto ? "Mandatory comment describing rectification done..." : "Optional note for deferred rectification..."
                        }" data-rect-comment="${esc(respKey)}" ${!canRectify ? "disabled" : ""}>${esc(r.siteRectificationComment || "")}</textarea>
                      </div>
                      ${
                        canRectify && !r.siteRectified && !readyToMark
                          ? `<div style="color:var(--danger); font-size:11px; margin-top:4px;">⚠ Blocker: ${!hasPhoto ? "Missing Live Photo" : ""}${
                              !hasPhoto && !hasComment ? " & " : ""
                            }${!hasComment ? "Missing Comment" : ""}</div>`
                          : ""
                      }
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
              <div class="muted"><strong>[${trackLabel}] ${esc(loc.name)}:</strong> ${pendingCount} snag(s) pending confirmation</div>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button class="btn btn-outline btn-sm" id="btn-site-confirm-ready">✓ Confirm All Ready</button>
                <button class="btn btn-primary" id="btn-site-submit-rect" ${pendingCount > 0 ? "disabled" : ""}>
                  📍 Verify GPS &amp; Submit Rectifications to ${trackLabel}
                </button>
              </div>
            </div>
          `;
        }
      }
    }

    root.innerHTML = html;

    // Bind Site Rep events
    document.getElementById("site-insp-select").onchange = (e) => {
      state.activeInspectionId = e.target.value;
      ui.siteLocId = "";
      ui.sigHasStroke = false;
      ui.sigDataUrl = null;
      save();
      render();
    };
    document.getElementById("btn-new-insp").onclick = () => {
      const floor = insp.floor || "Floor 14";
      const flats = state.flatsByFloor[floor] || ["1401"];
      const flat = prompt("Enter Flat No:", flats[0]);
      if (!flat) return;
      const newInsp = Store.createEmptyInspection(insp.tower, floor, flat.trim(), insp.unitType);
      state.inspections.unshift(newInsp);
      state.activeInspectionId = newInsp.id;
      ui.siteLocId = "";
      ui.sigHasStroke = false;
      ui.sigDataUrl = null;
      save();
      render();
    };

    if (!insp.siteDeclared) {
      document.getElementById("hdr-project").onchange = (e) => { insp.project = e.target.value; save(); };
      document.getElementById("hdr-unittype").onchange = (e) => {
        insp.unitType = e.target.value;
        insp.responses = {};
        insp.locationStates = {};
        insp.locationPhotos = {};
        ui.selectedLocId = "";
        ui.siteLocId = "";
        save();
        render();
      };
      document.getElementById("hdr-tower").onchange = (e) => { insp.tower = e.target.value; save(); render(); };
      document.getElementById("hdr-floor").onchange = (e) => {
        insp.floor = e.target.value;
        insp.flatNo = (state.flatsByFloor[insp.floor] || ["1401"])[0];
        save();
        render();
      };
      document.getElementById("hdr-flat").onchange = (e) => { insp.flatNo = e.target.value; save(); render(); };

      // Digital Signature Pad Setup
      const sigCanvas = document.getElementById("sig-canvas");
      const sigCtx = sigCanvas.getContext("2d");
      sigCtx.strokeStyle = "#0f172a";
      sigCtx.lineWidth = 2.2;
      sigCtx.lineCap = "round";
      let drawing = false;

      function getPos(ev) {
        const rect = sigCanvas.getBoundingClientRect();
        const clientX = ev.touches ? ev.touches[0].clientX : ev.clientX;
        const clientY = ev.touches ? ev.touches[0].clientY : ev.clientY;
        return {
          x: ((clientX - rect.left) / rect.width) * sigCanvas.width,
          y: ((clientY - rect.top) / rect.height) * sigCanvas.height
        };
      }
      function startDraw(ev) {
        drawing = true;
        ui.sigHasStroke = true;
        const p = getPos(ev);
        sigCtx.beginPath();
        sigCtx.moveTo(p.x, p.y);
      }
      function moveDraw(ev) {
        if (!drawing) return;
        if (ev.cancelable) ev.preventDefault();
        const p = getPos(ev);
        sigCtx.lineTo(p.x, p.y);
        sigCtx.stroke();
      }
      function endDraw() {
        if (drawing) {
          drawing = false;
          ui.sigDataUrl = sigCanvas.toDataURL("image/png");
        }
      }

      sigCanvas.addEventListener("mousedown", startDraw);
      sigCanvas.addEventListener("mousemove", moveDraw);
      window.onmouseup = endDraw;
      sigCanvas.addEventListener("touchstart", startDraw, { passive: false });
      sigCanvas.addEventListener("touchmove", moveDraw, { passive: false });
      sigCanvas.addEventListener("touchend", endDraw);

      document.getElementById("btn-clear-sig").onclick = () => {
        sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
        ui.sigHasStroke = false;
        ui.sigDataUrl = null;
      };

      document.getElementById("btn-declare-submit").onclick = () => {
        const name = document.getElementById("decl-name").value.trim();
        const checked = document.getElementById("decl-checkbox").checked;
        const remarks = document.getElementById("decl-remarks").value.trim();
        if (!name) { alert("Please enter Site Representative Name."); return; }
        if (!ui.sigHasStroke) { alert("Please sign in the Digital Signature Pad."); return; }
        if (!checked) { alert("Please check the declaration box."); return; }
        const nowIso = new Date().toISOString();
        insp.siteDeclared = true;
        insp.checklistSnapshot = Store.clone(state.checklists[insp.unitType] || []);
        insp.siteDeclaration = {
          declaredBy: "Site Representative",
          signatureName: name,
          signatureDataUrl: sigCanvas.toDataURL("image/png"),
          remarks,
          declaredAt: nowIso
        };
        insp.qaHistory.push({
          action: "SITE_DECLARED_READY",
          by: name,
          at: new Date().toLocaleString(),
          note: `Declared ${insp.project} | ${insp.unitType} | ${insp.tower} | ${insp.floor} | Flat ${insp.flatNo} ready for Civil & MEP QC.`
        });
        ui.qaSelectedInspId = insp.id;
        save();
        render();
      };
    } else if (activeEntry) {
      document.querySelectorAll("[data-site-loc]").forEach((btn) => {
        btn.onclick = () => { ui.siteLocId = btn.dataset.siteLoc; render(); };
      });
      document.querySelectorAll("[data-lightbox-title]").forEach((img) => {
        img.onclick = () => openPhotoLightbox(img.dataset.lightboxTitle, img.src);
      });

      if (activeEntry.status === "ANOMALIES_SENT_TO_SITE") {
        document.querySelectorAll("[data-rect-status]").forEach((sel) => {
          sel.onchange = () => {
            const r = insp.responses[sel.dataset.rectStatus];
            r.siteRectificationStatus = sel.value;
            save();
            render();
          };
        });

        document.querySelectorAll("[data-add-rect-photo]").forEach((btn) => {
          btn.onclick = () => {
            const key = btn.dataset.addRectPhoto;
            openCameraModal(
              "Capture Live Rectification Photo",
              "Take a live camera photo of the rectified snag.",
              `Rectified (${key})`,
              `${insp.tower} - Flat ${insp.flatNo}`,
              (dataUrl) => {
                const r = insp.responses[key];
                r.siteRectificationPhotos = r.siteRectificationPhotos || [];
                r.siteRectificationPhotos.push({ dataUrl: Store.storePhoto(insp, dataUrl), timestamp: new Date().toLocaleString() });
                save();
                render();
              }
            );
          };
        });

        document.querySelectorAll("[data-rect-comment]").forEach((el) => {
          el.oninput = () => {
            const key = el.dataset.rectComment;
            const r = insp.responses[key];
            r.siteRectificationComment = el.value;
            save();
            const btn = root.querySelector(`[data-mark-rectified="${key}"]`);
            if (btn && !r.siteRectified) {
              const needsPhoto = (r.siteRectificationStatus || "Rectification Done") === "Rectification Done";
              btn.disabled = needsPhoto ? !(r.siteRectificationPhotos?.length > 0 && el.value.trim().length > 0) : false;
            }
          };
        });

        document.querySelectorAll("[data-mark-rectified]").forEach((btn) => {
          btn.onclick = () => {
            const key = btn.dataset.markRectified;
            const r = insp.responses[key];
            if (!r.siteRectificationStatus) r.siteRectificationStatus = "Rectification Done";
            r.siteRectified = !r.siteRectified;
            save();
            render();
          };
        });

        const confirmReadyBtn = document.getElementById("btn-site-confirm-ready");
        if (confirmReadyBtn) {
          confirmReadyBtn.onclick = () => {
            getLocPoints(activeEntry.loc).forEach(({ pt }) => {
              const r = insp.responses[Store.getRespKey(activeEntry.track, pt.id)];
              if (r && r.value === "NO" && !r.siteRectified) {
                const st = r.siteRectificationStatus || "Rectification Done";
                const ok = st === "Rectification Done" ? (r.siteRectificationPhotos?.length > 0 && (r.siteRectificationComment || "").trim().length > 0) : true;
                if (ok) { r.siteRectificationStatus = st; r.siteRectified = true; }
              }
            });
            save();
            render();
          };
        }

        const submitRectBtn = document.getElementById("btn-site-submit-rect");
        if (submitRectBtn) {
          submitRectBtn.onclick = () => openGpsVerificationModal(insp, activeEntry.loc, activeEntry.track, "SITE_REP");
        }
      }
    }
  }

  // ================= 2. PARALLEL QC REPRESENTATIVE VIEW (CIVIL QC & MEP QC) =================
  function renderQcTrack(root, track) {
    const trackTitle = track === "civil" ? "Civil QC Representative" : "MEP QC Representative";
    const declaredFlats = state.inspections.filter((i) => i.siteDeclared);
    if (!ui.qaSelectedInspId || !declaredFlats.find((i) => i.id === ui.qaSelectedInspId)) {
      const firstPending = declaredFlats.find((i) => !Store.isTrackApprovedForFlat(i, getFlatChecklist(i), track));
      ui.qaSelectedInspId = firstPending?.id || declaredFlats[0]?.id || null;
    }

    const insp = declaredFlats.find((i) => i.id === ui.qaSelectedInspId) || null;
    if (!insp) {
      root.innerHTML = `
        <div class="card">
          <div class="card-header"><h2 class="card-title">${trackTitle} — Parallel Inspection</h2></div>
          <div class="alert alert-info">Waiting for <strong>Site Representative</strong> to sign and declare a flat ready for parallel Civil &amp; MEP inspection.</div>
        </div>
      `;
      return;
    }

    const unitChecklist = getFlatChecklist(insp);
    const tStats = getTrackStats(insp, track);
    let selectedLoc = unitChecklist.find((l) => l.id === ui.selectedLocId) || unitChecklist[0];
    if (selectedLoc) ui.selectedLocId = selectedLoc.id;

    const locState = selectedLoc ? Store.getTrackState(insp, selectedLoc.id, track) : { status: "DRAFT" };
    const isLocApproved = locState.status === "APPROVED";
    const isWaitingSite = locState.status === "ANOMALIES_SENT_TO_SITE";
    const isRectifiedReview = locState.status === "RECTIFIED_FOR_QA";
    const isCycleStarted = Boolean(locState.activeStartTimestamp);
    const isLocLocked = isLocApproved || isWaitingSite || !isCycleStarted;
    const revIdx = locState.activeRevisionIndex || 0;
    const locPhotoKey = `${track}_${selectedLoc?.id}`;
    const hasLocPhoto = selectedLoc && Boolean(insp.locationPhotos[locPhotoKey]);
    const lp = selectedLoc ? getLocationProgress(insp, selectedLoc, track) : { total: 0, filled: 0, yes: 0, no: 0, na: 0 };
    const locCycles = (insp.inspectionCycles || []).filter((c) => c.locationId === selectedLoc?.id && c.track === track);
    const locTotalWorkSec = locCycles.reduce((s, c) => s + (c.calculatedTatSeconds || 0), 0);

    let html = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${trackTitle} — Parallel Snag Inspection</h2>
            <div class="muted">Triggered by Site Representative (${esc(insp.siteDeclaration?.signatureName || "Signed")}). Runs in parallel with ${
      track === "civil" ? "MEP QC" : "Civil QC"
    }.</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <select id="qa-insp-select" style="width:auto; min-width:270px;">
              ${declaredFlats
                .map((i) => {
                  const s = getTrackStats(i, track);
                  return `<option value="${esc(i.id)}" ${i.id === insp.id ? "selected" : ""}>${esc(i.tower)} | ${esc(i.floor)} | Flat ${esc(
                    i.flatNo
                  )} (${esc(i.unitType)}) [${s.locsApproved}/${s.totalLocs} ${track.toUpperCase()} Approved]</option>`;
                })
                .join("")}
            </select>
            <span class="status-pill ${tStats.locsApproved === tStats.totalLocs ? "status-APPROVED" : "status-DRAFT"}">${tStats.locsApproved}/${tStats.totalLocs} Locs</span>
          </div>
        </div>

        <div class="grid-4">
          <div><span class="field-label">Project</span><strong>${esc(insp.project)}</strong></div>
          <div><span class="field-label">Unit / Tower</span><strong>${esc(insp.unitType)} | ${esc(insp.tower)}</strong></div>
          <div><span class="field-label">Floor / Flat</span><strong>${esc(insp.floor)} | Flat ${esc(insp.flatNo)}</strong></div>
          <div><span class="field-label">${track.toUpperCase()} Progress</span><strong>${tStats.filled}/${tStats.total}</strong> (YES:${tStats.yes} NO:${tStats.no} N/A:${tStats.na})</div>
        </div>
      </div>
    `;

    // Locations Strip (NO Dropdown)
    html += `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">1. Room Locations (${esc(insp.unitType)} — Parallel Workspace)</h3>
          <span class="muted">Click any room tile to inspect independently</span>
        </div>

        <div class="location-strip">
          ${unitChecklist
            .map((loc) => {
              const p = getLocationProgress(insp, loc, track);
              const st = Store.getTrackState(insp, loc.id, track).status;
              const badgeIcon = st === "APPROVED" ? "✓" : st === "RECTIFIED_FOR_QA" ? "⏳" : st === "ANOMALIES_SENT_TO_SITE" ? "↩" : p.complete ? "●" : "";
              return `<button class="loc-chip ${loc.id === selectedLoc?.id ? "active" : ""} ${st === "APPROVED" ? "completed" : ""}" data-loc-chip="${esc(loc.id)}">
                ${badgeIcon} ${esc(loc.name)} (${p.filled}/${p.total})
              </button>`;
            })
            .join("")}
        </div>

        <div style="margin-top:14px; display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between;">
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            ${
              !isLocApproved && !isWaitingSite && !isCycleStarted
                ? `<button class="btn btn-primary" id="btn-start-inspection">▶ Start Inspection (R${revIdx}) — Geofence + Live Photo</button>`
                : ""
            }
            ${
              isCycleStarted
                ? `<span class="status-pill status-SUBMITTED_TO_QA">⏱ R${revIdx} Active Timer: <strong data-live-timer="${esc(
                    locState.activeStartTimestamp
                  )}">${formatTimer(locState.activeStartTimestamp)}</strong></span>`
                : ""
            }
            <button class="btn btn-success" id="btn-all-yes" ${!isCycleStarted || isLocLocked || isRectifiedReview ? "disabled" : ""}>
              ✓ All YES (All OK, No Concerns)
            </button>
            <button class="btn btn-warning" id="btn-raise-concern" ${!isCycleStarted || isLocLocked ? "disabled" : ""}>
              ⚠ Raise Concern
            </button>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            ${locTotalWorkSec > 0 ? `<span class="muted" style="font-size:12px;">Recorded TAT: <strong>${Store.formatDurationSec(locTotalWorkSec)}</strong></span>` : ""}
            <span class="status-pill status-${esc(locState.status)}">${esc(locState.status)}</span>
          </div>
        </div>
    `;

    if (selectedLoc) {
      if (!isCycleStarted && !isLocApproved && !isWaitingSite) {
        html += `
          <div class="photo-gate">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
              <div>
                <strong>Geofenced Proof-of-Presence Required to Start "${esc(selectedLoc.name)}" (Revision R${revIdx}) <span class="req-star">*</span></strong>
                <div class="muted">Click <strong>Start Inspection (R${revIdx})</strong> to verify site GPS (≤ ${
          (state.towerGeofences[insp.tower]?.radiusMeters) || 50
        }m) and capture a mandatory live camera photo. Timer starts only after verification.</div>
              </div>
            </div>
          </div>
        `;
      } else if (hasLocPhoto) {
        const lph = insp.locationPhotos[locPhotoKey];
        html += `
          <div class="photo-verified-box">
            <img src="${Store.getPhoto(insp, lph.dataUrl)}" class="thumb-img" data-lightbox-title="${trackTitle}: ${esc(selectedLoc.name)}" />
            <div style="flex:1;">
              <div style="font-weight:700; color:var(--success);">✓ Inspection Started (R${revIdx}) — Live Photo &amp; GPS Locked</div>
              <div class="muted">Start Timestamp: ${esc(lph.timestamp)} | Questions: ${lp.filled}/${lp.total} (YES:${lp.yes} NO:${lp.no} N/A:${lp.na})</div>
            </div>
          </div>
        `;
      }
    }

    html += `</div>`;

    if (isWaitingSite) {
      html += `<div class="alert alert-warn">Anomalies for <strong>${esc(selectedLoc?.name)}</strong> sent to <strong>Site Representative</strong> for rectification.</div>`;
    } else if (isLocApproved) {
      html += `<div class="alert alert-success">Location <strong>${esc(selectedLoc?.name)}</strong> is <strong>APPROVED</strong> by ${trackTitle}.</div>`;
    } else if (isRectifiedReview) {
      html += `
        <div class="alert alert-info">
          <strong>QC Re-Inspection (${esc(selectedLoc.name)}):</strong> Review Site Representative's rectifications below.
          Choose <strong>Yes (Approved)</strong>, <strong>Not Applicable (NA)</strong>, or <strong>No (Not Complied)</strong> to increment revision (R1, R2...) and return to Site Rep. You can also click <strong>+ Concern</strong> to raise new snags.
        </div>
      `;
    }

    // Questionnaire (Initial Raise Concern when cycle started OR Re-Inspection preview/active)
    if (selectedLoc && ((isCycleStarted && ui.showQuestionnaire) || isRectifiedReview)) {
      const locPts = getLocPoints(selectedLoc);
      const raisedPts = locPts.filter(({ pt }) => {
        const r = insp.responses[Store.getRespKey(track, pt.id)];
        return r && (r.value === "NO" || r.value === "NA" || r.hadAnomaly || r.siteRectified);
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
      if (ui.defectFilter !== "ALL" && !defectCats.includes(ui.defectFilter)) ui.defectFilter = "ALL";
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
              <h3 class="card-title">${esc(selectedLoc.name)} — ${isRectifiedReview ? "QC Re-Inspection &amp; + Concern" : "Raise Concern Questionnaire"}</h3>
              <div class="muted">${isRectifiedReview ? "Approve, mark N/A, or reject as Not Complied (increments R1, R2...)." : "Select question, mark NO or N/A, click + Concern for more, then Close, Rest All Are OK."}</div>
            </div>
            <span class="status-pill status-PENDING">${raisedPts.length} Snag(s)/N/A | ${remainingPts.length} Remaining</span>
          </div>
      `;

      if (raisedPts.length > 0) {
        raisedPts.forEach(({ item, pt }) => {
          html += renderConcernCard(insp, selectedLoc, item, pt, track, isLocLocked, isRectifiedReview);
        });
      } else {
        html += `<div class="muted" style="margin-bottom:12px;">No concerns raised yet. Select a question below to raise a concern.</div>`;
      }

      if (!isLocLocked && ui.addingConcern) {
        if (remainingPts.length === 0) {
          html += `<div class="alert alert-info">All ${locPts.length} questions in ${esc(selectedLoc.name)} have been addressed.</div>`;
        } else {
          html += `
            <div class="photo-gate" style="border-color:#3b82f6; background:#eff6ff;">
              <div style="font-weight:700; margin-bottom:8px;">Select Question to Raise Concern (${remainingPts.length} Remaining)</div>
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
                <option value="">-- Choose a question --</option>
                ${dropdownPts
                  .map(
                    ({ pt }) =>
                      `<option value="${esc(pt.id)}" ${pt.id === ui.pendingConcernPtId ? "selected" : ""}>#${pt.sno} [${esc(pt.parameter)} • ${esc(
                        pt.defectCategory
                      )}] ${esc(pt.text)}</option>`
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

      if (!isLocLocked) {
        html += `
          <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:14px; padding-top:12px; border-top:1px solid var(--border);">
            <button class="btn btn-outline" id="btn-add-more-concern" ${remainingPts.length === 0 ? "disabled" : ""}>
              + Concern (Select Another Question)
            </button>
            ${
              isRectifiedReview
                ? `<button class="btn btn-success" id="btn-approve-all-rectified">✓ Approve All Rectified (Done)</button>`
                : `<button class="btn btn-success" id="btn-close-rest-ok">✓ Close, Rest All Are OK (Fill Remaining ${remainingPts.length} as YES)</button>`
            }
          </div>
        `;
      }

      html += `</div>`;
    }

    const canSubmitQc = !isLocLocked && selectedLoc && lp.filled === lp.total;
    html += `
      <div class="sticky-bar">
        <div class="muted">
          <strong>[${track.toUpperCase()}] ${esc(selectedLoc?.name || "")}</strong> [${esc(locState.status)}] | Filled: <strong>${lp.filled}/${lp.total}</strong> | Open NOs: <strong>${lp.no}</strong>
          ${!isLocLocked && lp.filled < lp.total ? `<span style="color:var(--danger); margin-left:8px;">(${lp.total - lp.filled} remaining or missing photo/comment)</span>` : ""}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          ${
            !isLocLocked && selectedLoc
              ? `<button class="btn ${lp.no > 0 ? "btn-danger" : "btn-success"}" id="btn-gps-submit" ${!canSubmitQc ? "disabled" : ""}>
                   ${lp.no > 0 ? `📍 Verify GPS & Send ${lp.no} Anomaly(s) to Site Rep` : `📍 Verify GPS & Approve "${esc(selectedLoc.name)}"`}
                 </button>`
              : ""
          }
        </div>
      </div>
    `;

    root.innerHTML = html;
    bindQcEvents(insp, selectedLoc, track, trackTitle, isLocLocked);
  }

  function renderConcernCard(insp, loc, item, pt, track, isLocked, isRectifiedReview) {
    const respKey = Store.getRespKey(track, pt.id);
    const r = insp.responses[respKey] || {};
    const val = r.value || "";
    const isNo = val === "NO";
    const isNa = val === "NA";
    const missingNoEvidence = isNo && (!r.photos?.length || !(r.comment || "").trim());

    return `
      <div class="point-row ${val ? `is-${val.toLowerCase()}` : ""} ${r.siteRectified ? "is-returned" : ""}">
        <div class="point-top">
          <div class="point-text">
            <div class="tag-row">
              <span class="tag-param">Parameter: ${esc(pt.parameter || item.name)}</span>
              ${pt.defectCategory ? `<span class="tag-defect">Defect Category: ${esc(pt.defectCategory)}</span>` : ""}
              <span class="status-pill status-PENDING">R${r.revision || 0}</span>
              ${r.qaStatus === "NOT_COMPLIED" ? `<span class="status-pill status-NOT_COMPLIED">Not Complied</span>` : ""}
              ${r.siteRectified ? `<span class="status-pill status-RECTIFIED_FOR_QA">Site: ${esc(r.siteRectificationStatus || "Rectification Done")}</span>` : ""}
            </div>
            <span class="sno-badge">#${pt.sno}</span>
            ${esc(pt.text)}
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            <div class="toggle-group">
              ${
                isRectifiedReview
                  ? `<button class="toggle-btn ${val === "YES" ? "selected-YES" : ""}" data-reinspect="YES" data-pt="${esc(pt.id)}" ${isLocked ? "disabled" : ""}>Yes (Approved)</button>
                     <button class="toggle-btn ${val === "NA" ? "selected-NA" : ""}" data-reinspect="NA" data-pt="${esc(pt.id)}" ${isLocked ? "disabled" : ""}>Not Applicable (NA)</button>
                     ${
                       r.siteRectificationStatus === "Rectification Done Later"
                         ? `<button class="toggle-btn ${val === "DEFERRED" ? "selected-NA" : ""}" data-reinspect="DEFERRED" data-pt="${esc(pt.id)}" ${isLocked ? "disabled" : ""}>Deferred (Possession)</button>`
                         : ""
                     }
                     <button class="toggle-btn ${val === "NO" ? "selected-NO" : ""}" data-reinspect="NO" data-pt="${esc(pt.id)}" ${isLocked ? "disabled" : ""}>No (Not Complied)</button>`
                  : `<button class="toggle-btn ${val === "NO" ? "selected-NO" : ""}" data-ans="NO" data-pt="${esc(pt.id)}" ${isLocked ? "disabled" : ""}>NO</button>
                     <button class="toggle-btn ${val === "NA" ? "selected-NA" : ""}" data-ans="NA" data-pt="${esc(pt.id)}" ${isLocked ? "disabled" : ""}>N/A</button>`
              }
            </div>
            ${!isLocked && !isRectifiedReview ? `<button class="btn btn-outline btn-sm" data-clear-concern="${esc(pt.id)}" title="Remove">✕</button>` : ""}
          </div>
        </div>

        ${
          r.siteRectified || r.siteRectificationComment
            ? `<div class="alert alert-info" style="margin-top:10px; margin-bottom:0;">
                <strong>Site Rep (${esc(r.siteRectificationStatus || "Rectification Done")}):</strong> ${esc(r.siteRectificationComment || "-")}
                ${
                  r.siteRectificationPhotos?.length
                    ? `<div class="photo-gallery">${r.siteRectificationPhotos
                        .map((ph, idx) => `<img src="${Store.getPhoto(insp, ph.dataUrl)}" class="thumb-img" data-lightbox-title="Rectification #${pt.sno} (${idx + 1})" />`)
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
                  <strong style="font-size:12px; color:var(--danger);">${
                    isRectifiedReview ? "Optional Evidence Photo &amp; Re-Inspection Note (Not Complied)" : "Mandatory Live Photo(s) &amp; Comment Required for NO"
                  }</strong>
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
                              <img src="${Store.getPhoto(insp, ph.dataUrl)}" class="thumb-img" data-lightbox-title="Anomaly #${pt.sno} Photo ${idx + 1}" />
                              ${!isLocked ? `<button class="photo-remove" data-rm-photo="${esc(pt.id)}" data-idx="${idx}">×</button>` : ""}
                            </div>`
                          )
                          .join("")}
                      </div>`
                    : ""
                }
                <div style="margin-top:8px;">
                  <textarea rows="2" placeholder="${
                    isRectifiedReview ? "Re-inspection note (preserves R0 comment)..." : "Mandatory comment describing the anomaly..."
                  }" ${isRectifiedReview ? `data-pt-reinspect-note="${esc(pt.id)}"` : `data-pt-comment="${esc(pt.id)}"`} ${
                  isLocked ? "disabled" : ""
                }>${esc(isRectifiedReview ? (r.qaReinspectNote || "") : (r.comment || ""))}</textarea>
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

  function bindQcEvents(insp, selectedLoc, track, trackTitle, isLocLocked) {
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
      paramFilterEl.onchange = (e) => { ui.paramFilter = e.target.value; ui.defectFilter = "ALL"; ui.pendingConcernPtId = ""; render(); };
    }
    const defectFilterEl = document.getElementById("qa-defect-filter");
    if (defectFilterEl) {
      defectFilterEl.onchange = (e) => { ui.defectFilter = e.target.value; ui.pendingConcernPtId = ""; render(); };
    }
    const qSelectEl = document.getElementById("qa-concern-q-select");
    if (qSelectEl) {
      qSelectEl.onchange = (e) => { ui.pendingConcernPtId = e.target.value; render(); };
    }

    const startInspBtn = document.getElementById("btn-start-inspection");
    if (startInspBtn && selectedLoc) {
      startInspBtn.onclick = () => openStartInspectionModal(insp, selectedLoc, track, trackTitle);
    }

    const allYesBtn = document.getElementById("btn-all-yes");
    if (allYesBtn && selectedLoc && !isLocLocked) {
      allYesBtn.onclick = () => {
        const pts = getLocPoints(selectedLoc);
        const hasNos = pts.some(({ pt }) => insp.responses[Store.getRespKey(track, pt.id)]?.value === "NO");
        if (hasNos && !confirm("This location has NO concerns raised. Reset all questions to YES?")) return;
        pts.forEach(({ pt }) => {
          const key = Store.getRespKey(track, pt.id);
          const prev = insp.responses[key];
          if (prev && (prev.hadAnomaly || (prev.revisionHistory && prev.revisionHistory.length > 0))) {
            prev.value = "YES";
            prev.qaStatus = "PENDING";
          } else {
            insp.responses[key] = {
              value: "YES",
              hadAnomaly: false,
              issuedBy: trackTitle,
              revision: 0,
              photos: [],
              comment: "",
              qaStatus: "PENDING",
              revisionHistory: []
            };
          }
        });
        ui.showQuestionnaire = false;
        ui.addingConcern = false;
        save();
        render();
      };
    }

    const raiseBtn = document.getElementById("btn-raise-concern");
    if (raiseBtn) {
      raiseBtn.onclick = () => { ui.showQuestionnaire = true; ui.addingConcern = true; ui.pendingConcernPtId = ""; render(); };
    }

    const addMoreBtn = document.getElementById("btn-add-more-concern");
    if (addMoreBtn) {
      addMoreBtn.onclick = () => { ui.addingConcern = true; ui.pendingConcernPtId = ""; render(); };
    }

    const closeRestBtn = document.getElementById("btn-close-rest-ok");
    if (closeRestBtn && selectedLoc) {
      closeRestBtn.onclick = () => {
        getLocPoints(selectedLoc).forEach(({ pt }) => {
          const key = Store.getRespKey(track, pt.id);
          if (!insp.responses[key] || !insp.responses[key].value) {
            insp.responses[key] = {
              value: "YES",
              hadAnomaly: false,
              issuedBy: trackTitle,
              revision: 0,
              photos: [],
              comment: "",
              qaStatus: "PENDING"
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

    const approveRectBtn = document.getElementById("btn-approve-all-rectified");
    if (approveRectBtn && selectedLoc) {
      approveRectBtn.onclick = () => {
        getLocPoints(selectedLoc).forEach(({ pt }) => {
          const r = insp.responses[Store.getRespKey(track, pt.id)];
          if (r && r.siteRectified && r.siteRectificationStatus === "Rectification Done") {
            r.value = "YES";
            r.qaStatus = "APPROVED";
            r.closureDate = new Date().toISOString();
            r.qaReinspectNote = r.qaReinspectNote || "Bulk approved rectified item.";
          }
        });
        save();
        render();
      };
    }

    document.querySelectorAll("[data-pick-ans]").forEach((btn) => {
      btn.onclick = () => {
        const key = Store.getRespKey(track, btn.dataset.pt);
        const ans = btn.dataset.pickAns;
        const existing = insp.responses[key] || { photos: [], comment: "", revision: 0 };
        existing.value = ans;
        existing.hadAnomaly = ans === "NO";
        existing.issuedBy = trackTitle;
        if (!existing.issueDate && ans === "NO") existing.issueDate = new Date().toISOString();
        if (ans === "NA") existing.closureDate = new Date().toISOString();
        existing.siteRectified = false;
        insp.responses[key] = existing;
        ui.addingConcern = false;
        ui.pendingConcernPtId = "";
        save();
        render();
      };
    });

    document.querySelectorAll("[data-ans]").forEach((btn) => {
      btn.onclick = () => {
        const key = Store.getRespKey(track, btn.dataset.pt);
        const ans = btn.dataset.ans;
        const existing = insp.responses[key] || { photos: [], comment: "", revision: 0 };
        existing.value = ans;
        existing.hadAnomaly = ans === "NO";
        if (ans === "NO" && !existing.issueDate) existing.issueDate = new Date().toISOString();
        if (ans === "NA") existing.closureDate = new Date().toISOString();
        insp.responses[key] = existing;
        save();
        render();
      };
    });

    // Re-Inspection actions (Yes Approved, Not Applicable, No -> Not Complied + R1/R2...)
    document.querySelectorAll("[data-reinspect]").forEach((btn) => {
      btn.onclick = () => {
        const key = Store.getRespKey(track, btn.dataset.pt);
        const act = btn.dataset.reinspect;
        const r = insp.responses[key];
        if (!r) return;
        if (act === "YES" || act === "NA" || act === "DEFERRED") {
          r.value = act;
          r.qaStatus = act === "DEFERRED" ? "DEFERRED" : "APPROVED";
          r.closureDate = new Date().toISOString();
          r.qaReinspectNote = act === "YES" ? "Approved on re-inspection." : act === "DEFERRED" ? "Approved as Deferred (Possession)." : "Marked Not Applicable (NA).";
        } else if (act === "NO") {
          r.value = "NO";
          r.qaStatus = "NOT_COMPLIED";
          r.siteRectified = false;
          r.closureDate = "";
          r.qaReinspectNote = `Not Complied — returned to Site Rep.`;
        }
        save();
        render();
      };
    });

    document.querySelectorAll("[data-clear-concern]").forEach((btn) => {
      btn.onclick = () => {
        delete insp.responses[Store.getRespKey(track, btn.dataset.clearConcern)];
        save();
        render();
      };
    });

    document.querySelectorAll("[data-add-no-photo]").forEach((btn) => {
      btn.onclick = () => {
        const key = Store.getRespKey(track, btn.dataset.addNoPhoto);
        openCameraModal(
          "Capture Live Anomaly Photo",
          "Live Camera Capture only.",
          `${track.toUpperCase()} Anomaly`,
          `${insp.tower} - Flat ${insp.flatNo}`,
          (dataUrl) => {
            const existing = insp.responses[key] || { value: "NO", photos: [], comment: "", revision: 0 };
            existing.photos = existing.photos || [];
            existing.photos.push({ dataUrl: Store.storePhoto(insp, dataUrl), timestamp: new Date().toLocaleString() });
            insp.responses[key] = existing;
            save();
            render();
          }
        );
      };
    });

    document.querySelectorAll("[data-rm-photo]").forEach((btn) => {
      btn.onclick = () => {
        const key = Store.getRespKey(track, btn.dataset.rmPhoto);
        const idx = Number(btn.dataset.idx);
        if (insp.responses[key]?.photos) {
          insp.responses[key].photos.splice(idx, 1);
          save();
          render();
        }
      };
    });

    document.querySelectorAll("[data-pt-comment]").forEach((el) => {
      el.oninput = () => {
        const key = Store.getRespKey(track, el.dataset.ptComment);
        const existing = insp.responses[key] || { photos: [], comment: "", revision: 0 };
        existing.comment = el.value;
        insp.responses[key] = existing;
        save();
      };
    });

    document.querySelectorAll("[data-pt-reinspect-note]").forEach((el) => {
      el.oninput = () => {
        const key = Store.getRespKey(track, el.dataset.ptReinspectNote);
        const existing = insp.responses[key];
        if (existing) {
          existing.qaReinspectNote = el.value;
          save();
        }
      };
    });

    document.querySelectorAll("[data-lightbox-title]").forEach((img) => {
      img.onclick = () => openPhotoLightbox(img.dataset.lightboxTitle, img.src);
    });

    const gpsSubmitBtn = document.getElementById("btn-gps-submit");
    if (gpsSubmitBtn && selectedLoc) {
      gpsSubmitBtn.onclick = () => openGpsVerificationModal(insp, selectedLoc, track, trackTitle);
    }
  }

  function openStartInspectionModal(insp, loc, track, trackTitle) {
    const locSt = Store.getTrackState(insp, loc.id, track);
    const revIdx = locSt.activeRevisionIndex || 0;
    const geo = state.towerGeofences[insp.tower] || { lat: 17.4435, lng: 78.3772, radiusMeters: 50 };
    const modal = document.getElementById("gps-modal");
    const body = document.getElementById("gps-modal-body");

    body.innerHTML = `
      <div class="alert alert-info">
        <strong>Start Inspection (R${revIdx}) — ${esc(loc.name)} (${esc(trackTitle)})</strong><br/>
        Tower Geofence (${esc(insp.tower)}): <code>${geo.lat}, ${geo.lng}</code> | Max Radius: <strong>${geo.radiusMeters}m</strong>
      </div>
      <div id="start-gps-status" class="muted" style="margin:10px 0;">Step 1: Verify your device GPS is within the tower boundary:</div>
      <div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px;">
        <button class="btn btn-primary" id="btn-start-gps-real">📡 Check Real GPS</button>
        <button class="btn btn-success btn-sm" id="btn-start-gps-in">✓ Simulate Inside (${Math.min(25, geo.radiusMeters)}m)</button>
        <button class="btn btn-danger btn-sm" id="btn-start-gps-out">✕ Simulate Outside (> ${geo.radiusMeters}m)</button>
      </div>
      <div id="start-cam-step" style="display:none; border-top:1px solid var(--border); padding-top:12px;">
        <div style="font-weight:700; margin-bottom:6px;">Step 2: Capture Mandatory Live Camera Photo (Gallery Disabled)</div>
        <div id="start-photo-preview" style="margin-bottom:8px;"></div>
        <button class="btn btn-warning" id="btn-start-capture-photo">📷 Open Live Camera</button>
        <button class="btn btn-success" id="btn-start-lock" style="display:none; width:100%; margin-top:10px;">▶ Lock Start Timestamp (T_start) &amp; Begin Timer</button>
      </div>
    `;
    modal.classList.add("open");

    let verifiedGps = null;
    let capturedPhoto = null;

    function evalStartGps(lat, lng, mode) {
      const dist = Store.haversineMeters(lat, lng, geo.lat, geo.lng);
      const inside = dist <= geo.radiusMeters;
      const stEl = document.getElementById("start-gps-status");
      const camStep = document.getElementById("start-cam-step");
      if (inside) {
        verifiedGps = { lat, lng, accuracy: 10, distanceMeters: dist, mode };
        stEl.innerHTML = `<div class="alert alert-success">✓ <strong>Proximity Verified!</strong> ${dist}m from ${esc(insp.tower)} (limit: ${geo.radiusMeters}m).</div>`;
        camStep.style.display = "block";
      } else {
        verifiedGps = null;
        stEl.innerHTML = `<div class="alert alert-danger">✕ <strong>Proximity error:</strong> You must be within ${geo.radiusMeters}m of ${esc(insp.tower)} to start inspection (currently ${dist}m away).</div>`;
        camStep.style.display = "none";
      }
    }

    document.getElementById("btn-start-gps-in").onclick = () => evalStartGps(geo.lat + 0.00015, geo.lng + 0.00015, "SIMULATED");
    document.getElementById("btn-start-gps-out").onclick = () => evalStartGps(geo.lat + 0.015, geo.lng + 0.008, "SIMULATED");
    document.getElementById("btn-start-gps-real").onclick = () => {
      if (!navigator.geolocation) {
        document.getElementById("start-gps-status").innerHTML = `<div class="alert alert-warn">Geolocation unavailable. Use simulated preset.</div>`;
        return;
      }
      document.getElementById("start-gps-status").textContent = "Acquiring GPS coordinates...";
      navigator.geolocation.getCurrentPosition(
        (pos) => evalStartGps(pos.coords.latitude, pos.coords.longitude, "REAL"),
        (err) => { document.getElementById("start-gps-status").innerHTML = `<div class="alert alert-warn">GPS error: ${esc(err.message)}</div>`; },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    };

    document.getElementById("btn-start-capture-photo").onclick = () => {
      const gpsTag = verifiedGps ? `Lat: ${verifiedGps.lat.toFixed(4)}, Lng: ${verifiedGps.lng.toFixed(4)}` : "";
      openCameraModal(
        `Start Inspection R${revIdx} — ${loc.name}`,
        `Live camera snap with GPS (${gpsTag}) & timestamp watermark.`,
        `${insp.project} | ${insp.tower} - Flat ${insp.flatNo} - ${loc.name}`,
        `Inspector: ${trackTitle} | R${revIdx} | ${gpsTag}`,
        (dataUrl) => {
          capturedPhoto = dataUrl;
          document.getElementById("start-photo-preview").innerHTML = `<img src="${dataUrl}" class="thumb-img" />`;
          document.getElementById("btn-start-lock").style.display = "inline-flex";
        }
      );
    };

    document.getElementById("btn-start-lock").onclick = () => {
      if (!verifiedGps || !capturedPhoto) return;
      const nowIso = new Date().toISOString();
      const photoId = Store.storePhoto(insp, capturedPhoto);
      locSt.activeCycleId = Store.uid("cyc");
      locSt.activeStartTimestamp = nowIso;
      locSt.activeStartGps = verifiedGps;
      locSt.activeStartPhoto = photoId;
      insp.locationPhotos[`${track}_${loc.id}`] = { dataUrl: photoId, timestamp: new Date().toLocaleString() };
      save();
      modal.classList.remove("open");
      render();
    };
  }

  function openGpsVerificationModal(insp, loc, track, actorLabel) {
    const lp = getLocationProgress(insp, loc, track);
    const modal = document.getElementById("gps-modal");
    const body = document.getElementById("gps-modal-body");

    if (actorLabel !== "SITE_REP") {
      const locSt = Store.getTrackState(insp, loc.id, track);
      if (!locSt.activeStartTimestamp) {
        body.innerHTML = `<div class="alert alert-danger">Please click <strong>Start Inspection</strong> first to lock T_start.</div>`;
        modal.classList.add("open");
        return;
      }
      if (lp.filled < lp.total) {
        body.innerHTML = `<div class="alert alert-danger"><strong>${esc(loc.name)} Incomplete:</strong> ${lp.filled}/${lp.total} filled. Click <strong>All YES</strong> or <strong>Close, Rest All Are OK</strong> (and ensure every NO has a live photo &amp; comment).</div>`;
        modal.classList.add("open");
        return;
      }
    }

    const geo = state.towerGeofences[insp.tower] || { lat: 17.4435, lng: 78.3772, radiusMeters: 50 };
    const isQcSending = actorLabel !== "SITE_REP" && lp.no > 0;
    const isQcApproving = actorLabel !== "SITE_REP" && lp.no === 0;
    const btnLabel = isQcSending
      ? `Send ${lp.no} Anomaly(s) to Site Representative (Lock T_end) →`
      : isQcApproving
      ? `Approve "${esc(loc.name)}" (${track.toUpperCase()}) & Lock T_end ✓`
      : `Submit Rectifications for "${esc(loc.name)}" to ${track.toUpperCase()} QC →`;

    body.innerHTML = `
      <div class="alert alert-info">
        <strong>End Verification — Tower Geofence (${esc(insp.tower)}):</strong> <code>${geo.lat}, ${geo.lng}</code> | Radius: <strong>${geo.radiusMeters}m</strong>
      </div>
      <div id="gps-result-box" class="muted" style="margin:12px 0;">Verify tower-level GPS location to lock End Timestamp (T_end) &amp; calculate Cycle TAT:</div>
      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        <button class="btn btn-primary" id="btn-gps-real">📡 Check Real GPS Location</button>
        <button class="btn btn-success btn-sm" id="btn-gps-sim-in">✓ Simulate Inside Geofence (~20m)</button>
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
        resBox.innerHTML = `<div class="alert alert-success">✓ <strong>GPS Verified!</strong> ${dist}m from ${esc(insp.tower)} center (limit: ${geo.radiusMeters}m).</div>`;
        confirmBox.innerHTML = `<button class="btn ${isQcSending ? "btn-danger" : "btn-success"}" id="btn-final-submit-qa" style="width:100%;">${btnLabel}</button>`;
        document.getElementById("btn-final-submit-qa").onclick = () => {
          const locSt = Store.getTrackState(insp, loc.id, track);
          const nowIso = new Date().toISOString();
          const revIdx = locSt.activeRevisionIndex || 0;
          locSt.gpsVerification = { lat, lng, distanceMeters: dist, withinGeofence: true, timestamp: new Date().toLocaleString(), mode };

          if (isQcSending || isQcApproving) {
            const startMs = locSt.activeStartTimestamp ? new Date(locSt.activeStartTimestamp).getTime() : Date.now() - 60000;
            const tatSeconds = Math.max(1, Math.round((new Date(nowIso).getTime() - startMs) / 1000));
            const cycleObj = {
              cycleId: locSt.activeCycleId || Store.uid("cyc"),
              locationId: loc.id,
              locationName: loc.name,
              revisionIndex: revIdx,
              track,
              startTimestamp: locSt.activeStartTimestamp || nowIso,
              startGps: locSt.activeStartGps || { lat, lng, accuracy: 10, distanceMeters: dist },
              startPhotoUrl: locSt.activeStartPhoto || null,
              endTimestamp: nowIso,
              endGps: { lat, lng, accuracy: 10, distanceMeters: dist },
              calculatedTatSeconds: tatSeconds,
              inspectorUserId: actorLabel,
              status: isQcSending ? "ANOMALIES_SENT_TO_SITE" : "APPROVED"
            };
            insp.inspectionCycles = insp.inspectionCycles || [];
            insp.inspectionCycles.push(cycleObj);

            // Append immutable revisionHistory entries per snag item (NEVER overwrite R0, never duplicate already-closed snags)
            getLocPoints(loc).forEach(({ pt }) => {
              const r = insp.responses[Store.getRespKey(track, pt.id)];
              if (!r) return;
              const alreadyClosedEarlier = (r.qaStatus === "APPROVED" || r.qaStatus === "DEFERRED") && r.closedAtRevision !== undefined && revIdx > r.closedAtRevision;
              if (alreadyClosedEarlier) return;
              const isSnagOrHistory = r.value === "NO" || r.hadAnomaly || r.value === "NA" || r.value === "DEFERRED";
              if (isSnagOrHistory) {
                r.revisionHistory = r.revisionHistory || [];
                if (!r.revisionHistory.some((h) => h.revision === revIdx)) {
                  const statusLabel = r.value === "NO" ? (revIdx === 0 ? "Rejected (NO)" : "Not Complied (NO)") : r.value === "NA" ? "Closed (N/A)" : r.value === "DEFERRED" ? "Deferred (Possession)" : "Closed (YES)";
                  const anomUrl = r.photos?.[r.photos.length - 1]?.dataUrl || r.photos?.[0]?.dataUrl || null;
                  const rectUrl = r.siteRectificationPhotos?.[r.siteRectificationPhotos.length - 1]?.dataUrl || null;
                  r.revisionHistory.push({
                    revision: revIdx,
                    cycleId: cycleObj.cycleId,
                    startTimestamp: cycleObj.startTimestamp,
                    endTimestamp: cycleObj.endTimestamp,
                    tatSeconds,
                    status: statusLabel,
                    inspector: actorLabel,
                    startGps: cycleObj.startGps,
                    geofenceVerified: true,
                    comment: r.value === "NO" ? (r.qaReinspectNote || r.comment) : (r.siteRectificationComment || r.qaReinspectNote || "Closed"),
                    anomalyPhotoDataUrl: anomUrl,
                    rectificationPhotoDataUrl: rectUrl
                  });
                }
                if (r.value === "YES" || r.value === "NA" || r.value === "DEFERRED") {
                  r.qaStatus = r.value === "DEFERRED" ? "DEFERRED" : "APPROVED";
                  r.closedAtRevision = revIdx;
                  if (!r.closureDate) r.closureDate = nowIso;
                }
              }
            });

            if (isQcSending) {
              locSt.status = "ANOMALIES_SENT_TO_SITE";
              locSt.submittedAt = nowIso;
              locSt.activeRevisionIndex = revIdx + 1; // Re-arm for R_n+1
              getLocPoints(loc).forEach(({ pt }) => {
                const r = insp.responses[Store.getRespKey(track, pt.id)];
                if (r && r.value === "NO") {
                  r.hadAnomaly = true;
                  r.revision = revIdx;
                  if (!r.issueDate) r.issueDate = cycleObj.startTimestamp;
                  r.siteRectified = false;
                }
              });
            } else {
              locSt.status = "APPROVED";
              locSt.approvedAt = nowIso;
              getLocPoints(loc).forEach(({ pt }) => {
                const r = insp.responses[Store.getRespKey(track, pt.id)];
                if (r) {
                  r.qaStatus = r.value === "DEFERRED" ? "DEFERRED" : "APPROVED";
                  if (!r.closureDate && (r.hadAnomaly || r.value === "NA" || r.value === "DEFERRED")) r.closureDate = nowIso;
                }
              });
              if (Store.isFlatFullyApproved(insp, getFlatChecklist(insp))) {
                insp.completionDate = nowIso.slice(0, 10);
              }
            }

            // Clear active timer state after cycle closes
            locSt.activeCycleId = null;
            locSt.activeStartTimestamp = null;
            locSt.activeStartGps = null;
            locSt.activeStartPhoto = null;
          } else {
            // Site Rep submitting rectifications
            locSt.status = "RECTIFIED_FOR_QA";
            locSt.submittedAt = nowIso;
            getLocPoints(loc).forEach(({ pt }) => {
              const r = insp.responses[Store.getRespKey(track, pt.id)];
              if (r && r.value === "NO" && r.siteRectified) {
                r.revision = revIdx;
              }
            });
          }

          save();
          modal.classList.remove("open");
          render();
        };
      } else {
        resBox.innerHTML = `<div class="alert alert-danger">✕ <strong>Outside Tower Geofence!</strong> ${dist}m away (limit: ${geo.radiusMeters}m).</div>`;
        confirmBox.innerHTML = "";
      }
    }

    document.getElementById("btn-gps-sim-in").onclick = () => evaluateCoords(geo.lat + 0.0002, geo.lng + 0.0002, "SIMULATED");
    document.getElementById("btn-gps-sim-out").onclick = () => evaluateCoords(geo.lat + 0.015, geo.lng + 0.008, "SIMULATED");
    document.getElementById("btn-gps-real").onclick = () => {
      if (!navigator.geolocation) {
        document.getElementById("gps-result-box").innerHTML = `<div class="alert alert-warn">Geolocation not supported. Use simulated preset.</div>`;
        return;
      }
      document.getElementById("gps-result-box").textContent = "Acquiring GPS coordinates...";
      navigator.geolocation.getCurrentPosition(
        (pos) => evaluateCoords(pos.coords.latitude, pos.coords.longitude, "REAL"),
        (err) => {
          document.getElementById("gps-result-box").innerHTML = `<div class="alert alert-warn">GPS error (${esc(err.message)}).</div>`;
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    };
  }

  document.getElementById("gps-close-btn").onclick = () => {
    document.getElementById("gps-modal").classList.remove("open");
  };

  // ================= 3. TOWER-IN-CHARGE VIEW (STREAMLINED PDF + TRADE-WISE EXCEL EXPORT) =================
  function renderTowerInCharge(root) {
    const role = state.roles.find((r) => r.id === "tower_incharge");
    const assigned = role?.assignedTowers || [];
    const visibleInspections = state.inspections.filter((i) => assigned.includes(i.tower));
    const meta = window.PEARL_EXCEL_META || { parameters: [] };

    let html = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Tower-In-Charge — Reports &amp; Trade-Wise Excel Export</h2>
            <div class="muted">Streamlined Landscape Tabular PDF (snags &amp; rectifications only) and Trade-Wise Excel Export.</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <label class="muted" style="font-size:12px;">Excel Trade Filter:</label>
            <select id="tic-trade-filter" style="width:auto;">
              <option value="ALL">All Trades / Parameters</option>
              ${meta.parameters.map((p) => `<option value="${esc(p)}" ${ui.ticTradeFilter === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
            </select>
            <span class="status-pill status-SUBMITTED_TO_QA">Assigned: ${esc(assigned.join(", ") || "None")}</span>
          </div>
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Project &amp; Unit</th>
                <th>Tower / Floor / Flat</th>
                <th>Civil QC &amp; TAT</th>
                <th>MEP QC &amp; TAT</th>
                <th>Final TAT &amp; Exports</th>
              </tr>
            </thead>
            <tbody>
              ${
                visibleInspections.length === 0
                  ? `<tr><td colspan="5" class="muted">No inspections found for your assigned towers.</td></tr>`
                  : visibleInspections
                      .map((i) => {
                        const s = getInspectionStats(i);
                        const tots = Store.computeOverallTats(i, getFlatChecklist(i));
                        const ready = s.bothApprovedLocs === s.totalLocs && s.totalLocs > 0;
                        return `
                          <tr>
                            <td><strong>${esc(i.project)}</strong><div class="muted">${esc(i.unitType)}</div></td>
                            <td><strong>${esc(i.tower)}</strong> • ${esc(i.floor)} • Flat ${esc(i.flatNo)}</td>
                            <td>
                              <span class="status-pill ${s.civil.locsApproved === s.totalLocs ? "status-APPROVED" : "status-PENDING"}">${s.civil.locsApproved}/${s.totalLocs} Locs</span>
                              <div class="muted" style="font-size:11px;">Overall TAT: ${Store.formatDurationSec(tots.overallCivilSec)}</div>
                            </td>
                            <td>
                              <span class="status-pill ${s.mep.locsApproved === s.totalLocs ? "status-APPROVED" : "status-PENDING"}">${s.mep.locsApproved}/${s.totalLocs} Locs</span>
                              <div class="muted" style="font-size:11px;">Overall TAT: ${Store.formatDurationSec(tots.overallMepSec)}</div>
                            </td>
                            <td style="white-space:nowrap;">
                              ${
                                i.siteDeclared
                                  ? `<div class="muted" style="font-size:11px; margin-bottom:4px;">${
                                      ready
                                        ? `Final Unit TAT: <strong>${Store.formatDurationSec(tots.finalUnitSec)}</strong> ${i.towerInChargeApprovedAt ? "✓ Signed Off" : "(Pending Final Sign-Off)"}`
                                        : `Interim Report (${s.bothApprovedLocs}/${s.totalLocs} Both Approved)`
                                    }</div>
                                     ${
                                       ready && !i.towerInChargeApprovedAt
                                         ? `<button class="btn btn-warning btn-sm" data-tic-approve="${esc(i.id)}">✓ Final Approve Unit</button> `
                                         : ""
                                     }
                                     <button class="btn btn-primary btn-sm" data-pdf-insp="${esc(i.id)}">📄 ${ready ? "Final" : "Interim"} PDF</button>
                                     <button class="btn btn-success btn-sm" data-xls-insp="${esc(i.id)}">📊 ${ready ? "Final" : "Interim"} Excel</button>`
                                  : `<span class="muted">Pending Site Rep Declaration</span>`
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

    document.getElementById("tic-trade-filter").onchange = (e) => {
      ui.ticTradeFilter = e.target.value;
    };

    document.querySelectorAll("[data-tic-approve]").forEach((btn) => {
      btn.onclick = () => {
        const insp = state.inspections.find((i) => i.id === btn.dataset.ticApprove);
        if (insp) {
          insp.towerInChargeApprovedAt = new Date().toISOString();
          insp.towerInChargeApprovedBy = "Tower-In-Charge";
          insp.qaHistory.push({
            action: "TOWER_INCHARGE_APPROVED",
            by: "Tower-In-Charge",
            at: new Date().toLocaleString(),
            note: `Final Unit Sign-Off completed for ${insp.tower} - Flat ${insp.flatNo}.`
          });
          save();
          render();
        }
      };
    });

    document.querySelectorAll("[data-pdf-insp]").forEach((btn) => {
      btn.onclick = () => {
        const insp = state.inspections.find((i) => i.id === btn.dataset.pdfInsp);
        if (insp) {
          const blob = window.HandoverPdf.generateHandoverPdfBlob(insp, getFlatChecklist(insp));
          downloadBlob(blob, `AURO_Snag_Report_${insp.tower.replace(/\s+/g, "_")}_Flat_${insp.flatNo}.pdf`);
        }
      };
    });

    document.querySelectorAll("[data-xls-insp]").forEach((btn) => {
      btn.onclick = () => {
        const insp = state.inspections.find((i) => i.id === btn.dataset.xlsInsp);
        if (insp) exportTradeWiseExcel(insp, ui.ticTradeFilter);
      };
    });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function exportTradeWiseExcel(insp, tradeFilter) {
    const unitChecklist = getFlatChecklist(insp);
    const tots = Store.computeOverallTats(insp, unitChecklist);
    const rows = [];
    const revLogRows = [];
    let closedCount = 0;
    let openCount = 0;

    function xmlCell(val, styleId = "", forceType = null) {
      const s = styleId ? ` ss:StyleID="${styleId}"` : "";
      const isNum = forceType === "Number" || (forceType === null && typeof val === "number" && !isNaN(val));
      const t = isNum ? "Number" : "String";
      return `<Cell${s}><Data ss:Type="${t}">${xmlEsc(String(val ?? ""))}</Data></Cell>`;
    }
    function xmlRow(cells, styleId = "") {
      return `<Row>${cells.map((c) => (c && typeof c === "object" && "v" in c ? xmlCell(c.v, styleId, c.t) : xmlCell(c, styleId))).join("")}</Row>`;
    }

    ["civil", "mep"].forEach((track) => {
      const trackLabel = track === "civil" ? "CIVIL_QC" : "MEP_QC";
      unitChecklist.forEach((loc) => {
        const locCycles = (insp.inspectionCycles || []).filter((c) => c.locationId === loc.id && c.track === track);
        getLocPoints(loc).forEach(({ item, pt }) => {
          const r = insp.responses[Store.getRespKey(track, pt.id)];
          if (!r) return;
          const isSnag = r.hadAnomaly || r.value === "NO" || r.value === "NA" || r.siteRectified || (r.revisionHistory && r.revisionHistory.length > 0);
          if (!isSnag) return;
          const param = pt.parameter || item.name;
          if (tradeFilter !== "ALL" && param !== tradeFilter) return;

          if (r.value === "YES" || r.value === "NA" || r.value === "DEFERRED") closedCount++;
          else openCount++;

          const hist = Array.isArray(r.revisionHistory) && r.revisionHistory.length > 0
            ? r.revisionHistory
            : [{
                revision: r.revision || 0,
                startTimestamp: r.issueDate,
                endTimestamp: r.closureDate,
                tatSeconds: 0,
                status: r.value === "YES" ? "Closed (YES)" : r.value === "NA" ? "Closed (N/A)" : r.value === "DEFERRED" ? "Deferred (Possession)" : "Rejected (NO)",
                inspector: r.issuedBy || trackLabel,
                comment: r.comment || "-"
              }];
          const workSec = hist.reduce((s, h) => s + (Number(h.tatSeconds) || 0), 0);
          const spanSec = r.issueDate && r.closureDate ? Math.max(0, Math.round((new Date(r.closureDate) - new Date(r.issueDate)) / 1000)) : null;

          rows.push([
            loc.name,
            `${param} (${pt.defectCategory || "-"})`,
            `#${pt.sno} ${pt.text} | QC: ${r.comment || "-"} | Site: ${r.siteRectificationComment || "-"}`,
            r.issuedBy || trackLabel,
            r.issueDate ? r.issueDate.replace("T", " ").slice(0, 16) : "-",
            r.photos?.length ? `Captured (${r.photos.length})` : "None",
            r.siteRectificationPhotos?.length ? `Captured (${r.siteRectificationPhotos.length})` : (r.siteRectificationStatus || "None"),
            `R${r.revision || 0}`,
            r.closureDate ? r.closureDate.replace("T", " ").slice(0, 16) : "Open",
            `Work: ${Store.formatDurationSec(workSec)} | Total: ${spanSec !== null ? Store.formatDurationSec(spanSec) : "Open"}`
          ]);

          const safeTowerSlug = insp.tower.replace(/[^a-zA-Z0-9_-]+/g, "_");
          const safeLocSlug = loc.name.replace(/[^a-zA-Z0-9_-]+/g, "_");
          hist.forEach((h) => {
            const cyc = locCycles.find((c) => c.cycleId === h.cycleId || c.revisionIndex === h.revision) || {};
            const gps = h.startGps || cyc.startGps || null;
            const tatMins = h.tatSeconds ? Number((Number(h.tatSeconds) / 60).toFixed(1)) : 0;
            revLogRows.push([
              `#${pt.sno}`,
              insp.tower,
              insp.floor,
              `Flat ${insp.flatNo}`,
              loc.name,
              trackLabel,
              `R${h.revision}`,
              h.startTimestamp ? h.startTimestamp.replace("T", " ").slice(0, 19) : "-",
              h.endTimestamp ? h.endTimestamp.replace("T", " ").slice(0, 19) : "-",
              { v: tatMins, t: "Number" },
              Store.formatDurationSec(h.tatSeconds),
              gps?.lat !== undefined ? { v: Number(gps.lat), t: "Number" } : "-",
              gps?.lng !== undefined ? { v: Number(gps.lng), t: "Number" } : "-",
              gps ? "TRUE" : "FALSE",
              h.inspector || trackLabel,
              h.status,
              r.photos?.length ? `evidence://${safeTowerSlug}/Flat_${insp.flatNo}/${safeLocSlug}/R${h.revision}_anomaly.jpg` : "None",
              r.siteRectificationPhotos?.length ? `evidence://${safeTowerSlug}/Flat_${insp.flatNo}/${safeLocSlug}/R${h.revision}_rectified.jpg` : "None",
              h.comment || "-"
            ]);
          });
        });
      });
    });

    const summaryHeader = ["Project", "Unit Type", "Tower", "Floor", "Flat", "Overall MEP TAT", "Overall Civil QC TAT", "Final Inspection TAT", "Total Snags", "Closed", "Open Rework"];
    const summaryMetrics = [
      insp.project,
      insp.unitType,
      insp.tower,
      insp.floor,
      `Flat ${insp.flatNo}`,
      Store.formatDurationSec(tots.overallMepSec),
      Store.formatDurationSec(tots.overallCivilSec),
      Store.formatDurationSec(tots.finalUnitSec),
      { v: rows.length, t: "Number" },
      { v: closedCount, t: "Number" },
      { v: openCount, t: "Number" }
    ];
    const snagHeader = ["Location", "Parameter / Category", "Defect Description", "Issued By", "Issue Date (R0)", "Anomaly Photo", "Rectification Photo", "Revision Count", "Closure Date", "Turnaround Time (TAT)"];
    const revHeader = ["Snag_ID", "Tower", "Floor", "Flat", "Location", "Track", "Revision_Index", "Start_Timestamp", "End_Timestamp", "Calculated_TAT_Minutes", "Calculated_TAT_Formatted", "Start_GPS_Latitude", "Start_GPS_Longitude", "Geofence_Verified", "Inspector_Name", "Status", "Anomaly_Photo_URL", "Rectification_Photo_URL", "Comments"];

    const xmlDoc = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="hdr"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#1E3A8A" ss:Pattern="Solid"/></Style>
  <Style ss:ID="sub"><Font ss:Bold="1"/></Style>
 </Styles>
 <Worksheet ss:Name="Unit_Summary">
  <Table>
   ${xmlRow(["AURO REALTY — UNIT SUMMARY & TRADE-WISE SNAG REPORT (Trade Filter: " + tradeFilter + ")"], "sub")}
   ${xmlRow(summaryHeader, "hdr")}
   ${xmlRow(summaryMetrics)}
   <Row></Row>
   ${xmlRow(snagHeader, "hdr")}
   ${rows.length ? rows.map((rw) => xmlRow(rw)).join("\n   ") : xmlRow(["No snags matching filter " + tradeFilter])}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="Inspection_Revision_Logs">
  <Table>
   ${xmlRow(revHeader, "hdr")}
   ${revLogRows.length ? revLogRows.map((rw) => xmlRow(rw)).join("\n   ") : xmlRow(["No revision cycles recorded yet."])}
  </Table>
 </Worksheet>
</Workbook>`;

    const blob = new Blob([xmlDoc], { type: "application/vnd.ms-excel;charset=utf-8;" });
    downloadBlob(blob, `AURO_QMS_MultiRev_${insp.tower.replace(/\s+/g, "_")}_Flat_${insp.flatNo}_${tradeFilter.replace(/\W+/g, "_")}.xls`);
  }

  // ================= 4. QUALITY HEAD VIEW (APPROVES NEW ROOMS & CHECKLIST POINTS) =================
  function renderQualityHead(root) {
    const pending = state.changeRequests.filter((r) => r.status === "PENDING");
    const history = state.changeRequests.filter((r) => r.status !== "PENDING");

    let html = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Quality Head — Room &amp; Checklist Addition Approvals</h2>
            <div class="muted">New room/area folders and checklist point additions requested by Site Admin require your approval.</div>
          </div>
          <span class="status-pill status-PENDING">${pending.length} Pending</span>
        </div>

        ${
          pending.length === 0
            ? `<div class="muted">No pending requests from Site Admin.</div>`
            : `<div class="table-wrap">
                <table>
                  <thead><tr><th>Type</th><th>Unit / Room / Parameter</th><th>Proposed Addition</th><th>Requested</th><th>Actions</th></tr></thead>
                  <tbody>
                    ${pending
                      .map(
                        (req) => `
                        <tr>
                          <td><strong>${esc(req.type)}</strong></td>
                          <td>${esc(req.unitType)} → ${esc(req.locationName)}${req.itemName ? ` → ${esc(req.itemName)}` : ""}</td>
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
        <div class="card-header"><h3 class="card-title">Processed Requests (${history.length})</h3></div>
        ${
          history.length === 0
            ? `<div class="muted">No processed requests yet.</div>`
            : `<div class="table-wrap">
                <table>
                  <thead><tr><th>Type</th><th>Unit / Room</th><th>Addition</th><th>Status</th><th>Reviewed At</th></tr></thead>
                  <tbody>
                    ${history
                      .map(
                        (req) => `
                        <tr>
                          <td>${esc(req.type)}</td>
                          <td>${esc(req.unitType)} → ${esc(req.locationName)}</td>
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
        const unitList = getUnitChecklist(req.unitType);
        if (req.type === "ADD_ROOM") {
          unitList.push({ id: Store.uid("loc"), name: req.newText, items: [{ id: Store.uid("item"), name: "Flooring", points: [] }] });
        } else if (req.type === "ADD_POINT") {
          const loc = unitList.find((l) => l.id === req.locationId);
          const it = loc?.items.find((i) => i.id === req.itemId);
          if (it) {
            const maxSno = unitList.flatMap((l) => getLocPoints(l)).reduce((m, x) => Math.max(m, x.pt.sno), 0);
            it.points.push({ id: Store.uid("cp"), sno: maxSno + 1, parameter: it.name, defectCategory: req.defectCategory || "Misc", text: req.newText });
          }
        }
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

  // ================= 5. SITE ADMIN VIEW (ADD-ONLY CUSTOMIZATION + TOWER GEOFENCE 75m-500m) =================
  function renderSiteAdmin(root) {
    const pendingCount = state.changeRequests.filter((r) => r.status === "PENDING").length;
    const unitList = getUnitChecklist(ui.adminUnitType);
    const meta = window.PEARL_EXCEL_META || { defectCategories: ["Misc"] };

    let html = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Site Admin — Project &amp; Checklist Configuration</h2>
            <div class="muted">Add new room/area folders or new checklist points (gated by Quality Head approval; standard corporate points cannot be deleted).</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <select id="admin-unit-select" style="width:auto;">
              ${Object.keys(state.checklists)
                .map((ut) => `<option value="${esc(ut)}" ${ui.adminUnitType === ut ? "selected" : ""}>${esc(ut)} Checklist</option>`)
                .join("")}
            </select>
            ${pendingCount > 0 ? `<span class="status-pill status-PENDING">${pendingCount} Awaiting Quality Head</span>` : ""}
          </div>
        </div>

        <div class="tabs">
          <button class="tab-btn ${ui.adminTab === "locations" ? "active" : ""}" data-admin-tab="locations">Add Room / Area Folders (QH Approval)</button>
          <button class="tab-btn ${ui.adminTab === "points" ? "active" : ""}" data-admin-tab="points">Add Checklist Points (QH Approval)</button>
          <button class="tab-btn ${ui.adminTab === "roles" ? "active" : ""}" data-admin-tab="roles">Roles &amp; Towers</button>
          <button class="tab-btn ${ui.adminTab === "geofence" ? "active" : ""}" data-admin-tab="geofence">Tower Geofence (50m–500m)</button>
          <button class="tab-btn ${ui.adminTab === "backup" ? "active" : ""}" data-admin-tab="backup">💾 JSON Backup / Restore</button>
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
        <div class="alert alert-info">Adding a new room/area folder (e.g., Second Kitchen or Extra Bedroom in duplexes) requires <strong>Quality Head Approval</strong>.</div>
        <div style="display:flex; gap:8px; margin-bottom:14px;">
          <input type="text" id="admin-new-loc" placeholder="New Room / Area Name (e.g., Second Kitchen, Duplex Bedroom)..." />
          <button class="btn btn-primary" id="btn-admin-add-loc">Request Add Room</button>
        </div>
        <table>
          <thead><tr><th>Room / Area (${esc(ui.adminUnitType)})</th><th>Parameters</th><th>Questions</th></tr></thead>
          <tbody>
            ${unitList.map((loc) => `<tr><td><strong>${esc(loc.name)}</strong></td><td>${loc.items.length}</td><td>${getLocPoints(loc).length}</td></tr>`).join("")}
          </tbody>
        </table>
      `;
      document.getElementById("btn-admin-add-loc").onclick = () => {
        const name = document.getElementById("admin-new-loc").value.trim();
        if (!name) return;
        state.changeRequests.unshift({
          id: Store.uid("req"),
          type: "ADD_ROOM",
          unitType: ui.adminUnitType,
          locationName: name,
          newText: name,
          status: "PENDING",
          requestedAt: new Date().toLocaleString()
        });
        save();
        alert("New room folder request sent to Quality Head!");
        render();
      };
    } else if (ui.adminTab === "points") {
      const loc = unitList.find((l) => l.id === ui.adminLocId) || unitList[0];
      ui.adminLocId = loc?.id || "";
      const item = loc?.items.find((i) => i.id === ui.adminItemId) || loc?.items[0];
      ui.adminItemId = item?.id || "";

      content.innerHTML = `
        <div class="alert alert-info">Add new checklist questions (gated by <strong>Quality Head Approval</strong>). Existing corporate questions are locked against deletion.</div>
        <div class="grid-2" style="margin-bottom:12px;">
          <div>
            <label class="field-label">Room / Area</label>
            <select id="admin-pt-loc">${unitList.map((l) => `<option value="${esc(l.id)}" ${l.id === loc?.id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select>
          </div>
          <div>
            <label class="field-label">Parameter</label>
            <select id="admin-pt-item">${(loc?.items || []).map((i) => `<option value="${esc(i.id)}" ${i.id === item?.id ? "selected" : ""}>${esc(i.name)}</option>`).join("")}</select>
          </div>
        </div>
        <div class="grid-2" style="margin-bottom:14px;">
          <input type="text" id="admin-new-pt" placeholder="New checklist question..." />
          <div style="display:flex; gap:8px;">
            <select id="admin-new-defect">${meta.defectCategories.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join("")}</select>
            <button class="btn btn-primary" id="btn-admin-add-pt" style="white-space:nowrap;">Request Add Point</button>
          </div>
        </div>
        <table>
          <thead><tr><th>S.No</th><th>Question</th><th>Defect Category</th></tr></thead>
          <tbody>
            ${(item?.points || []).map((pt) => `<tr><td>#${pt.sno}</td><td>${esc(pt.text)}</td><td>${esc(pt.defectCategory)}</td></tr>`).join("")}
          </tbody>
        </table>
      `;
      document.getElementById("admin-pt-loc").onchange = (e) => { ui.adminLocId = e.target.value; ui.adminItemId = ""; render(); };
      document.getElementById("admin-pt-item").onchange = (e) => { ui.adminItemId = e.target.value; render(); };
      document.getElementById("btn-admin-add-pt").onclick = () => {
        const text = document.getElementById("admin-new-pt").value.trim();
        const defectCategory = document.getElementById("admin-new-defect").value;
        if (!text || !loc || !item) return;
        state.changeRequests.unshift({
          id: Store.uid("req"),
          type: "ADD_POINT",
          unitType: ui.adminUnitType,
          locationId: loc.id,
          locationName: loc.name,
          itemId: item.id,
          itemName: item.name,
          defectCategory,
          newText: text,
          status: "PENDING",
          requestedAt: new Date().toLocaleString()
        });
        save();
        alert("New checklist point request sent to Quality Head!");
        render();
      };
    } else if (ui.adminTab === "roles") {
      const ticRole = state.roles.find((r) => r.id === "tower_incharge");
      content.innerHTML = `
        <div class="grid-2" style="margin-bottom:14px;">
          <div>
            <label class="field-label">Add Custom Role</label>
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
          <thead><tr><th>Role Name</th><th>Description</th></tr></thead>
          <tbody>
            ${state.roles.map((r) => `<tr><td><strong>${esc(r.name)}</strong></td><td class="muted">${esc(r.description)}</td></tr>`).join("")}
          </tbody>
        </table>
      `;
      document.getElementById("btn-admin-add-role").onclick = () => {
        const name = document.getElementById("admin-new-role").value.trim();
        if (!name) return;
        state.roles.push({ id: Store.uid("role"), name, code: name.toUpperCase().replace(/\s+/g, "_"), description: "Custom role", builtIn: false });
        save();
        render();
      };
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
      content.innerHTML = `
        <div class="alert alert-info">Tower-level GPS geofencing (radius between <strong>50m and 500m</strong>).</div>
        <table>
          <thead><tr><th>Tower</th><th>Latitude</th><th>Longitude</th><th>Radius (50–500m)</th><th>Save</th></tr></thead>
          <tbody>
            ${state.towers
              .map((t) => {
                const g = state.towerGeofences[t] || { lat: 17.4435, lng: 78.3772, radiusMeters: 50 };
                return `
                  <tr>
                    <td><strong>${esc(t)}</strong></td>
                    <td><input type="number" step="0.0001" id="geo-lat-${esc(t)}" value="${esc(g.lat)}" /></td>
                    <td><input type="number" step="0.0001" id="geo-lng-${esc(t)}" value="${esc(g.lng)}" /></td>
                    <td><input type="number" min="50" max="500" id="geo-rad-${esc(t)}" value="${esc(g.radiusMeters)}" /></td>
                    <td><button class="btn btn-primary btn-sm" data-save-tgeo="${esc(t)}">Save</button></td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      `;
      content.querySelectorAll("[data-save-tgeo]").forEach((btn) => {
        btn.onclick = () => {
          const t = btn.dataset.saveTgeo;
          const rad = Math.min(500, Math.max(50, Number(document.getElementById(`geo-rad-${t}`).value) || 50));
          state.towerGeofences[t] = {
            lat: Number(document.getElementById(`geo-lat-${t}`).value) || 17.4435,
            lng: Number(document.getElementById(`geo-lng-${t}`).value) || 78.3772,
            radiusMeters: rad
          };
          save();
          alert(`Saved ${t} geofence (Radius: ${rad}m)`);
          render();
        };
      });
    } else if (ui.adminTab === "backup") {
      content.innerHTML = `
        <div class="alert alert-info">Export a full JSON snapshot of all flats, photos, revision logs, and configuration, or restore from a saved JSON backup.</div>
        <div style="display:flex; flex-wrap:wrap; gap:12px; align-items:center;">
          <button class="btn btn-primary" id="btn-export-json">⬇ Download Full JSON Backup</button>
          <label class="btn btn-outline" style="cursor:pointer;">
            ⬆ Restore From JSON Backup
            <input type="file" id="inp-import-json" accept="application/json,.json" style="display:none;" />
          </label>
        </div>
      `;
      document.getElementById("btn-export-json").onclick = () => {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
        downloadBlob(blob, `AURO_QMS_Backup_${new Date().toISOString().slice(0, 10)}.json`);
      };
      document.getElementById("inp-import-json").onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result));
            if (!parsed || !Array.isArray(parsed.inspections) || !parsed.checklists) {
              alert("Invalid QMS backup JSON.");
              return;
            }
            state = parsed;
            save();
            alert("Backup restored successfully!");
            render();
          } catch (err) {
            alert("Failed to parse JSON backup: " + err.message);
          }
        };
        reader.readAsText(file);
      };
    }
  }

  // ================= 6. CENTRALIZED QMS ANALYTICS DASHBOARD (8 MANDATORY KPIs) =================
  function medianOf(arr) {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 !== 0 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
  }

  function avgOf(arr) {
    if (!arr.length) return null;
    return Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
  }

  function renderDashboard(root) {
    let totalPointsChecked = 0, r0Cleared = 0;
    const overallMepSecs = [], overallCivilSecs = [], finalUnitSecs = [];
    const locMepMap = {}, locCivilMap = {}, locRevCount = {};
    const revTatMap = { civil: { 0: [], 1: [], 2: [] }, mep: { 0: [], 1: [], 2: [] } };
    const tradeSnagCounts = {}; // { [parameter]: { total, open, closed } }
    const deferredList = [];
    const towerSummary = {}; // { [tower]: { total, declared, civilOk, mepOk, finalOk } }
    const allCycleRows = [];

    state.inspections.forEach((insp) => {
      const unitLocs = getFlatChecklist(insp);
      const st = getInspectionStats(insp);
      const tots = Store.computeOverallTats(insp, unitLocs);
      if (tots.overallMepSec !== null) overallMepSecs.push(tots.overallMepSec);
      if (tots.overallCivilSec !== null) overallCivilSecs.push(tots.overallCivilSec);
      if (tots.finalUnitSec !== null) finalUnitSecs.push(tots.finalUnitSec);

      towerSummary[insp.tower] = towerSummary[insp.tower] || { total: 0, declared: 0, civilOk: 0, mepOk: 0, finalOk: 0 };
      const ts = towerSummary[insp.tower];
      ts.total++;
      if (insp.siteDeclared) ts.declared++;
      if (st.civil.locsApproved === st.totalLocs && st.totalLocs > 0) ts.civilOk++;
      if (st.mep.locsApproved === st.totalLocs && st.totalLocs > 0) ts.mepOk++;
      if (insp.towerInChargeApprovedAt) ts.finalOk++;

      (insp.inspectionCycles || []).forEach((c) => {
        const locName = c.locationName || c.locationId;
        const sec = Number(c.calculatedTatSeconds) || 0;
        if (c.track === "mep") {
          locMepMap[locName] = locMepMap[locName] || [];
          locMepMap[locName].push(sec);
        } else {
          locCivilMap[locName] = locCivilMap[locName] || [];
          locCivilMap[locName].push(sec);
        }
        locRevCount[locName] = (locRevCount[locName] || 0) + 1;
        const tier = Math.min(2, c.revisionIndex || 0);
        if (revTatMap[c.track]) revTatMap[c.track][tier].push(sec);

        allCycleRows.push({
          tower: insp.tower,
          floor: insp.floor,
          flat: insp.flatNo,
          locName,
          track: c.track === "mep" ? "MEP QC" : "Civil QC",
          rev: `R${c.revisionIndex || 0}`,
          inspector: c.inspectorUserId || "-",
          gps: c.startGps ? `${Number(c.startGps.lat).toFixed(4)}, ${Number(c.startGps.lng).toFixed(4)} (${c.startGps.distanceMeters || 0}m)` : "-",
          start: c.startTimestamp ? c.startTimestamp.replace("T", " ").slice(0, 16) : "-",
          end: c.endTimestamp ? c.endTimestamp.replace("T", " ").slice(0, 16) : "-",
          tat: Store.formatDurationSec(sec),
          status: c.status,
          photo: Store.getPhoto(insp, c.startPhotoUrl) || null
        });
      });

      ["civil", "mep"].forEach((track) => {
        unitLocs.forEach((loc) => {
          getLocPoints(loc).forEach(({ item, pt }) => {
            const r = insp.responses?.[Store.getRespKey(track, pt.id)];
            if (!r || !r.value) return;
            totalPointsChecked++;
            if ((r.revision || 0) === 0 && !r.hadAnomaly && (r.value === "YES" || r.value === "NA")) r0Cleared++;
            if (r.hadAnomaly || r.value === "NO" || r.value === "DEFERRED") {
              const param = pt.parameter || item.name;
              tradeSnagCounts[param] = tradeSnagCounts[param] || { total: 0, open: 0, closed: 0 };
              tradeSnagCounts[param].total++;
              if (r.value === "NO") tradeSnagCounts[param].open++;
              else tradeSnagCounts[param].closed++;
            }
            if (r.value === "DEFERRED" || r.siteRectificationStatus === "Rectification Done Later") {
              deferredList.push({
                unit: `${insp.tower} / Flat ${insp.flatNo}`,
                loc: loc.name,
                track: track.toUpperCase(),
                param: pt.parameter || item.name,
                snag: `#${pt.sno} ${pt.text}`,
                note: r.siteRectificationComment || r.comment || "Deferred to possession"
              });
            }
          });
        });
      });
    });

    const ftrPct = totalPointsChecked > 0 ? ((r0Cleared / totalPointsChecked) * 100).toFixed(1) : "100.0";
    const totalLocsVisited = Object.keys(locRevCount).length || 1;
    const avgRevsPerLoc = (allCycleRows.length / totalLocsVisited).toFixed(2);
    const allRoomNames = [...new Set([...Object.keys(locMepMap), ...Object.keys(locCivilMap)])];
    const hotspotList = Object.entries(locRevCount).sort((a, b) => b[1] - a[1]);
    const maxHotspot = hotspotList[0]?.[1] || 1;
    const tradeLeaderboard = Object.entries(tradeSnagCounts).sort((a, b) => b[1].total - a[1].total);

    const fTower = ui.dashTower || "ALL";
    const fTrack = ui.dashTrack || "ALL";
    const qSearch = (ui.dashSearch || "").toLowerCase().trim();
    const filteredLogs = allCycleRows.filter((r) => {
      if (fTower !== "ALL" && r.tower !== fTower) return false;
      if (fTrack !== "ALL" && r.track !== fTrack) return false;
      if (qSearch && !`${r.tower} ${r.flat} ${r.locName} ${r.inspector} ${r.status}`.toLowerCase().includes(qSearch)) return false;
      return true;
    });
    const pageSize = 50;
    const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
    if (ui.dashPage > totalPages) ui.dashPage = totalPages;
    const pageLogs = filteredLogs.slice((ui.dashPage - 1) * pageSize, ui.dashPage * pageSize);

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">📊 Centralized QMS Analytics Dashboard (8 Core KPIs)</h2>
            <div class="muted">Location-wise &amp; Overall MEP/QC TAT, Final Inspection TAT, Revision-wise TAT, Trade Breakdown &amp; Deferred Register.</div>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <span class="status-pill status-APPROVED">First-Time-Right (R0): ${ftrPct}%</span>
            <button class="btn btn-outline btn-sm" id="btn-dash-csv">⬇ Portfolio CSV</button>
          </div>
        </div>

        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Overall MEP TAT (Avg)</div>
            <div class="kpi-value" style="color:var(--warning);">${Store.formatDurationSec(avgOf(overallMepSecs))}</div>
            <div class="muted">Unit start → 100% MEP approval</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Overall Civil QC TAT (Avg)</div>
            <div class="kpi-value" style="color:var(--primary);">${Store.formatDurationSec(avgOf(overallCivilSecs))}</div>
            <div class="muted">Unit start → 100% Civil QC approval</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Final Inspection TAT (Avg)</div>
            <div class="kpi-value" style="color:var(--success);">${Store.formatDurationSec(avgOf(finalUnitSecs))}</div>
            <div class="muted">Unit start → Tower-In-Charge sign-off</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Avg Cycles / Location</div>
            <div class="kpi-value">${avgRevsPerLoc}</div>
            <div class="muted">${allCycleRows.length} total inspection cycles</div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Tower-Wise Handover Progress Matrix</h3></div>
          <table>
            <thead><tr><th>Tower</th><th>Total Flats</th><th>Declared</th><th>Civil OK</th><th>MEP OK</th><th>Final Sign-Off</th></tr></thead>
            <tbody>
              ${Object.entries(towerSummary)
                .map(
                  ([tw, d]) => `<tr>
                    <td><strong>${esc(tw)}</strong></td>
                    <td>${d.total}</td><td>${d.declared}</td><td>${d.civilOk}</td><td>${d.mepOk}</td><td><strong>${d.finalOk}</strong></td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">Contractor Trade / Parameter Snag Breakdown</h3></div>
          <div class="table-wrap" style="max-height:220px; overflow-y:auto;">
            <table>
              <thead><tr><th>Trade / Parameter</th><th>Total Snags</th><th>Open</th><th>Closed</th></tr></thead>
              <tbody>
                ${
                  tradeLeaderboard.length === 0
                    ? `<tr><td colspan="4" class="muted">No snags recorded yet.</td></tr>`
                    : tradeLeaderboard
                        .map(([p, c]) => `<tr><td><strong>${esc(p)}</strong></td><td>${c.total}</td><td style="color:var(--danger);">${c.open}</td><td style="color:var(--success);">${c.closed}</td></tr>`)
                        .join("")
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">1 &amp; 2. Location-Wise MEP vs. Civil QC TAT</h3></div>
          <div class="table-wrap" style="max-height:290px; overflow-y:auto;">
            <table>
              <thead><tr><th>Location</th><th>MEP TAT (Avg / Med)</th><th>Civil QC TAT (Avg / Med)</th></tr></thead>
              <tbody>
                ${
                  allRoomNames.length === 0
                    ? `<tr><td colspan="3" class="muted">No completed cycles yet.</td></tr>`
                    : allRoomNames
                        .map((rn) => {
                          const mArr = locMepMap[rn] || [];
                          const cArr = locCivilMap[rn] || [];
                          return `<tr>
                            <td><strong>${esc(rn)}</strong></td>
                            <td>${Store.formatDurationSec(avgOf(mArr))} / ${Store.formatDurationSec(medianOf(mArr))}</td>
                            <td>${Store.formatDurationSec(avgOf(cArr))} / ${Store.formatDurationSec(medianOf(cArr))}</td>
                          </tr>`;
                        })
                        .join("")
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">6 &amp; 7. Revision-Wise TAT &amp; Location Rework Hotspots</h3></div>
          <table style="margin-bottom:14px;">
            <thead><tr><th>Revision Tier</th><th>Civil QC Avg TAT</th><th>MEP QC Avg TAT</th></tr></thead>
            <tbody>
              <tr><td><strong>R0 (Initial Pass)</strong></td><td>${Store.formatDurationSec(avgOf(revTatMap.civil[0]))}</td><td>${Store.formatDurationSec(avgOf(revTatMap.mep[0]))}</td></tr>
              <tr><td><strong>R1 (1st Re-Inspection)</strong></td><td>${Store.formatDurationSec(avgOf(revTatMap.civil[1]))}</td><td>${Store.formatDurationSec(avgOf(revTatMap.mep[1]))}</td></tr>
              <tr><td><strong>R2+ (Escalated)</strong></td><td>${Store.formatDurationSec(avgOf(revTatMap.civil[2]))}</td><td>${Store.formatDurationSec(avgOf(revTatMap.mep[2]))}</td></tr>
            </tbody>
          </table>
          <div style="font-weight:700; font-size:12px; margin-bottom:6px; color:var(--text-muted);">REVISIONS REQUIRED PER LOCATION (HOTSPOTS)</div>
          <div style="max-height:130px; overflow-y:auto;">
            ${hotspotList
              .slice(0, 8)
              .map(([rn, cnt]) => {
                const pct = Math.round((cnt / maxHotspot) * 100);
                return `<div style="margin-bottom:6px;">
                  <div style="display:flex; justify-content:space-between; font-size:12px;"><span>${esc(rn)}</span><strong>${cnt} cycle(s)</strong></div>
                  <div style="height:6px; background:#e2e8f0; border-radius:4px;"><div style="width:${pct}%; height:100%; background:#2563eb; border-radius:4px;"></div></div>
                </div>`;
              })
              .join("")}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Deferred Snags Register ("Done Later" — Possession Handover) (${deferredList.length})</h3></div>
        ${
          deferredList.length === 0
            ? `<div class="muted">No deferred snags pending possession.</div>`
            : `<div class="table-wrap" style="max-height:220px; overflow-y:auto;">
                <table>
                  <thead><tr><th>Unit</th><th>Location</th><th>Track</th><th>Parameter</th><th>Snag</th><th>Note</th></tr></thead>
                  <tbody>
                    ${deferredList.map((d) => `<tr><td>${esc(d.unit)}</td><td>${esc(d.loc)}</td><td>${esc(d.track)}</td><td>${esc(d.param)}</td><td>${esc(d.snag)}</td><td>${esc(d.note)}</td></tr>`).join("")}
                  </tbody>
                </table>
              </div>`
        }
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">8. Complete Inspection &amp; Revision Audit History (${filteredLogs.length})</h3>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <input type="text" id="dash-search" value="${esc(ui.dashSearch)}" placeholder="Search flat, location, inspector..." style="width:190px;" />
            <select id="dash-filter-tower" style="width:auto;">
              <option value="ALL">All Towers</option>
              ${state.towers.map((t) => `<option value="${esc(t)}" ${fTower === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
            </select>
            <select id="dash-filter-track" style="width:auto;">
              <option value="ALL">All Disciplines</option>
              <option value="Civil QC" ${fTrack === "Civil QC" ? "selected" : ""}>Civil QC</option>
              <option value="MEP QC" ${fTrack === "MEP QC" ? "selected" : ""}>MEP QC</option>
            </select>
          </div>
        </div>
        <div class="table-wrap" style="max-height:340px; overflow-y:auto;">
          <table>
            <thead>
              <tr><th>Unit</th><th>Location</th><th>Track</th><th>Rev</th><th>Inspector &amp; GPS</th><th>Start → End</th><th>TAT</th><th>Status</th><th>Photo</th></tr>
            </thead>
            <tbody>
              ${
                pageLogs.length === 0
                  ? `<tr><td colspan="9" class="muted">No audit logs matching filter.</td></tr>`
                  : pageLogs
                      .map(
                        (l) => `<tr>
                          <td>${esc(l.tower)} / ${esc(l.flat)}</td>
                          <td><strong>${esc(l.locName)}</strong></td>
                          <td>${esc(l.track)}</td>
                          <td><strong>${esc(l.rev)}</strong></td>
                          <td>${esc(l.inspector)}<div class="muted" style="font-size:10px;">${esc(l.gps)}</div></td>
                          <td style="font-size:11px;">${esc(l.start)}<br/>→ ${esc(l.end)}</td>
                          <td><strong>${esc(l.tat)}</strong></td>
                          <td><span class="status-pill status-${esc(l.status)}">${esc(l.status)}</span></td>
                          <td>${l.photo ? `<img src="${l.photo}" class="thumb-img" style="width:48px; height:30px;" data-lightbox-title="${esc(l.locName)} (${esc(l.rev)})" />` : "-"}</td>
                        </tr>`
                      )
                      .join("")
              }
            </tbody>
          </table>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:10px;">
          <span class="muted">Page ${ui.dashPage} of ${totalPages}</span>
          <div style="display:flex; gap:6px;">
            <button class="btn btn-outline btn-sm" id="btn-dash-prev" ${ui.dashPage <= 1 ? "disabled" : ""}>← Prev</button>
            <button class="btn btn-outline btn-sm" id="btn-dash-next" ${ui.dashPage >= totalPages ? "disabled" : ""}>Next →</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById("btn-dash-csv").onclick = () => {
      const csvLines = ["Tower,Floor,Flat,Location,Track,Revision,Inspector,Start,End,TAT,Status"];
      filteredLogs.forEach((l) => {
        csvLines.push([l.tower, l.floor, l.flat, l.locName, l.track, l.rev, l.inspector, l.start, l.end, l.tat, l.status].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","));
      });
      downloadBlob(new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" }), `AURO_QMS_Portfolio_${new Date().toISOString().slice(0, 10)}.csv`);
    };
    document.getElementById("dash-search").oninput = (e) => {
      const pos = e.target.selectionStart || e.target.value.length;
      ui.dashSearch = e.target.value;
      ui.dashPage = 1;
      render();
      const el = document.getElementById("dash-search");
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    };
    document.getElementById("dash-filter-tower").onchange = (e) => { ui.dashTower = e.target.value; ui.dashPage = 1; render(); };
    document.getElementById("dash-filter-track").onchange = (e) => { ui.dashTrack = e.target.value; ui.dashPage = 1; render(); };
    document.getElementById("btn-dash-prev").onclick = () => { if (ui.dashPage > 1) { ui.dashPage--; render(); } };
    document.getElementById("btn-dash-next").onclick = () => { if (ui.dashPage < totalPages) { ui.dashPage++; render(); } };
    root.querySelectorAll("[data-lightbox-title]").forEach((img) => {
      img.onclick = () => openPhotoLightbox(img.dataset.lightboxTitle, img.src);
    });
  }

  function render() {
    const root = document.getElementById("main-app");
    try {
      renderTopbar();
      const roleId = state.activeRoleId;
      if (roleId === "site_rep") renderSiteRep(root);
      else if (roleId === "civil_qc") renderQcTrack(root, "civil");
      else if (roleId === "mep_qc") renderQcTrack(root, "mep");
      else if (roleId === "tower_incharge") renderTowerInCharge(root);
      else if (roleId === "quality_head") renderQualityHead(root);
      else if (roleId === "site_admin") renderSiteAdmin(root);
      else if (roleId === "dashboard") renderDashboard(root);
      else {
        const custom = state.roles.find((r) => r.id === roleId);
        root.innerHTML = `<div class="card"><h2 class="card-title">${esc(custom?.name || "Custom Role")}</h2><p class="muted">${esc(custom?.description || "")}</p></div>`;
      }
      if (ui.saveError) {
        const warn = document.createElement("div");
        warn.className = "alert alert-danger";
        warn.innerHTML = `⚠ <strong>Storage Warning:</strong> ${esc(ui.saveError)}`;
        root.prepend(warn);
      }
      startLiveTimerTick();
    } catch (err) {
      console.error("Render error:", err);
      root.innerHTML = `
        <div class="card">
          <div class="alert alert-danger"><strong>UI Recovery Mode:</strong> ${esc(err.message)}</div>
          <div style="display:flex; gap:8px;">
            <button class="btn btn-primary" id="btn-recover-json">⬇ Download Raw JSON Backup</button>
            <button class="btn btn-outline" id="btn-recover-reset">Reset Demo State</button>
          </div>
        </div>
      `;
      document.getElementById("btn-recover-json").onclick = () => {
        downloadBlob(new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }), "AURO_QMS_Recovery.json");
      };
      document.getElementById("btn-recover-reset").onclick = () => {
        state = Store.resetDemoState();
        render();
      };
    }
  }

  render();
})();
