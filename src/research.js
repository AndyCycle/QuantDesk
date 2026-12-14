(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const dateParts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  $('asOf').value = ['year', 'month', 'day'].map((key) => dateParts.find((part) => part.type === key).value).join('-');
  const DEFAULT_IDS = ['T5YIFR', 'T5YIE', 'T10YIE', 'DCOILWTICO', 'DFII10', 'CPIAUCSL', 'UNRATE', 'MICH'];
  const state = { catalog: [], agents: [], codexModels: [], evidence: null, agentText: '', currentJob: null, busy: false, agentBusy: false, connected: false };
  const PHASES = { independent: '独立分析', review: '交叉审阅', synthesis: '主持综合', done: '讨论结束', queued: '等待开始' };
  const JOB_STATUS = { queued: '排队中', running: '进行中', completed: '已完成', partial: '部分完成', failed: '失败', pending: '等待中' };
  const DEFAULT_ROLES = ['宏观机制分析', '统计方法审阅', '风险与反证分析', '数据质量审阅'];
  const STORAGE_KEY = 'us-risk-board.research.latest.v1';
  const numeric = (v) => typeof v === 'number' && Number.isFinite(v);
  const fmt = (v, digits = 2) => numeric(v) ? v.toLocaleString('zh-CN', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '缺测';
  const pct = (v) => numeric(v) ? `${fmt(v * 100, 1)}%` : '无法估计';
  const strings = (value) => Array.isArray(value) ? value.map((v) => typeof v === 'string' ? v : JSON.stringify(v)) : value ? [String(value)] : [];
  const localTime = (value) => value && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) + '（北京时间）' : '未注明';
  function readSaved() { try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY)); return value && /^[a-f0-9]{32}$/.test(value.evidence_id) ? value : null; } catch { return null; } }
  function saveLatest(jobId, agentId) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ evidence_id: state.evidence.evidence_id, job_id: jobId || null, agent_id: agentId || null })); } catch { /* Browser storage is optional; exports and server evidence remain available. */ } }
  function node(tag, className, text) { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = String(text); return el; }
  function list(id, values, fallback) { const el = $(id); el.replaceChildren(); const items = strings(values); if (!items.length && fallback) items.push(fallback); items.forEach((v) => el.append(node('li', '', v))); }
  function safeUrl(value) { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : null; } catch { return null; } }
  async function api(path, body) {
    if (location.protocol === 'file:') throw new Error('请通过本地研究服务打开此页面。');
    const response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) throw new Error('当前地址未提供研究 API。请使用 9418 端口的研究服务。');
    const data = await response.json();
    if (!response.ok || (data.error && !data.job_id)) throw new Error(typeof data.error === 'string' ? data.error : data.message || `请求失败 (${response.status})`);
    return data;
  }
  function updateButtons() {
    const busy = state.busy || state.agentBusy; $('analyzeButton').disabled = !state.connected || busy;
    const agent = state.agents.find((a) => a.id === $('agentId').value); $('runAgent').disabled = !state.evidence || !agent || agent.available === false || busy;
    const members = councilMembers(); const valid = members.length >= 2 && members.length <= 4 && new Set(members.map((m) => m.agent_id)).size === members.length && members.every((m) => m.role && state.agents.some((a) => a.id === m.agent_id && a.available !== false));
    $('runCouncil').disabled = !state.evidence || busy || !valid || !state.agents.some((a) => a.id === $('chairAgentId').value && a.available !== false);
    $('addCouncilMember').disabled = busy || members.length >= 4;
    document.querySelectorAll('.council-member select,.council-member input,.council-member button,#chairAgentId').forEach((el) => { el.disabled = busy || (el.classList.contains('remove-member') && members.length <= 2); });
  }
  function renderCatalog() {
    $('seriesChoices').replaceChildren(); $('targetId').replaceChildren(); $('conditionId').replaceChildren();
    state.catalog.forEach((indicator) => {
      const label = node('label', 'series-choice'); const input = document.createElement('input'); input.type = 'checkbox'; input.value = indicator.id; input.checked = DEFAULT_IDS.includes(indicator.id); input.name = 'series'; input.addEventListener('change', countSelected);
      label.append(input, node('span', '', `${indicator.name} · ${indicator.id}`)); $('seriesChoices').append(label);
      for (const selectId of ['targetId', 'conditionId']) { const option = node('option', '', `${indicator.name} (${indicator.unit || indicator.id})`); option.value = indicator.id; $(selectId).append(option); }
    });
    if (state.catalog.some((s) => s.id === 'T5YIFR')) $('targetId').value = 'T5YIFR';
    if (state.catalog.some((s) => s.id === 'DCOILWTICO')) $('conditionId').value = 'DCOILWTICO';
    countSelected();
  }
  function countSelected() { $('selectedCount').textContent = `已选择 ${document.querySelectorAll('input[name="series"]:checked').length} 项`; }
  function renderAgents() {
    const current = $('agentId').value; $('agentId').replaceChildren();
    state.agents.forEach((agent) => { const option = node('option', '', `${agent.name || agent.id}${agent.available === false ? ' · 未就绪' : ''}`); option.value = agent.id; $('agentId').append(option); });
    if (!state.agents.length) $('agentId').append(node('option', '', '暂无可用 Agent'));
    else if (state.agents.some((a) => a.id === current)) $('agentId').value = current;
    else { const available = state.agents.find((a) => a.available !== false); if (available) $('agentId').value = available.id; }
    refreshCouncilChoices(); renderModelCandidates(); agentDetails();
  }
  function agentLabel(agent) { return `${agent.name || agent.id} · ${agent.model || (agent.type === 'codex' ? 'Codex 默认模型' : agent.type || '默认模型')}${agent.available === false ? ' · 未就绪' : ''}`; }
  function fillAgentSelect(select, preferred, excluded = []) { select.replaceChildren(); state.agents.forEach((agent) => { const option = node('option', '', agentLabel(agent)); option.value = agent.id; option.disabled = agent.available === false; select.append(option); }); if (state.agents.some((a) => a.id === preferred)) select.value = preferred; else { const next = state.agents.find((a) => a.available !== false && !excluded.includes(a.id)); select.value = next ? next.id : ''; } }
  function councilMembers() { return Array.from(document.querySelectorAll('.council-member'), (row) => ({ agent_id: row.querySelector('select').value, role: row.querySelector('input').value.trim() })); }
  function addCouncilMember(preferred, role) {
    if (councilMembers().length >= 4) return;
    const existing = councilMembers(); const row = node('div', 'council-member'); const agentLabelNode = node('label', '', `成员 ${existing.length + 1}`); const select = document.createElement('select'); select.setAttribute('aria-label', `成员 ${existing.length + 1} Agent`); fillAgentSelect(select, preferred, existing.map((m) => m.agent_id)); agentLabelNode.append(select);
    const roleLabel = node('label', '', '分析角色'); const input = document.createElement('input'); input.value = role || DEFAULT_ROLES[existing.length]; input.maxLength = 120; input.placeholder = '填写该成员的分析职责'; roleLabel.append(input);
    const remove = node('button', 'remove-member', '移除'); remove.type = 'button'; remove.addEventListener('click', () => { row.remove(); document.querySelectorAll('.council-member').forEach((member, index) => { member.querySelector('label').firstChild.textContent = `成员 ${index + 1}`; member.querySelector('select').setAttribute('aria-label', `成员 ${index + 1} Agent`); }); updateButtons(); });
    row.append(agentLabelNode, roleLabel, remove); select.addEventListener('change', updateButtons); input.addEventListener('input', updateButtons); $('councilMembers').append(row); updateButtons();
  }
  function refreshCouncilChoices() {
    const rows = Array.from(document.querySelectorAll('.council-member')); const chosen = [];
    rows.forEach((row) => { const select = row.querySelector('select'); fillAgentSelect(select, select.value, chosen); if (select.value) chosen.push(select.value); });
    while (document.querySelectorAll('.council-member').length < 2) addCouncilMember();
    fillAgentSelect($('chairAgentId'), $('chairAgentId').value); updateButtons();
  }
  function renderModelCandidates() { $('codexModelCandidates').replaceChildren(); state.codexModels.forEach((model) => { const value = typeof model === 'string' ? model : model.id; if (!value) return; const option = document.createElement('option'); option.value = value; if (typeof model === 'object' && model.name) option.label = model.name; $('codexModelCandidates').append(option); }); }
  function configureAgentType() { const codex = $('newAgentType').value === 'codex'; $('baseUrlField').hidden = codex; $('apiKeyField').hidden = codex; $('newAgentUrl').required = !codex; $('newAgentUrl').disabled = codex; $('newAgentEnv').disabled = codex; if (codex) $('newAgentModel').setAttribute('list', 'codexModelCandidates'); else $('newAgentModel').removeAttribute('list'); $('modelConfigHint').textContent = codex ? 'Codex 候选模型来自本机缓存，可自行填写；候选名称尚未验证当前账户可用性。' : '按服务方支持的模型标识填写。API Base URL 应指向兼容接口的根路径。'; $('agentConfigNote').textContent = codex ? '使用本机 Codex 登录；保存配置不会发起模型调用。' : '密钥在服务环境变量中设置，此处仅保存变量名。'; }
  $('newAgentType').addEventListener('change', configureAgentType);
  $('addCouncilMember').addEventListener('click', () => addCouncilMember());
  $('chairAgentId').addEventListener('change', updateButtons);
  function agentDetails() { const agent = state.agents.find((a) => a.id === $('agentId').value); $('agentDetail').textContent = agent ? `${agent.detail || agent.type || ''}${String(agent.type).includes('codex') || agent.id === 'codex' ? ' · 本机检测通过后仍需有效的 Codex 登录状态。' : ''}` : ''; updateButtons(); }
  function svgElement(name, attrs, text) { const el = document.createElementNS('http://www.w3.org/2000/svg', name); Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v)); if (text !== undefined) el.textContent = text; return el; }
  function chart(history, name) {
    const valid = (Array.isArray(history) ? history : []).filter((p) => numeric(p.value) && Number.isFinite(Date.parse(p.date))).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    if (!valid.length) return node('div', 'chart-empty', '此指标没有可绘制的历史观测');
    const svg = svgElement('svg', { viewBox: '0 0 560 165', class: 'chart', role: 'img', 'aria-label': `${name}历史走势，${valid[0].date}至${valid.at(-1).date}` });
    const min = Math.min(...valid.map((p) => p.value)); const max = Math.max(...valid.map((p) => p.value)); const padding = Math.max((max - min) * .12, Math.abs(max) * .01, .01); const lo = min - padding; const hi = max + padding;
    const first = Date.parse(valid[0].date); const last = Date.parse(valid.at(-1).date); const x = (p) => 47 + (Date.parse(p.date) - first) / (last - first || 1) * 496; const y = (v) => 131 - (v - lo) / (hi - lo) * 114;
    for (let i = 0; i < 3; i++) { const value = lo + (hi - lo) * i / 2; const py = y(value); svg.append(svgElement('line', { x1: 47, y1: py, x2: 543, y2: py, stroke: '#e4ebed', 'stroke-width': 1 }), svgElement('text', { x: 39, y: py + 3, 'text-anchor': 'end', fill: '#82939f', 'font-size': 9 }, fmt(value, Math.abs(value) >= 1000 ? 0 : 1))); }
    // Retain extrema in each display bucket instead of smoothing away short spikes.
    const sampled = [];
    const stride = Math.max(1, Math.ceil(valid.length / 600));
    for (let i = 0; i < valid.length; i += stride) { const group = valid.slice(i, i + stride); const low = group.reduce((a, b) => a.value < b.value ? a : b); const high = group.reduce((a, b) => a.value > b.value ? a : b); [group[0], low, high, group.at(-1)].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).forEach((p) => { if (sampled.at(-1) !== p) sampled.push(p); }); }
    const d = sampled.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
    svg.append(svgElement('path', { d, fill: 'none', stroke: '#357c77', 'stroke-width': 1.6, 'stroke-linejoin': 'round' }), svgElement('circle', { cx: x(valid.at(-1)), cy: y(valid.at(-1).value), r: 3, fill: '#21685f' }));
    svg.append(svgElement('text', { x: 47, y: 155, fill: '#82939f', 'font-size': 9 }, valid[0].date), svgElement('text', { x: 543, y: 155, 'text-anchor': 'end', fill: '#82939f', 'font-size': 9 }, valid.at(-1).date)); return svg;
  }
  function stat(label, value) { const el = node('div', 'stat'); el.append(node('small', '', label), node('strong', '', value)); return el; }
  function renderIndicators(indicators) {
    $('indicatorCards').replaceChildren();
    indicators.forEach((item) => {
      const card = node('article', 'indicator-card'); const header = node('div', 'indicator-header'); const titles = node('div'); titles.append(node('span', 'series-id', item.id), node('h3', '', item.name || item.id)); header.append(titles);
      const url = safeUrl(item.source_url); if (url) { const a = node('a', 'source-link', '核对来源 ↗'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; header.append(a); }
      const value = node('div', 'indicator-value', fmt(item.value)); value.append(node('small', '', item.unit || ''));
      const stats = node('div', 'indicator-stats');
      if (item.id === 'CPIAUCSL') stats.append(stat('同比涨幅', numeric(item.year_over_year) ? `${fmt(item.year_over_year)}%` : '缺测'), stat('指数历史分位', numeric(item.percentile) ? `${fmt(item.percentile, 1)}%` : '缺测'));
      else stats.append(stat('历史分位', numeric(item.percentile) ? `${fmt(item.percentile, 1)}%` : '缺测'), stat('历史 Z 分数', fmt(item.z_score)));
      stats.append(stat('20 日历日变化', fmt(item.change_20)), stat('60 日历日变化', fmt(item.change_60)));
      const latestRow = (item.history || []).find((row) => row.date === item.observation_date);
      card.append(header, node('p', 'indicator-description', item.description || '来源未提供指标说明。'), value, node('div', 'observation-date', `观测日期 ${item.observation_date || '缺失'} · 可用日期 ${latestRow?.available_date || '未注明'} · 历史有效观测 ${item.n ?? 0} 条`), chart(item.history, item.name || item.id), stats);
      card.append(node('p', 'observation-date', '横轴为观测日期；变化为相对于 20 / 60 日历日前最近观测的保留方向的差值，单位与指标一致。'));
      if (item.id === 'CPIAUCSL') card.append(node('p', 'observation-date', `${item.year_over_year_definition || '同比涨幅按相隔一年的价格指数计算。'}${item.year_over_year_reference_date ? ` 同比基期：${item.year_over_year_reference_date}。` : ''} 指数历史分位描述价格水平在历史中的位置；通胀率判断使用同比涨幅，并结合预期指标。`));
      if (strings(item.warnings).length) { const warnings = node('ul', 'indicator-warnings'); strings(item.warnings).forEach((w) => warnings.append(node('li', '', w))); card.append(warnings); }
      $('indicatorCards').append(card);
    });
  }
  function renderProbabilities(probabilities) {
    const p = probabilities || {}; $('eventDefinition').textContent = p.event_definition || '尚无可计算事件'; $('conditionDefinition').textContent = p.condition_definition || ''; $('probabilityCards').replaceChildren();
    [['unconditional', '全体基线 · 全部有效样本'], ['comparable_unconditional', '共同样本基线 · 条件值可匹配'], ['conditional', '条件概率 · 满足条件的样本']].forEach(([key, label]) => {
      const data = p[key] || {}; const card = node('div', `probability-card ${key}`); const bar = node('div', 'probability-bar'); const fill = node('span'); fill.style.width = `${numeric(data.probability) ? Math.max(0, Math.min(100, data.probability * 100)) : 0}%`; bar.append(fill);
      card.append(node('h3', '', label), node('div', 'probability-value', pct(data.probability)), bar, node('p', '', `${data.events ?? '—'} 次事件 / ${data.n ?? '—'} 个有效样本`), node('p', '', `95% 区间 ${pct(data.ci_low)} — ${pct(data.ci_high)}`)); $('probabilityCards').append(card);
    }); list('probabilityLimitations', ['条件概率应与共同样本基线比较；全体基线包含条件指标缺测的窗口。', ...strings(p.limitations)], '未提供概率方法说明，请核对证据文件。');
  }
  function renderScenario(data) {
    const c = data || {}; const statusLabel = { ok: '估计已完成', insufficient_data: '数据或估计条件不足', extrapolation: '情景值超出历史范围' }; $('scenarioMethod').textContent = [c.method, statusLabel[c.status] || c.status].filter(Boolean).join(' · '); $('scenarioValues').replaceChildren(stat('基准估计', fmt(c.baseline)), stat('情景估计', fmt(c.estimate)), stat('情景差值', fmt(c.delta)));
    const assumptions = strings(c.assumptions); if (c.n !== undefined) assumptions.unshift(`用于估计的有效样本：${c.n}${c.sample_start && c.sample_end ? `；配对样本范围 ${c.sample_start} 至 ${c.sample_end}` : ''}。`);
    if (c.baseline_condition_date) assumptions.unshift(`基准使用条件指标 ${c.baseline_condition_date} 的观测，可用日期为 ${c.baseline_condition_available_date || c.available_date || '未注明'}，与目标指标 ${c.baseline_target_date || c.target_date || c.sample_end || '未注明'} 的观测配对。此时间匹配规则决定基准值，因此它与指标卡上的最新值有时不同。`);
    if (numeric(c.baseline_condition)) assumptions.unshift(`条件指标从基准 ${fmt(c.baseline_condition)} 设为情景 ${fmt(c.scenario_condition)}；上方数值单位与目标指标一致。`); list('scenarioAssumptions', assumptions, '样本不足或条件不满足，尚未形成情景估计。');
  }
  function renderEvidence(evidence) {
    $('results').hidden = false; $('emptyState').hidden = true; $('resultQuestion').textContent = evidence.question; $('resultMeta').textContent = `观察截止 ${evidence.as_of || '未注明'} · 生成时间 ${localTime(evidence.generated_at)} · 证据 ${evidence.evidence_id || '未编号'}`;
    const quality = evidence.quality || {}; const warnings = strings(quality.warnings); $('qualityTitle').textContent = `有效指标 ${quality.usable_series ?? '—'} / ${quality.requested_series ?? '—'}`; $('qualityBanner').classList.toggle('warn', warnings.length > 0 || !['ok', 'complete', 'good'].includes(quality.status)); list('qualityWarnings', warnings, '本次证据没有额外的数据质量警告。');
    list('findings', evidence.findings, '请逐项查看指标，并结合数据覆盖情况判断本次证据。'); renderIndicators(evidence.indicators || []); renderProbabilities(evidence.probabilities); renderScenario(evidence.counterfactual); list('limitations', evidence.limitations, '尚未提供全局限制说明。'); updateButtons();
  }
  $('researchForm').addEventListener('submit', async (event) => {
    event.preventDefault(); if (state.busy || state.agentBusy) return;
    const ids = Array.from(document.querySelectorAll('input[name="series"]:checked'), (el) => el.value); [$('targetId').value, $('conditionId').value].forEach((id) => { if (!ids.includes(id)) ids.push(id); });
    if ($('startDate').value > $('asOf').value) { $('analysisStatus').textContent = '历史起点须早于观察截止日期。'; return; }
    state.busy = true; updateButtons(); $('analysisStatus').textContent = '正在获取观测并计算，首次获取需等待数据源响应…';
    try { const evidence = await api('/api/analyze', { question: $('question').value.trim(), series_ids: ids, target_id: $('targetId').value, condition_id: $('conditionId').value, as_of: $('asOf').value, start_date: $('startDate').value, event_threshold: Number($('eventThreshold').value), condition_threshold: Number($('conditionThreshold').value), horizon: Number($('horizon').value), counterfactual_value: Number($('scenario').value), refresh: $('refresh').checked }); state.evidence = evidence; saveLatest(); clearJobDisplay(); renderEvidence(evidence); $('analysisStatus').textContent = '证据已生成，请先查看数据质量与解释边界。'; }
    catch (error) { $('analysisStatus').textContent = `分析未完成：${error.message}${state.evidence ? ' 下方仍保留上一次成功生成的证据。' : ''}`; }
    finally { state.busy = false; updateButtons(); }
  });
  $('researchForm').addEventListener('input', () => { if (state.evidence) $('analysisStatus').textContent = `参数已更改。下方结果和 Agent 仍使用已生成证据（观察截止 ${state.evidence.as_of}）；请重新构建研究证据以应用新参数。`; });
  $('agentId').addEventListener('change', agentDetails);
  $('agentForm').addEventListener('submit', async (event) => {
    event.preventDefault(); $('saveAgent').disabled = true; $('configStatus').textContent = '正在保存…';
    try { const codex = $('newAgentType').value === 'codex'; await api('/api/agents', { id: $('newAgentId').value.trim(), name: $('newAgentName').value.trim(), type: $('newAgentType').value, base_url: codex ? '' : $('newAgentUrl').value.trim(), model: $('newAgentModel').value.trim(), api_key_env: codex ? '' : $('newAgentEnv').value.trim() }); const result = await api('/api/agents'); state.agents = result.agents || []; state.codexModels = result.codex_models || []; renderAgents(); $('agentId').value = $('newAgentId').value.trim(); agentDetails(); $('configStatus').textContent = codex ? 'Codex 模型配置已保存。模型是否可用于当前账户由实际运行确认。' : '配置已保存。运行前请确认服务进程已设置所需环境变量。'; } catch (error) { $('configStatus').textContent = `保存失败：${error.message}`; } finally { $('saveAgent').disabled = false; }
  });
  $('runAgent').addEventListener('click', async () => {
    if (!state.evidence || state.agentBusy || state.busy) return; state.agentBusy = true; clearJobDisplay(); updateButtons(); $('agentStatus').textContent = '正在提交解读任务…';
    try {
      const job = await api('/api/agent', { agent_id: $('agentId').value, evidence_id: state.evidence.evidence_id });
      if (!job.job_id) throw new Error('服务未返回任务编号。');
      saveLatest(job.job_id, $('agentId').value); await pollJob(job.job_id);
    } catch (error) { $('agentStatus').textContent = `解读未完成：${error.message}`; } finally { state.agentBusy = false; updateButtons(); }
  });
  function clearJobDisplay() { state.agentText = ''; state.currentJob = null; $('agentOutput').textContent = ''; $('agentOutput').hidden = true; $('agentStatus').textContent = ''; $('councilStatus').textContent = ''; $('councilResults').hidden = true; $('councilMessages').replaceChildren(); $('councilFinalText').textContent = ''; $('councilSynthesis').hidden = true; }
  $('runCouncil').addEventListener('click', async () => {
    if (!state.evidence || state.agentBusy || state.busy) return;
    const members = councilMembers(); if (members.length < 2 || members.length > 4 || new Set(members.map((m) => m.agent_id)).size !== members.length || members.some((m) => !m.agent_id || !m.role)) { $('councilStatus').textContent = '请选择 2–4 个不同 Agent 配置，并填写每位成员的角色。'; return; }
    state.agentBusy = true; clearJobDisplay(); updateButtons(); $('councilStatus').textContent = '正在提交同份证据的多模型讨论…';
    try { const job = await api('/api/council', { evidence_id: state.evidence.evidence_id, members, chair_agent_id: $('chairAgentId').value }); if (!job.job_id) throw new Error('服务未返回讨论任务编号。'); saveLatest(job.job_id, $('chairAgentId').value); await pollJob(job.job_id); }
    catch (error) { $('councilStatus').textContent = `讨论未完成：${error.message}`; }
    finally { state.agentBusy = false; updateButtons(); }
  });
  function renderCouncilJob(job) {
    $('councilResults').hidden = false; $('agentOutput').hidden = true;
    const snapshot = job.agents || job.agent_configs || [];
    const agentName = (id, message) => { const config = (Array.isArray(snapshot) ? snapshot : []).find((a) => a.id === id) || {}; const agent = message || (job.messages || []).find((a) => a.agent_id === id) || (job.members || []).find((a) => a.agent_id === id) || config; return `${config.name || agent.name || id || '未注明'} · ${agent.model || '默认模型（未记录具体标识）'}${agent.reasoning_effort ? ` · 推理 ${agent.reasoning_effort}` : ''}`; };
    $('councilMeta').textContent = `讨论 ${job.job_id} · 证据 ${job.evidence_id || state.evidence.evidence_id} · ${localTime(job.created_at)}${job.chair_agent_id ? ` · 主持 ${agentName(job.chair_agent_id)}` : ''}`;
    const order = ['independent', 'review', 'synthesis']; $('councilProgress').replaceChildren();
    order.forEach((phase, index) => { const messages = (job.messages || []).filter((message) => message.phase === phase); const failed = messages.some((message) => message.status === 'failed'); const complete = messages.length && messages.every((message) => message.status === 'completed'); const skipped = job.phase === 'done' && !messages.length; const step = node('li', failed ? 'stage-failed' : complete ? 'stage-complete' : phase === job.phase ? 'stage-current' : '', `${index + 1}. ${PHASES[phase]}${failed ? ' · 含失败' : skipped ? ' · 未执行' : ''}`); $('councilProgress').append(step); });
    const oldDetails = Array.from($('councilMessages').querySelectorAll('details')); const openKeys = new Set(oldDetails.filter((el) => el.open).map((el) => el.dataset.key)); const existingKeys = new Set(oldDetails.map((el) => el.dataset.key)); $('councilMessages').replaceChildren();
    strings(job.warnings).forEach((warning) => $('councilMessages').append(node('p', 'council-warning', warning)));
    (job.messages || []).forEach((message, index) => {
      const key = `${message.phase}:${message.agent_id}:${index}`; const detail = node('details', `council-message message-${message.status}`); detail.dataset.key = key; detail.open = existingKeys.has(key) ? openKeys.has(key) : message.status === 'failed' || message.phase === job.phase;
      const heading = node('summary'); heading.append(node('span', 'message-phase', PHASES[message.phase] || message.phase || '分析'), node('span', 'message-author', `${agentName(message.agent_id, message)} · ${message.role || '未注明角色'}`), node('span', 'message-status', JOB_STATUS[message.status] || message.status || '待处理')); detail.append(heading);
      if (message.text) detail.append(node('pre', 'agent-output', message.text));
      if (message.error) detail.append(node('p', 'council-error', `本环节失败：${message.error}`));
      if (!message.text && !message.error) detail.append(node('p', 'muted', '尚未生成本环节文本。'));
      if (message.evidence_sha256) detail.append(node('p', 'message-evidence', `证据 SHA-256：${message.evidence_sha256}`)); $('councilMessages').append(detail);
    });
    $('councilSynthesis').hidden = !job.text; $('councilFinalText').textContent = job.text || '';
    $('councilStatus').textContent = `${JOB_STATUS[job.status] || job.status} · ${PHASES[job.phase] || job.phase || '等待开始'}${job.status === 'partial' ? '。部分环节失败，请结合失败记录阅读综合意见。' : job.status === 'completed' ? '。成员意见与历史概率分别呈现，请保留分歧与方法限制。' : ''}${job.error ? ` · ${job.error}` : ''}`;
  }
  async function pollJob(jobId) {
    for (;;) {
      const result = await api(`/api/jobs/${encodeURIComponent(jobId)}`);
      if (result.evidence_id && result.evidence_id !== state.evidence.evidence_id) throw new Error('该任务对应另一份研究证据，已停止加载。');
      const firstResult = !state.currentJob; state.currentJob = result;
      if (result.kind === 'council') {
        if (firstResult && Array.isArray(result.members) && result.members.length >= 2) { $('councilMembers').replaceChildren(); result.members.slice(0, 4).forEach((member) => addCouncilMember(member.agent_id, member.role)); if (result.chair_agent_id) $('chairAgentId').value = result.chair_agent_id; }
        $('agentStatus').textContent = '';
        renderCouncilJob(result);
        if (['completed', 'partial', 'failed'].includes(result.status)) return;
        if (!['queued', 'running'].includes(result.status)) throw new Error('服务返回了未知的讨论状态。');
        await new Promise((resolve) => setTimeout(resolve, 1500)); continue;
      }
      if (result.text) { state.agentText = result.text; $('agentOutput').textContent = result.text; $('agentOutput').hidden = false; }
      if (result.status === 'failed') throw new Error(result.error || 'Agent 运行失败');
      if (result.status === 'completed') { $('agentStatus').textContent = '解读已完成。模型解释应与上方证据、数据缺失和方法限制一起阅读。'; return; }
      if (!['queued', 'running'].includes(result.status)) throw new Error('服务返回了未知的任务状态。');
      $('agentStatus').textContent = result.status === 'queued' ? '任务已排队…' : 'Agent 正在分析研究证据…'; await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  async function restoreLatest(savedOverride) {
    const saved = savedOverride || readSaved(); if (!saved) return; state.busy = true; updateButtons(); $('analysisStatus').textContent = '正在恢复研究证据…';
    try {
      let job = saved.job_snapshot || null;
      if (!job && /^[a-f0-9]{32}$/.test(saved.job_id || '')) job = await api(`/api/jobs/${encodeURIComponent(saved.job_id)}`);
      if (job && job.evidence_id !== saved.evidence_id) throw new Error('任务与已保存证据 ID 不一致，已停止恢复。');
      const digest = job?.evidence_sha256;
      if ((job?.kind === 'council' || digest) && !/^[a-f0-9]{64}$/.test(digest || '')) throw new Error('讨论缺少有效证据校验值，已停止恢复。');
      const evidence = await api(`/api/evidence/${encodeURIComponent(saved.evidence_id)}${digest ? `?sha256=${encodeURIComponent(digest)}` : ''}`);
      if (evidence.evidence_id !== saved.evidence_id || !Array.isArray(evidence.indicators)) throw new Error('已保存证据的格式不正确。');
      state.evidence = evidence; clearJobDisplay(); saveLatest(saved.job_id, saved.agent_id); const settings = evidence.settings || {}; $('question').value = evidence.question || '';
      const fields = { startDate: 'start_date', asOf: 'as_of', targetId: 'target_id', conditionId: 'condition_id', eventThreshold: 'event_threshold', conditionThreshold: 'condition_threshold', horizon: 'horizon', scenario: 'counterfactual_value' };
      Object.entries(fields).forEach(([id, key]) => { if (settings[key] !== undefined && settings[key] !== null) $(id).value = settings[key]; });
      if (Array.isArray(settings.series_ids)) document.querySelectorAll('input[name="series"]').forEach((el) => { el.checked = settings.series_ids.includes(el.value); });
      countSelected(); renderEvidence(evidence); $('analysisStatus').textContent = '已恢复最近一次保存的证据；点击“构建研究证据”可按当前设置重新分析。';
    } catch (error) { $('analysisStatus').textContent = `最近证据未恢复：${error.message} 可重新构建研究证据。`; return; }
    finally { state.busy = false; updateButtons(); }
    if (/^[a-f0-9]{32}$/.test(saved.job_id || '')) {
      if (state.agents.some((agent) => agent.id === saved.agent_id)) $('agentId').value = saved.agent_id;
      state.agentBusy = true; agentDetails(); $('agentStatus').textContent = '正在恢复该证据的 Agent 解读…';
      try { await pollJob(saved.job_id); } catch (error) { $('agentStatus').textContent = `已保留研究证据，Agent 任务未恢复：${error.message}`; } finally { state.agentBusy = false; updateButtons(); }
    }
  }
  async function saveExport(format, reportText) {
    if (!state.evidence) return;
    const buttons = ['exportJson', 'exportMarkdown', 'exportPrompt']; buttons.forEach((id) => { $(id).disabled = true; }); $('analysisStatus').textContent = '正在保存研究文件…';
    try {
      const body = { evidence_id: state.evidence.evidence_id, format }; if (format === 'markdown') body.report_text = reportText;
      const result = await api('/api/export', body); if (typeof result.path !== 'string' || !result.path) throw new Error('服务未返回已保存文件的路径。');
      $('analysisStatus').textContent = `已保存到：${result.path}`;
    } catch (error) { $('analysisStatus').textContent = `导出未完成：${error.message}`; }
    finally { buttons.forEach((id) => { $(id).disabled = false; }); }
  }
  $('exportCouncilJson').addEventListener('click', async () => {
    if (state.currentJob?.kind !== 'council') return; $('exportCouncilJson').disabled = true;
    try { const result = await api('/api/export', { job_id: state.currentJob.job_id, format: 'council-json' }); if (!result.path) throw new Error('服务未返回已保存文件路径。'); $('councilStatus').textContent = `讨论记录已保存到：${result.path}`; }
    catch (error) { $('councilStatus').textContent = `讨论导出未完成：${error.message}`; }
    finally { $('exportCouncilJson').disabled = false; }
  });
  $('exportJson').addEventListener('click', () => saveExport('json'));
  function markdown() {
    const e = state.evidence; const out = [`# ${e.question}`, '', `观察截止：${e.as_of}  \n证据编号：${e.evidence_id}  \n生成时间：${e.generated_at}`, '', '## 分析设置', '', '```json', JSON.stringify(e.settings || {}, null, 2), '```', '', '## 数据质量', ...strings(e.quality?.warnings).map((s) => `- ${s}`), '', '## 证据摘要', ...strings(e.findings).map((s) => `- ${s}`), '', '## 指标'];
    for (const i of e.indicators || []) {
      out.push('', `### ${i.name} (${i.id})`, '', i.description || '', '', `- 最新观测：${fmt(i.value)} ${i.unit || ''}（观测日期 ${i.observation_date || '缺失'}；可用日期 ${(i.history || []).find((row) => row.date === i.observation_date)?.available_date || '未注明'}）`, `- 历史样本：${i.n ?? 0}；${i.id === 'CPIAUCSL' ? '指数水平' : ''}历史分位：${fmt(i.percentile, 1)}%；Z 分数：${fmt(i.z_score)}`, `- 20 日历日变化：${fmt(i.change_20)}；60 日历日变化：${fmt(i.change_60)}（保留方向的差值，单位与原指标一致）`, `- 来源：${i.source_url || '未提供'}`, ...strings(i.warnings).map((s) => `- 数据说明：${s}`));
      if (i.id === 'CPIAUCSL') out.push(`- CPI 同比涨幅：${numeric(i.year_over_year) ? `${fmt(i.year_over_year)}%` : '缺测'}；${i.year_over_year_definition || '同比按相隔一年的价格指数计算。'}`, '- 指数历史分位描述价格水平在历史中的位置；通胀率判断使用同比涨幅，并结合预期指标。');
    }
    const p = e.probabilities || {}; out.push('', '## 历史事件概率', '', p.event_definition || '', '', p.condition_definition || '');
    for (const [key, label] of [['unconditional', '全体无条件'], ['comparable_unconditional', '共同样本基线'], ['conditional', '条件']]) { const v = p[key] || {}; out.push(`- ${label}概率：${pct(v.probability)}；事件/样本 = ${v.events ?? '缺失'}/${v.n ?? '缺失'}；95% 区间 ${pct(v.ci_low)} — ${pct(v.ci_high)}`); }
    out.push(...strings(p.limitations).map((s) => `- ${s}`), '', '## 情景分析', '', '```json', JSON.stringify(e.counterfactual || {}, null, 2), '```', '', '## 解释边界', ...strings(e.limitations).map((s) => `- ${s}`));
    if (state.agentText) out.push('', '## Agent 解读', '', state.agentText);
    if (state.currentJob?.kind === 'council') {
      const { messages, text, ...metadata } = state.currentJob;
      out.push('', '## 多模型交叉讨论', '', '各成员使用同一份研究证据。历史风险概率取自统计计算；模型观点数量不构成风险概率。', '', '### 讨论元数据', '', '```json', JSON.stringify(metadata, null, 2), '```');
      (messages || []).forEach((message, index) => { const { text: messageText, ...messageMeta } = message; out.push('', `### ${index + 1}. ${PHASES[message.phase] || message.phase} · ${message.agent_id} · ${message.role || ''}`, '', '```json', JSON.stringify(messageMeta, null, 2), '```', '', messageText || '本环节未生成文本。'); });
      out.push('', '### 主持综合', '', text || '尚未形成主持综合。');
    }
    return `${out.join('\n')}\n`;
  }
  $('exportMarkdown').addEventListener('click', () => { if (state.evidence) saveExport('markdown', markdown()); });
  $('exportPrompt').addEventListener('click', () => saveExport('prompt'));
  async function initialize() {
    const results = await Promise.allSettled([api('/api/catalog'), api('/api/agents')]);
    if (results[0].status === 'fulfilled' && Array.isArray(results[0].value.indicators)) { state.catalog = results[0].value.indicators; state.connected = true; renderCatalog(); $('connection').textContent = '研究服务已连接'; $('connection').classList.add('connected'); }
    else { const error = results[0].status === 'rejected' ? results[0].reason.message : '指标目录格式不正确'; $('connection').textContent = '研究服务未连接'; $('serviceNotice').hidden = false; $('serviceNotice').textContent = `${error}\n请在项目目录运行：python tools/research_server.py --port 9418\n然后访问 http://127.0.0.1:9418/research.html`; }
    if (results[1].status === 'fulfilled') { state.agents = results[1].value.agents || []; state.codexModels = results[1].value.codex_models || []; renderAgents(); } else { $('agentId').replaceChildren(node('option', '', 'Agent 服务未连接')); $('agentDetail').textContent = results[1].reason.message; }
    configureAgentType();
    updateButtons();
    if (state.connected) {
      const requestedJob = new URLSearchParams(location.search).get('job');
      if (requestedJob) {
        try { if (!/^[a-f0-9]{32}$/.test(requestedJob)) throw new Error('任务 ID 格式不正确。'); const job = await api(`/api/jobs/${encodeURIComponent(requestedJob)}`); if (!/^[a-f0-9]{32}$/.test(job.evidence_id || '')) throw new Error('任务未提供有效证据 ID。'); await restoreLatest({ evidence_id: job.evidence_id, job_id: requestedJob, agent_id: job.chair_agent_id || job.agent_id, job_snapshot: job }); }
        catch (error) { $('analysisStatus').textContent = `指定任务未恢复：${error.message}`; }
      } else await restoreLatest();
    }
  }
  initialize();
})();
