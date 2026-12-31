// Pure-JS PDF 1.4 Binary Generator with embedded JPEG images (/DCTDecode)
// Produces valid, multi-page PDF files that open in Edge, Chrome, Acrobat, etc.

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

  function generateHandoverPdfBlob(insp, checklist, stats) {
    // A4 Portrait: 595 x 842 pt
    const PAGE_W = 595;
    const PAGE_H = 842;
    const MARGIN = 36;

    const images = []; // { name, bytes, width, height, objId }
    const imageMap = new Map();

    function registerImage(dataUrl) {
      if (!dataUrl || !dataUrl.startsWith("data:image/jpeg")) return null;
      if (imageMap.has(dataUrl)) return imageMap.get(dataUrl);
      const bytes = dataUrlToBytes(dataUrl);
      if (!bytes) return null;
      const dims = getJpegDimensions(bytes);
      const img = {
        name: `Im${images.length + 1}`,
        bytes,
        width: dims.width,
        height: dims.height
      };
      images.push(img);
      imageMap.set(dataUrl, img);
      return img;
    }

    const pages = []; // array of content stream strings
    let curOps = [];
    let y = PAGE_H - MARGIN;

    function newPage() {
      if (curOps.length > 0) pages.push(curOps.join("\n"));
      curOps = [];
      y = PAGE_H - MARGIN;
      // Footer page number placeholder
      curOps.push(`BT /F1 8 Tf 0.45 0.45 0.45 rg ${MARGIN} 20 Td (AURO REALTY PRIVATE LIMITED | Format No: AR/QA/CL/03/77 | Page ${pages.length + 1}) Tj ET`);
    }

    function ensureSpace(needed) {
      if (y - needed < MARGIN + 20) {
        newPage();
      }
    }

    function drawText(x, yPos, text, font = "F1", size = 9, rgb = [0.06, 0.09, 0.16]) {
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

    // Start Page 1
    newPage();

    // Header Banner
    drawRect(MARGIN, y - 46, PAGE_W - MARGIN * 2, 46, [0.06, 0.09, 0.16], null);
    drawText(MARGIN + 12, y - 20, "AURO REALTY PRIVATE LIMITED", "F2", 14, [1, 1, 1]);
    drawText(MARGIN + 12, y - 36, "PRE DELIVERY SNAG INSPECTION CHECKLIST (Format: AR/QA/CL/03/77 | Rev: 00)", "F1", 9, [0.8, 0.85, 0.95]);
    y -= 58;

    // Metadata Box
    drawRect(MARGIN, y - 64, PAGE_W - MARGIN * 2, 64, [0.97, 0.98, 0.99], [0.8, 0.84, 0.9]);
    drawText(MARGIN + 10, y - 16, `Project: ${insp.project}   |   Tower: ${insp.tower}   |   Flat No: ${insp.flatNo}`, "F2", 10);
    drawText(MARGIN + 10, y - 32, `Inspection Date: ${insp.date}   |   Status: ${insp.status}   |   Approved At: ${insp.approvedAt || "-"}`, "F1", 9);
    drawText(MARGIN + 10, y - 48, `Summary: Total ${stats.total} pts | YES: ${stats.yes} | NO (Snags): ${stats.no} | N/A: ${stats.na} | GPS: ${insp.gpsVerification ? insp.gpsVerification.distanceMeters + "m Verified" : "N/A"}`, "F2", 9, [0.08, 0.4, 0.2]);
    y -= 78;

    // QA History Trail
    if (insp.qaHistory && insp.qaHistory.length > 0) {
      drawText(MARGIN, y, "Workflow & QA Audit Trail:", "F2", 10);
      y -= 14;
      insp.qaHistory.forEach((h) => {
        ensureSpace(14);
        drawText(MARGIN + 8, y, `- [${h.at}] ${h.action} by ${h.by}: ${h.note}`, "F1", 8, [0.25, 0.3, 0.38]);
        y -= 12;
      });
      y -= 8;
    }

    // Location Mandatory Photos Section
    drawText(MARGIN, y, "1. Verified Location Live Photos", "F2", 11);
    y -= 14;
    let col = 0;
    checklist.forEach((loc) => {
      const lp = insp.locationPhotos?.[loc.id];
      if (!lp) return;
      const img = registerImage(lp.dataUrl);
      if (!img) return;
      if (col === 0) ensureSpace(95);
      const x = MARGIN + col * 176;
      drawImage(img, x, y - 70, 164, 70);
      drawText(x, y - 82, `${loc.name} (${lp.timestamp})`.slice(0, 34), "F1", 7);
      col++;
      if (col === 3) {
        col = 0;
        y -= 96;
      }
    });
    if (col !== 0) y -= 96;
    y -= 10;

    // Snag & Rectification Photo Evidence Section (all NO / Returned / Rectified points with photos)
    const snagPoints = [];
    checklist.forEach((loc) => {
      loc.items.forEach((item) => {
        item.points.forEach((pt) => {
          const r = insp.responses?.[pt.id];
          if (r && ((r.photos && r.photos.length > 0) || r.siteRectificationPhotos?.length > 0 || r.qaPhoto || r.value === "NO" || r.siteRectified)) {
            snagPoints.push({ loc, item, pt, r });
          }
        });
      });
    });

    if (snagPoints.length > 0) {
      ensureSpace(30);
      drawText(MARGIN, y, `2. Snag, Anomaly & Rectification Photo Evidence (${snagPoints.length} Points)`, "F2", 11, [0.7, 0.1, 0.1]);
      y -= 16;

      snagPoints.forEach(({ loc, item, pt, r }) => {
        const qaAnomalyPhoto = r.photos?.[0] ? registerImage(r.photos[0].dataUrl) : null;
        const siteRectPhoto = r.siteRectificationPhotos?.[0]
          ? registerImage(r.siteRectificationPhotos[0].dataUrl)
          : r.qaPhoto
          ? registerImage(r.qaPhoto.dataUrl)
          : null;
        const hasImg = Boolean(qaAnomalyPhoto || siteRectPhoto);
        const blockH = hasImg ? 96 : 46;
        ensureSpace(blockH + 8);

        drawRect(MARGIN, y - blockH, PAGE_W - MARGIN * 2, blockH, [0.99, 0.98, 0.98], [0.88, 0.8, 0.8]);
        const paramTxt = pt.parameter || item.name;
        const defectTxt = pt.defectCategory ? ` | Defect: ${pt.defectCategory}` : "";
        drawText(MARGIN + 8, y - 13, `#${pt.sno} [${loc.name} | Param: ${paramTxt}${defectTxt}]  Final: ${r.value}`, "F2", 8.2);
        const ptLines = wrapText(pt.text, 95);
        drawText(MARGIN + 8, y - 25, ptLines[0], "F1", 8);
        drawText(MARGIN + 8, y - 36, `QA Anomaly: ${r.comment || "-"} | Site Rectification: ${r.siteRectificationComment || r.qaComment || "-"}`.slice(0, 108), "F1", 7.5, [0.3, 0.3, 0.35]);

        if (qaAnomalyPhoto) {
          drawImage(qaAnomalyPhoto, MARGIN + 8, y - 88, 72, 42);
          drawText(MARGIN + 84, y - 66, "QA Anomaly Photo", "F1", 7, [0.7, 0.1, 0.1]);
        }
        if (siteRectPhoto) {
          drawImage(siteRectPhoto, MARGIN + 260, y - 88, 72, 42);
          drawText(MARGIN + 336, y - 66, "Site Rectification Photo", "F1", 7, [0.08, 0.5, 0.2]);
        }

        y -= blockH + 6;
      });
    }

    // Complete 925-Point Checklist Summary Table
    newPage();
    drawText(MARGIN, y, "3. Complete Pre-Delivery Snag Inspection Checklist (All Checkpoints)", "F2", 11);
    y -= 16;

    checklist.forEach((loc) => {
      ensureSpace(24);
      drawRect(MARGIN, y - 16, PAGE_W - MARGIN * 2, 16, [0.89, 0.91, 0.94], null);
      drawText(MARGIN + 6, y - 12, loc.name, "F2", 9);
      y -= 20;

      loc.items.forEach((item) => {
        ensureSpace(16);
        drawText(MARGIN + 4, y - 10, `Item: ${item.name}`, "F2", 8.5, [0.12, 0.25, 0.55]);
        y -= 14;

        item.points.forEach((pt) => {
          const r = insp.responses?.[pt.id] || {};
          const lines = wrapText(`#${pt.sno} ${pt.text}`, 76);
          const rowH = Math.max(12, lines.length * 10);
          ensureSpace(rowH + 2);
          lines.forEach((ln, idx) => {
            drawText(MARGIN + 10, y - 9 - idx * 10, ln, "F1", 7.8);
          });
          const valColor = r.value === "NO" ? [0.75, 0.1, 0.1] : r.value === "YES" ? [0.08, 0.5, 0.2] : [0.4, 0.4, 0.45];
          drawText(PAGE_W - MARGIN - 45, y - 9, `${r.value || "-"}`, "F2", 7.8, valColor);
          y -= rowH + 2;
        });
        y -= 4;
      });
    });

    // Sign-off Block
    ensureSpace(50);
    y -= 16;
    drawText(MARGIN, y, "Handing over Engineer: Verified          Finishing Incharge: Verified          QA/QC Engineer: Approved", "F2", 9);

    if (curOps.length > 0) pages.push(curOps.join("\n"));

    // Assemble PDF Binary Objects
    // 1: Catalog, 2: Pages, 3: Font F1, 4: Font F2, 5..(5+images.length-1): Images, then Page & Content pairs
    const chunks = [];
    const offsets = [0]; // 1-indexed
    let byteLen = 0;

    function pushBytes(u8) {
      chunks.push(u8);
      byteLen += u8.length;
    }

    function pushStr(s) {
      pushBytes(encoder.encode(s));
    }

    function startObj(id) {
      offsets[id] = byteLen;
      pushStr(`${id} 0 obj\n`);
    }

    function endObj() {
      pushStr("\nendobj\n");
    }

    // Header
    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const firstImgId = 5;
    images.forEach((img, i) => { img.objId = firstImgId + i; });
    const firstPageId = firstImgId + images.length;
    const pageIds = pages.map((_, i) => firstPageId + i * 2);

    // 1: Catalog
    startObj(1);
    pushStr("<< /Type /Catalog /Pages 2 0 R >>");
    endObj();

    // 2: Pages
    startObj(2);
    pushStr(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
    endObj();

    // 3: Helvetica
    startObj(3);
    pushStr("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    endObj();

    // 4: Helvetica-Bold
    startObj(4);
    pushStr("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
    endObj();

    // Image XObjects
    const xobjDict = images.map((img) => `/${img.name} ${img.objId} 0 R`).join(" ");
    images.forEach((img) => {
      startObj(img.objId);
      pushStr(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`);
      pushBytes(img.bytes);
      pushStr("\nendstream");
      endObj();
    });

    // Pages + Content Streams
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
