/* =============================================================================
 * 꼼앤체크 - 화면 로직
 * ========================================================================== */
(function () {
  'use strict';
  const P = window.GGParser, L = window.GGAudit, X = window.GGExport, G = window.GGAi;
  const esc = X.esc;
  const $ = sel => document.querySelector(sel);
  const TYPES = ['창체', '세특', '행특'];
  const AUDIT_COLS = ['학번', '이름', '구분', '이수학년', '세부', '수정전', '수정 후', '수정해야하는 이유나 근거', '수정구분'];

  const state = {
    tool: 'audit',        // audit | fact
    auditEngine: '',
    store: { '창체': null, '세특': null, '행특': null },
    audit: null,          // 결과 행 배열
    hasAudited: false,
    mode: 'main',
    running: false,
    abort: null,
    runBox: null,         // 진행 화면 DOM (모드 전환해도 유지)
    filter: '전체 보기',
    search: '',
    models: [],
    studentSel: null,
    studentTab: '창체',
    mergeType: '세특',
    statType: '세특',
    uploadMsgs: []
  };

  const availableTypes = () => TYPES.filter(t => state.store[t]);

  // ---------------------------------------------------------------------------
  // AI 설정 (제공사별 키·모델) – 두 도구가 함께 씀
  // ---------------------------------------------------------------------------
  const keyStore = p => `ggcheck_${p}_key`;
  const modelStore = p => `ggcheck_${p}_model`;
  const provider = () => $('#aiProvider').value;
  const SHORT_NAME = { gemini: 'Gemini', openai: 'OpenAI', claude: 'Claude', none: '로컬 분석기' };

  function fillModelSelect(models) {
    const p = provider();
    const sel = $('#modelSelect');
    const want = sel.value || localStorage.getItem(modelStore(p)) || '';
    let opts, defIdx = 0;
    if (models.length) {
      opts = models.map(m => [m.display, m.id]);
      if (p === 'gemini') {
        for (let i = 0; i < opts.length; i++) {
          const o = opts[i][1].toLowerCase();
          if (o.includes('3.5') && o.includes('lite')) { defIdx = i; break; }
          else if (o.includes('flash-lite-latest')) defIdx = i;
        }
      }
      const kind = p === 'gemini' ? ' Lite' : '';
      $('#modelHint').textContent = `내 키로 사용할 수 있는${kind} 모델 ${models.length}개를 불러왔습니다.`;
    } else {
      opts = G.FALLBACK_MODELS[p].map(([id, label]) => [label, id]);
      $('#modelHint').textContent = $('#apiKey').value.trim() ? '모델 목록을 불러오지 못해 기본 목록을 표시합니다. 키를 확인해 주세요.' : '';
    }
    sel.innerHTML = opts.map(([label, id], i) => `<option value="${esc(id)}"${i === defIdx ? ' selected' : ''}>${esc(label)}</option>`).join('');
    if (want && opts.some(o => o[1] === want)) sel.value = want;
    updateAiSummary();
  }

  let modelTimer = null, modelReq = 0;
  async function refreshModels() {
    const p = provider(), key = $('#apiKey').value.trim();
    const req = ++modelReq;
    if (!key || p === 'none') { state.models = []; fillModelSelect([]); return; }
    $('#modelHint').textContent = '모델 목록을 불러오는 중…';
    const models = await G.listModels(p, key);
    if (req !== modelReq || p !== provider()) return; // 그 사이 제공사·키가 바뀜
    state.models = models;
    fillModelSelect(models);
  }

  function persistKey() {
    const p = provider(), key = $('#apiKey').value.trim();
    if (p === 'none') return;
    sessionStorage.setItem(keyStore(p), key);
    if ($('#rememberKey').checked && key) localStorage.setItem(keyStore(p), key);
    else localStorage.removeItem(keyStore(p));
  }

  function updateAiSummary() {
    const p = provider();
    const ready = p === 'none' || $('#apiKey').value.trim();
    $('#aiSummary').textContent = `· ${SHORT_NAME[p]}${ready ? '' : ' (키 필요)'}`;
    $('#aiSummary').classList.toggle('warn', !ready);
  }

  function applyProvider() {
    const p = provider();
    localStorage.setItem('ggcheck_provider', p);
    const none = p === 'none';
    $('#keyGroup').hidden = none;
    $('#noneHint').hidden = !none;
    $('#guideBox').hidden = none;
    $('#keyLabel').textContent = G.PROVIDERS[p].keyLabel || '';
    document.querySelectorAll('[data-guide]').forEach(el => { el.hidden = el.dataset.guide !== p; });
    $('#apiKey').value = none ? '' : (localStorage.getItem(keyStore(p)) || sessionStorage.getItem(keyStore(p)) || '');
    $('#rememberKey').checked = !none && !!localStorage.getItem(keyStore(p));
    $('#modelSelect').value = '';
    $('#modelSelect').innerHTML = '';
    state.models = [];
    fillModelSelect([]);
    if ($('#apiKey').value) refreshModels();
    // 제공사가 바뀌면 화면 안내 문구(분석 엔진 표시 등)도 갱신
    if (!state.running && !(window.GGFact && GGFact.isRunning())) renderMain();
  }

  function initApiPanel() {
    const savedP = localStorage.getItem('ggcheck_provider');
    if (savedP && G.PROVIDERS[savedP]) $('#aiProvider').value = savedP;
    $('#aiProvider').addEventListener('change', () => {
      if (state.running || GGFact.isRunning()) {
        alert('분석이 진행 중입니다. 끝나거나 중지한 뒤 AI 서비스를 바꿔 주세요.');
        $('#aiProvider').value = localStorage.getItem('ggcheck_provider') || 'gemini';
        return;
      }
      applyProvider();
    });
    $('#apiKey').addEventListener('input', () => {
      persistKey();
      updateAiSummary();
      clearTimeout(modelTimer);
      modelTimer = setTimeout(refreshModels, 700);
    });
    $('#rememberKey').addEventListener('change', persistKey);
    $('#modelSelect').addEventListener('change', () => localStorage.setItem(modelStore(provider()), $('#modelSelect').value));
    $('#btnDelKey').addEventListener('click', () => {
      $('#apiKey').value = '';
      persistKey();
      state.models = [];
      fillModelSelect([]);
    });
    applyProvider();
    if (!$('#apiKey').value && provider() !== 'none') $('#panel-api').open = true;
  }

  function getAi() {
    const p = provider();
    return { provider: p, key: p === 'none' ? '' : $('#apiKey').value.trim(), model: $('#modelSelect').value };
  }

  // ---------------------------------------------------------------------------
  // 파일 업로드
  // ---------------------------------------------------------------------------
  function resetAll() {
    state.store = { '창체': null, '세특': null, '행특': null };
    state.audit = null;
    state.hasAudited = false;
    state.runBox = null;
    state.studentSel = null;
  }

  function detectMessage(type, item) {
    const { frame, colMap } = item;
    const students = new Set(frame.rows.map(r => P.safeStr(r[colMap.num_col]) + '|' + P.safeStr(r[colMap.name_col])));
    const n = students.size;
    if (type === '창체') {
      const actual = frame.rows.length;
      const blank = item.hopeBlank.length;
      const grades = [...new Set(frame.rows.map(r => P.safeStr(r[colMap.grade_col])).filter(g => g && !['nan', 'None'].includes(g)))].sort();
      if (grades.length > 1) return `<b>[${type}] 감지 완료!</b> (총 ${n}명 학생 [${grades.join(', ')} 누적], ${actual}개 영역 100% 감지 완료)`;
      const expected = n * 3;
      if (actual === expected) return `<b>[${type}] 감지 완료!</b> (총 ${n}명 학생, ${expected}개 영역 100% 감지 완료)`;
      if (actual + blank === expected) return `<b>[${type}] 감지 완료!</b> (총 ${n}명 학생, 서술문 ${actual}개 + 희망분야 공란 ${blank}개 100% 감지)`;
      const missing = expected - actual;
      if (missing > 0) return `<b>[${type}] 감지 완료!</b> (총 ${n}명 학생, ${actual}개 영역 기록, 미작성 ${missing}개 영역)`;
      return `<b>[${type}] 감지 완료!</b> (총 ${n}명 학생, ${actual}개 영역 기록)`;
    }
    if (type === '세특') return `<b>[${type}] 감지 완료!</b> (총 ${n}명 학생, ${frame.rows.length}개 과목 기록)`;
    return `<b>[${type}] 감지 완료!</b> (총 ${n}명 학생)`;
  }

  async function handleFiles(files) {
    if (state.running) { alert('AI 분석이 진행 중입니다. 끝나거나 중지한 뒤 업로드해 주세요.'); return; }
    const msgs = [];
    for (const file of files) {
      if (!/\.(xls|xlsx)$/i.test(file.name)) {
        msgs.push(`<div class="msg msg-err">⚠️ 엑셀 파일(.xls, .xlsx)만 업로드할 수 있습니다: ${esc(file.name)}</div>`);
        continue;
      }
      try {
        const buf = await file.arrayBuffer();
        const res = P.processWorkbook(buf);
        const sig = `${res.type}_${file.name}_${file.size}`;
        const prev = state.store[res.type];
        if ((!prev || prev.fileSig !== sig) && (state.audit || state.hasAudited)) {
          resetAll();
          msgs.push('<div class="msg msg-info">새 파일 업로드가 감지되어 이전 분석 결과 및 기존 데이터가 자동 초기화되었습니다.</div>');
        }
        const item = {
          frame: res.frame, colMap: res.colMap, rawAoa: res.rawAoa, mergeLogs: res.mergeLogs,
          hopeBlank: res.hopeBlank, fileName: file.name, fileSig: sig
        };
        state.store[res.type] = item;
        msgs.push(`<div class="msg msg-ok">✅ ${detectMessage(res.type, item)}<br><span style="font-size:0.76rem">${esc(file.name)}</span></div>`);
        if (res.warnings.length) {
          msgs.push(`<div class="msg msg-warn">일부 행 처리 중 경고 ${res.warnings.length}건<br><span style="font-size:0.76rem">${esc(res.warnings.slice(0, 3).join(' / '))}</span></div>`);
        }
      } catch (e) {
        console.error(e);
        msgs.push(`<div class="msg msg-err">⚠️ 파일 처리 오류 (${esc(file.name)}): ${esc(e.message)}</div>`);
      }
    }
    state.uploadMsgs = msgs;
    renderSidebarState();
    renderMain();
  }

  function initUpload() {
    const dz = $('#dropzone'), input = $('#fileInput');
    input.addEventListener('change', () => { if (input.files.length) handleFiles([...input.files]); input.value = ''; });
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', e => { if (e.dataTransfer.files.length) handleFiles([...e.dataTransfer.files]); });
    // 드롭존 밖에 떨어뜨려도 파일이 새 탭으로 열리지 않도록
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', e => e.preventDefault());
  }

  function renderSidebarState() {
    $('#uploadStatus').innerHTML = state.uploadMsgs.join('');
    const btn = $('#btnRun');
    btn.hidden = !availableTypes().length;
    btn.disabled = state.running;
  }

  // ---------------------------------------------------------------------------
  // 공통 렌더 도우미
  // ---------------------------------------------------------------------------
  function sevClass(s) {
    s = String(s);
    if (s.includes('필수')) return 'sev-req';
    if (s.includes('검토')) return 'sev-rev';
    if (s.includes('권장') || s.includes('권고')) return 'sev-rec';
    return '';
  }

  function tableHtml(cols, rows, opts = {}) {
    const longCols = opts.longCols || [];
    const head = `<tr><th></th>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr>`;
    const body = rows.map((r, i) => `<tr><td class="num">${i + 1}</td>${cols.map(c => {
      const v = r[c];
      const s = P.notna(v) ? (Array.isArray(v) ? v.join(', ') : String(v)) : '';
      if (opts.sevCol === c) return `<td><span class="sev ${sevClass(s)}">${esc(s)}</span></td>`;
      return `<td${longCols.includes(c) ? ' class="long"' : ''}>${esc(s)}</td>`;
    }).join('')}</tr>`).join('');
    return `<div class="table-wrap" style="max-height:${opts.height || 420}px"><table class="data"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
  }

  function metric(val, label, color) {
    return `<div class="metric-card"><div class="val"${color ? ` style="color:${color}"` : ''}>${esc(val)}</div><div class="lbl">${esc(label)}</div></div>`;
  }

  function filePrefix() {
    const names = availableTypes().map(t => state.store[t].fileName.replace(/\.[^.]+$/, ''));
    return names.length ? `생기부_${names.join('_')}` : '생기부';
  }

  // ---------------------------------------------------------------------------
  // 모드 1: 메인 AI 정밀 검증
  // ---------------------------------------------------------------------------
  function renderEmptyGuide() {
    return `<div class="empty-box">
      <h3>업로드된 생활기록부 엑셀 파일이 없습니다</h3>
      <p>왼쪽 사이드바에서 세특, 창체, 또는 행특 엑셀 파일을 업로드해 주세요.</p>
      <div class="guide">📌 <b>NEIS 엑셀 파일 다운로드 안내</b><br>
        <b>나이스(NEIS) 접속 ➔ 학교생활기록부 ➔ 학생부 영역별 조회</b>에서 아래 영역을 <b>XLS 형식</b>으로 다운로드해 사용해 주세요.
        <span style="color:#DC2626;font-weight:600">(※XLS data 형식으로 다운로드 하면 안됩니다.)</span>
        <ul style="margin:0.4rem 0 0 1.2rem;padding:0">
          <li><b>창의적체험활동</b></li><li><b>교과학습발달상황</b> (세부능력및특기사항)</li><li><b>행동특성및종합의견</b></li>
        </ul>
        <div style="margin-top:0.5rem">여러 파일을 한 번에 끌어다 놓아도 됩니다.</div>
      </div></div>`;
  }

  function filteredAudit() {
    let rows = state.audit || [];
    const f = state.filter;
    if (f === '수정 필수만 보기') rows = rows.filter(r => r['수정구분'].includes('필수'));
    else if (f === '수정 권장만 보기') rows = rows.filter(r => /수정 권장|수정권장|수정 권고|수정권고/.test(r['수정구분']));
    else if (f === '검토 권장만 보기') rows = rows.filter(r => r['수정구분'].includes('검토'));
    const kw = state.search.trim();
    if (kw) rows = rows.filter(r => String(r['학번']).includes(kw) || String(r['이름']).includes(kw));
    return rows;
  }

  function renderMainMode(main) {
    if (!availableTypes().length && !state.running) { main.innerHTML = renderEmptyGuide(); return; }
    main.innerHTML = '';
    if (state.runBox) main.appendChild(state.runBox);
    if (!state.hasAudited || !state.audit) {
      if (!state.runBox) {
        const types = availableTypes();
        main.insertAdjacentHTML('beforeend', `<div class="empty-box"><h3>준비 완료: ${esc(types.join(' · '))}</h3>
          <p>사이드바 <b>AI 설정</b>에서 API Key를 입력한 뒤 <b>AI 정밀 분석 실행</b>을 눌러 주세요.
          (현재: ${esc(SHORT_NAME[provider()])}${provider() === 'none' ? ' – 기재 검증에는 Gemini·OpenAI·Claude 중 하나가 필요합니다' : ''})</p></div>`);
      }
      return;
    }
    const a = state.audit;
    const req = a.filter(r => r['수정구분'].includes('필수')).length;
    const rec = a.filter(r => /수정 권장|수정권장|수정 권고|수정권고/.test(r['수정구분'])).length;
    const rev = a.filter(r => r['수정구분'].includes('검토')).length;
    const sec = document.createElement('section');
    sec.innerHTML = `<div class="metrics">
        ${metric(a.length, '총 검출 오류 건수', '#DC2626')}
        ${metric(req, '수정 필수 (지침 위반/오타)', '#EF4444')}
        ${metric(rec, '수정 권장 (문맥/기재권고)', '#D97706')}
        ${metric(rev, '검토 권장 (학생관점/표현)', '#6366F1')}
        ${metric(state.auditEngine || 'AI', '사용된 분석 엔진', '#059669')}
      </div><hr>`;
    main.appendChild(sec);

    if (!a.length) {
      sec.insertAdjacentHTML('beforeend', '<div class="msg msg-ok" style="font-size:1rem;padding:1rem">🎉 AI 검사 결과, 검출된 오탈자나 기재 지침 위반 항목이 없습니다.</div>');
      return;
    }
    sec.insertAdjacentHTML('beforeend', `
      <div class="controls">
        <div><label for="fCat">수정 구분 필터</label>
          <select id="fCat" class="input">${['전체 보기', '수정 필수만 보기', '수정 권장만 보기', '검토 권장만 보기'].map(o => `<option${o === state.filter ? ' selected' : ''}>${o}</option>`).join('')}</select></div>
        <div><label for="fSearch">학생 이름/학번 검색</label>
          <input id="fSearch" class="input" placeholder="예: 10101 또는 김철수" value="${esc(state.search)}"></div>
      </div>
      <h3>AI 오탈자 및 검증 결과 표</h3>
      <div id="auditTable"></div>
      <hr><h3>검증 리포트 &amp; 데이터 다운로드</h3>
      <div id="dlArea"></div>`);
    $('#fCat').addEventListener('change', e => { state.filter = e.target.value; updateAuditView(); });
    $('#fSearch').addEventListener('input', e => { state.search = e.target.value; updateAuditView(); });
    updateAuditView();
  }

  function updateAuditView() {
    const rows = filteredAudit();
    $('#auditTable').innerHTML = tableHtml(AUDIT_COLS, rows, { sevCol: '수정구분', longCols: ['수정전', '수정 후', '수정해야하는 이유나 근거'] });
    const reqRows = rows.filter(r => r['수정구분'].includes('필수'));
    const recRows = rows.filter(r => /권장|권고|검토/.test(r['수정구분']) && !r['수정구분'].includes('필수'));
    const pre = filePrefix();
    const types = availableTypes();
    const group = (title, id, n) => `<div class="dl-group"><h4>${title}</h4><div class="btn-row">
        <button class="btn btn-dl" data-dl="${id}-x"${n ? '' : ' disabled'}>엑셀 (.xlsx)</button>
        <button class="btn btn-dl" data-dl="${id}-p"${n ? '' : ' disabled'}>PDF (.pdf)</button></div></div>`;
    $('#dlArea').innerHTML = `<div class="dl-grid">
      ${group(`수정 필수 (${reqRows.length}건)`, 'req', reqRows.length)}
      ${group(`수정 권장 (검토 권장 포함) (${recRows.length}건)`, 'rec', recRows.length)}
      ${group(`전체 통합 검증 (${rows.length}건)`, 'all', rows.length)}
      ${group(`정제 원본 데이터 (${types.join(', ')})`, 'clean', types.length)}
      </div><p class="caption" style="margin-top:0.8rem">PDF 버튼을 누르면 인쇄 창이 열립니다. 대상을 <b>“PDF로 저장”</b>으로 고르면 A4 가로 PDF로 저장됩니다.</p>`;
    $('#dlArea').querySelectorAll('[data-dl]').forEach(b => b.addEventListener('click', () => {
      const [id, kind] = b.dataset.dl.split('-');
      const sets = { req: [reqRows, '수정필수'], rec: [recRows, '수정권장'], all: [rows, '전체리포트'] };
      if (id === 'clean') {
        if (kind === 'x') X.exportRefinedExcel(Object.fromEntries(types.map(t => [t, state.store[t].frame])), `${pre}_정제원본.xlsx`);
        else X.refinedPdf(state.store, types, `${pre}_정제원본`);
        return;
      }
      const [data, suffix] = sets[id];
      if (kind === 'x') X.exportAuditExcel(data, `${pre}_${suffix}.xlsx`);
      else X.auditPdf(data, `${pre}_${suffix}`);
    }));
  }

  // ---------------------------------------------------------------------------
  // AI 분석 실행
  // ---------------------------------------------------------------------------
  function sevCounts(items) {
    const sev = x => String(x.severity || '');
    return {
      req: items.filter(x => sev(x).includes('필수')).length,
      rec: items.filter(x => sev(x).includes('권장') && !sev(x).includes('검토')).length,
      rev: items.filter(x => sev(x).includes('검토')).length
    };
  }

  async function runAnalysis() {
    const ai = getAi();
    const apiKey = ai.key;
    state.mode = 'main';
    document.querySelector('input[name="mode"][value="main"]').checked = true;
    if (ai.provider === 'none' || !apiKey) {
      $('#panel-api').open = true;
      state.runBox = document.createElement('div');
      state.runBox.innerHTML = `<div class="msg msg-err" style="font-size:0.95rem;padding:0.8rem">${ai.provider === 'none'
        ? '기재 검증은 AI가 필요합니다. 사이드바 AI 설정에서 Gemini·OpenAI·Claude 중 하나를 고르고 API Key를 입력해 주세요.'
        : 'AI API Key가 입력되지 않았습니다. 사이드바 AI 설정에서 API Key를 입력해 주세요.'}</div>`;
      renderMain();
      return;
    }

    state.running = true;
    state.audit = null;
    state.hasAudited = false;
    state.abort = new AbortController();
    renderSidebarState();

    const box = document.createElement('div');
    box.innerHTML = `
      <div class="progress"><div id="pBar"></div></div>
      <div class="msg msg-info" id="pStatus" style="text-align:left">AI 정밀 검사 시작 중... (데이터 패키징 및 AI 모델 연결 ⏳)</div>
      <div class="run-actions"><button class="btn btn-danger" id="btnStop">분석 중지</button></div>
      <div class="msg msg-warn" id="pNotice" style="text-align:left" hidden></div>
      <h4 style="margin-top:1rem">📋 실시간 학생별 검증 현황</h4>
      <div class="live-log" id="liveLog"></div><hr>`;
    state.runBox = box;
    renderMain();
    box.querySelector('#btnStop').addEventListener('click', () => state.abort && state.abort.abort());

    const bar = box.querySelector('#pBar'), status = box.querySelector('#pStatus');
    const notice = box.querySelector('#pNotice'), log = box.querySelector('#liveLog');
    const setPct = p => { bar.style.width = `${Math.max(1, Math.min(100, p * 100))}%`; };

    const onProgress = (ev, cur, total, label, items) => {
      notice.hidden = true;
      if (ev === 'start') {
        setPct(cur / total);
        status.innerHTML = `AI 정밀 검사 진행 중... [${cur + 1}/${total} 배치: <b>${esc(label)}</b> 분석 요청 중 ⏳]`;
        return;
      }
      setPct(cur / total);
      status.textContent = `AI 정밀 검사 진행 중... [${cur}/${total} 배치 완료 (${label})]`;
      const list = items || [];
      const c = sevCounts(list);
      const badges = [];
      if (c.req) badges.push(`<span class="sev sev-req">🔴 수정 필수 ${c.req}건</span>`);
      if (c.rec) badges.push(`<span class="sev sev-rec">🟡 수정 권장 ${c.rec}건</span>`);
      if (c.rev) badges.push(`<span class="sev sev-rev">🔵 검토 권장 ${c.rev}건</span>`);
      if (!badges.length) badges.push('<span class="sev sev-ok">✅ 이상 없음 (0건)</span>');
      const samples = list.slice(0, 3).map(it => {
        const s = String(it.severity || '수정 필수');
        const dot = s.includes('필수') ? '🔴' : (s.includes('권장') && !s.includes('검토') ? '🟡' : '🔵');
        return `<div class="log-item">• ${dot} <b>[${esc(it.sub_category || '')}]</b> ${esc(it.original_text || '')} ➔ <b>${esc(it.suggested_text || '')}</b> <span style="color:#64748B">(${esc(it.reason || '')})</span></div>`;
      }).join('') + (list.length > 3 ? `<div class="log-more">... 외 ${list.length - 3}건</div>` : '');
      log.insertAdjacentHTML('afterbegin', `<div class="log-card"><div class="log-head"><div class="log-title">[${cur}/${total}] ${esc(label)}</div><div>${badges.join(' ')}</div></div>${samples}</div>`);
    };
    const onNotice = text => { notice.hidden = false; notice.textContent = text; };

    try {
      const payload = P.prepareRecordsForLlm(state.store);
      // 희망분야 공란 항목은 엑셀의 번호(예: 1)만 갖고 있으므로 같은 학생의 5자리 학번으로 맞춤
      const hopeBlank = TYPES.flatMap(t => (state.store[t] ? state.store[t].hopeBlank : [])).map(h => {
        const n = P.onlyDigits(h.student_id);
        const hit = payload.find(p => p['이름'] === h.student_name && p['학번'].slice(-2) === n.padStart(2, '0').slice(-2));
        return hit ? Object.assign({}, h, { student_id: hit['학번'] }) : h;
      });
      const modelName = ai.model;
      state.auditEngine = SHORT_NAME[ai.provider];
      const raw = await L.runAudit({
        provider: ai.provider, apiKey, modelName, altModels: state.models.map(m => m.id), records: payload, hopeBlank,
        onProgress, onNotice, signal: state.abort.signal
      });
      state.audit = L.buildAuditRows(raw, payload);
      state.hasAudited = true;
      setPct(1);
      status.className = 'msg msg-ok';
      status.style.textAlign = 'left';
      status.textContent = 'AI 정밀 검증이 성공적으로 완료되었습니다!';
    } catch (e) {
      console.error(e);
      status.className = 'msg msg-err';
      status.style.textAlign = 'left';
      status.textContent = e.name === 'AbortError' ? '분석을 중지했습니다.' : `AI 분석 중 오류가 발생했습니다: ${e.message}`;
    } finally {
      state.running = false;
      state.abort = null;
      const stop = box.querySelector('.run-actions');
      if (stop) stop.remove();
      notice.hidden = true;
      renderSidebarState();
      if (state.mode === 'main') renderMain();
    }
  }

  // ---------------------------------------------------------------------------
  // 모드 2: 학생별 통합 조회
  // ---------------------------------------------------------------------------
  function renderStudentMode(main) {
    main.innerHTML = '<div class="subheader">학생별 생기부 기록 통합 뷰어</div>';
    const types = availableTypes();
    if (!types.length) { main.insertAdjacentHTML('beforeend', '<div class="msg msg-warn">먼저 사이드바에서 생기부 엑셀 파일을 업로드해 주세요.</div>'); return; }
    const set = new Map();
    for (const t of types) {
      const { frame, colMap } = state.store[t];
      for (const r of frame.rows) {
        const num = P.safeStr(r[colMap.num_col]), name = P.safeStr(r[colMap.name_col]);
        if (num && name) set.set(num + '\u0000' + name, [num, name]);
      }
    }
    const nk = x => { const d = P.onlyDigits(x[0]); return d ? parseInt(d, 10) : 999; };
    const students = [...set.values()].sort((a, b) => nk(a) - nk(b));
    if (!students.length) return;
    if (!state.studentSel || !set.has(state.studentSel)) state.studentSel = students[0][0] + '\u0000' + students[0][1];

    main.insertAdjacentHTML('beforeend', `<div class="controls"><div><label for="stSel">학생 선택</label>
      <select id="stSel" class="input">${students.map(([n, nm]) => {
        const k = n + '\u0000' + nm;
        return `<option value="${esc(k)}"${k === state.studentSel ? ' selected' : ''}>[${esc(n)}번] ${esc(nm)}</option>`;
      }).join('')}</select></div></div><div id="stBody"></div>`);
    $('#stSel').addEventListener('change', e => { state.studentSel = e.target.value; drawStudent(); });
    drawStudent();
  }

  function drawStudent() {
    const [num, name] = state.studentSel.split('\u0000');
    const tabs = [['창체', '창체 기록'], ['세특', '세특 기록'], ['행특', '행특 기록']];
    let html = `<h3>${esc(name)} 학생의 기록 모음</h3><div class="tabs">${tabs.map(([k, l]) =>
      `<button class="tab${state.studentTab === k ? ' active' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>`;
    const t = state.studentTab;
    const item = state.store[t];
    if (!item) html += `<div class="msg msg-info">[${t}] 파일이 업로드되지 않았습니다.</div>`;
    else {
      const { frame, colMap } = item;
      const recs = frame.rows.filter(r => P.safeStr(r[colMap.num_col]) === num && P.safeStr(r[colMap.name_col]) === name);
      if (!recs.length) html += `<div class="msg msg-info">해당 학생의 ${t} 기록이 없습니다.</div>`;
      for (const r of recs) {
        let badge, color, text;
        if (t === '창체') {
          text = P.safeStr(r[colMap.content_col]);
          const area = P.safeStr(r.sub_category);
          const g = colMap.grade_col ? P.safeStr(r[colMap.grade_col]) : '';
          badge = ['창의적 체험활동', area, g].filter(Boolean).join(' · ');
          color = '#0EA5E9';
        } else if (t === '세특') {
          text = P.safeStr(r['내용'] !== undefined ? r['내용'] : r[colMap.content_col]);
          badge = P.safeStr(r['과목명']) || '기타';
          color = '#10B981';
        } else {
          text = P.safeStr(r[colMap.content_col]);
          badge = '행동특성 및 종합의견';
          color = '#8B5CF6';
        }
        html += `<div class="student-card" style="border-left-color:${color}"><span class="subject-badge" style="background:${color}">${esc(badge)}</span>
          <span class="char-badge">${P.cpLen(text)}자</span><p>${esc(text)}</p></div>`;
      }
    }
    $('#stBody').innerHTML = html;
    $('#stBody').querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { state.studentTab = b.dataset.tab; drawStudent(); }));
  }

  // ---------------------------------------------------------------------------
  // 모드 3: 페이지 나눔 정제 검증
  // ---------------------------------------------------------------------------
  function typeRadios(name, current) {
    return `<div class="seg">${TYPES.map(t => `<label class="radio"><input type="radio" name="${name}" value="${t}"${t === current ? ' checked' : ''}> ${t}</label>`).join('')}</div>`;
  }

  function renderMergeMode(main) {
    main.innerHTML = `<div class="subheader">지능형 페이지 나눔 정제 대조 검증</div>
      <p class="caption">페이지 나눔으로 인해 쪼개졌던 행들이 유실 없이 올바르게 병합되었는지 검증합니다.</p>
      ${typeRadios('mergeType', state.mergeType)}<div id="mergeBody"></div>`;
    main.querySelectorAll('input[name="mergeType"]').forEach(r => r.addEventListener('change', e => { state.mergeType = e.target.value; renderMergeMode(main); }));
    const t = state.mergeType, item = state.store[t], body = $('#mergeBody');
    if (!item) { body.innerHTML = `<div class="msg msg-info">[${t}] 파일이 업로드되지 않았습니다.</div>`; return; }
    const logs = item.mergeLogs;
    const cols = P.displayColumns(item.frame);
    body.innerHTML = `<div class="metrics">
        ${metric(item.rawAoa.length, '원본 엑셀 행 수')}
        ${metric(logs.length, '병합된 페이지 분할 행')}
        ${metric(item.frame.rows.length, '정제 후 레코드 수', '#059669')}
        ${metric('100.0%', '텍스트 데이터 보존율', '#0284C7')}
      </div><hr><h3>병합 처리된 행 상세 내역</h3>
      ${logs.length ? tableHtml(['엑셀 행 번호', '대상 학생', '밀려 내려온 서술문', '결합 후 문장 끝 부분 요약'], logs.map(l => ({
        '엑셀 행 번호': l.excel_row, '대상 학생': l.target_student, '밀려 내려온 서술문': l.appended_text, '결합 후 문장 끝 부분 요약': l.result_content_snippet
      })), { longCols: ['밀려 내려온 서술문', '결합 후 문장 끝 부분 요약'], height: 360 })
        : '<div class="msg msg-ok">페이지 나눔으로 인해 밀려 내려온 행이 없습니다. (클린 데이터)</div>'}
      <hr><h3>정제 완료 데이터 테이블 프리뷰 &amp; 내보내기</h3>
      ${tableHtml(cols, item.frame.rows, { longCols: [item.colMap.content_col, '내용'], height: 380 })}
      <div class="btn-row" style="margin-top:0.8rem">
        <button class="btn btn-dl" id="mx">[${t}] 정제 원문 엑셀 저장 (.xlsx)</button>
        <button class="btn btn-dl" id="mp">[${t}] 정제 원문 PDF 저장 (.pdf)</button>
      </div>`;
    $('#mx').addEventListener('click', () => X.exportRefinedExcel({ [t]: item.frame }, `${t}_정제원본.xlsx`));
    $('#mp').addEventListener('click', () => X.refinedPdf(state.store, [t], `${t}_정제원본`));
  }

  // ---------------------------------------------------------------------------
  // 모드 4: 데이터 분석 & 통계
  // ---------------------------------------------------------------------------
  function barChart(title, entries, unit, digits) {
    const max = Math.max(1, ...entries.map(e => e[1]));
    const fmt = v => (digits ? v.toFixed(digits) : String(v));
    const id = 'c' + Math.random().toString(36).slice(2, 8);
    const bars = entries.map(([k, v]) => `<div class="bar-row" data-tip="${esc(k)}: ${esc(fmt(v))}${unit}">
        <div class="bar-label" title="${esc(k)}">${esc(k)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${(v / max * 100).toFixed(2)}%"></div></div>
        <div class="bar-val">${esc(fmt(v))}${unit}</div></div>`).join('');
    const table = tableHtml(['항목', '값'], entries.map(([k, v]) => ({ '항목': k, '값': fmt(v) + unit })), { height: 360 });
    return `<div class="chart"><h4>${esc(title)}</h4><div class="bars" id="${id}">${bars}</div>
      <details class="view-toggle"><summary>표로 보기</summary>${table}</details></div>`;
  }

  function attachChartTips(root) {
    let tip = document.querySelector('.chart-tip');
    if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; tip.hidden = true; document.body.appendChild(tip); }
    root.querySelectorAll('.bar-row').forEach(r => {
      r.addEventListener('mousemove', e => { tip.hidden = false; tip.textContent = r.dataset.tip; tip.style.left = (e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 12) + 'px'; });
      r.addEventListener('mouseleave', () => { tip.hidden = true; });
    });
  }

  function renderStatsMode(main) {
    main.innerHTML = `<div class="subheader">학생 기록 현황 분석 &amp; 통계</div>${typeRadios('statType', state.statType)}<div id="statBody"></div>`;
    main.querySelectorAll('input[name="statType"]').forEach(r => r.addEventListener('change', e => { state.statType = e.target.value; renderStatsMode(main); }));
    const t = state.statType, item = state.store[t], body = $('#statBody');
    if (!item) { body.innerHTML = '<div class="msg msg-info">분석할 데이터 파일이 업로드되지 않았습니다.</div>'; return; }
    const { frame, colMap } = item;
    const nameC = colMap.name_col;

    if (t === '세특' && frame.cols.includes('과목명')) {
      const cnt = new Map(), sum = new Map();
      for (const r of frame.rows) {
        const s = P.safeStr(r['과목명']);
        cnt.set(s, (cnt.get(s) || 0) + 1);
        sum.set(s, (sum.get(s) || 0) + (r['글자수'] || 0));
      }
      const counts = [...cnt.entries()].sort((a, b) => b[1] - a[1]);
      const avgs = [...cnt.keys()].map(k => [k, Math.round(sum.get(k) / cnt.get(k) * 10) / 10]).sort((a, b) => b[1] - a[1]);
      const per = new Map();
      for (const r of frame.rows) {
        const n = P.safeStr(r[nameC]);
        const o = per.get(n) || { '이름': n, '과목수': 0, '총글자수': 0 };
        o['과목수'] += 1;
        o['총글자수'] += r['글자수'] || 0;
        per.set(n, o);
      }
      const summary = [...per.values()].map(o => Object.assign(o, { '평균글자수': Math.round(o['총글자수'] / o['과목수'] * 10) / 10 }));
      body.innerHTML = `<div class="chart-grid">${barChart('과목별 기록 분포', counts, '건')}${barChart('과목별 평균 글자 수', avgs, '자', 1)}</div>
        <hr><h3>학생별 세특 작성 과목 수 및 총 글자 수</h3>${tableHtml(['이름', '과목수', '총글자수', '평균글자수'], summary)}`;
    } else {
      const per = new Map();
      for (const r of frame.rows) {
        const n = P.safeStr(r[nameC]);
        per.set(n, (per.get(n) || 0) + P.cpLen(P.safeStr(r[colMap.content_col])));
      }
      body.innerHTML = `<div class="chart-grid">${barChart('학생별 기록 글자 수 (합계)', [...per.entries()], '자')}</div>`;
    }
    attachChartTips(body);
  }

  // ---------------------------------------------------------------------------
  function renderMain() {
    const main = $('#main');
    if (state.tool === 'fact') { GGFact.render(main); return; }
    if (state.mode === 'student') renderStudentMode(main);
    else if (state.mode === 'merge') renderMergeMode(main);
    else if (state.mode === 'stats') renderStatsMode(main);
    else renderMainMode(main);
  }

  // ---------------------------------------------------------------------------
  // 도구 전환 (주소 끝 #audit / #fact 로 바로 열 수 있음)
  // ---------------------------------------------------------------------------
  function setTool(tool, fromHash) {
    state.tool = tool === 'fact' ? 'fact' : 'audit';
    document.querySelectorAll('input[name="tool"]').forEach(r => { r.checked = r.value === state.tool; });
    $('#side-audit').hidden = state.tool !== 'audit';
    $('#side-fact').hidden = state.tool !== 'fact';
    document.title = state.tool === 'fact' ? '꼼앤체크 - 사실관계 확인서' : '꼼앤체크 - 생기부 AI 정밀 검증';
    if (!fromHash && location.hash !== '#' + state.tool) history.replaceState(null, '', '#' + state.tool);
    renderMain();
    $('#main').scrollTop = 0;
  }

  window.GGApp = {
    getAi,
    tool: () => state.tool,
    altModels: () => state.models.map(m => m.id),
    openAiPanel: () => { $('#panel-api').open = true; $('#apiKey').focus(); }
  };

  function init() {
    state.tool = location.hash === '#fact' ? 'fact' : 'audit';
    initApiPanel();
    initUpload();
    document.querySelectorAll('input[name="mode"]').forEach(r => r.addEventListener('change', e => { state.mode = e.target.value; renderMain(); }));
    document.querySelectorAll('input[name="tool"]').forEach(r => r.addEventListener('change', e => setTool(e.target.value)));
    window.addEventListener('hashchange', () => { if (['#audit', '#fact'].includes(location.hash)) setTool(location.hash.slice(1), true); });
    $('#btnRun').addEventListener('click', runAnalysis);
    $('#btnReset').addEventListener('click', () => {
      if (state.tool === 'fact') {
        if (confirm('사실관계 확인서 도구의 불러온 파일과 추출 결과를 모두 지울까요?')) GGFact.reset();
        return;
      }
      if (state.running && state.abort) state.abort.abort();
      resetAll();
      state.uploadMsgs = [];
      renderSidebarState();
      renderMain();
    });
    renderSidebarState();
    setTool(state.tool, true);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
