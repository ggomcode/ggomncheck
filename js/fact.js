/* =============================================================================
 * 꼼앤체크 - ② 사실관계 확인서 (원본: ggomcode/ggomcheck, Google Apps Script)
 *   엑셀/구글 시트 → 학번 기준 취합 → AI 사실(Fact) 추출 → 편집 → 인쇄·PDF·엑셀
 *   모든 처리는 브라우저 안에서 이루어지며, AI 호출만 사용자의 키로 제공사에 직접 전송됩니다.
 * ========================================================================== */
(function (global) {
  'use strict';
  const X = global.GGExport;
  const esc = X.esc;

  const F = {
    files: [],          // { id, fileName, category, movingClass, rows }
    students: [],       // { id, name, records:{cat:text}, status, facts:[{category, facts:[]}], movingClasses:{}, error }
    categories: [],
    running: false,
    abort: null,
    srcTab: 'excel',
    open: new Set(),    // 원문 비교가 열린 학생 index
    progress: null,     // { text, cls }
    pdfBusy: false,
    sheet: { url: '', tab: '', cat: '' },
    notice: null        // { text, cls } - 1단계 안내 메시지
  };
  let root = null;      // 현재 렌더링된 main 요소

  // ===========================================================================
  // 사실 추출 프롬프트 (원본 script_api.html 그대로)
  // ===========================================================================
  const FACT_PROMPT = `제공된 학생의 활동 기록 텍스트에서 교사의 주관적 평가, 느낌, 칭찬, 미래 계획, 의도, 소회 등은 완벽하게 제거하고, 오직 학생이 수행한 구체적이고 객관적인 사실관계(Fact) 정보들만 명사형 또는 명사로 종결되는 깔끔한 구 형태로 추출하여 나열하십시오.

★ [팩트와 평가의 구분 기준 - 매우 중요]:
1. 팩트(Fact)는 오직 학생이 실제로 수행한 **물리적이고 구체적인 실체적 행위(예: 특정 실험 도구 도입, 특정 주제의 발표, 수식 계산, 영상 시청, 구체적 질문 등)** 만을 의미합니다.
2. 구체적인 실체가 없는 **추상적인 인지 능력, 역량, 교사의 주관적 해석이 가미된 기술(예: "관찰 현상과 교과 내용의 연결", "개념의 통합적 이해", "우수한 문제 해결력", "논리적 사고 전개", "학습 태도 등")**은 객관적 팩트가 아니라 교사의 평가 영역이므로 반드시 완벽하게 제외(정제)하십시오.

★ [문장 종결 및 가이드라인 - 매우 중요]:
1. "수행함", "확인하고자 함", "분석함", "해석함", "참여함", "정리함", "수행함" 등과 같은 서술어 종결 어미(~함, ~다)를 사용하지 마십시오.
2. 특정 단어 예시에만 얽매여 팩트 문장을 기계적으로 억지로 대입(예: 모든 문장을 '~수행' 등으로 억지 매핑)하지 마십시오.
3. 전체 문맥과 흐름에 맞추어 가장 자연스러운 한국어 명사 또는 동사 명사형 어근으로 문장이 매끄럽고 유연하게 마감될 수 있도록 AI가 주도적으로 어근을 판단해 문장을 완성하십시오.
4. 교사의 의도나 목표("~의 일관성을 확인하고자 함" 등)는 제외하고 실제 수행된 행동 팩트 중심의 동적인 행위 위주로 축약하여 표현하십시오 (예: "기록하고 반복 실험").
5. 한 문장 안에 여러 개의 구체적인 행위 팩트가 들어 있는 복합 문장의 경우, 중간의 교사 주관적 해석이나 연결 문구(예: '~하며 이론적 한계를 확인하고', '~하여 역량을 보이고')는 과감히 삭제하고, 숨어 있는 복수의 객관적 사실 행위들만 쉼표(,)를 사용해 병렬로 나열하여 한 줄로 압축하십시오.

★ [순서 절대 보존 및 1:1 문장 대응 원칙]:
1. 원문의 문장 흐름 순서(기재된 순서)를 단 1도 바꾸거나 뒤섞지 마십시오. 첫 문장의 사실은 첫 번째 항목에, 마지막 문장의 사실은 마지막 항목에 와야 합니다.
2. 문장들을 임의로 병합하여 요약하거나 생략하지 마십시오. 원래 원문에 있는 각 서술 문장별로 주관성만 정제하여 1:1로 대응(Mapping)하듯이 순서대로 나열하십시오.
3. 문장 성격별로 그룹화(예: '발표', '실험', '탐구' 등)하여 순서를 임의로 분류하여 묶지 마십시오. 오직 단일 리스트("facts") 형태로 원래 순서를 유지해야 합니다.

정제 가이드라인:
- 교사의 칭찬("우수함", "돋보임", "리더십을 발휘함", "모범적임", "성실히") 부분만 깔끔히 삭제하고, 문장에 기재된 객관적 행위(실험, 탐구, 발표, 조율 등)는 종결 어미 없이 명사/명사형으로 마무리하여 기재하십시오.

예시 (단, 여기에 제시된 단어에만 가두어 생각하지 말고 전체 문맥에 어울리는 최적의 종결 형태를 유연하게 찾아내십시오):
- 원문: "이상 기체 상태 방정식을 활용하여 산소 분자량을 산출하는 탐구를 수행함." -> "이상 기체 상태 방정식을 활용하여 산소 분자량을 산출."
- 원문: "환경 변인을 기록하고 반복 실험으로 수집된 자료의 일관성을 확인하고자 함." -> "환경 변인을 기록하고 반복 실험."
- 원문: "동영상 강의를 시청하며 관련 개념을 정리함." -> "동영상 강의를 시청."
- 원문: "동료들과 교과서를 참고하여 배운 내용을 설명하고 확인받는 협력적 학습을 수행함." -> "동료들과 교과서를 참고하여 배운 내용을 설명하고 확인."
- 원문: "실제 기체의 분자 간 인력과 분자 자체의 부피를 지적하며 이론적 한계를 확인하고, 눈금 간격이 좁은 주사기 도입과 소수점 단위 측정을 제안함." -> "실제 기체의 분자 간 인력과 분자 자체의 부피를 지적, 눈금 간격이 좁은 주사기 도입과 소수점 단위 측정을 제안."
- 원문 (평가성 어구 제외 사례): "실험 결과를 토대로 관찰 현상과 교과 내용을 연결하여 분석하는 역량이 뛰어남." -> "실험 결과를 토대로 분석." (단, "관찰 현상과 교과 내용의 연결" 같은 추상적/인지적 평가는 팩트가 아니므로 삭제하고, "실험 결과 분석"이라는 실체적 사실만 남김)

출력 형식은 반드시 아래의 JSON 스키마를 만족해야 합니다. 마크다운 기호 없이 오직 순수한 JSON 데이터만 반환하십시오:
{
  "results": [
    {
      "category": "분야명(제공된 분야와 동일하게 작성)",
      "facts": [
        "객관적 팩트 문장 1",
        "객관적 팩트 문장 2"
      ]
    }
  ]
}`;

  // ===========================================================================
  // 학번 / 분야명 도우미 (원본 script_excel.html)
  // ===========================================================================
  function normalizeId(id) {
    if (id === null || id === undefined) return '';
    let s = String(id).trim();
    if (s.indexOf('.') !== -1) s = s.split('.')[0];
    return s;
  }

  function formatStudentId(id) {
    if (!id) return '';
    const s = String(id).trim();
    if (/^\d{5}$/.test(s)) return `${+s[0]}학년 ${+s.slice(1, 3)}반 ${+s.slice(3, 5)}번`;
    if (/^\d{4}$/.test(s)) return `${+s[0]}학년 ${+s[1]}반 ${+s.slice(2, 4)}번`;
    return s;
  }

  function normalizeNumberString(val) {
    if (val === null || val === undefined) return '';
    let s = String(val).trim();
    if (s.indexOf('.') !== -1) s = s.split('.')[0];
    return s.replace(/[^0-9]/g, '');
  }

  function extractSheetId(url) {
    const m = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    return m ? m[1] : url.trim();
  }

  const SUBJECT_MAP = [
    { keys: ['국어', '국'], full: '국어' }, { keys: ['문학'], full: '문학' }, { keys: ['독서', '독'], full: '독서' },
    { keys: ['화법', '화법과작문'], full: '화법과작문' }, { keys: ['언어', '언매', '언어와매체'], full: '언어와매체' },
    { keys: ['영어', '영'], full: '영어' }, { keys: ['영어독해', '영독'], full: '영어독해' }, { keys: ['영어회화', '영회'], full: '영어회화' },
    { keys: ['수학', '수'], full: '수학' }, { keys: ['수학I', '수1', '수I', '수일'], full: '수학I' },
    { keys: ['수학II', '수2', '수II', '수투'], full: '수학II' }, { keys: ['확통', '확률과통계', '확률통계'], full: '확률과통계' },
    { keys: ['미적분', '미적'], full: '미적분' }, { keys: ['기하'], full: '기하' },
    { keys: ['물리학I', '물1', '물I', '물일'], full: '물리학I' }, { keys: ['물리학II', '물2', '물II', '물투'], full: '물리학II' },
    { keys: ['물리학', '물리', '물'], full: '물리학' },
    { keys: ['화학I', '화1', '화I', '화일'], full: '화학I' }, { keys: ['화학II', '화2', '화II', '화투'], full: '화학II' },
    { keys: ['화학', '화'], full: '화학' },
    { keys: ['생명과학I', '생1', '생I', '생과1', '생과I', '생일', '생과일'], full: '생명과학I' },
    { keys: ['생명과학II', '생2', '생II', '생과2', '생과II', '생투', '생과투'], full: '생명과학II' },
    { keys: ['생명과학', '생명', '생'], full: '생명과학' },
    { keys: ['지구과학I', '지1', '지I', '지과1', '지과I', '지일', '지과일'], full: '지구과학I' },
    { keys: ['지구과학II', '지2', '지II', '지과2', '지과II', '지투', '지과투'], full: '지구과학II' },
    { keys: ['지구과학', '지구', '지'], full: '지구과학' }, { keys: ['통합과학', '통과'], full: '통합과학' },
    { keys: ['사회', '사'], full: '사회' }, { keys: ['한국사', '한사'], full: '한국사' }, { keys: ['통합사회', '통사'], full: '통합사회' },
    { keys: ['경제', '경'], full: '경제' }, { keys: ['정치와법', '정법', '정치'], full: '정치와법' },
    { keys: ['사회문화', '사문'], full: '사회문화' }, { keys: ['생활과윤리', '생윤'], full: '생활과윤리' },
    { keys: ['윤리와사상', '윤사'], full: '윤리와사상' }, { keys: ['한국지리', '한지'], full: '한국지리' },
    { keys: ['세계지리', '세지'], full: '세계지리' }, { keys: ['세계사', '세사'], full: '세계사' },
    { keys: ['동아시아사', '동사'], full: '동아시아사' },
    { keys: ['체육', '체'], full: '체육' }, { keys: ['음악', '음'], full: '음악' }, { keys: ['미술', '미'], full: '미술' },
    { keys: ['기술가정', '기가'], full: '기술가정' }, { keys: ['정보', '정'], full: '정보' },
    { keys: ['제2외국어', '제2외', '제외'], full: '제2외국어' }, { keys: ['한문', '한'], full: '한문' },
    { keys: ['교양'], full: '교양' }, { keys: ['진로', '진탐', '진로탐구'], full: '진로탐구' }
  ];

  // 구글 시트 탭 이름 → 분야명 (예: '화투8' → '화학II_8반')
  function parseSheetNameToCategory(sheetName) {
    const s = String(sheetName || '').trim();
    if (!s) return '구글시트';
    if (/자율|자율활동/.test(s)) return '창체_자율';
    if (/진로활동|진로$/.test(s)) return '창체_진로';
    if (/봉사|봉사활동/.test(s)) return '창체_봉사';
    if (/창체/.test(s)) return '창체';
    if (/행발|행동특성|종합의견/.test(s)) return '행발';
    if (/개세특|개인별세특|개인세특/.test(s)) return '개세특';
    const club = s.match(/동아리[\s_\-]?(.+)|(.+)[\s_\-]?동아리/);
    if (club) {
      const name = (club[1] || club[2] || '').trim();
      return name ? `동아리_${name}` : '동아리';
    }
    const lc = x => x.toLowerCase();
    const tm = s.match(/^(.+?)[\s_\-]?(\d+)\s*반?$/);
    if (tm) {
      const prefix = tm[1].trim();
      let hit = SUBJECT_MAP.find(e => e.keys.some(k => lc(prefix) === lc(k)));
      if (!hit) hit = SUBJECT_MAP.find(e => e.keys.some(k => lc(prefix).startsWith(lc(k)) || lc(k).startsWith(lc(prefix))));
      if (hit) return `${hit.full}_${tm[2]}반`;
    }
    const hit = SUBJECT_MAP.find(e => e.keys.some(k => lc(s) === lc(k)));
    return hit ? hit.full : s;
  }

  function cleanFileName(fileName) {
    let name = fileName.replace(/\.xlsx?$/i, '');
    name = name.replace(/\d{4}학년도?/g, '');
    [/[1-6]학년\s*\d+반/g, /[1-6]학년/g, /\d+반/g, /\b[1-3]-\d+/g, /^[0-9\s_\-]+/g].forEach(p => { name = name.replace(p, ''); });
    ['기재내역', '기재', '다운로드', '임시', '최종', ' NEIS', 'neis', '학생부 자료', '학생부', '자료'].forEach(t => { name = name.split(t).join(''); });
    return name.trim().replace(/^_+|_+$/g, '').replace(/^-+|-+$/g, '') || '분야';
  }

  // 파일명·시트명으로 분야명 추정 (예: 2026_1학기_3학년_3_화학II_과목세특_8.xlsx → 화학II_2026_1학기_8반_세특)
  function detectCategory(sheetName, fileName) {
    const lower = fileName.toLowerCase();
    if (lower.includes('세특') || lower.includes('특기사항')) {
      const base = fileName.replace(/\.xlsx?$/i, '');
      const parts = base.split('_');
      const year = (base.match(/(20\d{2})/) || [])[1] || '';
      const sem = (base.match(/(\d학기)/) || [])[1] || '';
      let subject = '', ban = '';
      parts.forEach((raw, i) => {
        const p = raw.trim();
        if (!p || /20\d{2}/.test(p) || ['학기', '학년', '세특', '특기사항', '과목'].some(k => p.includes(k))) return;
        if (/^\d+$/.test(p)) { if (i === parts.length - 1) ban = p; return; }
        subject = p;
      });
      if (subject && year && sem) return `${subject}_${year}_${sem}_${ban ? `${ban}반_` : ''}세특`;
    }
    if (lower.includes('자율')) return '자율활동';
    if (lower.includes('진로')) return '진로활동';
    if (lower.includes('봉사')) return '봉사활동';
    if (lower.includes('개인') || lower.includes('개세특') || lower.includes('개인별')) return '개인별세특 (개세특)';
    if (lower.includes('행발') || lower.includes('행동특성') || lower.includes('종합의견')) return '행동특성 및 종합의견';
    if (['교과세부능력', '세부능력', '세특', '교과세특'].some(k => lower.includes(k))) {
      const subj = cleanFileName(fileName).replace(/교과세부능력및특기사항/g, '').replace(/세부능력및특기사항/g, '')
        .replace(/교과세특/g, '').replace(/세특/g, '').trim();
      return subj ? `${subj} 세특` : '교과 세특';
    }
    if (lower.includes('동아리')) {
      const club = cleanFileName(fileName).replace(/동아리활동/g, '').replace(/동아리/g, '').trim();
      return club ? `${club} (동아리)` : '동아리활동';
    }
    const sheet = String(sheetName || '').trim();
    const generic = ['sheet1', 'sheet2', 'sheet3', 'default', 'blank', '공백', '시트1', '시트2'].includes(sheet.toLowerCase());
    if (sheet && !generic) return sheet;
    return cleanFileName(fileName);
  }

  // NEIS 파일 상단의 메타 행을 건너뛰고 헤더 행을 찾음
  function findHeaderAndDataRows(rows) {
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !row.length) continue;
      const cell = c => (c === null || c === undefined ? '' : String(c));
      const idIdx = row.findIndex(c => c && (cell(c).includes('학번') || cell(c).includes('번호')));
      const nameIdx = row.findIndex(c => c && (cell(c).includes('이름') || cell(c).includes('성명')));
      const nonCount = row.filter(c => cell(c).trim() !== '').length;
      const pack = () => ({ headerRowIdx: r, header: row.map(c => cell(c).trim()), dataRows: rows.slice(r + 1) });
      if (idIdx !== -1 && nameIdx !== -1 && idIdx !== nameIdx && nonCount >= 3) return pack();
      if (nameIdx !== -1 && nonCount >= 2) {
        const g = row.findIndex(c => c && cell(c) === '학년');
        const cl = row.findIndex(c => c && (cell(c) === '반' || cell(c).includes('학급')));
        const n = row.findIndex(c => c && (cell(c) === '번호' || cell(c) === '번'));
        const rec = row.findIndex(c => c && ['특기사항', '세특', '내용', '활동'].some(k => cell(c).includes(k)));
        if (g !== -1 || cl !== -1 || n !== -1 || rec !== -1) return pack();
      }
    }
    return null;
  }

  function extractMovingClass(fileName) {
    const parts = fileName.replace(/\.xlsx?$/i, '').split('_');
    const last = (parts[parts.length - 1] || '').trim();
    return /^\d+$/.test(last) ? last : '';
  }

  function scanFromSheet(rows, re) {
    if (!rows) return '';
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      for (const c of rows[r] || []) {
        const m = String(c ?? '').match(re);
        if (m) return m[1];
      }
    }
    return '';
  }

  function extractGradeAndClassFromFileName(fileName) {
    let grade = '', ban = '';
    let m = fileName.match(/(\d+)\s*학년\s*_*(\d+)\s*(?:반)?/);
    if (m) { grade = m[1]; ban = m[2]; }
    else {
      m = fileName.match(/(?:^|[\s_\-([])([1-3])\s*[-_]\s*(\d+)(?:$|[\s_\-)\].])/);
      if (m) { grade = m[1]; ban = m[2]; }
      else {
        m = fileName.match(/([1-3])\s*학년/);
        if (m) grade = m[1];
        m = fileName.match(/(\d+)\s*반/);
        if (m) ban = m[1];
      }
    }
    return { grade, ban };
  }

  // ===========================================================================
  // 파일 → 학생 명단 취합 (원본 matchAndLoadExcelStudents)
  // ===========================================================================
  function buildStudents(files) {
    const students = [];
    const categories = [];
    const skipped = [];
    for (const file of files) {
      const found = findHeaderAndDataRows(file.rows);
      if (!found) { skipped.push(`${file.fileName}: 학번/이름 제목 행을 찾지 못함`); continue; }
      const { header, dataRows } = found;
      const idIdx = header.findIndex(c => c.includes('학번'));
      const gradeIdx = header.findIndex(c => (c === '학년' || c === '학' || c.includes('학년')) && !c.includes('학년도'));
      const classIdx = header.findIndex(c => c === '반' || c.includes('학급'));
      const numIdx = header.findIndex(c => c === '번호' || c === '번' || (c.includes('번호') && !['반', '개인', '등록', '일련'].some(k => c.includes(k))));
      const classNumIdx = header.findIndex(c => c.includes('반/번호') || c.includes('반-번호') || c.includes('학반/번호') || c === '반_번호');
      const nameIdx = header.findIndex(c => c.includes('이름') || c.includes('성명'));
      const recCol = header.findIndex(c => ['내용', '세특', '특기사항', '활동'].some(k => c.includes(k)));
      if (nameIdx === -1) { skipped.push(`${file.fileName}: 이름(성명) 열이 없음`); continue; }
      const hasRecords = recCol !== -1;
      const cat = file.category || '분야';
      if (hasRecords && !categories.includes(cat)) categories.push(cat);

      const fn = extractGradeAndClassFromFileName(file.fileName);
      const sheetGrade = scanFromSheet(file.rows, /([1-3])\s*학년/) || fn.grade;
      const sheetClass = scanFromSheet(file.rows, /([0-9]+)\s*반/) || fn.ban;
      let lastGrade = '', lastClass = '', lastSId = '';
      const val = (row, i) => (i !== -1 && row[i] !== undefined && row[i] !== null ? String(row[i]).trim() : '');
      const addRecord = (st, text) => {
        if (!st.records[cat]) st.records[cat] = '';
        st.records[cat] += (st.records[cat] ? ' ' : '') + text;
      };

      for (const row of dataRows) {
        if (!row || !row.length) continue;
        if (['이름', '성명'].includes(val(row, nameIdx)) || val(row, classNumIdx) === '반/번호' || val(row, idIdx) === '학번') continue;
        if (val(row, gradeIdx)) lastGrade = normalizeNumberString(row[gradeIdx]);
        if (val(row, classIdx)) lastClass = normalizeNumberString(row[classIdx]);

        let sId = val(row, idIdx) ? normalizeId(row[idIdx]) : '';
        if (!sId) {
          const g = (gradeIdx !== -1 ? normalizeNumberString(row[gradeIdx]) : '') || lastGrade || sheetGrade;
          const gNum = parseInt(g, 10);
          const okG = gNum >= 1 && gNum <= 3;
          if (classNumIdx !== -1 && val(row, classNumIdx)) {
            const cn = val(row, classNumIdx);
            let parts = cn.split(/[/\-_]/);
            if (parts.length < 2) {
              const mm = cn.match(/(\d+)\s*반\s*(\d+)\s*번?/);
              if (mm) parts = [mm[1], mm[2]];
              else {
                const d = cn.replace(/[^0-9]/g, '');
                if (d.length >= 3) parts = [d.slice(0, -2), d.slice(-2)];
              }
            }
            if (okG && parts.length >= 2) {
              const c = normalizeNumberString(parts[0]), n = normalizeNumberString(parts[1]);
              if (c && n) sId = String(gNum) + c.padStart(2, '0') + n.padStart(2, '0');
            }
          }
          if (!sId && val(row, numIdx)) {
            const c = (classIdx !== -1 ? normalizeNumberString(row[classIdx]) : '') || lastClass || sheetClass;
            const n = normalizeNumberString(row[numIdx]);
            if (okG && c && n) sId = String(gNum) + c.padStart(2, '0') + n.padStart(2, '0');
            else if (n) sId = (okG ? String(gNum) : (sheetGrade || '3')) + (c || sheetClass || '01').padStart(2, '0') + n.padStart(2, '0');
          }
        }

        const sName = val(row, nameIdx);
        const text = hasRecords ? val(row, recCol) : '';
        if (sId && sName) {
          let st = students.find(s => s.id === sId);
          if (!st) {
            st = students.find(s => s.name.trim() === sName);
            if (st) st.id = sId; // 이름이 같으면 정확한 학번으로 갱신
          }
          if (!st) {
            st = { id: sId, name: sName, records: {}, status: 'pending', facts: [], movingClasses: {} };
            students.push(st);
          }
          if (file.movingClass) st.movingClasses[cat] = file.movingClass;
          if (hasRecords && text) addRecord(st, text);
          lastSId = st.id;
        } else if (!sId && hasRecords && text && lastSId) {
          // 페이지 나눔 등으로 밀려 내려온 행은 직전 학생 기록에 이어 붙임
          const st = students.find(s => s.id === lastSId);
          if (st) addRecord(st, text);
        }
      }
    }
    students.sort((a, b) => a.id.localeCompare(b.id));
    return { students, categories, skipped };
  }

  // ===========================================================================
  // 사실 추출
  // ===========================================================================
  function localHeuristicExtract(records) {
    const subjective = ['우수', '뛰어', '돋보', '훌륭', '잘함', '바람직', '성실', '적극', '노력', '모범', '기대', '태도'];
    return Object.keys(records).map(category => {
      const raw = records[category] || '';
      const facts = [];
      raw.split(/[.\n]/).map(s => s.trim()).filter(s => s.length > 5).forEach(s => {
        if (!subjective.some(k => s.includes(k)) && facts.length < 6) facts.push(s);
      });
      if (!facts.length && raw.length) facts.push(raw.substring(0, 50) + (raw.length > 50 ? '...' : ''));
      return { category, facts };
    });
  }

  function normalizeFacts(parsed, records) {
    let arr = parsed;
    if (arr && !Array.isArray(arr) && typeof arr === 'object') {
      arr = arr.results || arr.result || arr.data || (arr.category ? [arr] : null);
    }
    if (!Array.isArray(arr)) throw new Error('AI 응답에서 사실 목록을 찾지 못했습니다.');
    const out = arr.filter(x => x && typeof x === 'object').map(x => ({
      category: String(x.category ?? x['분야'] ?? '').trim(),
      facts: (Array.isArray(x.facts) ? x.facts : String(x.facts ?? '').split('\n'))
        .map(f => String(f ?? '').replace(/^\s*\[\s*\]\s*/, '').trim()).filter(Boolean)
    }));
    // 분야 순서를 원문 순서에 맞추고, 빠진 분야는 빈 목록으로 채움
    const cats = Object.keys(records);
    const ordered = [];
    for (const c of cats) {
      const hit = out.find(o => o.category === c) || out.find(o => o.category && (o.category.includes(c) || c.includes(o.category)));
      if (hit) { ordered.push({ category: c, facts: hit.facts }); hit.used = true; }
      else ordered.push({ category: c, facts: [] });
    }
    for (const o of out) if (!o.used && o.facts.length) ordered.push({ category: o.category || '기타', facts: o.facts });
    return ordered;
  }

  async function extractFacts(ai, records, ctx) {
    if (ai.provider === 'none') {
      await global.GGAi.sleep(300, ctx.signal);
      return localHeuristicExtract(records);
    }
    let block = '';
    for (const c of Object.keys(records)) block += `[분야: ${c}]\n${records[c]}\n\n`;
    const prompt = `[학생 활동 데이터]\n${block}\n[추출 지시문]\n${FACT_PROMPT}`;
    const raw = await global.GGAi.callModel({
      provider: ai.provider, key: ai.key, model: ai.model, prompt,
      opts: { maxOutputTokens: 8192 }, ctx
    });
    return normalizeFacts(global.GGAi.robustJsonParse(raw, ['category', 'facts']), records);
  }

  function aiReady() {
    const ai = global.GGApp.getAi();
    if (ai.provider !== 'none' && !ai.key) {
      alert('선택한 AI 서비스를 쓰려면 API Key가 필요합니다. 사이드바 AI 설정에서 키를 입력하거나, “무료 로컬 분석기”를 선택해 주세요.');
      global.GGApp.openAiPanel();
      return null;
    }
    return ai;
  }

  function makeCtx(ai, onNotice) {
    return { lastCall: 0, signal: F.abort.signal, onNotice, timeoutMs: 90000, altModels: global.GGApp.altModels() };
  }

  async function startExtraction(onlyIndex) {
    if (F.running) return;
    const ai = aiReady();
    if (!ai) return;
    const targets = onlyIndex === undefined
      ? F.students.map((s, i) => i).filter(i => Object.keys(F.students[i].records).length)
      : [onlyIndex];
    if (!targets.length) { alert('분석할 원문 기록이 있는 학생이 없습니다.'); return; }

    F.running = true;
    F.abort = new AbortController();
    const ctx = makeCtx(ai, text => setProgress(text, 'msg-warn'));
    drawStudents();
    let done = 0, failed = 0, stopped = false;
    for (let k = 0; k < targets.length; k++) {
      const i = targets[k], st = F.students[i];
      st.status = 'running';
      st.error = '';
      setProgress(`진행 중... (${k + 1}/${targets.length}) - ${st.name} 분석 중 ⏳`, 'msg-info');
      drawStudents();
      try {
        st.facts = await extractFacts(ai, st.records, ctx);
        st.status = 'success';
        done++;
      } catch (e) {
        if (e.name === 'AbortError') { st.status = st.facts.length ? 'success' : 'pending'; stopped = true; break; }
        console.error(e);
        st.status = 'fail';
        st.error = e.message;
        failed++;
      }
      drawStudents();
    }
    F.running = false;
    F.abort = null;
    if (stopped) setProgress('⏹️ 분석 작업을 중간에 멈췄습니다. 완료된 학생은 아래에서 확인할 수 있습니다.', 'msg-warn');
    else if (onlyIndex !== undefined) {
      const st = F.students[onlyIndex];
      setProgress(st.status === 'success' ? `${st.name} 학생 분석이 완료되었습니다.` : `${st.name} 학생 분석 실패: ${st.error}`, st.status === 'success' ? 'msg-ok' : 'msg-err');
    } else setProgress(`🎉 사실관계 추출이 끝났습니다. (완료 ${done}명${failed ? `, 실패 ${failed}명 – 실패한 학생은 ‘개별 분석’으로 다시 시도할 수 있습니다` : ''})`, failed ? 'msg-warn' : 'msg-ok');
    drawStudents();
    drawPreview();
    const pv = root && root.querySelector('#fPreview');
    if (pv && onlyIndex === undefined && !stopped) pv.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function setProgress(text, cls) {
    F.progress = { text, cls };
    const el = root && root.querySelector('#fProgress');
    if (el) { el.className = `msg ${cls}`; el.textContent = text; el.hidden = false; }
  }

  // ===========================================================================
  // 파일 가져오기
  // ===========================================================================
  async function handleFiles(list) {
    const files = [...list];
    if (F.running) { alert('추출이 진행 중입니다. 끝나거나 중지한 뒤 업로드해 주세요.'); return; }
    if (files.length > 7) { alert('최대 7개 파일까지만 한 번에 업로드할 수 있습니다.'); return; }
    const errs = [];
    let added = 0;
    for (const file of files) {
      if (!/\.(xls|xlsx)$/i.test(file.name)) { errs.push(`엑셀 파일(.xls, .xlsx)만 올릴 수 있습니다: ${file.name}`); continue; }
      try {
        const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
        for (const sn of wb.SheetNames) {
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' });
          if (!rows.length) continue;
          F.files.push({
            id: `f${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            fileName: wb.SheetNames.length > 1 ? `${file.name} [${sn}]` : file.name,
            category: detectCategory(sn, file.name), movingClass: extractMovingClass(file.name), rows
          });
          added++;
        }
      } catch (e) {
        console.error(e);
        errs.push(`'${file.name}'을(를) 읽는 중 오류: ${e.message}`);
      }
    }
    F.notice = errs.length ? { text: errs.join(' / '), cls: 'msg-err' }
      : { text: `${added}개 시트를 불러왔습니다. 분야명을 확인한 뒤 ‘학생 명단 취합’을 눌러 주세요.`, cls: 'msg-ok' };
    render(root);
  }

  async function importSheet() {
    const { url, tab } = F.sheet;
    if (!url.trim()) { alert('구글 스프레드시트 URL 주소를 먼저 입력해 주세요.'); return; }
    const id = extractSheetId(url);
    let api = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/gviz/tq?tqx=out:csv&headers=1`;
    if (tab.trim()) api += `&sheet=${encodeURIComponent(tab.trim())}`;
    F.notice = { text: '구글 시트에서 데이터를 가져오는 중입니다… ⏳', cls: 'msg-info' };
    render(root);
    try {
      const res = await fetch(api);
      const text = await res.text();
      if (!res.ok || /^\s*</.test(text)) throw new Error('공개 시트가 아니거나 주소가 올바르지 않습니다');
      const wb = XLSX.read(text, { type: 'string', raw: true });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false });
      if (!rows.length) throw new Error('시트가 비어 있습니다');
      const cat = F.sheet.cat.trim() || parseSheetNameToCategory(tab.trim());
      F.files.push({ id: `gs${Date.now()}`, fileName: `구글 시트${tab.trim() ? ` [${tab.trim()}]` : ''}`, category: cat, movingClass: '', rows });
      F.notice = { text: `구글 시트${tab.trim() ? ` [${tab.trim()}] 탭` : ''}에서 ${rows.length - 1}행을 가져왔습니다. ‘학생 명단 취합’을 눌러 주세요.`, cls: 'msg-ok' };
    } catch (e) {
      console.error(e);
      F.notice = {
        text: `구글 시트를 가져오지 못했습니다 (${e.message}). 시트의 [공유] → 일반 액세스를 ‘링크가 있는 모든 사용자 – 뷰어’로 바꾸고, 탭 이름이 정확한지 확인해 주세요.`,
        cls: 'msg-err'
      };
    }
    render(root);
  }

  function collectStudents() {
    if (!F.files.length) { alert('최소 하나 이상의 엑셀 파일이나 구글 시트를 먼저 불러와 주세요.'); return; }
    const { students, categories, skipped } = buildStudents(F.files);
    if (!students.length) {
      F.notice = { text: '업로드한 파일에서 학번과 이름을 찾지 못했습니다. 첫 행(제목)에 학번·이름·내용 열이 있는지 확인해 주세요.' + (skipped.length ? ` (${skipped.join(' / ')})` : ''), cls: 'msg-err' };
      render(root);
      return;
    }
    F.students = students;
    F.categories = categories;
    F.open = new Set();
    F.progress = null;
    const withRec = students.filter(s => Object.keys(s.records).length).length;
    F.notice = {
      text: `학생 ${students.length}명을 취합했습니다 (원문 기록이 있는 학생 ${withRec}명, 분야 ${categories.length}개).` + (skipped.length ? ` 건너뛴 시트: ${skipped.join(' / ')}` : ''),
      cls: skipped.length ? 'msg-warn' : 'msg-ok'
    };
    render(root);
    const s2 = root.querySelector('#fStep2');
    if (s2) s2.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ===========================================================================
  // 화면
  // ===========================================================================
  const STATUS = { pending: ['대기 중', 'st-pending'], running: ['분석 중...', 'st-running'], success: ['완료', 'st-success'], fail: ['실패', 'st-fail'] };
  const catLabel = c => String(c || '').replace(/\.xlsx?$/i, '').trim();

  function render(main) {
    // 다른 도구 화면을 보고 있을 때(비동기 작업이 끝난 경우 등)는 그리지 않음
    if (!main || global.GGApp.tool() !== 'fact') return;
    root = main;
    const ai = global.GGApp.getAi();
    const steps = `
      <div class="subheader">생기부 활동 정보 사실관계 확인서</div>
      <p class="caption">기재 내용에서 교사의 평가 표현을 걷어 내고 학생이 실제로 한 활동(사실)만 뽑아, 학생이 직접 확인하고 서명하는 확인서를 만듭니다.
        현재 분석 엔진: <b>${esc(global.GGAi.PROVIDERS[ai.provider].label)}</b></p>

      <section class="card" id="fStep1">
        <h3><span class="step-no">1</span> 데이터 가져오기</h3>
        <div class="tabs">
          <button class="tab${F.srcTab === 'excel' ? ' active' : ''}" data-src="excel">📁 엑셀 파일 업로드</button>
          <button class="tab${F.srcTab === 'sheet' ? ' active' : ''}" data-src="sheet">🔗 구글 시트 URL</button>
        </div>
        ${F.srcTab === 'excel' ? excelSrcHtml() : sheetSrcHtml()}
        ${F.notice ? `<div class="msg ${F.notice.cls}" style="text-align:left">${esc(F.notice.text)}</div>` : ''}
        ${fileListHtml()}
      </section>
      ${F.students.length ? `<section class="card" id="fStep2">
        <h3><span class="step-no">2</span> 학생 명단 &amp; 사실관계 추출</h3>
        <div class="btn-row">
          <button class="btn btn-primary btn-inline" id="fStart"${F.running ? ' hidden' : ''}>전체 사실관계 추출 시작</button>
          <button class="btn btn-danger btn-inline" id="fStop"${F.running ? '' : ' hidden'}>추출 중지</button>
        </div>
        <div class="msg ${F.progress ? F.progress.cls : ''}" id="fProgress" style="text-align:left"${F.progress ? '' : ' hidden'}>${F.progress ? esc(F.progress.text) : ''}</div>
        <div id="fStudents"></div>
      </section>` : ''}
      <section class="card" id="fPreview" hidden></section>`;
    main.innerHTML = steps;
    bindStep1(main);
    if (F.students.length) {
      main.querySelector('#fStart').addEventListener('click', () => startExtraction());
      main.querySelector('#fStop').addEventListener('click', () => F.abort && F.abort.abort());
      drawStudents();
    }
    drawPreview();
  }

  function excelSrcHtml() {
    return `<div class="guide">📌 <b>NEIS(나이스) 학생부 자료 내려받기</b>
        <ul>
          <li><b>과목별 세부능력 및 특기사항:</b> 조회 → 엑셀 내려받기, 또는 조회 → 출력 → 저장 → XLS data</li>
          <li><b>동아리:</b> 동아리활동관리 → 학생부자료기록 → 조회 → 출력 → 저장 → XLS data</li>
          <li><b>그 밖:</b> 위와 비슷한 방법으로 내려받기</li>
        </ul>
        여러 파일을 한 번에 올리면 학번을 기준으로 학생별로 합쳐 줍니다. (한 번에 최대 7개)</div>
      <label class="dropzone dropzone-wide" id="fDrop">
        <input type="file" id="fFileInput" accept=".xls,.xlsx" multiple hidden>
        <span>생기부 엑셀(.xlsx, .xls) 파일을 여기에 끌어다 놓거나 클릭해서 선택하세요</span>
      </label>`;
  }

  function sheetSrcHtml() {
    return `<div class="guide"><b>구글 스프레드시트 링크로 데이터를 가져옵니다.</b><br>
        시트 오른쪽 위 <b>[공유]</b>에서 일반 액세스를 <b>‘링크가 있는 모든 사용자 – 뷰어’</b>로 바꿔야 불러올 수 있습니다.
        <table class="mini-table"><thead><tr><th>학번</th><th>이름</th><th>국어 세특 내용 (예시)</th></tr></thead>
          <tbody><tr><td>30101</td><td>홍길동</td><td>비문학 독서 수업에서 과학 지문을 분석하는 역량이...</td></tr>
          <tr><td>30102</td><td>김철수</td><td>현대 소설 감상 단원에서 갈등 구조를 논리적으로...</td></tr></tbody></table>
        ※ 첫 행이 제목(학번, 이름, 내용)이어야 하며, 중간에 빈 줄이나 병합된 셀이 없어야 가장 잘 인식됩니다.</div>
      <div class="form-grid">
        <div><label for="gsUrl">구글 시트 URL</label>
          <input id="gsUrl" class="input" placeholder="https://docs.google.com/spreadsheets/d/.../edit" value="${esc(F.sheet.url)}"></div>
        <div><label for="gsTab">시트 탭 이름 <span class="muted">(비워 두면 첫 번째 탭)</span></label>
          <input id="gsTab" class="input" placeholder="예: 화학1, Sheet1, 자율활동" value="${esc(F.sheet.tab)}"></div>
        <div><label for="gsCat">확인서에 표시할 분야명 <span class="muted">(비워 두면 탭 이름으로 추정)</span></label>
          <input id="gsCat" class="input" placeholder="예: 화학II_8반, 창체_자율, 동아리_사이언스랩, 행발" value="${esc(F.sheet.cat)}"></div>
      </div>
      <div class="btn-row"><button class="btn btn-inline" id="gsImport">구글 시트 가져오기</button></div>`;
  }

  function fileListHtml() {
    if (!F.files.length) return '';
    return `<h4 style="margin-top:1rem">📊 불러온 파일 &amp; 확인서에 표시할 분야명</h4>
      <p class="caption">분야명은 파일·시트 이름에서 자동으로 추정했습니다. 필요하면 직접 고쳐 주세요. 같은 분야명끼리는 한 묶음으로 합쳐집니다.</p>
      <div class="file-list">${F.files.map((f, i) => `<div class="file-row">
          <div class="file-name" title="${esc(f.fileName)}">📄 ${esc(f.fileName)}</div>
          <input class="input" data-fcat="${i}" value="${esc(f.category)}" aria-label="분야명">
          <button class="btn btn-icon" data-fdel="${i}" title="목록에서 빼기" aria-label="목록에서 빼기">✕</button></div>`).join('')}</div>
      <div class="btn-row"><button class="btn btn-primary btn-inline" id="fCollect"${F.running ? ' disabled' : ''}>학생 명단 취합</button></div>`;
  }

  function bindStep1(main) {
    main.querySelectorAll('[data-src]').forEach(b => b.addEventListener('click', () => { F.srcTab = b.dataset.src; render(main); }));
    const dz = main.querySelector('#fDrop');
    if (dz) {
      const input = main.querySelector('#fFileInput');
      input.addEventListener('change', () => { if (input.files.length) handleFiles(input.files); input.value = ''; });
      ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
      ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('drag'); }));
      dz.addEventListener('drop', e => { if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files); });
    }
    const gs = main.querySelector('#gsImport');
    if (gs) {
      [['gsUrl', 'url'], ['gsTab', 'tab'], ['gsCat', 'cat']].forEach(([id, k]) =>
        main.querySelector('#' + id).addEventListener('input', e => { F.sheet[k] = e.target.value; }));
      gs.addEventListener('click', importSheet);
    }
    main.querySelectorAll('[data-fcat]').forEach(inp => inp.addEventListener('input', e => { F.files[+inp.dataset.fcat].category = e.target.value.trim(); }));
    main.querySelectorAll('[data-fdel]').forEach(b => b.addEventListener('click', () => { F.files.splice(+b.dataset.fdel, 1); F.notice = null; render(main); }));
    const col = main.querySelector('#fCollect');
    if (col) col.addEventListener('click', collectStudents);
  }

  function drawStudents() {
    const box = root && root.querySelector('#fStudents');
    if (!box) return;
    const start = root.querySelector('#fStart'), stop = root.querySelector('#fStop');
    if (start) start.hidden = F.running;
    if (stop) stop.hidden = !F.running;
    const counts = { success: 0, fail: 0 };
    F.students.forEach(s => { if (counts[s.status] !== undefined) counts[s.status]++; });
    const rows = F.students.map((s, i) => {
      const cats = Object.keys(s.records);
      const badges = cats.length
        ? cats.map(c => `<span class="cat-badge">${esc(catLabel(c))}${s.movingClasses[c] ? ` (${esc(s.movingClasses[c])}반)` : ''}</span>`).join(' ')
        : '<span class="muted">취합된 기록 없음 (분석 제외)</span>';
      const [stText, stCls] = STATUS[s.status] || STATUS.pending;
      const isOpen = F.open.has(i);
      let html = `<tr>
        <td class="nowrap">${esc(formatStudentId(s.id))}</td><td class="nowrap">${esc(s.name)}</td><td>${badges}</td>
        <td>${cats.length ? `<button class="btn btn-mini" data-cmp="${i}">${isOpen ? '비교 닫기' : (s.status === 'success' ? '🔍 원문 &amp; 사실 비교' : '🔍 원문 보기')}</button>` : '-'}</td>
        <td><span class="st-badge ${stCls}" title="${esc(s.error || '')}">${stText}</span></td>
        <td>${cats.length ? `<button class="btn btn-mini btn-outline" data-one="${i}"${F.running ? ' disabled' : ''}>개별 분석</button>` : '-'}</td></tr>`;
      if (isOpen) {
        const left = cats.map(c => `<div class="cmp-cat">[${esc(catLabel(c))}]</div><div class="cmp-text">${esc(s.records[c])}</div>`).join('');
        let right;
        if (s.status === 'success' && s.facts.length) {
          right = s.facts.map(cf => `<div class="cmp-cat cmp-ok">[${esc(catLabel(cf.category))}]</div><ul class="cmp-facts">${
            cf.facts.length ? cf.facts.map(f => `<li><span class="chk">[  ]</span><span>${esc(f)}</span></li>`).join('') : '<li class="muted">추출된 사실 없음</li>'}</ul>`).join('');
        } else if (s.status === 'running') right = '<div class="msg msg-info">분석 중입니다...</div>';
        else if (s.status === 'fail') right = `<div class="msg msg-err">분석에 실패했습니다: ${esc(s.error || '')}</div>`;
        else right = '<div class="muted">분석 대기 중입니다.</div>';
        html += `<tr class="cmp-row"><td colspan="6"><div class="cmp-grid"><div><h4>📝 통합 원문 기록</h4>${left}</div><div><h4>🤖 추출된 객관적 사실</h4>${right}</div></div></td></tr>`;
      }
      return html;
    }).join('');
    box.innerHTML = `<div class="metrics">
        <div class="metric-card"><div class="val">${F.students.length}</div><div class="lbl">취합된 학생</div></div>
        <div class="metric-card"><div class="val">${F.categories.length}</div><div class="lbl">분야 수</div></div>
        <div class="metric-card"><div class="val" style="color:#059669">${counts.success}</div><div class="lbl">추출 완료</div></div>
        <div class="metric-card"><div class="val" style="color:#DC2626">${counts.fail}</div><div class="lbl">실패</div></div>
      </div>
      <div class="table-wrap" style="max-height:560px"><table class="data fact-table">
      <thead><tr><th>학년 반 번호</th><th>이름</th><th>분야</th><th>원문 비교</th><th>상태</th><th>개별 분석</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
    box.querySelectorAll('[data-cmp]').forEach(b => b.addEventListener('click', () => {
      const i = +b.dataset.cmp;
      if (F.open.has(i)) F.open.delete(i); else F.open.add(i);
      drawStudents();
    }));
    box.querySelectorAll('[data-one]').forEach(b => b.addEventListener('click', () => startExtraction(+b.dataset.one)));
  }

  // ---------------------------------------------------------------------------
  // 3단계: 편집 & 출력
  // ---------------------------------------------------------------------------
  const printable = () => F.students.filter(s => s.facts && s.facts.length && s.status !== 'fail');

  function drawPreview() {
    const box = root && root.querySelector('#fPreview');
    if (!box) return;
    const list = printable();
    if (!list.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = `<h3><span class="step-no">3</span> 확인서 편집 &amp; 출력 <span class="muted" style="font-size:0.85rem;font-weight:400">(${list.length}명)</span></h3>
      <p class="caption">항목을 직접 고치거나 지우고 더할 수 있습니다. 고친 내용은 인쇄·PDF·엑셀에 그대로 반영됩니다.</p>
      <div class="btn-row">
        <button class="btn btn-primary btn-inline" id="fPrint">🖨️ 확인서 인쇄</button>
        <button class="btn btn-dl btn-inline" id="fPdf">📄 PDF 파일로 저장</button>
        <button class="btn btn-dl btn-inline" id="fXlsx">📊 통합 대조표 엑셀 저장</button>
      </div>
      <div class="msg msg-info" id="fPdfMsg" style="text-align:left" hidden></div>
      <div class="preview-list">${list.map(s => {
        const si = F.students.indexOf(s);
        return `<div class="preview-card">
          <div class="preview-head"><b>${esc(formatStudentId(s.id))} | ${esc(s.name)}</b><span class="muted">사실관계 확인 목록</span></div>
          ${s.facts.map((cf, ci) => `<div class="preview-cat">
            <div class="cat-tag">분야: ${esc(catLabel(cf.category))}</div>
            <ul class="fact-edit">${cf.facts.map((f, fi) => `<li><span class="chk">[  ]</span>
              <input class="input" data-s="${si}" data-c="${ci}" data-f="${fi}" value="${esc(f)}" aria-label="사실 항목">
              <button class="btn btn-icon" data-del="${si},${ci},${fi}" title="항목 삭제" aria-label="항목 삭제">✕</button></li>`).join('')}</ul>
            <button class="btn btn-mini btn-outline" data-add="${si},${ci}">+ 항목 추가</button></div>`).join('')}
        </div>`;
      }).join('')}</div>`;
    box.querySelectorAll('input[data-s]').forEach(inp => inp.addEventListener('input', e => {
      F.students[+inp.dataset.s].facts[+inp.dataset.c].facts[+inp.dataset.f] = e.target.value;
    }));
    box.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      const [s, c, f] = b.dataset.del.split(',').map(Number);
      F.students[s].facts[c].facts.splice(f, 1);
      redrawKeepingScroll();
    }));
    box.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => {
      const [s, c] = b.dataset.add.split(',').map(Number);
      F.students[s].facts[c].facts.push('');
      redrawKeepingScroll();
      const inputs = box.querySelectorAll(`input[data-s="${s}"][data-c="${c}"]`);
      if (inputs.length) { inputs[inputs.length - 1].placeholder = '새로운 활동 사실을 입력하세요.'; inputs[inputs.length - 1].focus(); }
    }));
    box.querySelector('#fPrint').addEventListener('click', printCerts);
    box.querySelector('#fPdf').addEventListener('click', savePdf);
    box.querySelector('#fXlsx').addEventListener('click', exportExcel);
  }

  function redrawKeepingScroll() {
    const y = window.scrollY, mainY = root ? root.scrollTop : 0;
    drawPreview();
    window.scrollTo(0, y);
    if (root) root.scrollTop = mainY;
  }

  // ===========================================================================
  // 출력물
  // ===========================================================================
  const CERT_CSS = `
    .gg-cert, .gg-cert * { box-sizing: border-box; }
    .gg-cert { font-family: "Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; color: #000; background: #fff; }
    .gg-cert .page { width: 210mm; min-height: 296mm; padding: 15mm 15mm 72mm 15mm; position: relative; background: #fff;
      break-after: page; page-break-after: always; }
    .gg-cert .page:last-child { break-after: auto; page-break-after: auto; }
    .gg-cert h2 { text-align: center; font-size: 17pt; margin: 0 0 14px; letter-spacing: -0.5px; }
    .gg-cert table.who { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 10.5pt; }
    .gg-cert table.who td { border: 1px solid #000; padding: 6px; text-align: center; width: 30%; font-weight: 700; font-size: 11.5pt; }
    .gg-cert table.who td.k { background: #f2f2f2; width: 20%; font-size: 10.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .gg-cert .note { font-size: 9pt; line-height: 1.45; color: #333; margin-bottom: 14px; font-style: italic; word-break: keep-all; }
    .gg-cert .cat { border: 1px solid #000; padding: 8px 10px; margin-bottom: 10px; border-radius: 6px; break-inside: avoid; }
    .gg-cert .cat-title { font-weight: 700; font-size: 10.5pt; border-bottom: 1px dashed #000; padding-bottom: 3px; margin-bottom: 6px; }
    .gg-cert ul { list-style: none; margin: 0; padding: 0; }
    .gg-cert li { display: flex; align-items: flex-start; line-height: 1.4; padding: 3px 0; font-size: 10pt; }
    .gg-cert li .chk { font-family: Consolas, monospace; font-weight: 700; margin-right: 8px; flex-shrink: 0; white-space: pre; }
    .gg-cert li.none { color: #555; }
    .gg-cert .footer { position: absolute; left: 15mm; right: 15mm; bottom: 15mm; border-top: 1px solid #000; padding-top: 10px; }
    .gg-cert .footer h3 { font-size: 10pt; margin: 0 0 8px; }
    .gg-cert .line { border-bottom: 1px solid #666; height: 26px; margin-bottom: 8px; }
    .gg-cert .confirm { text-align: center; font-size: 10.5pt; font-weight: 700; margin: 18px 0 14px; color: #111; }
    .gg-cert .sign { display: flex; justify-content: space-between; font-size: 11pt; font-weight: 700; padding: 0 10px; white-space: pre; }
  `;

  function certHtml(list) {
    const year = new Date().getFullYear();
    return list.map(s => `<div class="page">
      <h2>생기부 활동 정보 사실관계 확인서</h2>
      <table class="who"><tr><td class="k">학번</td><td>${esc(formatStudentId(s.id))}</td><td class="k">이름</td><td>${esc(s.name)}</td></tr></table>
      <div class="note">※ 본 확인서는 학교생활기록부 최종 마감 전 기재 내용의 사실관계 오류(주제 누락, 도서명 오기, 참여 사실 불일치 등)를 예방하기 위해 학생 본인이 수행한 객관적 사실만을 확인하는 서류입니다. (교육청 기재요령 가이드에 의거, 교사의 주관적 평가 문구를 전면 배제하고 학생의 실제 행동 사실만 나열함)</div>
      ${s.facts.map(cf => {
        const facts = cf.facts.map(f => String(f).trim()).filter(Boolean);
        return `<div class="cat"><div class="cat-title">분야: ${esc(catLabel(cf.category))}</div><ul>${
          facts.length ? facts.map(f => `<li><span class="chk">[  ]</span><span>${esc(f)}</span></li>`).join('') : '<li class="none">[ - ] 기록된 활동 내역이 없습니다.</li>'}</ul></div>`;
      }).join('')}
      <div class="footer">
        <h3>✏️ 수정 요청 사항 (활동 사실과 다르거나 보완·수정이 필요한 경우 직접 기재)</h3>
        <div class="line"></div><div class="line"></div>
        <p class="confirm">위 기록의 사실 목록은 본인이 실제 수행한 내역과 일치함을 확인합니다.</p>
        <div class="sign"><span>${year}년      월      일</span><span>학생 서명:                    (인)</span></div>
      </div></div>`).join('');
  }

  const stamp = () => {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  };

  function printCerts() {
    const list = printable();
    if (!list.length) { alert('출력할 사실 목록이 없습니다. 먼저 사실관계 추출을 진행해 주세요.'); return; }
    X.printHtml(`생기부_사실관계_확인서_${stamp()}`, `<div class="gg-cert">${certHtml(list)}</div>`,
      `@page { size: A4; margin: 0; } body { margin: 0; } ${CERT_CSS}`);
  }

  async function savePdf() {
    const list = printable();
    if (!list.length) { alert('저장할 사실 목록이 없습니다. 먼저 사실관계 추출을 진행해 주세요.'); return; }
    if (F.pdfBusy) return;
    const msg = root.querySelector('#fPdfMsg');
    const show = (t, cls = 'msg-info') => { msg.hidden = false; msg.className = `msg ${cls}`; msg.textContent = t; };
    const JsPDF = global.jspdf && global.jspdf.jsPDF;
    if (!global.html2canvas || !JsPDF) { show('PDF 라이브러리를 불러오지 못했습니다. ‘확인서 인쇄’에서 대상을 “PDF로 저장”으로 골라 저장해 주세요.', 'msg-err'); return; }
    F.pdfBusy = true;
    // 화면 밖(높이 0인 상자 안)에 실제 크기로 그린 뒤 한 장씩 이미지로 변환
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;z-index:-1;';
    holder.innerHTML = `<style>${CERT_CSS}</style><div class="gg-cert">${certHtml(list)}</div>`;
    document.body.appendChild(holder);
    try {
      const pdf = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pages = holder.querySelectorAll('.page');
      for (let i = 0; i < pages.length; i++) {
        show(`📄 PDF 만드는 중... (${i + 1} / ${pages.length}명)`);
        const canvas = await global.html2canvas(pages[i], { scale: 2, backgroundColor: '#ffffff', logging: false, scrollX: 0, scrollY: 0 });
        const img = canvas.toDataURL('image/jpeg', 0.92);
        const h = canvas.height * 210 / canvas.width;
        if (i > 0) pdf.addPage();
        if (h <= 298) pdf.addImage(img, 'JPEG', 0, 0, 210, Math.min(h, 297));
        else {
          // 한 학생 내용이 A4 한 장을 넘으면 여러 장으로 나눔
          let left = h, pos = 0;
          pdf.addImage(img, 'JPEG', 0, pos, 210, h);
          left -= 297;
          while (left > 0) {
            pos = left - h;
            pdf.addPage();
            pdf.addImage(img, 'JPEG', 0, pos, 210, h);
            left -= 297;
          }
        }
      }
      const name = `생기부_사실관계_확인서_${stamp()}.pdf`;
      X.downloadBlob(pdf.output('blob'), name);
      show(`✔ ${name} 저장을 시작했습니다. (${pages.length}명)`, 'msg-ok');
    } catch (e) {
      console.error(e);
      show(`PDF 생성 중 오류가 발생했습니다 (${e.message}). ‘확인서 인쇄’에서 “PDF로 저장”을 이용해 주세요.`, 'msg-err');
    } finally {
      holder.remove();
      F.pdfBusy = false;
    }
  }

  async function exportExcel() {
    const rows = [];
    for (const s of F.students) {
      if (s.status !== 'success' || !s.facts.length) continue;
      for (const cf of s.facts) {
        const text = cf.facts.map(f => String(f).trim()).filter(Boolean).map(f => `[   ] ${f}`).join('\n');
        if (text) rows.push([formatStudentId(s.id), s.name, catLabel(cf.category), text]);
      }
    }
    if (!rows.length) { alert('추출되거나 입력된 사실 내용이 없어 엑셀 파일을 만들 수 없습니다.'); return; }
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('통합대조표', {
      pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
        margins: { left: 0.59, right: 0.59, top: 0.59, bottom: 0.59, header: 0.3, footer: 0.3 }, printTitlesRow: '1:1' },
      headerFooter: { oddFooter: '&R&P/&N', evenFooter: '&R&P/&N' },
      views: [{ state: 'frozen', ySplit: 1 }]
    });
    ws.columns = [{ width: 15 }, { width: 10 }, { width: 22 }, { width: 70 }];
    const thin = { style: 'thin', color: { argb: 'FFCBD5E1' } };
    const border = { top: thin, left: thin, bottom: thin, right: thin };
    const head = ws.addRow(['학년 반 번호', '이름', '분야명', '사실 확인 목록']);
    head.eachCell(c => {
      c.font = { bold: true };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } };
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      c.border = border;
    });
    for (const r of rows) {
      const row = ws.addRow(r);
      row.eachCell(c => { c.alignment = { vertical: 'top', wrapText: true }; c.border = border; });
    }
    await X.saveWorkbook(wb, `생기부_사실관계_통합대조표_${stamp()}.xlsx`);
  }

  // ===========================================================================
  function reset() {
    if (F.abort) F.abort.abort();
    Object.assign(F, { files: [], students: [], categories: [], running: false, abort: null, open: new Set(), progress: null, notice: null,
      sheet: { url: '', tab: '', cat: '' } });
    render(root);
  }

  global.GGFact = {
    render, reset, isRunning: () => F.running,
    // 테스트·재사용용 순수 함수
    _: { buildStudents, detectCategory, parseSheetNameToCategory, formatStudentId, normalizeFacts, localHeuristicExtract, extractGradeAndClassFromFileName, certHtml, state: F }
  };
})(window);
