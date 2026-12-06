/* =============================================================================
 * 꼼앤체크 - NEIS 생기부 엑셀 파싱/정제 엔진
 * 원본 Streamlit app.py(pandas)의 로직을 브라우저용 JS로 옮긴 것입니다.
 * 데이터 모델: frame = { cols: [열이름...], rows: [{열이름: 값}] }
 * ========================================================================== */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------------------
  // 공통 헬퍼 (pandas safe_val / safe_str / notna 대응)
  // ---------------------------------------------------------------------------
  function notna(v) {
    if (v === null || v === undefined) return false;
    if (typeof v === 'number' && isNaN(v)) return false;
    if (Array.isArray(v)) return v.length > 0 && notna(v[0]);
    return true;
  }
  function safeVal(v, def) {
    if (def === undefined) def = '';
    if (Array.isArray(v)) v = v.length ? v[0] : null;
    return notna(v) ? v : def;
  }
  function safeStr(v, def) {
    return String(safeVal(v, def === undefined ? '' : def)).trim();
  }
  // pandas str(NaN) == 'nan' 을 흉내내야 하는 곳에서 사용
  function pyStr(v) {
    return notna(v) ? String(Array.isArray(v) ? v[0] : v) : 'nan';
  }
  function cpLen(s) { return Array.from(String(s)).length; }
  function replAll(s, a, b) { return String(s).split(a).join(b); }
  function onlyDigits(s) { return String(s).replace(/\D/g, ''); }
  // EUC-KR 바이트 길이 근사치 (ASCII 1바이트, 그 외 2바이트)
  function eucKrLen(s) {
    let n = 0;
    for (const ch of String(s)) n += ch.charCodeAt(0) < 128 ? 1 : 2;
    return n;
  }

  function cleanTextContent(text) {
    if (!notna(text)) return '';
    let t = safeStr(text);
    t = t.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    t = t.replace(/[ \t]+/g, ' ');
    t = t.replace(/\n{3,}/g, '\n\n');
    return t.trim();
  }

  // 레코드 목록 → frame (pandas DataFrame(records) 처럼 열 순서는 처음 등장 순)
  function frameFromRecords(records) {
    const cols = [];
    const seen = new Set();
    for (const r of records) {
      for (const k of Object.keys(r)) {
        if (!seen.has(k)) { seen.add(k); cols.push(k); }
      }
    }
    return { cols, rows: records };
  }

  // ---------------------------------------------------------------------------
  // 엑셀 파일 → 2차원 배열 (A1부터, 빈 셀은 null)
  // ---------------------------------------------------------------------------
  function readWorkbookToAoa(arrayBuffer) {
    const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws || !ws['!ref']) return [];
    const rng = XLSX.utils.decode_range(ws['!ref']);
    rng.s.r = 0; rng.s.c = 0;
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: false, blankrows: true, range: rng });
    const width = aoa.reduce((m, r) => Math.max(m, r.length), 0);
    return aoa.map(r => {
      const row = r.slice();
      while (row.length < width) row.push(null);
      return row.map(v => (typeof v === 'string' && v === '' ? null : v));
    });
  }

  // ---------------------------------------------------------------------------
  // 창체 영역 판별
  // ---------------------------------------------------------------------------
  const DONGARI_FMT = /^\([가-힣a-zA-Z0-9\s·/]+\)\s*\(\d+시간\)/;

  function getChangcheAreaFromCell(areaCell, textCell) {
    const a = safeStr(areaCell);
    const t = safeStr(textCell);
    if (a.includes('자율')) return '자율활동';
    if (a.includes('동아리')) return '동아리활동';
    if (a.includes('진로')) return '진로활동';
    if (t.includes('동아리') || DONGARI_FMT.test(t)) return '동아리활동';
    if (t.includes('진로')) return '진로활동';
    if (t.includes('자율')) return '자율활동';
    return '자율활동';
  }

  const HOPE_SKIP = ['nan', 'none', '희망분야', '희망 분야', '희망사항', '특기사항'];
  function checkJinroHopeField(rowValuesInOrder) {
    const rowValues = rowValuesInOrder.filter(notna).map(v => safeStr(v));
    for (let idx = 0; idx < rowValues.length; idx++) {
      const val = rowValues[idx];
      if (cpLen(val) <= 20 && (val.includes('희망사항') || val.includes('희망분야') || val.includes('희망 분야'))) {
        let hopeVal = '';
        if (rowValuesInOrder.length > 12) {
          const candM = safeStr(rowValuesInOrder[12]);
          if (candM && !HOPE_SKIP.includes(candM.toLowerCase())) hopeVal = candM;
        }
        if (!hopeVal && idx + 1 < rowValues.length) {
          const cand = rowValues[idx + 1].trim();
          if (cand && !HOPE_SKIP.includes(cand.toLowerCase())) hopeVal = cand;
        }
        return [true, hopeVal];
      }
    }
    return [false, ''];
  }

  // ---------------------------------------------------------------------------
  // 페이지 나눔 경계 단어 결합
  // ---------------------------------------------------------------------------
  const JOSA_EOMI = new RegExp(
    '^(이|가|을|를|은|는|의|에|에서|에게|한테|과|와|으로|로|도|만|까지|부터|마저|조차|' +
    '(이)?며|(이)?나|(이)?든|함|음|슴|했음|였음|하며|하여|하고|한|할|된|됨|되어|되고|되는|된다|' +
    '적|성|율|률|력|화|스럽|스러운|스럽게|시키|시킴|시켰|시작|바탕|림|림\\.|들|들이|들을|들의|들에게)'
  );
  const EOMI2 = /^(였음|았음|었음|였으며|았으며|었으며|였고|았고|었고|여|아|어|면서|으면서|도록|고자|려고|으려고|는지|은지|ㄴ지|ㄹ수록|을수록|거나|든지|더미|거리|살이|냄|김)/;
  const MORPHEME_PAIRS = [
    ['제', '작'], ['제', '출'], ['제', '시'], ['제', '공'], ['제', '안'],
    ['설', '명'], ['설', '계'], ['설', '정'], ['설', '립'],
    ['탐', '구'], ['탐', '색'], ['탐', '독'],
    ['발', '표'], ['발', '견'], ['발', '전'], ['발', '달'],
    ['분', '석'], ['분', '류'], ['분', '야'],
    ['이', '해'], ['이', '유'], ['이', '론'], ['이', '용'],
    ['능', '력'], ['역', '할'], ['역', '사'], ['역', '량'],
    ['활', '용'], ['활', '동'], ['활', '성'],
    ['해', '결'], ['해', '석'], ['해', '당'],
    ['학', '습'], ['학', '교'], ['학', '문'],
    ['수', '행'], ['수', '학'], ['수', '업'],
    ['참', '여'], ['참', '고'], ['참', '가'],
    ['토', '론'], ['토', '의'],
    ['어머', '니'], ['알', '고리즘'], ['알', '게'], ['알', '림'],
    ['정', '리'], ['실', '천'], ['모', '습'], ['과', '정'],
    ['성', '취'], ['노', '력'], ['열', '정'], ['태', '도'],
    ['시', '각'], ['시', '도'], ['시', '작'],
    ['기', '반'], ['기', '초'], ['기', '능']
  ];

  function isMeaningfulConcatenation(baseToken, appendToken) {
    const b = baseToken.trim();
    const a = appendToken.trim();
    if (!b || !a) return false;
    if (JOSA_EOMI.test(a)) return true;
    if (EOMI2.test(a)) return true;
    for (const [p, s] of MORPHEME_PAIRS) {
      if (b.endsWith(p) && a.startsWith(s)) return true;
    }
    if (cpLen(b) === 1 && /^[가-힣]/.test(b) && /^[가-힣]/.test(a)) return true;
    return false;
  }

  const PURE_HEADER_LABELS = [
    '번호', '성명', '이름', '학생명', '순번', 'no', 'num', 'id', '학번',
    '학년', '학 년', '영역', '활동영역', '시간', '시 간', '이수시간', '이수 시간',
    '특기사항', '특기 사항', '특기사항(과목명)', '창의적체험활동', '창의적 체험활동',
    '창의적체험활동상황', '창의적 체험활동상황', '창체', '창의적 체험활동 영역별 특기사항',
    '영역별특기사항', '영역별 특기사항', '세부능력 및 특기사항', '세부능력및특기사항', '세부능력',
    '행동특성 및 종합의견', '행동특성및종합의견', '행동특성', '종합의견', '기록내용', '기록 내용',
    '내용', '과목', '과목명', '교과', '원점수/과목평균', '성취도(수강자수)', '석차등급',
    '구분', '세부'
  ];
  const PURE_HEADER_SET = new Set(PURE_HEADER_LABELS.map(k => k.replace(/[\s()[\]·ㆍ/]/g, '').toLowerCase()));

  function isHeaderTextOnly(text) {
    if (!text) return false;
    const cleaned = String(text).replace(/[\s()[\]·ㆍ/:：\-]/g, '').toLowerCase();
    return PURE_HEADER_SET.has(cleaned);
  }

  function smartConcatenateText(baseText, appendText) {
    const base = String(baseText).trim();
    const app = String(appendText).trim();
    if (!base) return app;
    if (!app) return base;
    if (isHeaderTextOnly(app)) return base;

    const lastChar = base[base.length - 1];
    if (['.', '!', '?', ':', ';', ',', ')', ']', '}', '"', "'"].includes(lastChar)) return base + ' ' + app;

    const bt = base.split(/\s+/).filter(Boolean);
    const at = app.split(/\s+/).filter(Boolean);
    const lastTok = (bt.length ? bt[bt.length - 1] : '').replace(/['"`]/g, '');
    const firstTok = (at.length ? at[0] : '').replace(/['"`]/g, '');

    if (isMeaningfulConcatenation(lastTok, firstTok)) return base + app;
    return base + ' ' + app;
  }

  // ---------------------------------------------------------------------------
  // 헤더/꼬리말 행 판정
  // ---------------------------------------------------------------------------
  const NUM_SLASH = /(?<![\p{L}\p{N}_])\d+\.?\d*\s*\/\s*\d+\.?\d*(?![\p{L}\p{N}_])/u;

  function isHeaderOrFooterRow(rowValuesInOrder, numVal, nameVal) {
    const vals = rowValuesInOrder.filter(notna).map(v => safeStr(v).trim())
      .filter(v => !['', 'nan', 'NaN', 'None'].includes(v));
    if (!vals.length) return true;
    const valsStr = vals.join(' ');
    const compact = vals.join('').replace(/ /g, '');

    if (/<[가-힣\sㆍ·/]+>/.test(compact)) return true;

    if (NUM_SLASH.test(valsStr) || /^\d+\/\d+$/.test(compact)) return true;
    if (['고등학교', '중학교', '초등학교'].some(k => compact.includes(k)) &&
      (compact.includes('/') || vals.some(v => /^\d+(\.0)?$/.test(v)))) return true;

    if (compact.includes('학교생활기록부')) return true;
    if (/^\d+\s*학년\s*\d+\s*반/.test(compact)) return true;
    if (['사용자명:', '사용자명：', '출력일자:', '출력일자：', '조회일자:', '페이지:'].some(k => compact.includes(k))) return true;
    if (/^\d{4}[.\-/]\s*\d{1,2}[.\-/]\s*\d{1,2}\.?$/.test(compact)) return true;

    const numS = safeStr(numVal).replace(/ /g, '');
    const nameS = safeStr(nameVal).replace(/ /g, '');
    if (['번호', '순번', 'no', 'num', 'id', '학번'].some(k => numS.includes(k)) ||
      ['성명', '이름', '학생명', '성 명'].some(k => nameS.includes(k))) return true;

    const cleanVals = vals.map(v => v.replace(/[\s()[\]·ㆍ/]/g, '').toLowerCase());
    if (cleanVals.every(cv => PURE_HEADER_SET.has(cv))) return true;
    return false;
  }

  // ---------------------------------------------------------------------------
  // 열 이름 정리 및 자동 매핑
  // ---------------------------------------------------------------------------
  function dedupeColumnNames(names) {
    const seen = {};
    return names.map(c => {
      let s = String(c === null || c === undefined ? '' : c).trim();
      // 숫자로만 된 열 이름은 JS 객체에서 순서가 바뀌므로 접두어를 붙임
      if (/^\d+$/.test(s)) s = '열' + s;
      if (Object.prototype.hasOwnProperty.call(seen, s)) {
        seen[s] += 1;
        return s + '_' + seen[s];
      }
      seen[s] = 0;
      return s;
    });
  }

  function aoaToFrame(cols, aoaRows) {
    return {
      cols,
      rows: aoaRows.map(arr => {
        const o = {};
        cols.forEach((c, i) => { o[c] = arr[i] === undefined ? null : arr[i]; });
        return o;
      })
    };
  }

  function detectColumns(aoa) {
    let headerIdx = null;
    for (let i = 0; i < Math.min(20, aoa.length); i++) {
      const rowStr = aoa[i].filter(notna).map(v => safeStr(v).replace(/ /g, '')).join('');
      if ((rowStr.includes('번호') || rowStr.includes('번')) && (rowStr.includes('성명') || rowStr.includes('이름'))) {
        headerIdx = i;
        break;
      }
    }

    let cols;
    let bodyRows;
    if (headerIdx !== null) {
      let h1 = aoa[headerIdx].map(v => safeStr(v));
      let skip = 1;
      if (headerIdx + 1 < aoa.length) {
        const next = aoa[headerIdx + 1];
        const colB = next.length > 1 ? safeStr(next[1]).trim() : '';
        if (!/^\d+$/.test(colB)) {
          const h2Str = next.filter(notna).map(v => safeStr(v).replace(/ /g, '')).join('');
          if (['영역', '특기사항', '시간', '구분', '내용'].some(k => h2Str.includes(k))) {
            const h2 = next.map(v => safeStr(v));
            h1 = h1.map((c1, i) => {
              const c2 = h2[i] || '';
              if (c2 && c2.toLowerCase() !== 'nan' && c2.toLowerCase() !== 'none') return c2;
              if (c1 && c1.toLowerCase() !== 'nan' && c1.toLowerCase() !== 'none') return c1;
              return 'nan';
            });
            skip = 2;
          }
        }
      }
      cols = dedupeColumnNames(h1);
      bodyRows = aoa.slice(headerIdx + skip);
    } else {
      cols = dedupeColumnNames(aoa.length ? aoa[0].map((_, i) => i) : []);
      bodyRows = aoa;
    }

    const frame = aoaToFrame(cols, bodyRows);
    const mapped = { num_col: null, name_col: null, content_col: null, area_col: null, grade_col: null, extra_cols: [] };

    const numKw = ['번호', '학생번호', '순번', 'no', 'num', 'id', '학번'];
    const nameKw = ['성명', '이름', '학생명', '성 명', 'name', '학생'];
    const contentKw = ['세부능력 및 특기사항', '세부능력및특기사항', '행동특성 및 종합의견', '행동특성및종합의견', '행동특성',
      '창의적 체험활동 영역별 특기사항', '창체', '특기사항', '기록 내용', '기록내용', '내용', '종합의견', '세특'];
    const areaKw = ['영역', '활동영역', '구분', '과목', '과목명'];
    const gradeKw = ['학년', '학 년'];

    for (const col of cols) {
      const cc = String(col).trim().replace(/ /g, '').toLowerCase();
      if (!mapped.num_col && numKw.some(k => cc.includes(k))) mapped.num_col = col;
      if (!mapped.name_col && nameKw.some(k => cc.includes(k))) mapped.name_col = col;
      if (!mapped.content_col && contentKw.some(k => cc.includes(k))) mapped.content_col = col;
      if (!mapped.area_col && areaKw.some(k => cc.includes(k))) mapped.area_col = col;
      if (!mapped.grade_col && gradeKw.some(k => cc.includes(k))) mapped.grade_col = col;
    }

    const CH_AREAS = ['자율활동', '동아리활동', '진로활동', '자율', '동아리', '진로'];
    if (!mapped.area_col) {
      for (const col of cols) {
        if ([mapped.num_col, mapped.name_col, mapped.content_col].includes(col)) continue;
        const sample = frame.rows.map(r => r[col]).filter(notna).slice(0, 50).map(String);
        if (sample.some(v => CH_AREAS.includes(v))) { mapped.area_col = col; break; }
      }
    }

    if (!mapped.num_col && cols.length > 0) mapped.num_col = cols[0];
    if (!mapped.name_col && cols.length > 1) mapped.name_col = cols[1];
    if (!mapped.content_col && cols.length > 2) {
      const sample = frame.rows.slice(0, 10);
      let maxCol = cols[cols.length - 1];
      let maxLen = 0;
      for (const c of cols) {
        if (c === mapped.num_col || c === mapped.name_col) continue;
        if (!sample.length) continue;
        const avg = sample.reduce((s, r) => s + cpLen(pyStr(r[c])), 0) / sample.length;
        if (avg > maxLen) { maxLen = avg; maxCol = c; }
      }
      mapped.content_col = maxCol;
    }

    mapped.extra_cols = cols.filter(c =>
      ![mapped.num_col, mapped.name_col, mapped.content_col].includes(c) &&
      !String(c).trim().toLowerCase().startsWith('nan') &&
      !String(c).trim().toLowerCase().startsWith('unnamed') &&
      String(c).trim() !== 'None'
    );
    return { frame, colMap: mapped };
  }

  // ---------------------------------------------------------------------------
  // 현재 학년/반 감지, 기록 유형 감지
  // ---------------------------------------------------------------------------
  function extractCurrentGradeClass(aoa) {
    if (!aoa || !aoa.length) return null;
    const cell = (r, c) => (r < aoa.length && c < aoa[r].length ? safeStr(aoa[r][c]) : '');
    const coords = [[7, 1], [5, 1], [6, 1], [4, 1], [3, 1], [8, 1]];
    for (const [r, c] of coords) {
      const m = cell(r, c).match(/(\d+)\s*학년\s*(\d+)\s*반/);
      if (m) return { grade: parseInt(m[1], 10), ban: parseInt(m[2], 10) };
    }
    for (let r = 0; r < Math.min(10, aoa.length); r++) {
      for (let c = 0; c < Math.min(6, aoa[r].length); c++) {
        const m = cell(r, c).match(/(\d+)\s*학년\s*(\d+)\s*반/);
        if (m) return { grade: parseInt(m[1], 10), ban: parseInt(m[2], 10) };
      }
    }
    return null;
  }

  function detectActualRecordType(aoa) {
    const get = (r, c) => (r < aoa.length && c < (aoa[r] || []).length && notna(aoa[r][c]) ? safeStr(aoa[r][c]).replace(/ /g, '') : '');

    const d4 = get(3, 3);
    if (d4.includes('창의적체험활동상황') || d4.includes('창의적체험활동')) return '창체';
    const h6 = get(5, 7);
    if (h6.includes('세부능력')) return '세특';
    const e4 = get(3, 4);
    if (e4.includes('행동특성')) return '행특';

    const g3 = get(2, 6), d2 = get(1, 3), c2 = get(1, 2);
    if (g3.includes('세부능력')) return '세특';
    if (d2.includes('행동특성')) return '행특';
    if (c2.includes('창의적체험활동')) return '창체';

    let top = '';
    for (let r = 0; r < Math.min(10, aoa.length); r++) {
      top += aoa[r].filter(notna).map(v => safeStr(v).replace(/ /g, '')).join('') + ' ';
    }
    if (top.includes('학교생활기록부창의적체험활동') || top.includes('창의적체험활동상황') || top.includes('영역별특기사항')) return '창체';
    if (top.includes('학교생활기록부행동특성') || top.includes('행동특성및종합의견')) return '행특';
    if (top.includes('학교생활기록부세부능력') || top.includes('세부능력및특기사항')) return '세특';

    const { frame, colMap } = detectColumns(aoa);
    const colJoined = frame.cols.map(c => safeStr(c).replace(/ /g, '')).join('');
    const AREAS = ['자율활동', '동아리활동', '진로활동', '자율', '동아리', '진로', '봉사활동', '개별영역'];
    let areaVals = [];
    if (colMap.area_col) {
      areaVals = frame.rows.map(r => r[colMap.area_col]).filter(notna).slice(0, 50).map(v => safeStr(v));
    } else {
      for (const col of frame.cols) {
        const vals = frame.rows.map(r => r[col]).filter(notna).slice(0, 30).map(v => safeStr(v));
        if (vals.some(v => AREAS.includes(v))) { areaVals = vals; break; }
      }
    }
    const isCh = areaVals.some(v => AREAS.includes(v));
    if (top.includes('창의적체험활동') || top.includes('창체') || isCh) return '창체';
    if (top.includes('행동특성') || top.includes('종합의견') || colJoined.includes('행동특성') || colJoined.includes('종합의견')) return '행특';
    return '세특';
  }

  // ---------------------------------------------------------------------------
  // 페이지 나눔 정제 엔진
  // ---------------------------------------------------------------------------
  const NEW_ACTIVITY_RE = /^(?:(?:\([12]학기\))?\s*[가-힣a-zA-Z0-9\s·/Ⅰ-Ⅻ()\-_]{1,20}\s*[:：]|\([가-힣a-zA-Z0-9\s·/]+\)\s*\(\d+시간\))/;
  const HOUR_COLS = ['시간', '시 간', '이수시간'];
  const BAD_AREA = ['영역', '활동영역', '창의적체험활동', '구분', '세부'];
  const EMPTY_STRS = ['', 'nan', 'NaN', 'None'];

  function refineStudentRecords(frame, colMap, warnings) {
    const numCol = colMap.num_col, nameCol = colMap.name_col, contentCol = colMap.content_col;
    const areaCol = colMap.area_col, gradeCol = colMap.grade_col;
    const cols = frame.cols;
    const has = c => cols.includes(c);

    const refined = [];
    const mergeLogs = [];
    const hopeBlank = [];
    let cur = null;
    let activeNum = '', activeName = '', activeHours = '', activeArea = '', activeGrade = '';
    let activeCycle = '일반 영역';

    frame.rows.forEach((row, idx) => {
      try {
        const valsInOrder = cols.map(c => row[c]);
        const rowValsStr = valsInOrder.filter(notna).map(v => safeStr(v)).join(' ');
        const sec = rowValsStr.match(/<([^>]+)>/);
        if (sec) {
          if (cur && safeStr(cur[contentCol])) refined.push(cur);
          cur = null;
          const raw = sec[1].trim();
          activeCycle = raw.includes('<') ? raw : '<' + raw + '>';
          activeNum = ''; activeName = ''; activeGrade = '';
          return;
        }

        if (isHeaderOrFooterRow(valsInOrder, numCol ? row[numCol] : '', nameCol ? row[nameCol] : '')) return;

        const numVal = numCol && has(numCol) ? safeVal(row[numCol], null) : null;
        const nameVal = nameCol && has(nameCol) ? safeVal(row[nameCol], null) : null;
        let contentVal = contentCol && has(contentCol) ? cleanTextContent(row[contentCol]) : '';
        if (isHeaderTextOnly(contentVal)) contentVal = '';

        if (!contentVal || cpLen(contentVal) < 10) {
          const alt = [];
          for (const c of cols) {
            if ([numCol, nameCol, gradeCol, '시간', '시 간', '이수시간'].includes(c)) continue;
            const v = cleanTextContent(row[c]);
            if (cpLen(v) > 15 && !['nan', 'none'].includes(v.toLowerCase()) && !isHeaderTextOnly(v)) alt.push(v);
          }
          if (alt.length) contentVal = alt.join('\n\n');
        }
        if (isHeaderTextOnly(contentVal)) return;

        const areaVal = areaCol && has(areaCol) ? safeStr(row[areaCol]) : '';
        const gradeVal = gradeCol && has(gradeCol) ? replAll(safeStr(row[gradeCol]), '.0', '') : '';

        let hoursVal = '';
        for (const hc of HOUR_COLS) {
          if (has(hc)) {
            const hv = row[hc];
            if (notna(hv) && !EMPTY_STRS.includes(safeStr(hv))) { hoursVal = replAll(safeStr(hv), '.0', ''); break; }
          }
        }

        const numStr = (numVal === null || EMPTY_STRS.includes(safeStr(numVal))) ? '' : safeStr(numVal);
        const nameStr = (nameVal === null || EMPTY_STRS.includes(safeStr(nameVal))) ? '' : safeStr(nameVal);

        if (gradeVal && gradeVal.toLowerCase() !== 'none') activeGrade = gradeVal;
        if (hoursVal) activeHours = hoursVal;
        if (areaVal && areaVal.toLowerCase() !== 'none' && !BAD_AREA.includes(areaVal)) activeArea = areaVal;

        if (numStr && nameStr) {
          if (activeNum && numStr !== activeNum) activeGrade = '1';
          activeNum = numStr;
          activeName = nameStr;
        }

        const targetNum = numStr || activeNum;
        const targetName = nameStr || activeName;
        const effGrade = (gradeVal && gradeVal.toLowerCase() !== 'none') ? gradeVal : (activeGrade || '1');
        const effGradeClean = replAll(replAll(effGrade, '학년', ''), '.0', '').trim();

        if (cur) {
          const cn = safeStr(cur[numCol]);
          const cnm = safeStr(cur[nameCol]);
          const cg = gradeCol ? replAll(replAll(safeStr(cur[gradeCol]), '학년', ''), '.0', '').trim() : '';
          const ccyc = cur.cycle || '';
          if (cn !== targetNum || cnm !== targetName || ccyc !== activeCycle ||
            (gradeVal && replAll(gradeVal, '학년', '').trim() !== cg)) {
            if (safeStr(cur[contentCol])) refined.push(cur);
            cur = null;
          }
        }

        const [isHope, hopeVal] = checkJinroHopeField(valsInOrder);
        if (isHope) {
          activeArea = '진로활동';
          if (!hopeVal && targetNum && targetName) {
            hopeBlank.push({
              student_id: targetNum,
              student_name: targetName,
              category: '창체',
              taken_grade: effGradeClean ? effGradeClean + '학년' : '3학년',
              sub_category: '진로활동',
              original_text: '희망분야 (공란)',
              suggested_text: '학생 희망분야 기입',
              reason: '진로활동 희망분야가 공란으로 기재되어 있으니 학생의 희망분야를 확인하여 기입하십시오.',
              severity: '수정 필수'
            });
          }
          return;
        }

        if (!targetNum || !targetName || !contentVal) return;

        const curNum = cur ? cur[numCol] : null;
        const curName = cur ? cur[nameCol] : null;
        const curArea = cur ? (cur.sub_category !== undefined ? cur.sub_category : (cur[areaCol] || '')) : '';
        const curGrade = (cur && gradeCol) ? replAll(replAll(safeStr(cur[gradeCol]), '학년', ''), '.0', '').trim() : '';

        const isSameStudent = cur !== null && curNum === targetNum && curName === targetName;
        const isSameGrade = !gradeVal || replAll(gradeVal, '학년', '').trim() === curGrade;

        let effectiveArea;
        if (areaVal && areaVal.toLowerCase() !== 'none' && !BAD_AREA.includes(areaVal)) effectiveArea = areaVal;
        else if (activeArea) effectiveArea = activeArea;
        else if (isSameStudent && curArea) effectiveArea = curArea;
        else if (areaCol) effectiveArea = getChangcheAreaFromCell(areaVal, contentVal);
        else effectiveArea = '';

        const isSameArea = !areaCol || !effectiveArea || !curArea || effectiveArea === curArea ||
          String(curArea).includes(effectiveArea) || effectiveArea.includes(curArea);

        const isSports = contentVal.includes('스포츠클럽');
        const isNewActivity = !isSports && NEW_ACTIVITY_RE.test(contentVal);

        if (isSameStudent && isSameGrade && isSameArea && !isNewActivity) {
          const merged = smartConcatenateText(cur[contentCol], contentVal);
          cur[contentCol] = merged;
          cur._merged_count += 1;
          cur._merged_rows.push(idx + 2);
          mergeLogs.push({
            excel_row: idx + 2,
            target_student: cur[numCol] + '번 ' + cur[nameCol],
            appended_text: contentVal,
            result_content_snippet: Array.from(merged).slice(-80).join('')
          });
          return;
        }

        if (cur && String(safeStr(cur[contentCol])).trim()) refined.push(cur);

        const rec = Object.assign({}, row);
        rec[numCol] = targetNum;
        rec[nameCol] = targetName;
        rec[contentCol] = contentVal;
        rec.cycle = activeCycle;
        rec.sub_category = effectiveArea;
        if (areaCol) rec[areaCol] = effectiveArea; else rec['영역'] = effectiveArea;
        if (gradeCol) rec[gradeCol] = effGradeClean ? effGradeClean + '학년' : '3학년';
        for (const hc of HOUR_COLS) {
          if (has(hc) || hc in rec) {
            if (!notna(rec[hc]) || EMPTY_STRS.includes(String(rec[hc]).trim())) rec[hc] = activeHours;
          }
        }
        rec._original_excel_row = idx + 2;
        rec._merged_count = 0;
        rec._merged_rows = [];
        cur = rec;
      } catch (e) {
        if (warnings) warnings.push('행 ' + (idx + 2) + '번 처리 중 예외 발생: ' + e.message);
      }
    });

    if (cur && safeStr(cur[contentCol])) refined.push(cur);

    // 후처리: 같은 학생 + 같은 학년 + 같은 영역의 잘린 조각 병합
    const finalRows = [];
    for (const r of refined) {
      if (!finalRows.length) { finalRows.push(r); continue; }
      const last = finalRows[finalRows.length - 1];
      const sameSt = pyStr(last[numCol]).trim() === pyStr(r[numCol]).trim() && pyStr(last[nameCol]).trim() === pyStr(r[nameCol]).trim();
      const gOf = x => replAll(gradeCol ? String(notna(x[gradeCol]) ? x[gradeCol] : '') : '', '학년', '').trim();
      const sameGd = gOf(last) === gOf(r);
      const subOf = x => String(x.sub_category !== undefined ? x.sub_category : (areaCol ? (x[areaCol] || '') : '')).trim();
      const lastSub = subOf(last), curSub = subOf(r);
      const sameAr = !!(lastSub && curSub) && (lastSub === curSub || lastSub.includes(curSub) || curSub.includes(lastSub));
      const lastText = String(last[contentCol]).trim();
      const curText = String(r[contentCol]).trim();
      if (isHeaderTextOnly(curText)) continue;
      const isNewHeader = NEW_ACTIVITY_RE.test(curText);
      if (sameSt && sameGd && sameAr && !isNewHeader) {
        const merged = smartConcatenateText(lastText, curText);
        last[contentCol] = merged;
        last._merged_count += 1 + (r._merged_count || 0);
        if (r._merged_rows) last._merged_rows.push(...r._merged_rows);
        mergeLogs.push({
          excel_row: r._original_excel_row || 0,
          target_student: last[numCol] + '번 ' + last[nameCol],
          appended_text: curText,
          result_content_snippet: Array.from(merged).slice(-80).join('')
        });
      } else {
        finalRows.push(r);
      }
    }

    return { refined: frameFromRecords(finalRows), mergeLogs, hopeBlank };
  }

  // ---------------------------------------------------------------------------
  // 세특 과목명/학기 분리
  // ---------------------------------------------------------------------------
  function cleanSubjectName(raw) {
    if (!raw) return '';
    return safeStr(raw).trim().replace(/^\([12]\s*학기\)\s*/, '').trim();
  }

  const SUBJ_HDR_RE = /(?:^|\n|[.!?]\s*|\)\s*)\s*(((?:\([12]\s*학기\))?\s*[가-힣a-zA-Z0-9\s·/Ⅰ-Ⅻ()\-_]{1,20}))\s*[:：]/gd;
  const IGNORE_HDR = ['주제', '탐구주제', '탐구 주제', '결과', '활동결과', '활동 결과',
    '느낀점', '느낀 점', '소감', '의견', '참고문헌', '참고 문헌', '내용', '활동내용',
    '일시', '장소', '대상', '목표', '방법', '동기', '탐구 동기', '탐구동기', '역할', '분야'];
  const SETEUK_GENERIC = ['세부능력및특기사항', '세부능력 및 특기사항', '세특', '세부', 'nan'];
  const ENDED_RE = /[.!?]|함$|임$|됨$|음$|함\.$|임\.$|됨\.$|음\.$/;

  function splitSubjectDetails(frame, colMap, warnings) {
    if (!frame.rows.length) return frame;
    const numCol = colMap.num_col, nameCol = colMap.name_col, contentCol = colMap.content_col;
    const extraCols = colMap.extra_cols;
    const gradeKey = colMap.grade_col; // 없을 수 있음
    const unfolded = [];

    const sameStG = (base) => {
      if (!unfolded.length) return false;
      const l = unfolded[unfolded.length - 1];
      return l[numCol] === base[numCol] && l[nameCol] === base[nameCol] &&
        (gradeKey ? l[gradeKey] === base[gradeKey] : true);
    };
    const pushItem = (base, subj, text) => {
      const it = Object.assign({}, base);
      it['과목명'] = subj;
      it['내용'] = text;
      it['글자수'] = cpLen(text);
      unfolded.push(it);
      return it;
    };
    const mergeIntoLast = (text) => {
      const l = unfolded[unfolded.length - 1];
      l['내용'] = smartConcatenateText(l['내용'], text);
      l['글자수'] = cpLen(l['내용']);
    };

    for (const row of frame.rows) {
      try {
        const rawText = safeStr(row[contentCol]);
        if (!rawText) continue;
        const textNorm = rawText.split('<br/>').join('\n').split('<br>').join('\n').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

        const base = {};
        base[numCol] = safeVal(row[numCol], null);
        base[nameCol] = safeVal(row[nameCol], null);
        base.cycle = row.cycle !== undefined ? row.cycle : '일반 영역';
        for (const c of extraCols) {
          if (['_merged_count', '_merged_rows', '_original_excel_row'].includes(c)) continue;
          base[c] = safeVal(row[c], null);
        }

        const rowSubj = safeStr(row['과목명'] !== undefined ? row['과목명'] : (row['과목'] !== undefined ? row['과목'] : ''));
        let cleanRowSubj = cleanSubjectName(rowSubj);
        if (!cleanRowSubj || ['nan', 'none', ''].includes(cleanRowSubj.toLowerCase()) || SETEUK_GENERIC.includes(cleanRowSubj)) cleanRowSubj = '개세특';
        const fallbackSubj = SETEUK_GENERIC.includes(cleanRowSubj) ? '개세특' : cleanRowSubj;

        const matches = [];
        SUBJ_HDR_RE.lastIndex = 0;
        for (const m of textNorm.matchAll(SUBJ_HDR_RE)) {
          const fullHdr = m[1].trim();
          const semM = fullHdr.match(/\(([12]\s*학기)\)/);
          let semTag, cand;
          if (semM) {
            semTag = '(' + semM[1].replace(/ /g, '') + ')';
            cand = fullHdr.slice(semM.index + semM[0].length).trim().replace(/^[^\p{L}\p{N}_]+/u, '').trim();
          } else {
            semTag = '';
            cand = cleanSubjectName(fullHdr);
          }
          if (IGNORE_HDR.includes(cand) || /^\d+[.)]\s*/.test(cand)) continue;
          if (eucKrLen(cand) <= 30 && cand.length >= 1) {
            matches.push({ startFull: m.indices[1][0], endHdr: m.index + m[0].length, semTag, cleanSubj: cand });
          }
        }

        if (!matches.length) {
          const same = sameStG(base);
          const lastText = same ? String(unfolded[unfolded.length - 1]['내용']).trim() : '';
          if (same && !ENDED_RE.test(lastText)) mergeIntoLast(textNorm);
          else pushItem(base, fallbackSubj, textNorm.replace(/\n/g, ' ').trim());
          continue;
        }

        const first = matches[0];
        if (first.startFull > 0) {
          const pre = textNorm.slice(0, first.startFull).trim();
          if (pre.length > 0) {
            const same = sameStG(base);
            const lastText = same ? String(unfolded[unfolded.length - 1]['내용']).trim() : '';
            if (same && !ENDED_RE.test(lastText)) mergeIntoLast(pre);
            else pushItem(base, fallbackSubj, pre.replace(/\n/g, ' ').trim());
          }
        }

        const curCycle = base.cycle || '일반 영역';
        for (let i = 0; i < matches.length; i++) {
          const mc = matches[i];
          const endC = i + 1 < matches.length ? matches[i + 1].startFull : textNorm.length;
          const snippet = textNorm.slice(mc.endHdr, endC).trim();
          let cs = mc.cleanSubj || cleanRowSubj;
          if (SETEUK_GENERIC.includes(cs)) cs = '개세특';
          const fullSubj = mc.semTag ? mc.semTag + ' ' + cs : cs;
          const isLast = i === matches.length - 1;

          if (isLast && curCycle === '일반 영역') {
            const parts = snippet.split(/\n\s*\n/);
            const mainText = parts[0].replace(/\n/g, ' ').trim();
            const extraText = parts.length > 1 ? parts.slice(1).join('\n\n').replace(/\n/g, ' ').trim() : '';
            if (mainText) pushItem(base, fullSubj, mainText);
            if (extraText && cpLen(extraText) > 10 && !/^[가-힣a-zA-Z0-9\s·/Ⅰ-Ⅻ()\-_]{1,20}[:：]/.test(extraText)) {
              const it = pushItem(base, '개세특', extraText);
              if ('이수학년' in base) it['이수학년'] = base['이수학년'];
            }
          } else {
            const ct = snippet.replace(/\n/g, ' ').trim();
            if (ct) pushItem(base, fullSubj, ct);
          }
        }
      } catch (e) {
        if (warnings) warnings.push('세특 과목 분리 처리 중 예외 발생 (' + safeStr(row[nameCol]) + '): ' + e.message);
      }
    }

    if (!unfolded.length) return frameFromRecords([]);

    // 개세특은 학생별 학년당 최대 1개 (학년의 마지막 문단만 보존)
    const normGrade = r => replAll(replAll(gradeKey ? pyStr(r[gradeKey]) : '', '학년', ''), '.0', '').trim() + '학년';
    const groupBy = (arr, keyFn) => {
      const m = new Map();
      for (const x of arr) {
        const k = keyFn(x);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(x);
      }
      return m;
    };

    const cleaned = [];
    const valid = unfolded.filter(r => notna(r[numCol]) && notna(r[nameCol]));
    for (const stGroup of groupBy(valid, r => JSON.stringify([r[numCol], r[nameCol]])).values()) {
      for (const [cyc, cycGroup] of groupBy(stGroup, r => r.cycle)) {
        if (cyc !== '일반 영역') {
          const recs = [];
          for (const r of cycGroup) {
            if (r['과목명'] === '개세특') {
              if (recs.length) {
                const p = recs[recs.length - 1];
                p['내용'] = p['내용'].trim() + ' ' + r['내용'].trim();
                p['글자수'] = cpLen(p['내용']);
              }
            } else recs.push(r);
          }
          cleaned.push(...recs);
          continue;
        }
        for (const gGroup of groupBy(cycGroup, normGrade).values()) {
          const out = [];
          gGroup.forEach((r, i) => {
            if (r['과목명'] === '개세특') {
              if (i === gGroup.length - 1) out.push(r);
              else if (out.length) {
                const p = out[out.length - 1];
                p['내용'] = p['내용'].trim() + ' ' + r['내용'].trim();
                p['글자수'] = cpLen(p['내용']);
              }
            } else out.push(r);
          });
          cleaned.push(...out);
        }
      }
    }
    return frameFromRecords(cleaned);
  }

  // ---------------------------------------------------------------------------
  // 이수학년 추정
  // ---------------------------------------------------------------------------
  const SUBJECT_GRADE_MAP = {
    '국어': 1, '(1학기) 수학': 1, '(2학기) 수학': 1, '수학': 1, '영어': 1,
    '한국사': 1, '통합사회': 1, '(1학기) 통합과학': 1, '(2학기) 통합과학': 1, '통합과학': 1,
    '과학탐구실험': 1, '기술·가정': 1, '기술가정': 1, '(1학기) 체육': 1, '(2학기) 체육': 1,
    '체육': 1, '음악': 1, '미술': 1,
    '독서': 2, '문학': 2, '수학Ⅰ': 2, '수학Ⅱ': 2, '영어Ⅰ': 2, '영어Ⅱ': 2,
    '물리학Ⅰ': 2, '화학Ⅰ': 2, '생명과학Ⅰ': 2, '지구과학Ⅰ': 2, '정보': 2,
    '일본어Ⅰ': 2, '중국어Ⅰ': 2, '한문Ⅰ': 2, '운동과 건강': 2, '음악 연주': 2, '기하': 2,
    '세계지리': 2, '세계사': 2, '동아시아사': 2, '정치와 법': 2, '윤리와 사상': 2, '경제': 2,
    '화법과 작문': 3, '미적분': 3, '확률과 통계': 3, '영어 독해와 작문': 3, '언어와 매체': 3,
    '교육학': 3, '사회문제 탐구': 3, '화학Ⅱ': 3, '생명과학Ⅱ': 3, '지구과학Ⅱ': 3,
    '물리학Ⅱ': 3, '생활과 과학': 3, '스포츠 생활': 3, '공학 일반': 3, '인공지능 기초': 3,
    '사회·문화': 3, '생활과 윤리': 3, '실용 경제': 3, '진로 영어': 3, '영어 회화': 3,
    '일본어 회화Ⅰ': 3, '미술 창작': 2
  };

  function extractRowGrade(row, cols, numStr, subCat) {
    const sc = cleanSubjectName(subCat);
    if (Object.prototype.hasOwnProperty.call(SUBJECT_GRADE_MAP, subCat)) return SUBJECT_GRADE_MAP[subCat];
    if (Object.prototype.hasOwnProperty.call(SUBJECT_GRADE_MAP, sc)) return SUBJECT_GRADE_MAP[sc];

    const gcs = cols.filter(c => ['학년', 'grade', '이수학년'].some(k => String(c).replace(/ /g, '').toLowerCase().includes(k)) && !String(c).startsWith('_'));
    for (const gc of gcs) {
      const v = pyStr(row[gc]).trim();
      let m = v.match(/([1-3])\s*학년/);
      if (m) return parseInt(m[1], 10);
      if (/^[1-3]$/.test(v)) return parseInt(v, 10);
    }
    const rowText = cols.filter(k => !String(k).startsWith('_') && notna(row[k])).map(k => safeStr(row[k])).join(' ');
    const m2 = (subCat + ' ' + rowText).match(/([1-3])\s*학년/);
    if (m2) return parseInt(m2[1], 10);
    if (numStr.length === 5 && '123'.includes(numStr[0])) return parseInt(numStr[0], 10);
    return 3;
  }

  // 현재 학년/반: 엑셀 상단 'N학년 M반' 셀 기준 (없으면 3학년 1반)
  function detectCurrentGradeClass(store) {
    for (const t of ['창체', '세특', '행특']) {
      const item = store[t];
      if (!item) continue;
      const gc = extractCurrentGradeClass(item.rawAoa);
      if (gc) return gc;
    }
    return { grade: 3, ban: 1 };
  }

  // ---------------------------------------------------------------------------
  // AI 전달용 레코드 패킹
  // ---------------------------------------------------------------------------
  function prepareRecordsForLlm(store) {
    const { grade: curGrade, ban } = detectCurrentGradeClass(store);
    const studentMax = new Map();
    const raw = [];
    const catMap = { '창체': '창체', '세특': '세특', '행특': '행발' };

    for (const t of ['창체', '세특', '행특']) {
      const item = store[t];
      if (!item) continue;
      const { frame, colMap } = item;
      const numC = colMap.num_col, nameC = colMap.name_col, contentC = colMap.content_col;
      for (const row of frame.rows) {
        const numStr = onlyDigits(safeStr(row[numC]));
        const nameVal = safeStr(row[nameC]);
        const text = safeStr(row['내용'] !== undefined ? row['내용'] : row[contentC]);
        let subCat;
        if (t === '창체') {
          const rs = safeStr(row.sub_category !== undefined ? row.sub_category : (row['영역'] !== undefined ? row['영역'] : row['활동영역']));
          subCat = getChangcheAreaFromCell(rs, text);
        } else if (t === '세특') {
          subCat = safeStr(row['과목명'] !== undefined ? row['과목명'] : (row['과목'] !== undefined ? row['과목'] : '과목미지정'));
          if (!subCat || subCat === 'nan') subCat = '세부능력및특기사항';
        } else subCat = '행동특성';

        const g = extractRowGrade(row, frame.cols, numStr, subCat);
        const sKey = nameVal + '|' + (numStr.length >= 2 ? numStr.slice(-2) : numStr);
        if (!studentMax.has(sKey) || g > studentMax.get(sKey)) studentMax.set(sKey, g);

        let hours = '';
        for (const hc of HOUR_COLS) {
          if (frame.cols.includes(hc)) {
            const hv = row[hc];
            if (notna(hv) && !EMPTY_STRS.includes(safeStr(hv))) { hours = replAll(safeStr(hv), '.0', ''); break; }
          }
        }
        if (text && !['희망분야', '희망 분야', '희망분야:'].includes(text)) {
          raw.push({ numStr, nameVal, category: catMap[t], gradeNum: g, subCat, hours, text, sKey });
        }
      }
    }

    const pad2 = n => String(n).padStart(2, '0');
    return raw.map(r => {
      const maxG = Math.max(curGrade, studentMax.has(r.sKey) ? studentMax.get(r.sKey) : r.gradeNum);
      let id;
      if (r.numStr.length === 5) id = maxG + r.numStr.slice(1, 3) + r.numStr.slice(3);
      else if (r.numStr.length === 1 || r.numStr.length === 2) id = maxG + pad2(ban) + pad2(parseInt(r.numStr, 10));
      else id = maxG + pad2(ban) + r.numStr.padStart(2, '0').slice(-2);
      return {
        '학번': id, '이름': r.nameVal, '현재학년': maxG + '학년', '구분': r.category,
        '이수학년': r.gradeNum + '학년', '세부': r.subCat, '이수시간': r.hours, '기록텍스트': r.text
      };
    });
  }

  // ---------------------------------------------------------------------------
  // 파일 1개 처리 파이프라인
  // ---------------------------------------------------------------------------
  function processWorkbook(arrayBuffer) {
    const warnings = [];
    const rawAoa = readWorkbookToAoa(arrayBuffer);
    const type = detectActualRecordType(rawAoa);
    const { frame, colMap } = detectColumns(rawAoa);
    const { refined, mergeLogs, hopeBlank } = refineStudentRecords(frame, colMap, warnings);
    let finalFrame;
    if (type === '세특') {
      finalFrame = splitSubjectDetails(refined, colMap, warnings);
    } else {
      finalFrame = refined;
      for (const r of finalFrame.rows) r['글자수'] = cpLen(pyStr(r[colMap.content_col]));
      if (!finalFrame.cols.includes('글자수')) finalFrame.cols.push('글자수');
    }
    return { type, rawAoa, frame: finalFrame, colMap, mergeLogs, hopeBlank, warnings };
  }

  // 표시용: 가비지 열 제거
  function displayColumns(frame) {
    return frame.cols.filter(c => {
      const s = String(c).trim().toLowerCase();
      return !String(c).startsWith('_') && !s.startsWith('nan') && !s.startsWith('unnamed') && String(c).trim() !== 'None';
    });
  }

  global.GGParser = {
    notna, safeVal, safeStr, pyStr, cpLen, replAll, onlyDigits, cleanTextContent,
    readWorkbookToAoa, detectColumns, detectActualRecordType, extractCurrentGradeClass,
    refineStudentRecords, splitSubjectDetails, prepareRecordsForLlm, processWorkbook,
    getChangcheAreaFromCell, smartConcatenateText, isHeaderTextOnly, displayColumns,
    frameFromRecords, aoaToFrame, dedupeColumnNames
  };
})(window);
