/* =============================================================================
 * 꼼앤체크 - Gemini AI 검증 엔진 (브라우저에서 Google API 직접 호출)
 * ========================================================================== */
(function (global) {
  'use strict';
  const P = global.GGParser;

  const PROMPT_INSTRUCTIONS = `
당신은 대한민국 교육부 학교생활기록부(창체, 세특, 행특) 오탈자 교정 및 기재지침 검증 최고 권위의 감사 전문가 AI입니다.
전달된 학생의 모든 활동 및 과목별 서술문을 글자 하나, 단어 하나 단위로 전수 정밀 감사하여, 발견된 모든 오탈자, 맞춤법 오류, 띄어쓰기 오류, 기재금지어를 빠짐없이 'results' 목록에 담아 반환하십시오.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【검증 핵심 대상 및 등급(severity) 기준】
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
1. [수정 필수] - 법적 기재금지어, 맞춤법/오탈자/띄어쓰기/조사 호응/특수문자 오류:
   - 조사 호응 및 선택 오류:
     * 받침 없는 체언 뒤 조사 '을' 오용: '카드뉴스을' ➔ '카드뉴스를', '생산 인구을' ➔ '생산 인구를', '갯수을' ➔ '개수를'
     * 문맥상 잘못된 조사 사용: '목민심서를 나타난' ➔ '목민심서에 나타난', '역사적 배경으로 기반으로' ➔ '역사적 배경을 기반으로'
     * 조사 오탈자 / 불필요한 끝조사: '활동체 참여' ➔ '활동에 참여', '명극즉 과찰이다의' ➔ '명즉즉 과찰이다'
   - 자판 오타, 철자 오탈자, 음절 오기입, 단어 중복:
     * 자판 오타 / 자음모음 연타: '주의 집중력읖' ➔ '주의 집중력을', '장ㄹ주행' ➔ '자율주행', '학업 성취르르' ➔ '학업 성취를', '방았음' ➔ '받았음', '빗방물' ➔ '빗방울', '찾기위애' ➔ '찾기 위해'
     * 음절/철자 오탈자: '합습' ➔ '학습', '편근' ➔ '편견', '실생황' ➔ '실생활', '색체' ➔ '색채', '해결해기' ➔ '해결하기', '구체화려' ➔ '구체화하려', '제작하하는데' ➔ '제작하는 데', '젠더 간 갈들을' ➔ '젠더 간 갈등을'
     * 단어 중복 기재: '유통 유통망' ➔ '유통망'
   - 맞춤법 및 피동/사동/어미/사이시옷 오류:
     * '높힘.' ➔ '높임.', '신뢰도를 높혔음.' ➔ '신뢰도를 높였음.'
     * '영상이였으며' ➔ '영상이었으며'
     * '갯수' ➔ '개수', '띔' ➔ '띰', '안되' ➔ '안 돼', '되서' ➔ '돼서', '치뤄' ➔ '치러', '바램' ➔ '바람', '만듬' ➔ '만듦', '도우는' ➔ '돕는', '맞추다'/'맞히다', '낳다'/'낫다'
   - 문맥상 부자연스러운 단어 오용 / 동음이의어 오탈자:
     * '정서함.' ➔ '작성함.' (문맥상 글이나 문장을 지어 기록한다는 의미의 오탈자)
     * '캐슬을' ➔ '캔슬을' (캔슬 컬처 오타)
     * '정병 대상 인구수' ➔ '병역 대상 인구수' (군 복무 대상 인구)
     * '제풀이' ➔ '풀이'
   - 불필요하거나 잘못 삽입된 특수문자/공백/가운뎃점:
     * '기사를·분석해' ➔ '기사를 분석해' (단어/조사 사이에 불필요하게 삽입된 가운뎃점(·) 제거)
     * '생성형 , 인공지능의' ➔ '생성형 인공지능의' (쉼표 앞 불필요한 공백 제거)
     * 따옴표('"), 쉼표(,), 마침표(.), 느낌표(!), 물음표(?), 콜론(:), 괄호 외 불필요 특수기호(★, ◆, ~, @, #, $ 등) 제거
   - 띄어쓰기 규정 위반:
     * '할수있다' ➔ '할 수 있다', '찾기위해' ➔ '찾기 위해', '초등학교때' ➔ '초등학교 때', '배운점' ➔ '배운 점', '느낀점' ➔ '느낀 점', '수업시간' ➔ '수업 시간', '다양한활동' ➔ '다양한 활동' 등
   - 법적 기재 금지어 및 상호/브랜드명 대체:
     * 특정 상호나 브랜드명 노출('프OOOO, 봄O' 등) ➔ 익명화 처리 또는 일반 명사로 기재
     * 서비스/플랫폼 대체어: 'OTT' ➔ '동영상 플랫폼', '유튜브/넷플릭스' ➔ '동영상 플랫폼', '네이버/구글' ➔ '인터넷 포털 사이트', '챗GPT/클로드' ➔ '생성형 인공지능', '인스타그램/페이스북' ➔ 'SNS', '줌/팀즈' ➔ '화상 회의 플랫폼'
     * 공인어학성적, 교외 수상, 논문/학회지/도서출판/특허, 사교육/학원명, 영재교육원, 부모 직업, 특정 대학명/기관명 등
   - 창체 영역별 이수시간 0시간 (순회/위탁 등 특수 사유 서술문 학생 제외)

2. [수정 권장] - 문맥 및 서술 완성도 개선, 표준 외래어 표기:
   - 표준 외래어 표기법: '프리젠테이션' ➔ '프레젠테이션', '어플' ➔ '앱'
   - 문맥에 맞는 적절한 어휘: '외성적' ➔ '외형적', '서본결' ➔ '서결론', '냉동 선생산' ➔ '냉동 선행 생산'
   - 주어-서술어 불일치, 지나치게 어색한 비문 또는 문장 구조 다듬기

3. [검토 권장] - 서술 관점 개선 및 소극적 서술 완화:
   - 학생의 주관적 추측/독백 서술 ➔ 교사 관찰 중심 전환: '~기대해 봄.', '~느낌.', '~배움.', '~다짐함.' ➔ '~에 대한 관심이 높음.', '~모습을 보임.'
   - 소극적 서술 완화: '주제탐구 활동에 참여하려고 노력함.' ➔ '주제 탐구 활동에 적극적으로 참여함.' / '주제 탐구 활동에 참여함.'
   - 학술적 객관화: '인공지능 그림' ➔ '생성형 인공지능 활용 이미지'

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【예외 및 주의사항 (오탐 방지)】
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
- '기술·가정', '사회·문화', '체육ㆍ예술' 등 대등한 명사나 과목명 표기 시 가운뎃점(·)은 정상 허용입니다.
- 도서명(책 제목) 및 저자명은 전 영역 기재 가능하므로 절대 오류로 지적하지 마십시오.
- PPT, IT, AI, DNA, RNA, STEAM, SW, VR, AR, UCC, SNS, POPS, PD, TV, CEO 등 표준 영문 약어는 허용된 합법적 표기입니다.
- '(1학기)', '(2학기)' 학기 표기 및 동아리활동 '(동아리명)(이수시간)' 표기는 나이스(NEIS) 표준 서식이므로 절대 오류로 지적하지 마십시오.
- 'E사', 'A사', 'B사' 등 알파벳 1글자 기업 블라인드 표기는 정당한 익명화 방식입니다.
- 날짜/기간 표기('2025.07.08.' 등)는 지양 사항일 뿐 오류로 지적하지 마십시오.
- 'reason' 항목에는 조항 번호 없이 맞춤법, 띄어쓰기, 어미 교정 등 구체적인 이유만 작성하십시오.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
【출력 형식 (JSON Schema)】
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
반드시 오직 아래의 JSON 데이터만 반환하십시오. 마크다운 추가 텍스트 없이 순수한 JSON만 반환해야 합니다:
{
  "results": [
    {
      "student_id": "학번 (5자리 숫자로 작성, 예: 30101)",
      "student_name": "학생 이름",
      "category": "구분 (창체 / 세특 / 행발 중 하나)",
      "taken_grade": "이수학년 (예: 1학년, 2학년, 3학년)",
      "sub_category": "세부 (창체는 '자율활동', '동아리활동', '진로활동' 중 1개, 세특은 구체적 과목명 또는 '개세특', 행특은 '행동특성')",
      "original_text": "오류가 발견된 수정 전 단어/문구",
      "suggested_text": "올바르게 교정된 수정 후 추천 문구",
      "reason": "수정해야 하는 명확한 이유나 근거 (조항 번호 없이 구체적 이유 기술)",
      "severity": "수정 필수, 수정 권장, 검토 권장 중 하나 (맞춤법/오탈자/띄어쓰기/금지어는 반드시 '수정 필수')"
    }
  ]
}
`;

  const robustJsonParse = (raw) => global.GGAi.robustJsonParse(raw, ['student_id', 'original_text', '수정전']);

  function extractFindings(parsed) {
    if (!parsed) return [];
    if (Array.isArray(parsed)) return parsed;
    if (typeof parsed === 'object') {
      for (const k of ['results', 'findings', 'errors', 'data']) {
        if (Array.isArray(parsed[k])) return parsed[k];
      }
      for (const v of Object.values(parsed)) {
        if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object') return v;
      }
    }
    return [];
  }

  // ---------------------------------------------------------------------------
  // 배치 구성: 학생 단위 → 너무 크면 이수학년 단위 → 30개 단위
  // ---------------------------------------------------------------------------
  function buildBatches(records) {
    const BUDGET = 12000, MAX_ITEMS = 30;
    const byStudent = new Map();
    for (const r of records) {
      const k = P.safeStr(r['학번']) + '|' + P.safeStr(r['이름']);
      if (!byStudent.has(k)) byStudent.set(k, []);
      byStudent.get(k).push(r);
    }
    const chars = arr => arr.reduce((s, x) => s + P.cpLen(x['기록텍스트'] || ''), 0);
    const batches = [];
    for (const recs of byStudent.values()) {
      if (chars(recs) <= BUDGET && recs.length <= MAX_ITEMS) { batches.push(recs); continue; }
      const byGrade = new Map();
      for (const r of recs) {
        const g = P.safeStr(r['이수학년']);
        if (!byGrade.has(g)) byGrade.set(g, []);
        byGrade.get(g).push(r);
      }
      for (const g of byGrade.values()) {
        if (chars(g) <= BUDGET && g.length <= MAX_ITEMS) batches.push(g);
        else for (let i = 0; i < g.length; i += MAX_ITEMS) batches.push(g.slice(i, i + MAX_ITEMS));
      }
    }
    if (!batches.length && records.length) batches.push(records);
    return { batches, studentCount: byStudent.size };
  }

  function batchLabel(b, idx) {
    if (!b.length) return `${idx + 1}번 배치`;
    const num = P.safeStr(b[0]['학번']), name = P.safeStr(b[0]['이름']);
    const grades = [...new Set(b.map(x => P.safeStr(x['이수학년'])).filter(Boolean))];
    const tag = grades.length === 1 ? ` [${grades[0]}]` : '';
    return (num || name) ? `${num} ${name}${tag}`.trim() : `${idx + 1}번 배치`;
  }

  // ---------------------------------------------------------------------------
  // AI 응답 1차 필터 (원본 call_llm_api_for_audit 후처리)
  // ---------------------------------------------------------------------------
  function filterRawResults(all) {
    const out = [];
    const allowedEng = ['PPT', 'IT', 'AI', 'DNA', 'RNA', 'STEAM', 'SW', 'VR', 'AR', 'UCC', 'SNS', 'POPS', 'PD', 'TV', 'CEO', 'MBTI', '앱', 'APP', 'PDF'];
    const engSub = ['PPT', 'IT', 'AI', 'SW', 'VR', 'AR', 'UCC', 'SNS', 'POPS', 'PD', 'TV', 'CEO'];
    const has = (s, arr) => arr.some(k => s.includes(k));
    const DONG = /^\([가-힣a-zA-Z0-9\s·/]+\)\s*\(\d+시간\)/;

    for (const item of all) {
      const orig = String(item.original_text ?? '').trim();
      const sugg = String(item.suggested_text ?? '').trim();
      const reason = String(item.reason ?? '').trim();

      if (String(item.category ?? '') === '세특') {
        const sc = String(item.sub_category ?? '').trim();
        if (['세부능력및특기사항', '세부능력 및 특기사항', '세특', '세부', 'nan', ''].includes(sc)) item.sub_category = '개세특';
      }
      if (/^[A-Za-z]사$/.test(orig)) continue;
      if (orig === sugg) continue;
      if (orig.includes('이수시간') || sugg.includes('이수시간') || reason.includes('이수시간') || /^\d+\s*시간$/.test(orig) || (/^\d+$/.test(orig) && orig !== '0')) {
        if (!orig.includes('0시간') && !reason.includes('0시간') && orig !== '0') continue;
      }
      if (['희망분야', '희망 분야'].includes(orig)) continue;
      const subC = String(item.sub_category ?? '').trim();
      if (subC.includes('동아리') || DONG.test(orig)) {
        if ((reason.includes('동아리') || reason.includes('괄호') || reason.includes('활동 명칭')) &&
          has(reason, ['제거', '삭제', '표기', '명시', '수정'])) continue;
        if (DONG.test(orig)) continue;
      }
      if (has(reason, ['종결되지', '도중에 끊', '어미가 완성', '문맥을 보완', '내용을 보완', '미완성', '완결되지', '따옴표로 끝', '데이터 분할', '데이터 병합', '잘려 나간'])) continue;
      if (['림.', '고', '함', '시', '활', '림', '알', '함.'].includes(orig) && has(reason, ['잘려', '분할', '유실', '불완전'])) continue;
      const up = orig.toUpperCase();
      if (allowedEng.includes(up) || engSub.some(a => up.includes(a))) {
        if (has(reason, ['영문', '외국어', '알파벳', '한글', '대체', '사용 지양'])) continue;
      }
      if (reason.includes('날짜') || reason.includes('기간') || reason.includes('일자') || /\d{4}\.\d{2}\.\d{2}/.test(orig) || /\d{1,2}월\s*\d{1,2}일/.test(orig)) continue;
      if (has(orig, ['느꼈던', '생각한', '깨달은', '고민한', '배운']) && has(reason, ['내면', '심리', '학생 입장', '서술 지양', '활동 중심'])) continue;
      if ((orig.includes('소셜벤처') || orig.includes('소셜 벤처')) && has(reason, ['ESG', '약어', '대체', '지속가능'])) continue;
      if (has(reason, ['중간에 잘려', '단어가 잘려', '완성된 문구', '유실된 단어', '단어를 문맥에 맞게 복구', '잘린 어미', '어미를 보완'])) continue;
      out.push(item);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 검증 실행 (Gemini는 무료 티어 한도를 고려해 요청 간격 6초)
  // ---------------------------------------------------------------------------
  async function runAudit({ provider = 'gemini', apiKey, modelName, altModels, records, hopeBlank, onProgress, onNotice, signal }) {
    if (provider === 'none') throw new Error('기재 검증은 AI가 필요합니다. 사이드바 AI 설정에서 Gemini·OpenAI·Claude 중 하나를 선택해 주세요.');
    if (!apiKey) throw new Error('API Key가 설정되지 않았습니다. 사이드바 AI 설정에서 API Key를 입력해 주세요.');
    const { batches } = buildBatches(records);
    const total = batches.length;
    const ctx = { lastCall: 0, signal, onNotice, altModels, minIntervalMs: provider === 'gemini' ? 6000 : 500 };
    const all = [];

    for (let i = 0; i < total; i++) {
      const b = batches[i];
      const label = batchLabel(b, i);
      onProgress && onProgress('start', i, total, label);
      const payload = b.map(r => ({
        student_id: P.safeStr(r['학번']), student_name: P.safeStr(r['이름']), category: P.safeStr(r['구분']),
        taken_grade: P.safeStr(r['이수학년']), sub_category: P.safeStr(r['세부']), text: P.safeStr(r['기록텍스트'])
      }));
      const prompt = `${PROMPT_INSTRUCTIONS}\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n【검증할 학생 서술문 데이터】\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n${JSON.stringify(payload, null, 2)}`;
      const raw = await global.GGAi.callModel({
        provider, key: apiKey, model: modelName, prompt,
        opts: { temperature: 0.1, maxOutputTokens: 8192 }, ctx
      });
      const findings = extractFindings(robustJsonParse(raw));
      all.push(...findings);
      onProgress && onProgress('finish', i + 1, total, label, findings);
    }
    all.push(...(hopeBlank || []).map(h => Object.assign({}, h)));
    return filterRawResults(all);
  }

  // ---------------------------------------------------------------------------
  // 결과 행 정리: 원본 레코드와 매칭해 학년/영역 보정, 환각 필터, 중복 제거, 정렬
  // ---------------------------------------------------------------------------
  function buildAuditRows(rawFindings, payload) {
    const rows = [];
    const find = fn => payload.find(fn) || null;
    for (const item of rawFindings) {
      const cat = String(item.category ?? item['구분'] ?? '창체').trim();
      const sub = String(item.sub_category ?? item['세부'] ?? '').trim();
      const orig = String(item.original_text ?? item['수정전'] ?? '').trim();
      const stId = String(item.student_id ?? item['학번'] ?? '00000').trim();
      const tg = String(item.taken_grade ?? item['이수학년'] ?? '').trim();
      const reason = String(item.reason ?? item['수정해야하는 이유나 근거'] ?? '');

      let mp = null;
      if (['0', '0시간', '0 시간'].includes(orig) || reason.includes('이수시간')) {
        mp = find(p => p['학번'] === stId && String(p['이수시간'] || '').trim() === '0' && (!sub || p['세부'] === sub));
      }
      if (!mp && orig && stId) {
        if (tg) mp = find(p => p['학번'] === stId && p['이수학년'] === tg && p['기록텍스트'].includes(orig));
        if (!mp) mp = find(p => p['학번'] === stId && p['기록텍스트'].includes(orig));
      }
      if (!mp && orig && item.student_name) mp = find(p => p['이름'] === item.student_name && p['기록텍스트'].includes(orig));
      if (!mp && sub && !['창체', '창의적체험활동', '세특', '세부능력및특기사항'].includes(sub)) {
        if (tg) mp = find(p => p['학번'] === stId && p['이수학년'] === tg && p['세부'] === sub);
        if (!mp) mp = find(p => p['학번'] === stId && p['세부'] === sub);
      }
      if (!mp && orig) mp = find(p => p['기록텍스트'].includes(orig));

      let trueGrade, trueName, trueCat, trueSub;
      if (mp) {
        trueGrade = mp['이수학년'] || item.taken_grade || '1학년';
        trueName = mp['이름'] || item.student_name || '';
        trueCat = mp['구분'] || cat;
        trueSub = mp['세부'] || sub;
      } else {
        trueGrade = item.taken_grade ?? item['이수학년'] ?? '1학년';
        trueName = item.student_name ?? item['이름'] ?? '';
        trueCat = cat;
        trueSub = sub;
      }
      if (['창체', '창의적체험활동'].includes(trueCat) && (!trueSub || ['창체', '창의적체험활동'].includes(trueSub))) {
        trueSub = P.getChangcheAreaFromCell(trueSub, orig);
      } else if (trueCat === '세특' && ['세부능력및특기사항', '세부능력 및 특기사항', '세특', '세부', 'nan', ''].includes(trueSub)) {
        trueSub = '개세특';
      }

      const has = arr => arr.some(k => reason.includes(k));
      if (has(['분할된', '불필요한 음절', '음절을 제거', '글자를 제거', '불필요한 글자', '음절 제거', '글자 제거', '음절 삭제', '글자 삭제'])) continue;
      const sugg = String(item.suggested_text ?? item['수정 후'] ?? '').trim();
      if (has(['학기 정보', '학기 표기', '과목명만 기재', '학기를 제거', '학기 제거', '학기 정보는'])) continue;
      if (/^\([12]학기\)\s*/.test(orig) && !/^\([12]학기\)\s*/.test(sugg)) continue;
      if (has(['중간에 잘려', '단어를 보완', '문장을 완성', "잘린 '", '잘린 "', '결합하여 자연스러운', '결합하여 문맥',
        '의미가 연결되도록', '문맥으로 수정', '불완전한 문장', '문장 미완결', '문장이 종결되지', '문장이 끊겨',
        '단어가 잘려', '단어가 불완전', '앞선 문장에서 잘린'])) continue;

      rows.push({
        '학번': stId, '이름': String(trueName), '구분': String(trueCat), '이수학년': String(trueGrade), '세부': String(trueSub),
        '수정전': orig, '수정 후': String(item.suggested_text ?? item['수정 후'] ?? ''),
        '수정해야하는 이유나 근거': String(item.reason ?? item['수정해야하는 이유나 근거'] ?? ''),
        '수정구분': String(item.severity ?? item['수정구분'] ?? '수정 필수')
      });
    }

    const seen = new Set();
    const dedup = rows.filter(r => {
      const k = JSON.stringify([r['학번'], r['이수학년'], r['세부'], r['수정전'].trim(), r['수정 후'].trim()]);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const sevRank = s => ({ '수정 필수': 1, '수정필수': 1, '수정 권장': 2, '수정 권고': 2, '수정권장': 2, '수정권고': 2,
      '검토 권장': 3, '검토 권고': 3, '검토권장': 3, '검토권고': 3 }[String(s).trim()] || 4);
    const areaRank = s => ({ '자율활동': 1, '동아리활동': 2, '진로활동': 3 }[String(s).trim()] || 4);
    const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    dedup.sort((a, b) => cmp(a['학번'], b['학번']) || areaRank(a['세부']) - areaRank(b['세부']) ||
      sevRank(a['수정구분']) - sevRank(b['수정구분']) || cmp(a['이름'], b['이름']));
    return dedup;
  }

  global.GGAudit = { runAudit, buildAuditRows, robustJsonParse, buildBatches, filterRawResults };
})(window);
