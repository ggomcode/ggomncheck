/* =============================================================================
 * 꼼앤체크 - AI 제공사 공통 호출 계층 (Gemini / OpenAI / Claude, 브라우저 직접 호출)
 * ========================================================================== */
(function (global) {
  'use strict';

  const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
  const OPENAI_BASE = 'https://api.openai.com/v1';
  const CLAUDE_BASE = 'https://api.anthropic.com/v1';
  const CLAUDE_HEADERS = key => ({
    'x-api-key': key,
    'anthropic-version': '2026-10-21',
    // 브라우저에서 직접 호출할 때 필요한 헤더 (키는 사용자 본인 것)
    'anthropic-dangerous-direct-browser-access': 'true',
    'content-type': 'application/json'
  });

  const PROVIDERS = {
    gemini: { label: 'Google Gemini (추천 - 무료 티어 제공)', keyLabel: 'Google Gemini API Key' },
    openai: { label: 'OpenAI ChatGPT', keyLabel: 'OpenAI API Key' },
    claude: { label: 'Anthropic Claude', keyLabel: 'Anthropic Claude API Key' },
    none: { label: '무료 로컬 분석기 (확인서 전용, API Key 불필요)', keyLabel: '' }
  };

  const FALLBACK_MODELS = {
    gemini: [['gemini-flash-lite-latest', 'Gemini Flash-Lite Latest'], ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite'], ['gemini-2.5-flash-lite', 'Gemini 2.5 Flash-Lite']],
    openai: [['gpt-4o-mini', 'gpt-4o-mini']],
    claude: [['claude-haiku-5-5', 'Claude Haiku 5.5'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['claude-opus-5-5', 'Claude Opus 5.5']],
    none: [['local', '로컬 규칙 기반 추출']]
  };

  const sleep = (ms, signal) => new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(new DOMException('중지됨', 'AbortError'));
    const t = setTimeout(resolve, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('중지됨', 'AbortError')); }, { once: true });
  });

  // ---------------------------------------------------------------------------
  // 모델 목록 조회 → [{id, display, score}]
  // ---------------------------------------------------------------------------
  async function listGemini(key) {
    const models = [];
    let pageToken = null;
    for (;;) {
      let url = `${GEMINI_BASE}/models?pageSize=100&key=${encodeURIComponent(key)}`;
      if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;
      const res = await fetch(url);
      if (res.status !== 200) break;
      const data = await res.json();
      for (const m of data.models || []) {
        if (!(m.supportedGenerationMethods || []).includes('generateContent')) continue;
        const id = String(m.name || '').replace('models/', '');
        const display = m.displayName || id;
        const lid = id.toLowerCase();
        if (!lid.startsWith('gemini')) continue;
        if (!lid.includes('lite') && !display.toLowerCase().includes('lite') && !lid.includes('8b')) continue;
        if (['embedding', 'aqa', 'imagen', 'whisper', 'tts'].some(s => lid.includes(s))) continue;
        let score = 50;
        if (lid.includes('3.5')) score = 120;
        else if (lid.includes('flash-lite-latest')) score = 110;
        else if (lid.includes('3.1')) score = 105;
        else if (lid.includes('2.5-flash-lite')) score = 100;
        else if (lid.includes('2.0-flash-lite')) score = 90;
        else if (lid.includes('lite')) score = 80;
        models.push({ id, display: `${display} (${id})`, score });
      }
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
    return models.sort((a, b) => b.score - a.score);
  }

  async function listOpenAI(key) {
    const res = await fetch(`${OPENAI_BASE}/models`, { headers: { Authorization: `Bearer ${key}` } });
    if (res.status !== 200) return [];
    const data = await res.json();
    return (data.data || [])
      .map(m => m.id)
      .filter(id => /^(gpt-|o\d)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|instruct|codex|preview)/.test(id))
      .map(id => ({ id, display: id, score: (id.includes('mini') ? 100 : 50) + (id === 'gpt-4o-mini' ? 10 : 0) }))
      .sort((a, b) => b.score - a.score || (a.id < b.id ? 1 : -1));
  }

  async function listClaude(key) {
    const res = await fetch(`${CLAUDE_BASE}/models?limit=100`, { headers: CLAUDE_HEADERS(key) });
    if (res.status !== 200) return [];
    const data = await res.json();
    return (data.data || []).map((m, i) => ({
      id: m.id, display: `${m.display_name || m.id} (${m.id})`,
      // 최신순으로 오므로 순서를 유지하되 Haiku(빠르고 저렴)를 맨 앞에
      score: (m.id.includes('haiku') ? 1000 : 0) - i
    })).sort((a, b) => b.score - a.score);
  }

  async function listModels(provider, key) {
    if (!key || key.trim().length < 10) return [];
    try {
      if (provider === 'gemini') return await listGemini(key.trim());
      if (provider === 'openai') return await listOpenAI(key.trim());
      if (provider === 'claude') return await listClaude(key.trim());
    } catch (e) {
      console.warn('[models] 조회 실패', e);
    }
    return [];
  }

  // ---------------------------------------------------------------------------
  // JSON 응답 복원
  // ---------------------------------------------------------------------------
  function cleanJsonText(raw) {
    if (!raw) return '';
    let c = String(raw).trim();
    if (c.startsWith('```')) c = c.replace(/^```[a-zA-Z]*\n?/, '').replace(/```$/, '').trim();
    return c;
  }

  function robustJsonParse(raw, itemKeys) {
    if (!raw) return null;
    const clean = cleanJsonText(raw);
    try { return JSON.parse(clean); } catch (e) { /* 다음 단계 */ }
    const m = clean.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (m) { try { return JSON.parse(m[1]); } catch (e) { /* 다음 단계 */ } }
    for (const suf of ['\n]}', '\n}', ']}', '}', '"]}]}', ']}]}']) {
      try { return JSON.parse(clean + suf); } catch (e) { /* 다음 단계 */ }
    }
    const keys = itemKeys || ['student_id', 'original_text', '수정전'];
    const re = new RegExp(`\\{[^{}]*(?:${keys.join('|')})[^{}]*\\}`, 'g');
    const items = [];
    let mm;
    while ((mm = re.exec(clean)) !== null) {
      try { items.push(JSON.parse(mm[0])); } catch (e) {
        try { items.push(JSON.parse(mm[0].replace(/,\s*\}/g, '}'))); } catch (e2) { /* 무시 */ }
      }
    }
    return items.length ? { results: items } : null;
  }

  // ---------------------------------------------------------------------------
  // 단일 요청 (제공사별)
  // ---------------------------------------------------------------------------
  class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }

  async function readError(res, label) {
    const text = await res.text();
    let msg = text;
    try { const j = JSON.parse(text); msg = (j.error && (j.error.message || j.error.type)) || text; } catch (e) { /* 원문 사용 */ }
    return new HttpError(res.status, `${label} API 호출 실패 (${res.status}): ${msg}`);
  }

  async function requestOnce(provider, key, model, prompt, opts, signal) {
    if (provider === 'gemini') {
      const gen = { responseMimeType: 'application/json' };
      if (opts.temperature !== undefined) gen.temperature = opts.temperature;
      if (opts.maxOutputTokens) gen.maxOutputTokens = opts.maxOutputTokens;
      const res = await fetch(`${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: gen })
      });
      if (res.status !== 200) throw await readError(res, 'Gemini');
      const json = await res.json();
      const parts = (((json.candidates || [])[0] || {}).content || {}).parts || [];
      const text = parts.map(p => p.text || '').join('');
      if (!text) throw new Error('Gemini API 응답 형식이 올바르지 않습니다.');
      return text;
    }
    if (provider === 'openai') {
      const res = await fetch(`${OPENAI_BASE}/chat/completions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, signal,
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: opts.system || 'Return strictly a JSON object as requested.' }, { role: 'user', content: prompt }],
          response_format: { type: 'json_object' }
        })
      });
      if (res.status !== 200) throw await readError(res, 'OpenAI');
      const json = await res.json();
      return ((json.choices || [])[0] || {}).message?.content || '';
    }
    if (provider === 'claude') {
      const res = await fetch(`${CLAUDE_BASE}/messages`, {
        method: 'POST', headers: CLAUDE_HEADERS(key), signal,
        body: JSON.stringify({
          model, max_tokens: 16000,
          system: opts.system || 'Return strictly a JSON object as requested. Do not output any text outside the JSON.',
          messages: [{ role: 'user', content: prompt }]
        })
      });
      if (res.status !== 200) throw await readError(res, 'Claude');
      const json = await res.json();
      if (json.stop_reason === 'refusal') {
        const d = json.stop_details || {};
        throw new Error(`Claude가 이 요청을 거절했습니다${d.explanation ? ` (${d.explanation})` : ''}.`);
      }
      return (json.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    }
    throw new Error('알 수 없는 AI 제공사: ' + provider);
  }

  // ---------------------------------------------------------------------------
  // 재시도·속도 제한을 갖춘 호출
  //   ctx = { lastCall, signal, onNotice, minIntervalMs, timeoutMs, altModels }
  // ---------------------------------------------------------------------------
  const MAX_RETRIES = 8;

  async function callModel({ provider, key, model, prompt, opts = {}, ctx = {} }) {
    if (!key) throw new Error('API Key가 설정되지 않았습니다. 사이드바 AI 설정에서 키를 입력해 주세요.');
    let current = model || FALLBACK_MODELS[provider][0][0];
    const alt404 = provider === 'gemini'
      ? (ctx.altModels || []).filter(m => m !== current).concat(['gemini-flash-lite-latest', 'gemini-flash-latest'])
      : [];
    let altIdx = 0;
    const minInterval = ctx.minIntervalMs ?? (provider === 'gemini' ? 4000 : 500);
    const timeoutMs = ctx.timeoutMs || 120000;
    const notice = msg => ctx.onNotice && ctx.onNotice(msg);

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const elapsed = Date.now() - (ctx.lastCall || 0);
      if (elapsed < minInterval) await sleep(minInterval - elapsed, ctx.signal);
      ctx.lastCall = Date.now();

      const timeoutCtl = new AbortController();
      const timer = setTimeout(() => timeoutCtl.abort(), timeoutMs);
      const onAbort = () => timeoutCtl.abort();
      if (ctx.signal) ctx.signal.addEventListener('abort', onAbort, { once: true });
      try {
        return await requestOnce(provider, key, current, prompt, opts, timeoutCtl.signal);
      } catch (e) {
        if (ctx.signal && ctx.signal.aborted) throw new DOMException('중지됨', 'AbortError');
        const status = e.status || 0;
        const isLast = attempt === MAX_RETRIES - 1;
        if (status === 404 && alt404.length && altIdx < alt404.length) {
          current = alt404[altIdx++];
          notice(`모델을 찾을 수 없어 '${current}'(으)로 전환합니다.`);
          continue;
        }
        if (status === 429 && !isLast) {
          const backoff = provider === 'gemini' ? Math.min(20 * (attempt + 1), 60) : Math.min(15 * (attempt + 1), 90);
          notice(`요청 한도 초과(429) – ${backoff}초 기다린 뒤 다시 시도합니다.`);
          await sleep(backoff * 1000, ctx.signal);
          continue;
        }
        if ([500, 502, 503, 504, 529].includes(status) && !isLast) {
          const backoff = (attempt + 1) * 3;
          notice(`서버 오류(${status}) – ${backoff}초 뒤 다시 시도합니다.`);
          await sleep(backoff * 1000, ctx.signal);
          continue;
        }
        if (!status && !isLast && (e.name === 'AbortError' || e instanceof TypeError)) {
          notice(e.name === 'AbortError' ? `응답 시간 초과(${timeoutMs / 1000}초) – 다시 시도합니다.` : '네트워크 오류 – 다시 시도합니다.');
          await sleep((attempt + 1) * 3000, ctx.signal);
          continue;
        }
        throw e;
      } finally {
        clearTimeout(timer);
        if (ctx.signal) ctx.signal.removeEventListener('abort', onAbort);
      }
    }
    throw new Error('AI 호출이 여러 번 실패했습니다. 잠시 후 다시 시도해 주세요.');
  }

  global.GGAi = { PROVIDERS, FALLBACK_MODELS, listModels, callModel, robustJsonParse, cleanJsonText, sleep };
})(window);
