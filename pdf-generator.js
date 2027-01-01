// Pure-JS PDF 1.4 Binary Generator (Landscape A4 Tabular Snag & Rectification Report)
// Streamlined layout: excludes Audit Trail, Initial Room Verification Photos, and all non-snag "YES" items.
// Shows only raised snags and their rectifications with embedded JPEG photos.

(function () {
  const encoder = new TextEncoder();

  function pdfStr(str) {
    return String(str ?? "")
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
      if ((cur + " " + w).trim().length > maxChars) {
        if (cur) lines.push(cur);
        cur = w;
      } else {
        cur = cur ? cur + " " + w : w;
      }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  }

  function formatTat(issueIso, closeIso) {
    if (!issueIso || !closeIso) return "-";
    const d1 = new Date(issueIso);
    const d2 = new Date(closeIso);
    if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return "-";
    const hrs = Math.max(0, Math.round((d2 - d1) / 3600000));
    if (hrs < 24) return `${hrs}h`;
    const days = (hrs / 24).toFixed(1);
    return `${days}d`;
  }

  function generateHandoverPdfBlob(insp, checklist) {
    // Landscape A4: 842 x 595 pt
    const PAGE_W = 842;
    const PAGE_H = 595;
    const MARGIN = 28;
    const CONTENT_W = PAGE_W - MARGIN * 2; // 786 pt

    const images = [];
    const imageMap = new Map();

    function registerImage(dataUrl) {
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

    const pages = [];
    let curOps = [];
    let y = PAGE_H - MARGIN;

    function drawText(x, yPos, text, font = "F1", size = 8.5, rgb = [0.06, 0.09, 0.16]) {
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
      curOps.push(`q ${w.toFixed(1)} 0 0 ${h.toFixed(1)} ${x.toFixed(1)} ${yBottom.toFixed(1)} cm /${img.name} Do Q`);
    }

    // Column layout (total = 786 pt)
    const cols = [
      { label: "Location", w: 72 },
      { label: "Parameter / Defect", w: 98 },
      { label: "Defect Description & Comments", w: 186 },
      { label: "Track / Issued By", w: 80 },
      { label: "Rev / Status", w: 72 },
      { label: "Dates & TAT", w: 86 },
      { label: "Anomaly Photo", w: 96 },
      { label: "Rectification Photo", w: 96 }
    ];

    function drawTableHeader() {
      const hdrH = 20;
      drawRect(MARGIN, y - hdrH, CONTENT_W, hdrH, [0.12, 0.25, 0.55], [0.12, 0.25, 0.55]);
      let x = MARGIN;
      cols.forEach((c) => {
        drawText(x + 4, y - 13, c.label, "F2", 8, [1, 1, 1]);
        x += c.w;
      });
      y -= hdrH;
    }

    function newPage(withTableHeader = true) {
      if (curOps.length > 0) pages.push(curOps.join("\n"));
      curOps = [];
      y = PAGE_H - MARGIN;
      drawText(MARGIN, 14, `AURO REALTY PRIVATE LIMITED | Handover Snag Report (Format: AR/QA/CL/03/77) | ${insp.project} | ${insp.tower} - ${insp.floor} - Flat ${insp.flatNo} | Page ${pages.length + 1}`, "F1", 7.5, [0.45, 0.45, 0.45]);
      if (withTableHeader) {
        drawTableHeader();
      }
    }

    function ensureSpace(needed, withTableHeader = true) {
      if (y - needed < MARGIN + 18) {
        newPage(withTableHeader);
      }
    }

    // Collect ONLY raised snags (NO / N/A / Rectified) across Civil & MEP
    const snagRows = [];
    ["civil", "mep"].forEach((track) => {
      const trackLabel = track === "civil" ? "Civil QC" : "MEP QC";
      (checklist || []).forEach((loc) => {
        (loc.items || []).forEach((item) => {
          (item.points || []).forEach((pt) => {
            const key = `${track}_${pt.id}`;
            const r = insp.responses?.[key];
            if (!r) return;
            const isSnag = r.hadAnomaly || r.value === "NO" || r.value === "NA" || r.siteRectified || (r.photos && r.photos.length > 0);
            if (!isSnag) return;
            snagRows.push({ trackLabel, loc, item, pt, r });
          });
        });
      });
    });

    // Page 1 Header
    newPage(false);
    drawRect(MARGIN, y - 38, CONTENT_W, 38, [0.06, 0.09, 0.16], null);
    drawText(MARGIN + 10, y - 16, "AURO REALTY PRIVATE LIMITED — STREAMLINED SNAG & RECTIFICATION REPORT", "F2", 12, [1, 1, 1]);
    drawText(
      MARGIN + 10,
      y - 30,
      `Project: ${insp.project}  |  Unit: ${insp.unitType}  |  Tower: ${insp.tower}  |  Floor: ${insp.floor}  |  Flat: ${insp.flatNo}  |  Total Snags/Concerns: ${snagRows.length}`,
      "F1",
      8.5,
      [0.85, 0.9, 0.98]
    );
    y -= 46;

    if (snagRows.length === 0) {
      drawRect(MARGIN, y - 36, CONTENT_W, 36, [0.94, 0.99, 0.95], [0.5, 0.85, 0.6]);
      drawText(MARGIN + 12, y - 22, "Zero snags raised. All checkpoints cleared on First-Time-Right (R0) across Civil QC and MEP QC.", "F2", 10, [0.08, 0.45, 0.2]);
      y -= 46;
    } else {
      drawTableHeader();
      snagRows.forEach(({ trackLabel, loc, item, pt, r }, idx) => {
        const anomImg = r.photos?.[0] ? registerImage(r.photos[0].dataUrl) : null;
        const rectImg = r.siteRectificationPhotos?.[0] ? registerImage(r.siteRectificationPhotos[0].dataUrl) : null;

        const descLines = [
          ...wrapText(`#${pt.sno} ${pt.text}`, 38),
          ...wrapText(`QC: ${r.comment || "-"}`, 38),
          ...(r.siteRectificationComment ? wrapText(`Site (${r.siteRectificationStatus || "Done"}): ${r.siteRectificationComment}`, 38) : [])
        ].slice(0, 6);

        const rowH = Math.max(anomImg || rectImg ? 54 : 32, descLines.length * 9.5 + 10);
        ensureSpace(rowH + 2, true);

        const bg = idx % 2 === 0 ? [1, 1, 1] : [0.98, 0.985, 0.995];
        drawRect(MARGIN, y - rowH, CONTENT_W, rowH, bg, [0.82, 0.85, 0.9]);

        let x = MARGIN;
        // 1. Location
        wrapText(loc.name, 13).slice(0, 3).forEach((ln, li) => drawText(x + 4, y - 12 - li * 10, ln, "F2", 7.8));
        x += cols[0].w;

        // 2. Parameter / Defect
        drawText(x + 4, y - 12, (pt.parameter || item.name).slice(0, 18), "F2", 7.5, [0.12, 0.25, 0.55]);
        wrapText(pt.defectCategory || "", 18).slice(0, 2).forEach((ln, li) => drawText(x + 4, y - 22 - li * 9, ln, "F1", 7.2, [0.45, 0.25, 0.05]));
        x += cols[1].w;

        // 3. Description & Comments
        descLines.forEach((ln, li) => drawText(x + 4, y - 11 - li * 9.5, ln, li === 0 ? "F2" : "F1", 7.3));
        x += cols[2].w;

        // 4. Track / Issued By
        drawText(x + 4, y - 12, trackLabel, "F2", 7.8);
        drawText(x + 4, y - 23, (r.issuedBy || trackLabel).slice(0, 16), "F1", 7);
        x += cols[3].w;

        // 5. Rev / Status
        const revStr = `R${r.revision || 0}`;
        const stStr = r.value === "YES" ? "Closed (YES)" : r.value === "NA" ? "Closed (N/A)" : r.qaStatus === "NOT_COMPLIED" ? "Not Complied" : "Open (NO)";
        const stColor = r.value === "YES" || r.value === "NA" ? [0.08, 0.5, 0.2] : [0.75, 0.1, 0.1];
        drawText(x + 4, y - 12, revStr, "F2", 8);
        drawText(x + 4, y - 23, stStr, "F2", 7.3, stColor);
        if (r.siteRectificationStatus === "Rectification Done Later") {
          drawText(x + 4, y - 34, "Done Later", "F1", 6.8, [0.7, 0.4, 0.05]);
        }
        x += cols[4].w;

        // 6. Dates & TAT
        const iDate = r.issueDate ? r.issueDate.slice(0, 10) : "-";
        const cDate = r.closureDate ? r.closureDate.slice(0, 10) : "-";
        const tat = formatTat(r.issueDate, r.closureDate);
        drawText(x + 4, y - 12, `R0: ${iDate}`, "F1", 7);
        drawText(x + 4, y - 22, `Cls: ${cDate}`, "F1", 7);
        drawText(x + 4, y - 32, `TAT: ${tat}`, "F2", 7.2);
        x += cols[5].w;

        // 7. Anomaly Photo
        if (anomImg) {
          drawImage(anomImg, x + 6, y - rowH + 4, 84, rowH - 8);
        } else {
          drawText(x + 28, y - 26, "No Photo", "F1", 7, [0.55, 0.55, 0.6]);
        }
        x += cols[6].w;

        // 8. Rectification Photo
        if (rectImg) {
          drawImage(rectImg, x + 6, y - rowH + 4, 84, rowH - 8);
        } else {
          drawText(x + 18, y - 26, r.siteRectificationStatus === "Rectification Done Later" ? "Deferred" : "No Photo", "F1", 7, [0.55, 0.55, 0.6]);
        }

        // Column vertical dividers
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

    if (curOps.length > 0) pages.push(curOps.join("\n"));

    // Assemble PDF Binary Objects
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

    const xobjDict = images.map((img) => `/${img.name} ${img.objId} 0 R`).join(" ");
    images.forEach((img) => {
      startObj(img.objId);
      pushStr(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`);
      pushBytes(img.bytes);
      pushStr("\nendstream");
      endObj();
    });

    pages.forEach((streamStr, i) => {
      const pId = firstPageId + i * 2;
      const cId = pId + 1;
      const streamBytes = encoder.encode(streamStr);

      startObj(pId);
      pushStr(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xobjDict} >> >> /Contents ${cId} 0 R >>`);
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
