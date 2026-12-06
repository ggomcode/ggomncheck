/* =============================================================================
 * 꼼앤체크 - 엑셀(.xlsx) / PDF 내보내기
 * 엑셀: ExcelJS (A4 가로, 15mm 여백, 쪽 번호 꼬리말)
 * PDF : 브라우저 인쇄 기능(“PDF로 저장”) – 한글 글꼴 문제 없음
 * ========================================================================== */
(function (global) {
  'use strict';
  const P = global.GGParser;

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function saveWorkbook(wb, filename) {
    const buf = await wb.xlsx.writeBuffer();
    downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
  }

  const thin = { style: 'thin', color: { argb: 'FFCBD5E1' } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const fill = hex => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + hex } });
  const A4_LANDSCAPE = {
    paperSize: 9, orientation: 'landscape',
    margins: { left: 0.59, right: 0.59, top: 0.59, bottom: 0.59, header: 0.3, footer: 0.3 }
  };

  // ---------------------------------------------------------------------------
  // AI 검증 리포트 엑셀
  // ---------------------------------------------------------------------------
  async function exportAuditExcel(rows, filename) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('AI_오탈자_검증_리포트', {
      pageSetup: A4_LANDSCAPE,
      headerFooter: { oddFooter: '&R&P/&N', evenFooter: '&R&P/&N' },
      views: [{ showGridLines: true }]
    });
    const headers = ['학년', '반', '번호', '학번', '이름', '구분', '이수학년', '세부', '이수시간', '원문 (수정 전)', '수정 후 (제안)', '수정 이유/근거', '수정구분'];
    ws.addRow(headers);
    const h = ws.getRow(1);
    h.height = 28;
    h.eachCell(c => {
      c.fill = fill('1E3A8A');
      c.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      c.border = border;
    });

    rows.forEach((r, i) => {
      const sid = String(r['학번'] ?? '00000');
      const ok5 = sid.length === 5;
      const grade = ok5 && /\d/.test(sid[0]) ? sid[0] : '';
      const ban = ok5 && /^\d\d$/.test(sid.slice(1, 3)) ? String(parseInt(sid.slice(1, 3), 10)) : '';
      const num = ok5 && /^\d\d$/.test(sid.slice(3)) ? String(parseInt(sid.slice(3), 10)) : '';
      const row = ws.addRow([grade, ban, num, sid, r['이름'] || '', r['구분'] || '', r['이수학년'] || '', r['세부'] || '',
        r['이수시간'] || '', r['수정전'] || '', r['수정 후'] || '', r['수정해야하는 이유나 근거'] || '', r['수정구분'] || '']);
      const rowIdx = i + 2;
      const mod = String(r['수정구분'] || '');
      row.eachCell({ includeEmpty: true }, (c, col) => {
        c.font = { name: '맑은 고딕', size: 10 };
        c.fill = fill(rowIdx % 2 === 0 ? 'F9FAFB' : 'FFFFFF');
        c.border = border;
        c.alignment = [1, 2, 3, 4, 5, 6, 7, 8, 9, 13].includes(col)
          ? { horizontal: 'center', vertical: 'middle' }
          : { horizontal: 'left', vertical: 'top', wrapText: true };
        if (col === 13) {
          if (mod.includes('필수')) { c.fill = fill('FEE2E2'); c.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF990000' } }; }
          else if (mod.includes('권장')) { c.fill = fill('FEF3C7'); c.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF92400E' } }; }
        }
      });
    });
    [6, 6, 6, 9, 9, 8, 10, 12, 9, 36, 36, 36, 11].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    await saveWorkbook(wb, filename);
  }

  // ---------------------------------------------------------------------------
  // 정제 원본 엑셀 (영역별 시트)
  // ---------------------------------------------------------------------------
  async function exportRefinedExcel(frames, filename) {
    const wb = new ExcelJS.Workbook();
    for (const [sheetName, frame] of Object.entries(frames)) {
      if (!frame || !frame.rows.length) continue;
      const cols = frame.cols.filter(c => !String(c).startsWith('_'));
      const ws = wb.addWorksheet(sheetName);
      ws.addRow(cols);
      const h = ws.getRow(1);
      h.height = 28;
      h.eachCell(c => {
        c.fill = fill('1E293B');
        c.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      });
      for (const r of frame.rows) {
        const row = ws.addRow(cols.map(c => (P.notna(r[c]) ? (Array.isArray(r[c]) ? r[c].join(', ') : r[c]) : null)));
        row.height = 42;
        row.eachCell({ includeEmpty: true }, (c, ci) => {
          c.font = { name: '맑은 고딕', size: 9.5 };
          c.border = border;
          const name = String(cols[ci - 1]);
          c.alignment = ['번호', '성명', '이름', '과목명', '영역', '글자수', '학기'].includes(name)
            ? { horizontal: 'center', vertical: 'middle', wrapText: true }
            : { horizontal: 'left', vertical: 'middle', wrapText: true };
        });
      }
      cols.forEach((name, i) => {
        const s = String(name);
        let w = 16;
        if (s.includes('내용') || s.includes('특기사항') || s.includes('의견')) w = 65;
        else if (s.includes('과목') || s.includes('영역')) w = 18;
        else if (s.includes('성명') || s.includes('이름')) w = 12;
        else if (s.includes('번호') || s.includes('글자수')) w = 10;
        ws.getColumn(i + 1).width = w;
      });
    }
    if (!wb.worksheets.length) wb.addWorksheet('데이터 없음');
    await saveWorkbook(wb, filename);
  }

  // ---------------------------------------------------------------------------
  // 인쇄(PDF) 공통
  // ---------------------------------------------------------------------------
  const PRINT_CSS = `
    @page { size: A4 landscape; margin: 15mm 15mm 20mm 15mm;
      @bottom-right { content: "(" counter(page) "/" counter(pages) ")"; font-size: 9pt; color: #4B5563; } }
    * { box-sizing: border-box; }
    body { font-family: "Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; color: #1F2937; margin: 0; }
    h1 { font-size: 13pt; color: #1E3A8A; margin: 0 0 8pt 0; }
    h2 { font-size: 11pt; color: #1E3A8A; margin: 12pt 0 6pt 0; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 8pt; line-height: 1.25; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th { background: #1E3A8A; color: #fff; font-weight: 700; text-align: center; padding: 3pt; border: 0.5pt solid #CBD5E1;
      -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    td { padding: 3pt; border: 0.5pt solid #CBD5E1; vertical-align: top; word-break: break-all; }
    td.req { background: #FEF08A; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  `;

  function printHtml(title, bodyHtml, css = PRINT_CSS) {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    doc.open();
    doc.write(`<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${bodyHtml}</body></html>`);
    doc.close();
    // 저장 파일 이름 제안에 부모 문서 제목이 쓰이는 브라우저가 있어 잠시 바꿔 둠
    const prevTitle = document.title;
    document.title = title;
    const cleanup = () => { document.title = prevTitle; setTimeout(() => iframe.remove(), 500); };
    iframe.contentWindow.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(() => {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => { if (document.title === title) document.title = prevTitle; }, 3000);
    }, 150);
  }

  function auditPdf(rows, baseTitle) {
    const cats = [...new Set(rows.map(r => String(r['구분'] || '').trim()).filter(Boolean))];
    const catStr = cats.length ? cats.join(' · ') : '통합';
    let gb = '';
    for (const r of rows) {
      const s = String(r['학번'] || '').trim();
      if (/^\d{5}$/.test(s)) { gb = ` - ${s[0]}학년 ${parseInt(s.slice(1, 3), 10)}반`; break; }
    }
    const title = `학교생활기록부 검증 리포트 - ${catStr}${gb}`;
    const widths = [40, 42, 35, 45, 50, 166.6, 166.6, 166.65, 45];
    const total = widths.reduce((a, b) => a + b, 0);
    const colgroup = widths.map(w => `<col style="width:${(w / total * 100).toFixed(2)}%">`).join('');
    const heads = ['학번', '이름', '구분', '이수학년', '세부', '수정전 (원문)', '수정 후 (제안)', '수정 사유/근거', '수정구분'];
    const body = rows.map(r => {
      const sev = String(r['수정구분'] || '');
      return `<tr><td>${esc(r['학번'])}</td><td>${esc(r['이름'])}</td><td>${esc(r['구분'])}</td><td>${esc(r['이수학년'])}</td>` +
        `<td>${esc(r['세부'])}</td><td>${esc(r['수정전'])}</td><td>${esc(r['수정 후'])}</td><td>${esc(r['수정해야하는 이유나 근거'])}</td>` +
        `<td${sev.includes('필수') ? ' class="req"' : ''}>${esc(sev)}</td></tr>`;
    }).join('');
    printHtml(baseTitle || title, `<h1>${esc(title)}</h1><table><colgroup>${colgroup}</colgroup><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`);
  }

  function refinedPdf(store, types, baseTitle) {
    const catStr = types.length ? types.join(' · ') : '원본';
    const fileNames = types.map(t => store[t] && store[t].fileName).filter(Boolean).map(n => n.replace(/\.[^.]+$/, ''));
    const title = `학교생활기록부 정제 원본 리포트 - ${catStr}${fileNames.length ? ` (${fileNames.join(', ')})` : ''}`;
    let html = `<h1>${esc(title)}</h1>`;
    const widths = [45, 45, 90, 530, 46.85];
    const total = widths.reduce((a, b) => a + b, 0);
    const colgroup = widths.map(w => `<col style="width:${(w / total * 100).toFixed(2)}%">`).join('');
    for (const key of types) {
      const item = store[key];
      if (!item || !item.frame.rows.length) continue;
      const { frame, colMap } = item;
      html += `<h2>■ [${esc(key)}] 정제 완료 원본 데이터 (총 ${frame.rows.length}건)</h2>`;
      const rowsHtml = frame.rows.map(r => {
        let sub;
        if (key === '세특' && '과목명' in r) sub = r['과목명'];
        else if (key === '창체' && '세부' in r) sub = r['세부'];
        else if (colMap.area_col && P.notna(r[colMap.area_col])) sub = r[colMap.area_col];
        else sub = key;
        const content = P.safeStr(r['내용'] !== undefined ? r['내용'] : r[colMap.content_col]);
        return `<tr><td>${esc(P.safeStr(r[colMap.num_col]))}</td><td>${esc(P.safeStr(r[colMap.name_col]))}</td><td>${esc(sub)}</td><td>${esc(content)}</td><td>${P.cpLen(content)}자</td></tr>`;
      }).join('');
      html += `<table><colgroup>${colgroup}</colgroup><thead><tr><th>학번</th><th>이름</th><th>구분/과목</th><th>정제 결합된 원문 내용</th><th>글자수</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
    }
    printHtml(baseTitle || title, html);
  }

  global.GGExport = { exportAuditExcel, exportRefinedExcel, auditPdf, refinedPdf, esc, printHtml, saveWorkbook, downloadBlob };
})(window);
