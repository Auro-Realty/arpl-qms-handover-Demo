// Pure-JS PDF 1.4 Binary Generator (Landscape A4 Normalized Inspection_Revision_Logs Format)
// Matches the normalized Excel Inspection_Revision_Logs layout: one row per revision cycle (R0, R1, R2...)
// with Snag_ID, Location, Track, Revision, Start/End Timestamps, TAT (Min & Fmt), GPS & Geofence,
// Inspector, Status, Comments, and embedded Anomaly & Rectification JPEG thumbnails.

(function () {
  const encoder = new TextEncoder();

  function pdfStr(str) {
    return String(str ?? "")
      .replace(/→/g, "->")
      .replace(/•/g, "-")
      .replace(/°/g, " deg")
      .replace(/²/g, "2")
      .replace(/₹/g, "INR ")
      .replace(/✓/g, "OK")
      .replace(/✕/g, "X")
      .replace(/[^\x20-\x7E]/g, " ")
      .replace(/\\/g, "\\\\")
      .replace(/\(/g, "\\(")
      .replace(/\)/g, "\\)");
  }

  function dataUrlToBytes(dataUrl) {
    if (!dataUrl || typeof dataUrl !== "string") return null;
    const idx = dataUrl.indexOf(",");
    if (idx === -1) return null;
    const bin = atob(dataUrl.slice(idx + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function getJpegDimensions(bytes) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] === 0xff) {
        const marker = bytes[i + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          const height = (bytes[i + 5] << 8) | bytes[i + 6];
          const width = (bytes[i + 7] << 8) | bytes[i + 8];
          return { width, height };
        }
        const len = (bytes[i + 2] << 8) | bytes[i + 3];
        if (len < 2) break;
        i += 2 + len;
      } else {
        i++;
      }
    }
    return { width: 360, height: 220 };
  }

  function wrapText(text, maxChars) {
    const words = String(text ?? "").split(/\s+/);
    const lines = [];
    let cur = "";
    for (const w of words) {
      if (w.length > maxChars) {
        if (cur) { lines.push(cur); cur = ""; }
        for (let k = 0; k < w.length; k += maxChars) {
          lines.push(w.slice(k, k + maxChars));
        }
      } else if ((cur + " " + w).trim().length > maxChars) {
        if (cur) lines.push(cur);
        cur = w;
      } else {
        cur = cur ? cur + " " + w : w;
      }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  }

  function fmtDur(sec) {
    if (window.HandoverStore?.formatDurationSec) return window.HandoverStore.formatDurationSec(sec);
    if (sec === null || sec === undefined || isNaN(sec)) return "-";
    const s = Math.round(sec);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }

  function fmtTsFull(iso) {
    if (!iso) return "-";
    return iso.replace("T", " ").slice(0, 19);
  }

  function generateHandoverPdfBlob(insp, checklist) {
    const PAGE_W = 842;
    const PAGE_H = 595;
    const MARGIN = 28;
    const CONTENT_W = PAGE_W - MARGIN * 2; // 786 pt

    const images = [];
    const imageMap = new Map();

    function registerImage(refOrUrl) {
      const dataUrl = window.HandoverStore?.getPhoto ? window.HandoverStore.getPhoto(insp, refOrUrl) : refOrUrl;
      if (!dataUrl || !dataUrl.startsWith("data:image/jpeg")) return null;
      if (imageMap.has(dataUrl)) return imageMap.get(dataUrl);
      const bytes = dataUrlToBytes(dataUrl);
      if (!bytes) return null;
      const dims = getJpegDimensions(bytes);
      const img = { name: `Im${images.length + 1}`, bytes, width: dims.width, height: dims.height };
      images.push(img);
      imageMap.set(dataUrl, img);
      return img;
    }

    const pages = []; // { ops: string, usedImages: Set }
    let curOps = [];
    let curPageImages = new Set();
    let y = PAGE_H - MARGIN;

    function drawText(x, yPos, text, font = "F1", size = 7.2, rgb = [0.06, 0.09, 0.16]) {
      curOps.push(`BT /${font} ${size} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg ${x.toFixed(1)} ${yPos.toFixed(1)} Td (${pdfStr(text)}) Tj ET`);
    }

    function drawRect(x, yPos, w, h, fillRgb, strokeRgb) {
      curOps.push("q");
      if (fillRgb) curOps.push(`${fillRgb[0]} ${fillRgb[1]} ${fillRgb[2]} rg`);
      if (strokeRgb) curOps.push(`${strokeRgb[0]} ${strokeRgb[1]} ${strokeRgb[2]} RG 0.5 w`);
      curOps.push(`${x.toFixed(1)} ${yPos.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re ${fillRgb && strokeRgb ? "B" : fillRgb ? "f" : "S"}`);
      curOps.push("Q");
    }

    function drawImage(img, x, yBottom, w, h) {
      curPageImages.add(img);
      curOps.push(`q ${w.toFixed(1)} 0 0 ${h.toFixed(1)} ${x.toFixed(1)} ${yBottom.toFixed(1)} cm /${img.name} Do Q`);
    }

    // Normalized columns matching Inspection_Revision_Logs (total = 786 pt)
    const cols = [
      { label: "Snag", w: 34 },
      { label: "Location / Track", w: 66 },
      { label: "Rev", w: 26 },
      { label: "Start -> End Timestamp", w: 82 },
      { label: "TAT (Min/Fmt)", w: 52 },
      { label: "GPS & Geofence", w: 68 },
      { label: "Inspector", w: 64 },
      { label: "Status", w: 64 },
      { label: "Comments & Defect", w: 150 },
      { label: "Anomaly Photo", w: 90 },
      { label: "Rectification Photo", w: 90 }
    ];

    function drawTableHeader() {
      const hdrH = 20;
      drawRect(MARGIN, y - hdrH, CONTENT_W, hdrH, [0.12, 0.25, 0.55], [0.12, 0.25, 0.55]);
      let x = MARGIN;
      cols.forEach((c) => {
        drawText(x + 3, y - 13, c.label, "F2", 7, [1, 1, 1]);
        x += c.w;
      });
      y -= hdrH;
    }

    function newPage(withTableHeader = true) {
      if (curOps.length > 0) pages.push({ ops: curOps.join("\n"), usedImages: curPageImages });
      curOps = [];
      curPageImages = new Set();
      y = PAGE_H - MARGIN;
      drawText(
        MARGIN,
        14,
        `AURO REALTY | Inspection_Revision_Logs Report (AR/QA/CL/03/77) | ${insp.project} | ${insp.tower} - ${insp.floor} - Flat ${insp.flatNo} | Page ${pages.length + 1}`,
        "F1",
        7.2,
        [0.45, 0.45, 0.45]
      );
      if (withTableHeader) drawTableHeader();
    }

    function ensureSpace(needed, withTableHeader = true) {
      if (y - needed < MARGIN + 18) newPage(withTableHeader);
    }

    // Flatten into 1 normalized row per revision cycle (R0, R1, R2...)
    const revRows = [];
    ["civil", "mep"].forEach((track) => {
      const trackCode = track === "civil" ? "CIVIL_QC" : "MEP_QC";
      (checklist || []).forEach((loc) => {
        const locCycles = (insp.inspectionCycles || []).filter((c) => c.locationId === loc.id && c.track === track);
        (loc.items || []).forEach((item) => {
          (item.points || []).forEach((pt) => {
            const r = insp.responses?.[`${track}_${pt.id}`];
            if (!r) return;
            const isSnag = r.hadAnomaly || r.value === "NO" || r.value === "NA" || r.siteRectified || (r.revisionHistory && r.revisionHistory.length > 0);
            if (!isSnag) return;

            const hist = Array.isArray(r.revisionHistory) && r.revisionHistory.length > 0
              ? r.revisionHistory
              : [{
                  revision: r.revision || 0,
                  startTimestamp: r.issueDate,
                  endTimestamp: r.closureDate,
                  tatSeconds: 0,
                  status: r.value === "YES" ? "Closed (YES)" : r.value === "NA" ? "Closed (N/A)" : "Rejected (NO)",
                  inspector: r.issuedBy || trackCode,
                  comment: r.comment || "-",
                  anomalyPhotoDataUrl: r.photos?.[0]?.dataUrl || null,
                  rectificationPhotoDataUrl: r.siteRectificationPhotos?.[0]?.dataUrl || null
                }];

            hist.forEach((h) => {
              const cyc = locCycles.find((c) => c.cycleId === h.cycleId || c.revisionIndex === h.revision) || {};
              const gps = h.startGps || cyc.startGps || null;
              const anomData = h.anomalyPhotoDataUrl || r.photos?.[0]?.dataUrl || null;
              const rectData = h.rectificationPhotoDataUrl || (h.revision > 0 ? r.siteRectificationPhotos?.[0]?.dataUrl : null) || null;
              revRows.push({
                snagId: `#${pt.sno}`,
                location: loc.name,
                trackCode,
                rev: `R${h.revision}`,
                startTs: fmtTsFull(h.startTimestamp),
                endTs: fmtTsFull(h.endTimestamp),
                tatMins: h.tatSeconds ? (Number(h.tatSeconds) / 60).toFixed(1) : "0.0",
                tatFmt: fmtDur(h.tatSeconds),
                lat: gps?.lat !== undefined ? Number(gps.lat).toFixed(5) : "-",
                lng: gps?.lng !== undefined ? Number(gps.lng).toFixed(5) : "-",
                geoOk: gps ? "TRUE" : "FALSE",
                inspector: h.inspector || r.issuedBy || trackCode,
                status: h.status || "-",
                comment: h.comment || "-",
                defectText: `${pt.parameter || item.name}${pt.defectCategory ? " (" + pt.defectCategory + ")" : ""}: ${pt.text}`,
                anomData,
                rectData
              });
            });
          });
        });
      });
    });

    const overall = window.HandoverStore?.computeOverallTats ? window.HandoverStore.computeOverallTats(insp, checklist) : {};

    newPage(false);
    drawRect(MARGIN, y - 42, CONTENT_W, 42, [0.06, 0.09, 0.16], null);
    drawText(MARGIN + 10, y - 16, "AURO REALTY PRIVATE LIMITED — INSPECTION REVISION LOGS REPORT", "F2", 12, [1, 1, 1]);
    drawText(
      MARGIN + 10,
      y - 31,
      `${insp.project} | ${insp.unitType} | ${insp.tower} | ${insp.floor} | Flat ${insp.flatNo} | Revision Rows: ${revRows.length} | Overall Civil TAT: ${fmtDur(overall.overallCivilSec)} | Overall MEP TAT: ${fmtDur(overall.overallMepSec)} | Final TAT: ${fmtDur(overall.finalUnitSec)}`,
      "F1",
      7.8,
      [0.85, 0.9, 0.98]
    );
    y -= 50;

    if (revRows.length === 0) {
      drawRect(MARGIN, y - 36, CONTENT_W, 36, [0.94, 0.99, 0.95], [0.5, 0.85, 0.6]);
      drawText(MARGIN + 12, y - 22, "Zero snags raised. All checkpoints cleared on First-Time-Right (R0) across Civil QC and MEP QC.", "F2", 10, [0.08, 0.45, 0.2]);
      y -= 46;
    } else {
      drawTableHeader();
      revRows.forEach((rw, idx) => {
        const anomImg = rw.anomData ? registerImage(rw.anomData) : null;
        const rectImg = rw.rectData ? registerImage(rw.rectData) : null;

        const commentLines = wrapText(rw.comment, 34);
        const defectLines = wrapText(rw.defectText, 34);
        const cLines = [...commentLines, ...defectLines];
        const rowH = Math.max(anomImg || rectImg ? 54 : 34, cLines.length * 9 + 10);
        ensureSpace(rowH + 2, true);

        const bg = idx % 2 === 0 ? [1, 1, 1] : [0.98, 0.985, 0.995];
        drawRect(MARGIN, y - rowH, CONTENT_W, rowH, bg, [0.82, 0.85, 0.9]);

        let x = MARGIN;
        // 1. Snag_ID
        drawText(x + 3, y - 12, rw.snagId, "F2", 7.5);
        x += cols[0].w;

        // 2. Location / Track
        wrapText(rw.location, 12).slice(0, 2).forEach((ln, li) => drawText(x + 3, y - 12 - li * 9, ln, "F2", 7.1));
        drawText(x + 3, y - 31, rw.trackCode, "F1", 6.8, [0.12, 0.25, 0.55]);
        x += cols[1].w;

        // 3. Revision_Index
        drawText(x + 5, y - 12, rw.rev, "F2", 7.8, [0.12, 0.25, 0.55]);
        x += cols[2].w;

        // 4. Start -> End
        drawText(x + 3, y - 12, rw.startTs, "F1", 6.6);
        drawText(x + 3, y - 22, rw.endTs, "F1", 6.6);
        x += cols[3].w;

        // 5. TAT (Min / Fmt)
        drawText(x + 3, y - 12, `${rw.tatMins}m`, "F1", 7.1);
        drawText(x + 3, y - 23, rw.tatFmt, "F2", 7.6);
        x += cols[4].w;

        // 6. GPS & Geofence
        drawText(x + 3, y - 12, rw.lat, "F1", 6.8);
        drawText(x + 3, y - 21, rw.lng, "F1", 6.8);
        drawText(x + 3, y - 31, `Geo: ${rw.geoOk}`, "F2", 6.8, rw.geoOk === "TRUE" ? [0.08, 0.5, 0.2] : [0.75, 0.1, 0.1]);
        x += cols[5].w;

        // 7. Inspector
        wrapText(rw.inspector, 12).slice(0, 3).forEach((ln, li) => drawText(x + 3, y - 12 - li * 9, ln, "F1", 6.8));
        x += cols[6].w;

        // 8. Status
        const stColor = rw.status.includes("Closed") ? [0.08, 0.5, 0.2] : [0.75, 0.1, 0.1];
        wrapText(rw.status, 12).slice(0, 2).forEach((ln, li) => drawText(x + 3, y - 12 - li * 9, ln, "F2", 7, stColor));
        x += cols[7].w;

        // 9. Comments & Defect
        cLines.forEach((ln, li) => {
          const isComment = li < commentLines.length;
          drawText(x + 3, y - 11 - li * 9, ln, isComment ? "F2" : "F1", 6.8, isComment ? [0.06, 0.09, 0.16] : [0.35, 0.4, 0.48]);
        });
        x += cols[8].w;

        // 10. Anomaly Photo
        if (anomImg) drawImage(anomImg, x + 5, y - rowH + 4, 80, rowH - 8);
        else drawText(x + 28, y - 26, "None", "F1", 6.8, [0.55, 0.55, 0.6]);
        x += cols[9].w;

        // 11. Rectification Photo
        if (rectImg) drawImage(rectImg, x + 5, y - rowH + 4, 80, rowH - 8);
        else drawText(x + 28, y - 26, "None", "F1", 6.8, [0.55, 0.55, 0.6]);

        let vx = MARGIN;
        cols.forEach((c) => {
          vx += c.w;
          curOps.push(`q 0.85 0.88 0.92 RG 0.4 w ${vx.toFixed(1)} ${(y - rowH).toFixed(1)} m ${vx.toFixed(1)} ${y.toFixed(1)} l S Q`);
        });

        y -= rowH;
      });
    }

    ensureSpace(34, false);
    y -= 18;
    drawText(MARGIN, y, "Site Representative: Signed          Civil QC: Verified          MEP QC: Verified          Tower-In-Charge: Approved", "F2", 8.5);

    if (curOps.length > 0) pages.push({ ops: curOps.join("\n"), usedImages: curPageImages });

    const chunks = [];
    const offsets = [0];
    let byteLen = 0;

    function pushBytes(u8) { chunks.push(u8); byteLen += u8.length; }
    function pushStr(s) { pushBytes(encoder.encode(s)); }
    function startObj(id) { offsets[id] = byteLen; pushStr(`${id} 0 obj\n`); }
    function endObj() { pushStr("\nendobj\n"); }

    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const firstImgId = 5;
    images.forEach((img, i) => { img.objId = firstImgId + i; });
    const firstPageId = firstImgId + images.length;
    const pageIds = pages.map((_, i) => firstPageId + i * 2);

    startObj(1); pushStr("<< /Type /Catalog /Pages 2 0 R >>"); endObj();
    startObj(2); pushStr(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`); endObj();
    startObj(3); pushStr("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"); endObj();
    startObj(4); pushStr("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"); endObj();

    images.forEach((img) => {
      startObj(img.objId);
      pushStr(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`);
      pushBytes(img.bytes);
      pushStr("\nendstream");
      endObj();
    });

    pages.forEach((pg, i) => {
      const pId = firstPageId + i * 2;
      const cId = pId + 1;
      const streamBytes = encoder.encode(pg.ops);
      const pageXobjDict = Array.from(pg.usedImages).map((img) => `/${img.name} ${img.objId} 0 R`).join(" ");

      startObj(pId);
      pushStr(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${pageXobjDict} >> >> /Contents ${cId} 0 R >>`);
      endObj();

      startObj(cId);
      pushStr(`<< /Length ${streamBytes.length} >>\nstream\n`);
      pushBytes(streamBytes);
      pushStr("\nendstream");
      endObj();
    });

    const totalObjs = firstPageId + pages.length * 2 - 1;
    const xrefPos = byteLen;
    pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
    for (let id = 1; id <= totalObjs; id++) {
      pushStr(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

    return new Blob(chunks, { type: "application/pdf" });
  }

  window.HandoverPdf = { generateHandoverPdfBlob };
})();
