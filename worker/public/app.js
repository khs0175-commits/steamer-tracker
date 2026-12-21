let streamers = [];
let selectedId = null;
let searchResult = null;
let chosenCandidateIdx = 0;
let currentPlatform = 'naverchzzk';
let currentRegion = 'NA/EU';
// 트위치·유튜브는 지역 탭으로 나눠 본다. 플랫폼마다 마지막으로 본 지역을 기억한다.
const REGIONS = ['NA/EU', 'SA/ASIA', 'JP', 'TW', 'KR'];
const regionByPlatform = { twitch: 'NA/EU', youtube: 'KR' };
const hasRegions = (p = currentPlatform) => p === 'twitch' || p === 'youtube';
let twitchBulkMode = false;
let youtubeBulkMode = false;
let chzzkBulkResults = [];
let manageMode = false;
let checkedStreamerIds = new Set();

function toast(msg, ms = 4000) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(el._t);
  el._t = setTimeout(() => (el.style.display = 'none'), ms);
}

async function api(path, opts) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'request failed');
  return data;
}

// ---- 집계 PC(에이전트) ----
// 치지직/트위치 집계는 서버가 아니라, 에이전트가 설치돼 켜져 있는 PC 중 한 대가 처리한다.
const NO_AGENT_MESSAGE =
  '지금 켜져 있는 집계 PC가 없어 요청을 취소했습니다. 상단의 "집계 PC" 안내를 참고해 본인 PC에 에이전트를 설치하거나, 설치된 PC를 켠 뒤 다시 시도해주세요.';
let agentState = { known: false, agents: [] };

async function refreshAgentStatus() {
  try {
    agentState = await api('/api/agents');
  } catch (e) {
    agentState = { known: false, agents: [] };
  }
  const el = document.getElementById('agentStatus');
  const label = el.querySelector('.label');
  el.classList.remove('online', 'offline');
  if (!agentState.known) {
    label.textContent = '집계 PC 상태 알 수 없음';
  } else if (agentState.agents.length === 0) {
    el.classList.add('offline');
    label.textContent = '켜진 집계 PC 없음';
  } else {
    el.classList.add('online');
    const busy = agentState.agents.filter((a) => a.current_job_id).length;
    label.textContent = `집계 PC ${agentState.agents.length}대 연결됨${busy ? ` (작업 중 ${busy})` : ''}`;
  }
  el.title = agentState.agents.map((a) => `${a.name}${a.current_job_id ? ' — 작업 중' : ''}`).join('\n') || '연결된 집계 PC 없음';
  if (document.getElementById('agentHelp').style.display !== 'none') renderAgentHelp();
  applyAgentLock();
}

// 켜진 집계 PC가 없으면 PC가 필요한 집계 버튼(치지직·트위치 전체/개별 집계, 심사 집계)을 못 누르게 막는다.
// 유튜브 집계는 서버가 바로 처리하므로 막지 않는다. PC 상태를 모를 때(조회 실패)는 막지 않는다.
const AGENT_LOCK_MSG = '켜진 집계 PC가 없어 집계를 실행할 수 없습니다. 집계 PC를 켠 뒤 다시 시도해주세요.';
function agentOffline() {
  return !!(agentState && agentState.known && agentState.agents.length === 0);
}
function applyAgentLock() {
  const offline = agentOffline();
  const targets = [
    [document.getElementById('collectAllBtn'), currentPlatform !== 'youtube'],
    [document.getElementById('collectOneBtn'), true],
    [document.getElementById('modalCollectOneBtn'), true],
    [document.getElementById('screeningCollectAllBtn'), true],
  ];
  for (const [btn, needsAgent] of targets) {
    if (!btn) continue;
    const lock = offline && needsAgent;
    btn.classList.toggle('agent-locked', lock);
    btn.setAttribute('aria-disabled', lock ? 'true' : 'false');
    if (lock) btn.title = AGENT_LOCK_MSG;
    else if (btn.title === AGENT_LOCK_MSG) btn.removeAttribute('title');
  }
}
// 잠긴 버튼은 원래 클릭 동작보다 먼저 가로채서 막는다.
document.addEventListener(
  'click',
  (e) => {
    const btn = e.target.closest('.agent-locked');
    if (!btn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toast(AGENT_LOCK_MSG, 5000);
  },
  true
);

function renderAgentHelp() {
  const box = document.getElementById('agentHelp');
  const list = agentState.agents.length
    ? `<ul>${agentState.agents
        .map((a) => `<li>${escapeHtml(a.name)}${a.current_job_id ? ' — 작업 #' + a.current_job_id + ' 처리 중' : ' — 대기 중'}</li>`)
        .join('')}</ul>`
    : '<p>지금 연결된 집계 PC가 없습니다. 이 상태에서는 치지직/트위치 집계·검색이 실행되지 않습니다 (유튜브 집계는 PC 없이 동작).</p>';
  box.innerHTML = `
    <strong>집계 PC</strong> — 치지직/트위치 데이터는 에이전트가 설치돼 켜져 있는 PC 중 한 대가 가져옵니다.
    ${list}
    <div class="help-actions">
      <button type="button" class="install-btn" data-install-agent>⬇ 내 PC에 에이전트 설치 (Windows)</button>
      <a href="/guide.html#install" style="align-self:center">자세한 설치 안내</a>
    </div>
    ${installSteps()}`;
}

function installSteps() {
  return `
    <ol>
      <li>버튼을 누르면 <code>StreamerTracker-Agent-Setup.cmd</code> 파일이 내려받아집니다.
        (브라우저가 "위험할 수 있는 파일"이라고 하면 <b>계속/보관</b>을 누르세요)</li>
      <li>내려받은 파일을 실행합니다. "Windows의 PC 보호" 창이 뜨면 <b>추가 정보 → 실행</b>.</li>
      <li>검은 창에서 설치가 자동으로 진행됩니다(약 2~3분). Node.js가 없으면 설치할지 물어보니 <b>Y</b>.</li>
      <li>"설치 완료"가 나오면 창을 닫고 이 페이지를 새로고침 — 위에 내 PC 이름이 보이면 끝입니다.</li>
    </ol>
    <div class="muted">설치 후에는 윈도우 로그인 때마다 자동 실행됩니다. 따로 뜨는 수집용 Chrome 창은 닫지 말고 최소화해 두세요.
    이미 설치한 PC에서 다시 실행하면 최신 버전으로 업데이트됩니다.</div>`;
}

function downloadAgentInstaller() {
  const a = document.createElement('a');
  a.href = '/api/agent-installer';
  a.download = 'StreamerTracker-Agent-Setup.cmd';
  document.body.appendChild(a);
  a.click();
  a.remove();
  const box = document.getElementById('agentHelp');
  box.style.display = 'block';
  renderAgentHelp();
  toast('설치 파일을 내려받았습니다. 아래 안내대로 실행해주세요.', 6000);
}

document.addEventListener('click', (e) => {
  if (e.target.closest('#installAgentBtn, [data-install-agent]')) downloadAgentInstaller();
});

document.getElementById('agentStatus').addEventListener('click', () => {
  const box = document.getElementById('agentHelp');
  const open = box.style.display === 'none';
  box.style.display = open ? 'block' : 'none';
  if (open) renderAgentHelp();
});
refreshAgentStatus();
setInterval(refreshAgentStatus, 20000);

async function cancelJob(jobId) {
  await api(`/api/jobs/${jobId}/cancel`, { method: 'POST' }).catch(() => {});
}

// 집계 PC가 작업을 가져가서 처리할 때까지 폴링합니다.
// - 켜진 집계 PC가 없으면 몇 초 안에 작업을 취소하고 알려준다(예전엔 90초 기다린 뒤 실패하고,
//   작업은 남아 있다가 며칠 뒤 PC가 켜지면 뒤늦게 실행됐다).
// - PC가 켜져 있으면 앞 작업(전체 집계 등)이 끝날 때까지 기다린다.
// - timeoutMs는 PC가 작업을 시작한 뒤 기다리는 최대 시간이다.
async function pollJob(jobId, { intervalMs = 2000, timeoutMs = 90000 } = {}) {
  const start = Date.now();
  let noAgentSince = null;
  let runningSince = null;
  let queueToastShown = false;
  while (true) {
    const job = await api(`/api/jobs/${jobId}`);
    if (job.status === 'done') return job.result;
    if (job.status === 'error') throw new Error(job.result?.error || '작업 처리 중 오류가 발생했습니다.');

    if (job.status === 'pending') {
      if (job.agentsOnline === 0) {
        noAgentSince = noAgentSince || Date.now();
        if (Date.now() - noAgentSince > 6000) {
          await cancelJob(jobId);
          refreshAgentStatus();
          throw new Error(NO_AGENT_MESSAGE);
        }
      } else {
        noAgentSince = null;
        if (job.queueAhead > 0 && !queueToastShown) {
          queueToastShown = true;
          toast(`앞에 처리 중인 작업이 ${job.queueAhead}개 있어 순서를 기다리는 중입니다…`, 5000);
        }
      }
      // 서버가 집계 PC 상태를 모르는 경우(구버전)는 예전처럼 timeoutMs 뒤 포기한다.
      const pendingLimit = job.agentsOnline == null ? timeoutMs : 45 * 60 * 1000;
      if (Date.now() - start > pendingLimit) {
        await cancelJob(jobId);
        throw new Error('시간 초과: 집계 PC가 작업을 가져가지 않아 요청을 취소했습니다. 잠시 후 다시 시도해주세요.');
      }
    } else if (job.status === 'running') {
      runningSince = runningSince || Date.now();
      if (Date.now() - runningSince > timeoutMs + 60000) {
        throw new Error('집계 PC가 작업 중이지만 예상보다 오래 걸리고 있습니다. 잠시 후 새로고침해 결과를 확인해주세요.');
      }
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

function platformQuery() {
  const params = new URLSearchParams({ platform: currentPlatform });
  if (hasRegions()) params.set('region', currentRegion);
  return params.toString();
}

// 추가일(계약 시작일)이 최근 3개월 평가 기간(지난달 포함 3개월) 시작보다 늦으면 '3개월 미만'으로 표시한다.
// 계약 해지 검토 때 추가일 이전 달은 활동이 없을 수 있으니 따로 보라는 뜻.
function reviewWindowStart() {
  return recentYearMonths(3)[2] + '-01';
}
function newcomerTagHtml(joinedAt) {
  if (!joinedAt || joinedAt <= reviewWindowStart()) return '';
  return ` <span class="badge newcomer" title="추가일이 최근 3개월 평가 기간(${reviewWindowStart().slice(0, 7)}~) 안에 있습니다. 추가일 이후 달만 평가하세요.">3개월 미만</span>`;
}

// 유튜브 집계할 달 — 지난달부터 거꾸로 12개월을 고를 수 있다(기본: 지난달, 한국 시간 기준).
function recentYearMonths(n) {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const out = [];
  for (let i = 1; i <= n; i++) {
    const d = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}
const ytMonthSelect = document.getElementById('ytMonthSelect');
ytMonthSelect.innerHTML = recentYearMonths(12)
  .map((ym, i) => `<option value="${ym}">${ym}${i === 0 ? ' (지난달)' : ''}</option>`)
  .join('');
ytMonthSelect.addEventListener('change', () => {
  updateCollectAllBtnLabel();
  for (const bid of ['collectYoutubeBtn', 'modalCollectYoutubeBtn']) {
    const b = document.getElementById(bid);
    if (b && !b.disabled) b.textContent = youtubeCollectOneLabel();
  }
});
function selectedYoutubeMonth() {
  return currentPlatform === 'youtube' ? ytMonthSelect.value : recentYearMonths(1)[0];
}
function youtubeCollectOneLabel() {
  const ym = selectedYoutubeMonth();
  return ym === recentYearMonths(1)[0] ? '유튜브 지난달 집계' : `유튜브 ${ym} 집계`;
}

function collectAllLabel() {
  if (currentPlatform === 'twitch') return `Twitch [${currentRegion}] 집계 실행`;
  if (currentPlatform === 'youtube') return `유튜브 [${currentRegion}] ${ytMonthSelect.value} 집계 실행`;
  return '치지직 전체 집계 실행';
}

function updateCollectAllBtnLabel() {
  const btn = document.getElementById('collectAllBtn');
  if (!btn.disabled) btn.textContent = collectAllLabel();
  applyAgentLock();
  loadLastCollectAll();
}

// 오른쪽 위 "마지막 전체 집계" 표시 — 지금 보고 있는 플랫폼(트위치는 지역) 기준.
let lastCollectAllSeq = 0;
async function loadLastCollectAll() {
  const el = document.getElementById('lastCollectAll');
  const seq = ++lastCollectAllSeq;
  try {
    const { last } = await api(`/api/last-collect-all?${platformQuery()}`);
    if (seq !== lastCollectAllSeq) return; // 그 사이 탭이 바뀜
    if (!last) {
      el.textContent = '마지막 전체 집계: 기록 없음';
      return;
    }
    const counts = last.ok != null ? ` (성공 ${last.ok}${last.fail ? ` / <span class="warn">실패 ${last.fail}</span>` : ''})` : '';
    const failed = last.status === 'error' ? ' <span class="warn">실패</span>' : '';
    el.innerHTML = `마지막 전체 집계: ${escapeHtml(formatKst(last.at))}${failed}${counts}`;
  } catch (err) {
    if (seq === lastCollectAllSeq) el.textContent = '';
  }
}

async function loadStreamers() {
  streamers = await api(`/api/streamers?${platformQuery()}`);
  renderStreamerList();
  loadChanges();
}

// ---- 스트리머 목록 변경 기록 (마지막 수정 시각) ----
let changeLogOpen = false;
let changeLogEntries = [];

// 서버는 UTC 'YYYY-MM-DD HH:MM:SS'로 저장하므로 한국 시간으로 바꿔서 보여준다.
function formatKst(utcText) {
  const d = new Date(utcText.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return utcText;
  const k = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())} ${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`;
}

async function loadChanges() {
  const requestedFor = platformQuery();
  let data;
  try {
    data = await api(`/api/changes?${requestedFor}&limit=50`);
  } catch (err) {
    return;
  }
  if (requestedFor !== platformQuery()) return; // 그 사이 다른 탭으로 넘어갔으면 버린다
  changeLogEntries = data.changes || [];
  renderChanges();
}

function renderChanges() {
  const lastEl = document.getElementById('lastChange');
  const logEl = document.getElementById('changeLog');
  if (changeLogEntries.length === 0) {
    // 기록 기능은 2026-11-27부터라 그 전 변경은 없다 — 줄 자체는 항상 보여줘서 위치를 알 수 있게 한다.
    lastEl.textContent = '마지막 수정: 아직 기록 없음 (추가·수정·삭제하면 여기에 시각이 표시됩니다)';
    logEl.style.display = 'none';
    return;
  }
  const last = changeLogEntries[0];
  lastEl.innerHTML = `마지막 수정: ${escapeHtml(formatKst(last.at))} · ${escapeHtml(last.action)} ${escapeHtml(last.summary)}<span class="toggle">${changeLogOpen ? '기록 닫기' : '기록 보기'}</span>`;
  lastEl.title = `${last.action} ${last.summary}`;
  logEl.style.display = changeLogOpen ? 'block' : 'none';
  logEl.innerHTML = changeLogEntries
    .map(
      (c) =>
        `<div class="entry"><span class="when">${escapeHtml(formatKst(c.at))}</span>${escapeHtml(c.action)} · ${escapeHtml(c.summary)}</div>`
    )
    .join('');
}

document.getElementById('lastChange').addEventListener('click', () => {
  changeLogOpen = !changeLogOpen;
  renderChanges();
});

// 목록 검색: 공백·대소문자 무시. 검색 중에는 드래그로 순서 바꾸기를 끈다(일부만 보이는 상태라 순서가 꼬임).
function visibleStreamers() {
  const q = normalizeName(document.getElementById('streamerSearch').value);
  return q ? streamers.filter((s) => normalizeName(s.name).includes(q)) : streamers;
}

function updateManageBar() {
  const visible = visibleStreamers();
  const btn = document.getElementById('deleteSelectedBtn');
  if (!btn.disabled) btn.textContent = checkedStreamerIds.size ? `선택 삭제 (${checkedStreamerIds.size}명)` : '선택 삭제';
  const row = document.getElementById('selectAllRow');
  row.style.display = manageMode && visible.length ? 'flex' : 'none';
  const allChecked = visible.length > 0 && visible.every((s) => checkedStreamerIds.has(s.id));
  document.getElementById('selectAllCheck').checked = allChecked;
  const searching = visible.length !== streamers.length;
  document.getElementById('selectAllLabel').textContent = searching
    ? `검색 결과 ${visible.length}명 전체 선택`
    : `전체 ${visible.length}명 선택`;
}

function renderStreamerList() {
  const el = document.getElementById('streamerList');
  updateManageBar();
  if (streamers.length === 0) {
    el.innerHTML = '<div class="muted">등록된 스트리머가 없습니다.</div>';
    return;
  }
  const visible = visibleStreamers();
  const searching = visible.length !== streamers.length;
  if (visible.length === 0) {
    el.innerHTML = '<div class="muted">검색 결과가 없습니다.</div>';
    return;
  }
  el.innerHTML = visible
    .map(
      (s) => `
      <div class="streamer-item ${s.id === selectedId ? 'active' : ''}" draggable="${!manageMode && !searching}" data-id="${s.id}">
        ${
          manageMode
            ? `<input type="checkbox" class="manage-check" data-id="${s.id}" ${checkedStreamerIds.has(s.id) ? 'checked' : ''} />`
            : searching ? '' : '<span class="drag-handle">⠿</span>'
        }
        <span class="name">${escapeHtml(s.name)}</span>
        <span class="badge">${escapeHtml(s.status)}</span>
      </div>`
    )
    .join('');

  if (manageMode) {
    el.querySelectorAll('.manage-check').forEach((cb) => {
      cb.addEventListener('click', (e) => e.stopPropagation());
      cb.addEventListener('change', () => {
        const id = Number(cb.dataset.id);
        if (cb.checked) checkedStreamerIds.add(id);
        else checkedStreamerIds.delete(id);
        updateManageBar();
      });
    });
    el.querySelectorAll('.streamer-item').forEach((node) => {
      node.addEventListener('click', () => {
        const cb = node.querySelector('.manage-check');
        cb.checked = !cb.checked;
        cb.dispatchEvent(new Event('change'));
        renderStreamerList();
      });
    });
    return;
  }

  el.querySelectorAll('.streamer-item').forEach((node) => {
    node.addEventListener('click', () => selectStreamer(Number(node.dataset.id)));

    node.addEventListener('dragstart', (e) => {
      draggedStreamerId = Number(node.dataset.id);
      e.dataTransfer.effectAllowed = 'move';
    });
    node.addEventListener('dragover', (e) => {
      e.preventDefault();
      node.classList.add('drag-over');
    });
    node.addEventListener('dragleave', () => node.classList.remove('drag-over'));
    node.addEventListener('drop', (e) => {
      e.preventDefault();
      node.classList.remove('drag-over');
      const targetId = Number(node.dataset.id);
      if (draggedStreamerId === null || targetId === draggedStreamerId) return;
      const fromIdx = streamers.findIndex((s) => s.id === draggedStreamerId);
      const toIdx = streamers.findIndex((s) => s.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return;
      const [moved] = streamers.splice(fromIdx, 1);
      streamers.splice(toIdx, 0, moved);
      draggedStreamerId = null;
      renderStreamerList();
      persistStreamerOrder();
    });
  });
}

document.getElementById('streamerSearch').addEventListener('input', () => renderStreamerList());

document.getElementById('selectAllCheck').addEventListener('change', (e) => {
  for (const s of visibleStreamers()) {
    if (e.target.checked) checkedStreamerIds.add(s.id);
    else checkedStreamerIds.delete(s.id);
  }
  renderStreamerList();
});

document.getElementById('manageListBtn').addEventListener('click', () => {
  manageMode = !manageMode;
  checkedStreamerIds.clear();
  document.getElementById('manageListBtn').textContent = manageMode ? '완료' : '관리';
  document.getElementById('manageDeleteBar').style.display = manageMode ? 'block' : 'none';
  renderStreamerList();
});

function exitManageMode() {
  manageMode = false;
  checkedStreamerIds.clear();
  document.getElementById('manageListBtn').textContent = '관리';
  document.getElementById('manageDeleteBar').style.display = 'none';
  updateManageBar();
}

document.getElementById('deleteSelectedBtn').addEventListener('click', async () => {
  if (checkedStreamerIds.size === 0) {
    toast('삭제할 스트리머를 선택해주세요.');
    return;
  }
  const names = streamers.filter((s) => checkedStreamerIds.has(s.id)).map((s) => s.name);
  const preview = names.slice(0, 15).join(', ') + (names.length > 15 ? ` 외 ${names.length - 15}명` : '');
  if (!confirm(`선택한 ${checkedStreamerIds.size}명을 삭제하시겠습니까?

${preview}`)) return;
  const btn = document.getElementById('deleteSelectedBtn');
  const deletedCount = checkedStreamerIds.size;
  btn.disabled = true;
  try {
    await api('/api/streamers/bulk-delete', { method: 'POST', body: JSON.stringify({ ids: [...checkedStreamerIds] }) });
    toast(`${deletedCount}명 삭제되었습니다.`);
    if (selectedId && checkedStreamerIds.has(selectedId)) {
      selectedId = null;
      document.getElementById('detailPanel').innerHTML = '<div class="muted">왼쪽에서 스트리머를 선택하세요.</div>';
    }
    exitManageMode();
    await loadStreamers();
  } catch (err) {
    toast('삭제 실패: ' + err.message, 6000);
  } finally {
    btn.disabled = false;
    updateManageBar();
  }
});

let draggedStreamerId = null;

async function persistStreamerOrder() {
  try {
    await api('/api/streamers/reorder', {
      method: 'PUT',
      body: JSON.stringify({ ids: streamers.map((s) => s.id) }),
    });
  } catch (err) {
    toast('순서 저장 실패: ' + err.message, 6000);
  }
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function selectStreamer(id) {
  selectedId = id;
  renderStreamerList();
  const s = streamers.find((x) => x.id === id);
  const records = await api(`/api/streamers/${id}/records`);
  renderDetail(s, records);
}

// 월별 기록 표 — 스트리머 관리 상세 화면과 전체 현황 팝업이 같이 쓴다.
function recordsTableHtml(s, records) {
  // ER 방송 횟수는 트위치만 집계하고, 치지직 스트리머에게는 유튜브 칸을 보여 주지 않는다.
  const showStream = s.platform === 'twitch';
  const showYt = s.platform !== 'naverchzzk';
  // 유튜브 KR 스트리머는 방송 시간·시청자 칸 없이 유튜브 지표만 보여 준다.
  const showBc = !(s.platform === 'youtube' && s.region === 'KR');
  const cols = 2 + (showBc ? 5 : 0) + (showStream ? 1 : 0) + (showYt ? 4 : 0);
  return `
    ${s.platform === 'twitch' ? '<div class="muted" style="margin-bottom:6px">아래 지표는 Eternal Return 카테고리 방송만 집계한 값입니다.</div>' : ''}
    ${s.platform === 'naverchzzk' ? '<div class="muted" style="margin-bottom:6px">ER 방송 시간 = 이터널 리턴 카테고리 방송시간(분류 기준), ER 평균 시청자 = 그 시간 동안의 평균 시청자(심사 기준과 같음). 총 방송 시간·평균·최대 시청자는 모든 카테고리를 합친 채널 전체 기준입니다.</div>' : ''}
    <table>
      <thead>
        <tr><th>월</th>${showBc ? '<th>ER 방송 시간</th><th>ER 평균 시청자</th><th>총 방송 시간</th><th>평균 시청자</th><th>최대 시청자</th>' : ''}${showStream ? '<th>ER 방송 횟수</th>' : ''}${showYt ? '<th>유튜브 롱폼 수</th><th>롱폼 평균 조회수(상위 4개)</th><th>쇼츠 수</th><th>쇼츠 평균 조회수(전체)</th>' : ''}<th>수집 시각</th></tr>
      </thead>
      <tbody>
        ${
          records.length
            ? records
                .map(
                  (r) => `<tr>
              <td>${r.year_month}</td>
              ${
                showBc
                  ? `<td>${r.broadcast_hours ?? '-'}${r.broadcast_hours != null ? ' 시간' : ''}</td>
              <td>${r.er_avg_viewers ?? '-'}${r.er_avg_viewers != null ? ' 명' : ''}</td>
              <td>${r.total_hours ?? '-'}${r.total_hours != null ? ' 시간' : ''}</td>
              <td>${r.avg_viewers ?? '-'} 명</td>
              <td>${r.max_viewers ?? '-'} 명</td>`
                  : ''
              }
              ${showStream ? `<td>${r.stream_count ?? '-'}</td>` : ''}
              ${showYt ? `<td>${r.yt_video_count ?? '-'}</td><td>${r.yt_avg_views != null ? r.yt_avg_views.toLocaleString('ko-KR') + ' 회' : '-'}</td><td>${r.yt_shorts_count ?? '-'}</td><td>${r.yt_shorts_avg_views != null ? r.yt_shorts_avg_views.toLocaleString('ko-KR') + ' 회' : '-'}</td>` : ''}
              <td class="muted">${r.collected_at ? escapeHtml(formatKst(r.collected_at)) : '-'}</td>
            </tr>`
                )
                .join('')
            : `<tr><td colspan="${cols}" class="muted">아직 수집된 기록이 없습니다.</td></tr>`
        }
      </tbody>
    </table>`;
}

// 수정 화면에 보여줄 트위치/치지직 채널 주소 (DB에는 채널 ID만 있다)
function channelLinkUrl(s) {
  if (!s.channel_id) return '';
  if (s.platform === 'twitch') return `https://www.twitch.tv/${s.channel_id}`;
  if (s.platform === 'naverchzzk') return `https://chzzk.naver.com/${s.channel_id}`;
  return '';
}

function renderDetail(s, records) {
  const el = document.getElementById('detailPanel');
  el.innerHTML = `
    <div class="row" style="align-items:flex-start; margin-bottom: 12px;">
      <div style="flex:2">
        <h2 style="margin:0 0 4px">${escapeHtml(s.name)}</h2>
        <div class="muted">${escapeHtml(s.platform || '')} / ${escapeHtml(s.channel_href || '')}</div>
        <div class="muted">추가일: ${s.joined_at ? escapeHtml(s.joined_at) : '미입력'}${newcomerTagHtml(s.joined_at)}</div>
      </div>
      <div style="flex:1; text-align:right">
        ${s.platform === 'youtube' ? '' : '<button id="collectOneBtn">지난달 집계 실행</button>'}
        ${s.platform === 'naverchzzk' ? '' : '<button id="collectYoutubeBtn" class="secondary" style="margin-top:6px">' + youtubeCollectOneLabel() + '</button>'}
      </div>
    </div>
    <div class="row">
      <div>
        <label class="muted">닉네임</label>
        <input id="editName" value="${escapeHtml(s.name || '')}" />
      </div>
      <div>
        <label class="muted">추가일 (계약 시작일)</label>
        <input id="editJoinedAt" type="date" value="${escapeHtml(s.joined_at || '')}" />
      </div>
      <div>
        <label class="muted">계약 상태</label>
        <select id="editStatus">
          <option value="크리에이터" ${s.status === '크리에이터' ? 'selected' : ''}>크리에이터</option>
          <option value="파트너" ${s.status === '파트너' ? 'selected' : ''}>파트너</option>
        </select>
      </div>
      ${
        hasRegions(s.platform)
          ? `<div>
        <label class="muted">지역</label>
        <select id="editRegion">
          ${REGIONS
            .map((r) => `<option value="${r}" ${s.region === r ? 'selected' : ''}>${r}</option>`)
            .join('')}
        </select>
      </div>`
          : ''
      }
      <div style="flex:2">
        <label class="muted">메모</label>
        <textarea id="editMemo" rows="2">${escapeHtml(s.memo || '')}</textarea>
      </div>
    </div>
    ${
      s.platform === 'twitch' || s.platform === 'naverchzzk'
        ? `<div class="row">
      <div style="flex:2">
        <label class="muted">${s.platform === 'twitch' ? '트위치 링크 (아이디만 넣어도 됨)' : '치지직 링크'}</label>
        <input id="editChannelLink" value="${escapeHtml(channelLinkUrl(s))}" placeholder="${s.platform === 'twitch' ? 'https://www.twitch.tv/아이디' : 'https://chzzk.naver.com/채널ID'}" />
      </div>
    </div>`
        : ''
    }
    ${
      s.platform === 'naverchzzk'
        ? ''
        : `<div class="row">
      <div style="flex:2">
        <label class="muted">유튜브 링크 (선택 — 채널 링크, @핸들, 영상 링크 모두 가능)</label>
        <input id="editYoutubeHref" value="${escapeHtml(s.youtube_href || '')}" placeholder="https://www.youtube.com/@handle" />
      </div>
    </div>`
    }
    <div class="row">
      <button id="saveBtn">저장</button>
      <button id="deleteBtn" class="danger">스트리머 삭제</button>
    </div>

    <h3 style="display:flex; align-items:center; justify-content:space-between">
      월별 기록
      <button id="exportRecordsCsvBtn" class="secondary">CSV로 내보내기</button>
    </h3>
    ${recordsTableHtml(s, records)}
  `;

  document.getElementById('collectOneBtn')?.addEventListener('click', () => collectOne(s.id));
  applyAgentLock();
  document.getElementById('collectYoutubeBtn')?.addEventListener('click', () => collectYoutube(s.id));
  document.getElementById('saveBtn').addEventListener('click', () => saveStreamer(s.id));
  document.getElementById('deleteBtn').addEventListener('click', () => deleteStreamer(s.id));
  document.getElementById('exportRecordsCsvBtn').addEventListener('click', () => {
    downloadCsv(`${s.name}_월별기록.csv`, records, [
      ['year_month', '월'],
      ...(s.platform === 'youtube' && s.region === 'KR'
        ? []
        : [
            ['broadcast_hours', 'ER방송시간'],
            ['er_avg_viewers', 'ER평균시청자'],
            ['total_hours', '총방송시간'],
            ['avg_viewers', '평균시청자'],
            ['max_viewers', '최대시청자'],
          ]),
      ...(s.platform === 'twitch' ? [['stream_count', 'ER방송횟수']] : []),
      ...(s.platform === 'naverchzzk' ? [] : [['yt_video_count', '유튜브롱폼수'], ['yt_avg_views', '롱폼평균조회수(상위4개)'], ['yt_shorts_count', '쇼츠수'], ['yt_shorts_avg_views', '쇼츠평균조회수(전체)']]),
      ['collected_at', '수집시각'],
    ]);
  });
}

async function collectYoutube(id, btnId = 'collectYoutubeBtn', onDone = () => selectStreamer(id)) {
  const btn = document.getElementById(btnId);
  btn.disabled = true;
  btn.textContent = '집계 중...';
  try {
    const result = await api(`/api/streamers/${id}/collect-youtube`, { method: 'POST', body: JSON.stringify({ yearMonth: selectedYoutubeMonth() }) });
    const viewsPart = result.avgViews != null ? `상위 4개 평균 조회수 ${result.avgViews.toLocaleString('ko-KR')}회` : '조회수 정보 없음';
    const shortsViewsPart = result.shortsAvgViews != null ? `전체 평균 조회수 ${result.shortsAvgViews.toLocaleString('ko-KR')}회` : '조회수 정보 없음';
    toast(`유튜브 집계 완료: ${result.yearMonth} 롱폼 ${result.videoCount}개 / ${viewsPart} · 쇼츠 ${result.shortsCount ?? 0}개 / ${shortsViewsPart}`, 8000);
    onDone();
  } catch (err) {
    toast('유튜브 집계 실패: ' + err.message, 8000);
  } finally {
    btn.disabled = false;
    btn.textContent = youtubeCollectOneLabel();
  }
}

function downloadCsv(filename, rows, columns) {
  const tr = window.t || ((x) => x);
  filename = tr(filename);
  const header = columns.map(([, label]) => csvCell(tr(label))).join(',');
  const body = rows
    .map((row) => columns.map(([key]) => csvCell(key === 'collected_at' && row[key] ? formatKst(row[key]) : row[key])).join(','))
    .join('\r\n');
  const csv = header + '\r\n' + body;
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function csvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n]/.test(str)) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

// 스트리머 관리 상세 화면과 전체 현황 팝업이 같이 쓴다(버튼 id와 끝난 뒤 새로고침 동작만 다르다).
async function collectOne(id, btnId = 'collectOneBtn', onDone = () => selectStreamer(id)) {
  const btn = document.getElementById(btnId);
  btn.disabled = true;
  btn.textContent = '집계 요청 중...';
  try {
    const { jobId } = await api(`/api/streamers/${id}/collect`, { method: 'POST', body: JSON.stringify({}) });
    btn.textContent = 'PC에서 처리 중... (최대 1분)';
    const stats = await pollJob(jobId, { timeoutMs: 4 * 60 * 1000 });
    const erPart = stats.streamCount != null ? ` (ER 방송 ${stats.streamCount}회)` : '';
    const erAvgPart = stats.erAvgViewers != null ? ` / ER 평균 ${stats.erAvgViewers}명` : '';
    toast(`집계 완료: ${stats.yearMonth} ER 방송 ${stats.broadcastHours}시간${erAvgPart}${stats.totalHours != null ? ` (총 ${stats.totalHours}시간)` : ''} / 평균 ${stats.avgViewers}명 / 최대 ${stats.maxViewers}명${erPart}`);
    onDone();
  } catch (err) {
    toast('집계 실패: ' + err.message, 8000);
  } finally {
    btn.disabled = false;
    btn.textContent = '지난달 집계 실행';
  }
}

async function saveStreamer(id) {
  const name = document.getElementById('editName').value.trim();
  if (!name) {
    toast('닉네임을 입력해주세요.');
    return;
  }
  const status = document.getElementById('editStatus').value;
  const memo = document.getElementById('editMemo').value;
  // 치지직 스트리머는 유튜브 링크 칸이 없다 — 보내지 않으면 서버가 기존 값을 그대로 둔다.
  const youtubeHref = document.getElementById('editYoutubeHref')?.value.trim();
  const regionEl = document.getElementById('editRegion');
  const joinedAt = document.getElementById('editJoinedAt').value;
  const body = { name, status, memo, youtubeHref, joinedAt };
  if (regionEl) body.region = regionEl.value;
  const channelLinkEl = document.getElementById('editChannelLink');
  if (channelLinkEl) {
    const channelLink = channelLinkEl.value.trim();
    if (!channelLink) {
      toast('채널 링크를 비워둘 수 없습니다.');
      return;
    }
    body.channelLink = channelLink;
  }
  try {
    await api(`/api/streamers/${id}`, { method: 'PUT', body: JSON.stringify(body) });
  } catch (err) {
    toast('저장 실패: ' + err.message, 6000);
    return;
  }
  if (regionEl && regionEl.value !== currentRegion) {
    selectedId = null;
    document.getElementById('detailPanel').innerHTML = '<div class="muted">왼쪽에서 스트리머를 선택하세요.</div>';
  }
  await loadStreamers();
  if (selectedId === id) selectStreamer(id); // 바뀐 닉네임을 상세 화면 제목에도 반영
  toast('저장되었습니다.');
}

async function deleteStreamer(id) {
  if (!confirm('정말 삭제하시겠습니까?')) return;
  await api(`/api/streamers/${id}`, { method: 'DELETE' });
  selectedId = null;
  document.getElementById('detailPanel').innerHTML = '<div class="muted">왼쪽에서 스트리머를 선택하세요.</div>';
  await loadStreamers();
}

document.getElementById('searchBtn').addEventListener('click', async () => {
  const name = document.getElementById('searchName').value.trim();
  if (!name) return;
  const candidatesEl = document.getElementById('candidates');
  candidatesEl.innerHTML = '<div class="muted">PC에서 검색 중... (최대 1분)</div>';
  document.getElementById('addForm').style.display = 'none';
  try {
    const { jobId } = await api('/api/search-jobs', { method: 'POST', body: JSON.stringify({ name }) });
    searchResult = await pollJob(jobId);
    chosenCandidateIdx = 0;
    renderCandidates();
    document.getElementById('addForm').style.display = 'block';
  } catch (err) {
    candidatesEl.innerHTML = `<div class="muted">검색 실패: ${escapeHtml(err.message)}</div>`;
  }
});

function renderCandidates() {
  const candidatesEl = document.getElementById('candidates');
  candidatesEl.innerHTML = searchResult.allCandidates
    .map(
      (c, i) => `<div class="candidate ${i === chosenCandidateIdx ? 'selected' : ''}" data-idx="${i}">
        ${escapeHtml(c.text)}<br/><span class="muted">${escapeHtml(c.href)}</span>
      </div>`
    )
    .join('');
  candidatesEl.querySelectorAll('.candidate').forEach((node) => {
    node.addEventListener('click', () => {
      chosenCandidateIdx = Number(node.dataset.idx);
      renderCandidates();
    });
  });
}

document.getElementById('confirmAddBtn').addEventListener('click', async () => {
  const chosen = searchResult.allCandidates[chosenCandidateIdx];
  const match = chosen.href.match(/\/channel\/([^/]+)\/([^/?]+)/);
  const status = document.getElementById('addStatus').value;
  const memo = document.getElementById('addMemo').value;
  const nameInput = document.getElementById('searchName').value.trim();
  const result = await api('/api/streamers', {
    method: 'POST',
    body: JSON.stringify({
      name: nameInput,
      platform: match[1],
      channelId: match[2],
      href: chosen.href,
      status,
      memo,
    }),
  });
  document.getElementById('candidates').innerHTML = '';
  document.getElementById('addForm').style.display = 'none';
  document.getElementById('searchName').value = '';
  await loadStreamers();
  toast(result.duplicate ? '이미 등록된 채널입니다. (중복 추가되지 않았습니다)' : '스트리머가 추가되었습니다.');
});

// ---- add mode toggle (1명씩 / 여러 명 한번에) ----
document.querySelectorAll('.bulk-mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.target;
    const mode = btn.dataset.mode;
    document.querySelectorAll(`.bulk-mode-btn[data-target="${target}"]`).forEach((b) => b.classList.toggle('active', b === btn));
    if (target === 'chzzk') {
      document.getElementById('chzzkSingleFields').style.display = mode === 'single' ? 'block' : 'none';
      document.getElementById('chzzkBulkFields').style.display = mode === 'bulk' ? 'block' : 'none';
    } else if (target === 'twitch') {
      twitchBulkMode = mode === 'bulk';
      document.getElementById('twitchSingleFields').style.display = mode === 'single' ? 'block' : 'none';
      document.getElementById('twitchBulkFields').style.display = mode === 'bulk' ? 'block' : 'none';
      document.getElementById('twitchConfirmAddBtn').textContent = mode === 'bulk' ? '일괄 추가' : '추가';
    } else if (target === 'youtube') {
      youtubeBulkMode = mode === 'bulk';
      document.getElementById('youtubeSingleFields').style.display = mode === 'single' ? 'block' : 'none';
      document.getElementById('youtubeBulkFields').style.display = mode === 'bulk' ? 'block' : 'none';
      document.getElementById('youtubeConfirmAddBtn').textContent = mode === 'bulk' ? '일괄 추가' : '추가';
    }
  });
});

// ---- CHZZK 일괄 추가: 이름마다 검색 후, 사람이 후보를 확인/선택하고 한번에 추가 ----
function renderChzzkBulkReview() {
  const el = document.getElementById('chzzkBulkReview');
  el.innerHTML = chzzkBulkResults
    .map((r, i) => {
      if (r.status === 'pending') {
        return `<div class="bulk-row">${escapeHtml(r.name)} — <span class="muted">대기 중...</span></div>`;
      }
      if (r.status === 'error') {
        return `<div class="bulk-row muted">${escapeHtml(r.name)} — 검색 실패: ${escapeHtml(r.error)}</div>`;
      }
      return `
        <div class="bulk-row">
          <label>
            <input type="checkbox" class="bulk-include" data-idx="${i}" ${r.include === false ? '' : 'checked'} />
            <strong>${escapeHtml(r.name)}</strong>
          </label>
          <select class="bulk-candidate-select" data-idx="${i}">
            ${r.candidates
              .map((c, ci) => `<option value="${ci}" ${ci === r.chosenIdx ? 'selected' : ''}>${escapeHtml(c.text)}</option>`)
              .join('')}
          </select>
        </div>`;
    })
    .join('');

  el.querySelectorAll('.bulk-include').forEach((cb) => {
    cb.addEventListener('change', () => {
      chzzkBulkResults[Number(cb.dataset.idx)].include = cb.checked;
    });
  });
  el.querySelectorAll('.bulk-candidate-select').forEach((sel) => {
    sel.addEventListener('change', () => {
      chzzkBulkResults[Number(sel.dataset.idx)].chosenIdx = Number(sel.value);
    });
  });
}

document.getElementById('chzzkBulkSearchBtn').addEventListener('click', async () => {
  const names = document
    .getElementById('chzzkBulkNames')
    .value.split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (names.length === 0) {
    toast('이름을 한 줄에 하나씩 입력해주세요.');
    return;
  }
  const btn = document.getElementById('chzzkBulkSearchBtn');
  btn.disabled = true;
  document.getElementById('chzzkBulkConfirmBtn').style.display = 'none';
  chzzkBulkResults = names.map((name) => ({ name, status: 'pending' }));
  renderChzzkBulkReview();

  for (let i = 0; i < names.length; i++) {
    document.getElementById('chzzkBulkProgress').textContent = `PC에서 검색 중... (${i + 1}/${names.length})`;
    try {
      const { jobId } = await api('/api/search-jobs', { method: 'POST', body: JSON.stringify({ name: names[i] }) });
      const result = await pollJob(jobId);
      chzzkBulkResults[i] = { name: names[i], status: 'ok', candidates: result.allCandidates, chosenIdx: 0 };
    } catch (err) {
      chzzkBulkResults[i] = { name: names[i], status: 'error', error: err.message };
    }
    renderChzzkBulkReview();
  }

  document.getElementById('chzzkBulkProgress').textContent = `검색 완료: 총 ${names.length}건`;
  btn.disabled = false;
  if (chzzkBulkResults.some((r) => r.status === 'ok')) {
    document.getElementById('chzzkBulkConfirmBtn').style.display = 'block';
  }
});

document.getElementById('chzzkBulkConfirmBtn').addEventListener('click', async () => {
  const status = document.getElementById('chzzkBulkStatus').value;
  const toAdd = chzzkBulkResults.filter((r) => r.status === 'ok' && r.include !== false);
  if (toAdd.length === 0) {
    toast('추가할 항목이 없습니다.');
    return;
  }
  const btn = document.getElementById('chzzkBulkConfirmBtn');
  btn.disabled = true;
  btn.textContent = '추가 중...';
  let ok = 0;
  let dup = 0;
  let fail = 0;
  for (const r of toAdd) {
    const chosen = r.candidates[r.chosenIdx];
    const match = chosen.href.match(/\/channel\/([^/]+)\/([^/?]+)/);
    try {
      const result = await api('/api/streamers', {
        method: 'POST',
        body: JSON.stringify({
          name: r.name,
          platform: match[1],
          channelId: match[2],
          href: chosen.href,
          status,
          memo: '',
        }),
      });
      if (result.duplicate) dup++;
      else ok++;
    } catch (err) {
      fail++;
    }
  }
  btn.disabled = false;
  btn.textContent = '선택한 항목 모두 추가';
  btn.style.display = 'none';
  const dupPart = dup ? ` / 중복 제외 ${dup}건` : '';
  toast(`일괄 추가 완료: 성공 ${ok}건${dupPart} / 실패 ${fail}건`, 6000);
  document.getElementById('chzzkBulkNames').value = '';
  document.getElementById('chzzkBulkProgress').textContent = '';
  chzzkBulkResults = [];
  renderChzzkBulkReview();
  await loadStreamers();
});

async function addTwitchStreamer({ name, handle, region, status, memo }) {
  return api('/api/streamers', {
    method: 'POST',
    body: JSON.stringify({
      name,
      platform: 'twitch',
      region,
      channelId: handle,
      href: `/channel/twitch/${handle}`,
      status,
      memo,
    }),
  });
}

document.getElementById('twitchConfirmAddBtn').addEventListener('click', async () => {
  const region = document.getElementById('twitchAddRegion').value;
  const status = document.getElementById('twitchAddStatus').value;
  const memo = document.getElementById('twitchAddMemo').value;
  const btn = document.getElementById('twitchConfirmAddBtn');

  if (twitchBulkMode) {
    const lines = document
      .getElementById('twitchBulkInput')
      .value.split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      toast('"이름,핸들" 형식으로 한 줄에 하나씩 입력해주세요.');
      return;
    }
    btn.disabled = true;
    btn.textContent = '추가 중...';
    let ok = 0;
    let dup = 0;
    const failLines = [];
    for (const line of lines) {
      const [name, handleRaw] = line.split(',').map((s) => (s || '').trim());
      const handle = (handleRaw || '').replace(/^@/, '');
      if (!name || !handle) {
        failLines.push(line);
        continue;
      }
      try {
        const result = await addTwitchStreamer({ name, handle, region, status, memo });
        if (result.duplicate) dup++;
        else ok++;
      } catch (err) {
        failLines.push(line);
      }
    }
    btn.disabled = false;
    btn.textContent = '일괄 추가';
    document.getElementById('twitchBulkInput').value = '';
    const failPart = failLines.length ? ` (실패: ${failLines.slice(0, 3).join(' / ')}${failLines.length > 3 ? ' 외' : ''})` : '';
    const dupPart = dup ? ` / 중복 제외 ${dup}건` : '';
    toast(`일괄 추가 완료: 성공 ${ok}건${dupPart} / 실패 ${failLines.length}건${failPart}`, 8000);
    await loadStreamers();
    return;
  }

  const name = document.getElementById('twitchName').value.trim();
  const handle = document.getElementById('twitchHandle').value.trim().replace(/^@/, '');
  if (!name || !handle) {
    toast('이름과 트위치 핸들을 입력해주세요.');
    return;
  }
  const result = await addTwitchStreamer({ name, handle, region, status, memo });
  document.getElementById('twitchName').value = '';
  document.getElementById('twitchHandle').value = '';
  document.getElementById('twitchAddMemo').value = '';
  await loadStreamers();
  if (result.duplicate) {
    toast('이미 등록된 채널입니다. (중복 추가되지 않았습니다)');
  } else if (region !== currentRegion) {
    toast(`스트리머가 ${region} 탭에 추가되었습니다. "지난달 집계 실행"으로 핸들이 맞는지 확인해보세요.`);
  } else {
    toast('스트리머가 추가되었습니다. "지난달 집계 실행"으로 핸들이 맞는지 확인해보세요.');
  }
});

// ---- 유튜브만 등록 (치지직/Twitch 채널 없이) ----
async function addYoutubeStreamer({ name, youtubeHref, region, status, memo }) {
  return api('/api/streamers', {
    method: 'POST',
    body: JSON.stringify({ name, platform: 'youtube', youtubeHref, region, status, memo }),
  });
}

document.getElementById('youtubeConfirmAddBtn').addEventListener('click', async () => {
  const status = document.getElementById('youtubeAddStatus').value;
  const region = document.getElementById('youtubeAddRegion').value;
  const memo = document.getElementById('youtubeAddMemo').value;
  const btn = document.getElementById('youtubeConfirmAddBtn');

  if (youtubeBulkMode) {
    const lines = document
      .getElementById('youtubeBulkInput')
      .value.split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      toast('"이름,유튜브 링크" 형식으로 한 줄에 하나씩 입력해주세요.');
      return;
    }
    btn.disabled = true;
    btn.textContent = '추가 중...';
    let ok = 0;
    let dup = 0;
    const failLines = [];
    for (const line of lines) {
      const [name, youtubeHref] = line.split(',').map((s) => (s || '').trim());
      if (!name || !youtubeHref) {
        failLines.push(line);
        continue;
      }
      try {
        const result = await addYoutubeStreamer({ name, youtubeHref, region, status, memo });
        if (result.duplicate) dup++;
        else ok++;
      } catch (err) {
        failLines.push(line);
      }
    }
    btn.disabled = false;
    btn.textContent = '일괄 추가';
    document.getElementById('youtubeBulkInput').value = '';
    const dupPart = dup ? ` / 중복 제외 ${dup}건` : '';
    const failPart = failLines.length ? ` (실패: ${failLines.slice(0, 3).join(' / ')}${failLines.length > 3 ? ' 외' : ''})` : '';
    toast(`일괄 추가 완료: 성공 ${ok}건${dupPart} / 실패 ${failLines.length}건${failPart}`, 8000);
    await loadStreamers();
    return;
  }

  const name = document.getElementById('youtubeName').value.trim();
  const youtubeHref = document.getElementById('youtubeLinkInput').value.trim();
  if (!name || !youtubeHref) {
    toast('이름과 유튜브 링크를 입력해주세요.');
    return;
  }
  const result = await addYoutubeStreamer({ name, youtubeHref, region, status, memo });
  document.getElementById('youtubeName').value = '';
  document.getElementById('youtubeLinkInput').value = '';
  document.getElementById('youtubeAddMemo').value = '';
  await loadStreamers();
  const where = region !== currentRegion ? `${region} 탭에 ` : '';
  toast(result.duplicate ? '이미 등록된 채널입니다. (중복 추가되지 않았습니다)' : `스트리머가 ${where}추가되었습니다. "유튜브 지난달 집계"로 링크가 맞는지 확인해보세요.`);
});

document.getElementById('collectAllBtn').addEventListener('click', async () => {
  const btn = document.getElementById('collectAllBtn');
  const scopeLabel = collectAllLabel();
  btn.disabled = true;

  // 유튜브는 PC 에이전트를 거치지 않고 Worker가 직접 API를 호출하므로, job 큐 없이
  // 이 화면(브라우저)에서 스트리머마다 순서대로 바로 호출한다.
  if (currentPlatform === 'youtube') {
    const yearMonth = ytMonthSelect.value;
    ytMonthSelect.disabled = true;
    try {
      let ok = 0;
      let fail = 0;
      for (let i = 0; i < streamers.length; i++) {
        btn.textContent = `집계 중... (${i + 1}/${streamers.length})`;
        try {
          await api(`/api/streamers/${streamers[i].id}/collect-youtube`, { method: 'POST', body: JSON.stringify({ yearMonth }) });
          ok++;
        } catch (err) {
          fail++;
        }
      }
      toast(`${scopeLabel} 완료: 성공 ${ok}건 / 실패 ${fail}건`, 8000);
      await api('/api/last-collect-all', { method: 'POST', body: JSON.stringify({ ok, fail, region: currentRegion, yearMonth }) }).catch(() => {});
      if (selectedId) selectStreamer(selectedId);
      await loadStreamers();
    } catch (err) {
      toast(`${scopeLabel} 실패: ` + err.message, 8000);
    } finally {
      btn.disabled = false;
      ytMonthSelect.disabled = false;
      updateCollectAllBtnLabel();
    }
    return;
  }

  btn.textContent = '집계 요청 중...';
  try {
    const body = { platform: currentPlatform };
    if (hasRegions()) body.region = currentRegion;
    const { jobId } = await api('/api/collect-all', { method: 'POST', body: JSON.stringify(body) });
    btn.textContent = 'PC에서 처리 중... (인원 수에 따라 최대 60분 소요)';
    const results = await pollJob(jobId, { timeoutMs: 60 * 60 * 1000 });
    const fail = results.filter((r) => !r.ok);
    toast(`${scopeLabel} 완료: 성공 ${results.length - fail.length}건 / 실패 ${fail.length}건`, 8000);
    if (selectedId) selectStreamer(selectedId);
    await loadStreamers();
  } catch (err) {
    toast(`${scopeLabel} 실패: ` + err.message, 8000);
  } finally {
    btn.disabled = false;
    updateCollectAllBtnLabel();
  }
});

// ---- platform tabs ----
document.querySelectorAll('.platform-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (btn.dataset.platform === currentPlatform) return;
    currentPlatform = btn.dataset.platform;
    document.getElementById('streamerSearch').value = '';
    document.querySelectorAll('.platform-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');

    document.getElementById('chzzkAddPanel').style.display = currentPlatform === 'naverchzzk' ? 'block' : 'none';
    document.getElementById('twitchAddPanel').style.display = currentPlatform === 'twitch' ? 'block' : 'none';
    document.getElementById('youtubeAddPanel').style.display = currentPlatform === 'youtube' ? 'block' : 'none';
    document.getElementById('regionTabs').classList.toggle('visible', hasRegions());
    ytMonthSelect.style.display = currentPlatform === 'youtube' ? '' : 'none';
    if (hasRegions()) {
      currentRegion = regionByPlatform[currentPlatform];
      document.querySelectorAll('.region-btn').forEach((b) => b.classList.toggle('active', b.dataset.region === currentRegion));
    }
    updateCollectAllBtnLabel();
    exitManageMode();

    updateCleanupTabVisibility();
    const screeningBtn = document.getElementById('screeningTabBtn');
    screeningBtn.style.display = currentPlatform === 'naverchzzk' ? '' : 'none';
    if (currentPlatform !== 'naverchzzk' && screeningBtn.classList.contains('active')) {
      screeningBtn.classList.remove('active');
      document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
      document.querySelector('.tab-btn[data-tab="manage"]').classList.add('active');
      document.getElementById('manageView').classList.add('active');
    }

    selectedId = null;
    document.getElementById('detailPanel').innerHTML = '<div class="muted">왼쪽에서 스트리머를 선택하세요.</div>';
    await loadStreamers();
    if (document.getElementById('overviewView').classList.contains('active')) {
      await loadOverview();
    }
    updateCleanupTabVisibility();
    if (document.getElementById('cleanupView').classList.contains('active')) await loadCleanup();
  });
});

// ---- region tabs (Twitch·유튜브) ----
document.querySelectorAll('.region-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (btn.dataset.region === currentRegion) return;
    currentRegion = btn.dataset.region;
    regionByPlatform[currentPlatform] = currentRegion;
    document.getElementById('streamerSearch').value = '';
    document.querySelectorAll('.region-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    updateCollectAllBtnLabel();
    exitManageMode();

    selectedId = null;
    document.getElementById('detailPanel').innerHTML = '<div class="muted">왼쪽에서 스트리머를 선택하세요.</div>';
    await loadStreamers();
    if (document.getElementById('overviewView').classList.contains('active')) {
      await loadOverview();
    }
    updateCleanupTabVisibility();
    if (document.getElementById('cleanupView').classList.contains('active')) await loadCleanup();
  });
});

// ---- tabs ----
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab + 'View').classList.add('active');
    if (btn.dataset.tab === 'overview') loadOverview();
    if (btn.dataset.tab === 'screening') loadScreening();
    if (btn.dataset.tab === 'cleanup') loadCleanup();
  });
});

// ---- overview tab (전체 현황, 정렬 가능) ----
let overviewRows = [];
let overviewSortKey = 'name';
let overviewSortDir = 'asc';

// 전체 현황 검색창 옆에 보여 줄 계약 기준(월간). 치지직과 유튜브 KR만 정해져 있다.
function overviewCriteriaHtml() {
  if (currentPlatform === 'naverchzzk') {
    return `<div class="criteria-title">계약 기준 (월간)</div>
      <div><b>크리에이터</b> · ER 방송 30시간 이상, ER 방송 평균 시청자 30명 이상</div>
      <div><b>파트너</b> · ER 방송 30시간 이상, ER 방송 평균 시청자 100명 이상</div>`;
  }
  if (currentPlatform === 'youtube' && currentRegion === 'KR') {
    return `<div class="criteria-title">계약 기준 (월간)</div>
      <div><b>크리에이터</b> · ER 영상 4개 이상 업로드, 상위 4개 영상 평균 조회수 1,000회 이상</div>
      <div><b>파트너</b> · ER 영상 4개 이상 업로드, 상위 4개 영상 평균 조회수 5,000회 이상</div>
      <div>롱폼은 최소 2개, 4개에 모자란 롱폼 1개당 쇼츠 3개로 대체 가능</div>`;
  }
  return '';
}

async function loadOverview() {
  document.getElementById('overviewCriteria').innerHTML = overviewCriteriaHtml();
  const data = await api(`/api/overview?${platformQuery()}`);
  document.getElementById('overviewTitle').textContent = `${data.yearMonth} 전체 현황`;
  overviewRows = data.rows;
  renderOverviewTable();
}

function compareValues(a, b) {
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'ko');
}

let overviewSortedRows = [];

// 이름 검색: 공백·대소문자 무시하고 이름에 포함되면 보여준다. (CSV 내보내기는 검색과 상관없이 전체)
function normalizeName(s) {
  return String(s ?? '').toLowerCase().replace(/\s+/g, '');
}

function renderOverviewTable() {
  const isTwitch = currentPlatform === 'twitch';
  const ytKR = currentPlatform === 'youtube' && currentRegion === 'KR';
  document.getElementById('overviewTable').className = currentPlatform + (ytKR ? ' yt-kr' : '');
  document.getElementById('overviewAvgTh').firstChild.textContent = isTwitch ? '평균 시청자' : '총 평균 시청자';
  const sorted = [...overviewRows].sort((r1, r2) => {
    const cmp = compareValues(r1[overviewSortKey], r2[overviewSortKey]);
    return overviewSortDir === 'asc' ? cmp : -cmp;
  });
  overviewSortedRows = sorted;

  const query = normalizeName(document.getElementById('overviewSearch').value);
  const visible = query ? sorted.filter((r) => normalizeName(r.name).includes(query)) : sorted;
  document.getElementById('overviewCount').textContent = query
    ? `${visible.length}명 / 전체 ${sorted.length}명`
    : `전체 ${sorted.length}명`;

  document.getElementById('overviewBody').innerHTML = visible.length === 0 && query
    ? '<tr><td colspan="14" class="muted">검색 결과가 없습니다.</td></tr>'
    : visible
    .map(
      (r) => `<tr class="clickable-row" data-id="${r.streamer_id}" title="클릭하면 월별 기록을 봅니다">
        <td>${escapeHtml(r.name)}</td>
        <td><span class="badge">${escapeHtml(r.status)}</span></td>
        <td class="nowrap">${r.joined_at ? escapeHtml(r.joined_at) : '<span class="muted">-</span>'}${newcomerTagHtml(r.joined_at)}</td>
        <td class="col-bc">${r.broadcast_hours ?? '-'}${r.broadcast_hours != null ? ' 시간' : ''}</td>
        <td class="col-bc">${r.total_hours ?? '-'}${r.total_hours != null ? ' 시간' : ''}</td>
        <td class="col-bc col-er">${r.er_avg_viewers ?? '-'}${r.er_avg_viewers != null ? ' 명' : ''}</td>
        <td class="col-bc">${r.avg_viewers ?? '-'}${r.avg_viewers != null ? ' 명' : ''}</td>
        <td class="col-bc">${r.max_viewers ?? '-'}${r.max_viewers != null ? ' 명' : ''}</td>
        <td class="col-follow">${r.follower_gain ?? '-'}${r.follower_gain != null ? ' 명' : ''}</td>
        <td class="col-stream">${r.platform === 'twitch' ? r.stream_count ?? '-' : '-'}</td>
        <td class="col-yt">${r.youtube_href ? r.yt_video_count ?? '-' : '-'}</td>
        <td class="col-yt">${r.youtube_href && r.yt_avg_views != null ? r.yt_avg_views.toLocaleString('ko-KR') : '-'}</td>
        <td class="col-yt">${r.youtube_href ? r.yt_shorts_count ?? '-' : '-'}</td>
        <td class="col-yt">${r.youtube_href && r.yt_shorts_avg_views != null ? r.yt_shorts_avg_views.toLocaleString('ko-KR') : '-'}</td>
        <td class="muted">${r.collected_at ? escapeHtml(formatKst(r.collected_at)) : '집계 안 됨'}</td>
      </tr>`
    )
    .join('');

  document.querySelectorAll('#overviewTable th.sortable').forEach((th) => {
    const arrow = th.querySelector('.arrow');
    arrow.textContent = th.dataset.key === overviewSortKey ? (overviewSortDir === 'asc' ? '▲' : '▼') : '';
  });
}

document.getElementById('overviewSearch').addEventListener('input', () => renderOverviewTable());

// ---- 전체 현황에서 이름을 클릭하면 그 스트리머의 월별 기록을 팝업으로 보여준다 ----
document.getElementById('overviewBody').addEventListener('click', (e) => {
  const tr = e.target.closest('tr.clickable-row');
  if (tr) openRecordsModal(Number(tr.dataset.id));
});

async function openRecordsModal(streamerId) {
  const row = overviewRows.find((r) => r.streamer_id === streamerId);
  if (!row) return;
  const modal = document.getElementById('recordsModal');
  const body = document.getElementById('recordsModalBody');
  document.getElementById('recordsModalTitle').textContent = row.name;
  document.getElementById('recordsModalSub').innerHTML =
    `${escapeHtml(row.platform || '')}${row.region ? ' · ' + escapeHtml(row.region) : ''} · <span class="badge">${escapeHtml(row.status)}</span>`;
  body.innerHTML = '<div class="muted">불러오는 중...</div>';
  renderModalEditForm(row);
  modal.style.display = 'flex';
  try {
    const records = await api(`/api/streamers/${streamerId}/records`);
    if (modal.style.display === 'none') return;
    body.innerHTML = recordsTableHtml(row, records);
  } catch (err) {
    body.innerHTML = `<div class="muted">불러오기 실패: ${escapeHtml(err.message)}</div>`;
  }
}

// 팝업 안에서 닉네임·계약 상태·지역·메모·유튜브 링크(치지직 제외)를 바로 고칠 수 있게 한다.
let modalEditInitial = null;

function modalEditValues() {
  const regionEl = document.getElementById('modalEditRegion');
  return {
    name: document.getElementById('modalEditName').value.trim(),
    joinedAt: document.getElementById('modalEditJoinedAt').value,
    status: document.getElementById('modalEditStatus').value,
    memo: document.getElementById('modalEditMemo').value,
    ...(document.getElementById('modalEditYoutubeHref') ? { youtubeHref: document.getElementById('modalEditYoutubeHref').value.trim() } : {}),
    ...(regionEl ? { region: regionEl.value } : {}),
  };
}

function modalEditDirty() {
  if (!modalEditInitial || !document.getElementById('modalEditStatus')) return false;
  return JSON.stringify(modalEditValues()) !== JSON.stringify(modalEditInitial);
}

function renderModalEditForm(row) {
  const el = document.getElementById('recordsModalEdit');
  el.innerHTML = `
    <div class="actions" style="margin-bottom:8px">
      ${row.platform === 'youtube' ? '' : '<button id="modalCollectOneBtn">지난달 집계 실행</button>'}
      ${row.platform === 'naverchzzk' ? '' : '<button id="modalCollectYoutubeBtn" class="secondary">' + youtubeCollectOneLabel() + '</button>'}
    </div>
    <div class="row">
      <div style="flex:0 0 160px">
        <label class="muted">닉네임</label>
        <input id="modalEditName" value="${escapeHtml(row.name || '')}" />
      </div>
      <div style="flex:0 0 150px">
        <label class="muted">추가일</label>
        <input id="modalEditJoinedAt" type="date" value="${escapeHtml(row.joined_at || '')}" />
      </div>
      <div style="flex:0 0 140px">
        <label class="muted">계약 상태</label>
        <select id="modalEditStatus">
          ${['크리에이터', '파트너']
            .map((v) => `<option value="${v}" ${row.status === v ? 'selected' : ''}>${v}</option>`)
            .join('')}
        </select>
      </div>
      ${
        hasRegions(row.platform)
          ? `<div style="flex:0 0 120px">
        <label class="muted">지역</label>
        <select id="modalEditRegion">
          ${REGIONS
            .map((r) => `<option value="${r}" ${row.region === r ? 'selected' : ''}>${r}</option>`)
            .join('')}
        </select>
      </div>`
          : ''
      }
      ${
        row.platform === 'naverchzzk'
          ? ''
          : `<div style="flex:2">
        <label class="muted">유튜브 링크</label>
        <input id="modalEditYoutubeHref" value="${escapeHtml(row.youtube_href || '')}" placeholder="https://www.youtube.com/@handle" />
      </div>`
      }
    </div>
    <div class="row">
      <div>
        <label class="muted">메모</label>
        <textarea id="modalEditMemo" rows="2">${escapeHtml(row.memo || '')}</textarea>
      </div>
    </div>
    <div class="actions">
      <button id="modalSaveBtn">저장</button>
      <span id="modalSaveState" class="muted"></span>
    </div>`;
  modalEditInitial = modalEditValues();
  const stateEl = document.getElementById('modalSaveState');
  el.oninput = el.onchange = () => {
    stateEl.textContent = modalEditDirty() ? '저장하지 않은 변경 사항이 있습니다.' : '';
  };
  document.getElementById('modalSaveBtn').addEventListener('click', () => saveFromModal(row.streamer_id));
  const afterCollect = () => refreshAfterModalCollect(row.streamer_id);
  document.getElementById('modalCollectOneBtn')?.addEventListener('click', () => collectOne(row.streamer_id, 'modalCollectOneBtn', afterCollect));
  document.getElementById('modalCollectYoutubeBtn')?.addEventListener('click', () => collectYoutube(row.streamer_id, 'modalCollectYoutubeBtn', afterCollect));
  applyAgentLock();
}

// 팝업에서 집계가 끝나면 팝업의 월별 기록과 전체 현황 표를 새 값으로 바꾼다.
async function refreshAfterModalCollect(streamerId) {
  const modal = document.getElementById('recordsModal');
  try {
    const data = await api(`/api/overview?${platformQuery()}`);
    overviewRows = data.rows;
    renderOverviewTable();
    if (modal.style.display === 'none') return;
    const row = overviewRows.find((r) => r.streamer_id === streamerId);
    const records = await api(`/api/streamers/${streamerId}/records`);
    if (row && modal.style.display !== 'none') document.getElementById('recordsModalBody').innerHTML = recordsTableHtml(row, records);
  } catch (err) {
    toast('새로고침 실패: ' + err.message, 6000);
  }
}

async function saveFromModal(streamerId) {
  const btn = document.getElementById('modalSaveBtn');
  const values = modalEditValues();
  if (!values.name) {
    toast('닉네임을 입력해주세요.');
    return;
  }
  btn.disabled = true;
  try {
    const updated = await api(`/api/streamers/${streamerId}`, { method: 'PUT', body: JSON.stringify(values) });
    const regionMoved = values.region !== undefined && values.region !== currentRegion;
    // 전체 현황 표의 해당 행을 바로 갱신한다(지역을 옮기면 이 지역 표에서는 빠진다).
    if (regionMoved) {
      overviewRows = overviewRows.filter((r) => r.streamer_id !== streamerId);
    } else {
      const row = overviewRows.find((r) => r.streamer_id === streamerId);
      if (row) Object.assign(row, { name: updated.name, joined_at: updated.joined_at, status: updated.status, memo: updated.memo, youtube_href: updated.youtube_href, region: updated.region });
    }
    renderOverviewTable();
    document.getElementById('recordsModalTitle').textContent = updated.name;
    modalEditInitial = values;
    document.getElementById('modalSaveState').textContent = '';
    const row = overviewRows.find((r) => r.streamer_id === streamerId);
    if (row) {
      document.getElementById('recordsModalSub').innerHTML =
        `${escapeHtml(row.platform || '')}${row.region ? ' · ' + escapeHtml(row.region) : ''} · <span class="badge">${escapeHtml(row.status)}</span>`;
    }
    // 스트리머 관리 탭 목록·상세 화면도 맞춰 둔다
    loadStreamers()
      .then(() => {
        if (selectedId === streamerId && streamers.some((s) => s.id === streamerId)) selectStreamer(streamerId);
      })
      .catch(() => {});
    if (regionMoved) {
      closeRecordsModal(true);
      toast(`저장되었습니다. ${values.region} 지역으로 옮겼습니다.`);
    } else {
      toast('저장되었습니다.');
    }
  } catch (err) {
    toast(`저장 실패: ${err.message}`, 6000);
  } finally {
    btn.disabled = false;
  }
}

function closeRecordsModal(force) {
  const modal = document.getElementById('recordsModal');
  if (modal.style.display === 'none') return;
  if (force !== true && modalEditDirty() && !confirm('저장하지 않은 변경 사항이 있습니다. 닫을까요?')) return;
  modal.style.display = 'none';
  modalEditInitial = null;
}

document.getElementById('recordsModalClose').addEventListener('click', closeRecordsModal);
document.getElementById('recordsModal').addEventListener('click', (e) => {
  if (e.target.id === 'recordsModal') closeRecordsModal(); // 바깥 어두운 영역 클릭
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeRecordsModal();
});

document.querySelectorAll('#overviewTable th.sortable').forEach((th) => {
  th.addEventListener('click', () => {
    if (overviewSortKey === th.dataset.key) {
      overviewSortDir = overviewSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      overviewSortKey = th.dataset.key;
      overviewSortDir = 'asc';
    }
    renderOverviewTable();
  });
});

document.getElementById('exportOverviewCsvBtn').addEventListener('click', () => {
  const isTwitch = currentPlatform === 'twitch';
  const ytKR = currentPlatform === 'youtube' && currentRegion === 'KR';
  downloadCsv('스트리머_전체현황.csv', overviewSortedRows, [
    ['name', '이름'],
    ['status', '상태'],
    ['joined_at', '추가일'],
    ...(ytKR
      ? []
      : [
          ['broadcast_hours', 'ER방송시간'],
          ['total_hours', '총방송시간'],
          ...(isTwitch ? [] : [['er_avg_viewers', 'ER평균시청자']]),
          ['avg_viewers', isTwitch ? '평균시청자' : '총평균시청자'],
          ['max_viewers', '최대시청자'],
        ]),
    ...(isTwitch ? [['follower_gain', '팔로워증감'], ['stream_count', 'ER방송횟수']] : []),
    ...(currentPlatform === 'naverchzzk' ? [] : [['yt_video_count', '유튜브롱폼수'], ['yt_avg_views', '롱폼평균조회수(상위4개)'], ['yt_shorts_count', '쇼츠수'], ['yt_shorts_avg_views', '쇼츠평균조회수(전체)']]),
    ['collected_at', '수집시각'],
  ]);
});

// ---- 정리 대상 탭 (치지직·유튜브 KR) ----
// 2027년 1월 한 번 하는 정리: 2026년 10~12월 중 기준 충족한 달이 1번 이하면 크리에이터는 탈퇴,
// 파트너는 크리에이터 기준도 1번 이하면 탈퇴·아니면 강등. 10월 이후 가입자는 가입한 달부터 따로 본다.
// 판정만 보여 주고, 실제 강등·삭제는 하지 않는다.
const CLEANUP_MONTHS = ['2026-10', '2026-11', '2026-12'];
const CLEANUP_NEW_FROM = '2026-10-01';
let cleanupRows = [];

function cleanupAvailable() {
  return currentPlatform === 'naverchzzk' || (currentPlatform === 'youtube' && currentRegion === 'KR');
}

function updateCleanupTabVisibility() {
  const btn = document.getElementById('cleanupTabBtn');
  const show = cleanupAvailable();
  btn.style.display = show ? '' : 'none';
  if (!show && btn.classList.contains('active')) {
    btn.classList.remove('active');
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.querySelector('.tab-btn[data-tab="manage"]').classList.add('active');
    document.getElementById('manageView').classList.add('active');
  }
}

// 한 달 기록을 기준에 대 본다: 'pass' | 'fail' | 'unknown'(집계 안 됐거나 판단에 필요한 값이 비어 있음)
function cleanupMonthResult(r, grade) {
  if (currentPlatform === 'naverchzzk') {
    const minViewers = grade === '파트너' ? 100 : 30;
    if (!r || r.broadcast_hours == null) return 'unknown';
    if (r.broadcast_hours < 30) return 'fail';
    if (r.er_avg_viewers == null) return 'unknown';
    return r.er_avg_viewers >= minViewers ? 'pass' : 'fail';
  }
  // 유튜브: 롱폼 4개 이상, 또는 롱폼 2~3개 + 모자란 롱폼 1개당 쇼츠 3개. 조회수는 롱폼 상위 4개 평균으로 본다.
  const minViews = grade === '파트너' ? 5000 : 1000;
  if (!r || r.yt_video_count == null) return 'unknown';
  const lf = r.yt_video_count;
  if (lf < YT_MIN_LONGFORM) return 'fail';
  if (lf < 4) {
    if (r.yt_shorts_count == null) return 'unknown'; // 쇼츠 집계 전에 모은 기록
    if (r.yt_shorts_count < (4 - lf) * YT_SHORTS_PER_LONGFORM) return 'fail';
  }
  if (r.yt_avg_views == null) return 'unknown';
  return r.yt_avg_views >= minViews ? 'pass' : 'fail';
}
const YT_MIN_LONGFORM = 2;
const YT_SHORTS_PER_LONGFORM = 3;

function cleanupMonthDetail(r) {
  if (!r || !r.collected_at) return '집계 안 됨';
  if (currentPlatform === 'naverchzzk') {
    return `ER ${r.broadcast_hours ?? '-'}시간 · ER 평균 ${r.er_avg_viewers ?? '-'}명`;
  }
  return `롱폼 ${r.yt_video_count ?? '-'}개 · 상위 4개 평균 ${r.yt_avg_views != null ? r.yt_avg_views.toLocaleString('ko-KR') : '-'}회 · 쇼츠 ${r.yt_shorts_count ?? '-'}개`;
}

function cleanupCount(results) {
  return {
    pass: results.filter((x) => x === 'pass').length,
    unknown: results.filter((x) => x === 'unknown').length,
  };
}

// 3개월 중 2번 이상 충족하면 유지. 미집계 달을 다 충족으로 쳐도 2번이 안 되면 확정, 아니면 결과 대기.
function cleanupVerdict(row) {
  if (row.isNew) {
    const c = row.creatorCount;
    return { key: 'review', text: `별도 검토 (가입 후 ${row.eligible}개월 중 ${c.pass}번 충족${c.unknown ? `, 미집계 ${c.unknown}` : ''})`, cls: 'verdict-wait', rank: 3 };
  }
  const c = row.creatorCount;
  if (row.status === '파트너') {
    const p = row.partnerCount;
    if (p.pass >= 2) return { key: 'keep', text: '유지', cls: 'verdict-keep', rank: 4 };
    if (p.pass + p.unknown >= 2) return { key: 'wait', text: '미집계 달 결과 대기', cls: 'verdict-wait', rank: 2 };
    if (c.pass >= 2) return { key: 'demote', text: '강등 (→ 크리에이터)', cls: 'verdict-demote', rank: 1 };
    if (c.pass + c.unknown >= 2) return { key: 'demote-wait', text: '강등 확정 · 탈퇴 여부는 미집계 달 결과 대기', cls: 'verdict-demote', rank: 1 };
    return { key: 'out', text: '탈퇴', cls: 'verdict-out', rank: 0 };
  }
  if (row.status !== '크리에이터') return { key: 'na', text: '판정 대상 아님', cls: 'verdict-wait', rank: 5 };
  if (c.pass >= 2) return { key: 'keep', text: '유지', cls: 'verdict-keep', rank: 4 };
  if (c.pass + c.unknown >= 2) return { key: 'wait', text: '미집계 달 결과 대기', cls: 'verdict-wait', rank: 2 };
  return { key: 'out', text: '탈퇴', cls: 'verdict-out', rank: 0 };
}

async function loadCleanup() {
  if (!cleanupAvailable()) return;
  document.getElementById('cleanupCriteria').innerHTML = overviewCriteriaHtml();
  document.getElementById('cleanupSummary').textContent = '불러오는 중...';
  const months = await Promise.all(CLEANUP_MONTHS.map((m) => api(`/api/overview?${platformQuery()}&yearMonth=${m}`)));
  const byId = new Map();
  months.forEach((data, i) => {
    for (const r of data.rows) {
      if (!byId.has(r.streamer_id)) {
        byId.set(r.streamer_id, { id: r.streamer_id, name: r.name, status: r.status, joined_at: r.joined_at, records: {} });
      }
      byId.get(r.streamer_id).records[CLEANUP_MONTHS[i]] = r.year_month ? r : null;
    }
  });
  cleanupRows = [...byId.values()].map((s) => {
    const joinedMonth = s.joined_at ? s.joined_at.slice(0, 7) : null;
    const isNew = !!(s.joined_at && s.joined_at >= CLEANUP_NEW_FROM);
    const monthInfo = CLEANUP_MONTHS.map((m) => {
      const r = s.records[m];
      if (isNew && joinedMonth && m < joinedMonth) return { month: m, beforeJoin: true };
      return {
        month: m,
        creator: cleanupMonthResult(r, '크리에이터'),
        partner: cleanupMonthResult(r, '파트너'),
        detail: cleanupMonthDetail(r),
      };
    });
    const counted = monthInfo.filter((x) => !x.beforeJoin);
    const row = {
      ...s,
      isNew,
      monthInfo,
      eligible: counted.length,
      creatorCount: cleanupCount(counted.map((x) => x.creator)),
      partnerCount: cleanupCount(counted.map((x) => x.partner)),
    };
    row.verdict = cleanupVerdict(row);
    return row;
  });
  renderCleanup();
}

function cleanupMark(row, x) {
  if (x.beforeJoin) return { icon: '가입 전', text: '가입 전' };
  if (row.status === '파트너') {
    if (x.partner === 'pass') return { icon: '✅', text: '충족' };
    if (x.creator === 'pass') return { icon: '🟡', text: '크리에이터 기준만 충족' };
    if (x.creator === 'unknown' || x.partner === 'unknown') return { icon: '⏳', text: '미집계' };
    return { icon: '❌', text: '미충족' };
  }
  if (x.creator === 'pass') return { icon: '✅', text: '충족' };
  if (x.creator === 'unknown') return { icon: '⏳', text: '미집계' };
  return { icon: '❌', text: '미충족' };
}

function cleanupCellHtml(row, x) {
  if (x.beforeJoin) return '<td class="mcell muted">가입 전</td>';
  return `<td class="mcell" title="${escapeHtml(x.detail)}">${cleanupMark(row, x).icon}</td>`;
}

function cleanupMetText(row) {
  const cnt = row.status === '파트너' && !row.isNew ? row.partnerCount : row.creatorCount;
  return `${cnt.pass}/${row.eligible}${cnt.unknown ? ` (미집계 ${cnt.unknown})` : ''}`;
}

function cleanupRowHtml(row) {
  return `<tr>
    <td>${escapeHtml(row.name)}</td>
    <td><span class="badge">${escapeHtml(row.status)}</span></td>
    <td class="nowrap">${row.joined_at ? escapeHtml(row.joined_at) : '<span class="muted">-</span>'}</td>
    ${row.monthInfo.map((x) => cleanupCellHtml(row, x)).join('')}
    <td class="nowrap">${escapeHtml(cleanupMetText(row))}</td>
    <td class="${row.verdict.cls}">${escapeHtml(row.verdict.text)}</td>
  </tr>`;
}

function cleanupSorted(rows) {
  return [...rows].sort((a, b) => a.verdict.rank - b.verdict.rank || String(a.name).localeCompare(String(b.name), 'ko'));
}

function renderCleanup() {
  const existing = cleanupSorted(cleanupRows.filter((r) => !r.isNew));
  const fresh = cleanupSorted(cleanupRows.filter((r) => r.isNew));
  const count = (k) => existing.filter((r) => r.verdict.key === k).length;
  document.getElementById('cleanupSummary').innerHTML =
    `기존 ${existing.length}명: <span class="verdict-out">탈퇴 ${count('out')}</span> · ` +
    `<span class="verdict-demote">강등 ${count('demote') + count('demote-wait')}</span> · ` +
    `<span class="verdict-wait">결과 대기 ${count('wait')}</span> · ` +
    `<span class="verdict-keep">유지 ${count('keep')}</span> / 신규 ${fresh.length}명`;
  document.getElementById('cleanupBody').innerHTML = existing.length
    ? existing.map(cleanupRowHtml).join('')
    : '<tr><td colspan="8" class="muted">대상이 없습니다.</td></tr>';
  document.getElementById('cleanupNewBody').innerHTML = fresh.length
    ? fresh.map(cleanupRowHtml).join('')
    : '<tr><td colspan="8" class="muted">대상이 없습니다.</td></tr>';
}

document.getElementById('exportCleanupCsvBtn').addEventListener('click', () => {
  const cellText = (row, x) => (x.beforeJoin ? '가입 전' : `${cleanupMark(row, x).text} (${x.detail})`);
  const ordered = [...cleanupSorted(cleanupRows.filter((r) => !r.isNew)), ...cleanupSorted(cleanupRows.filter((r) => r.isNew))];
  const rows = ordered.map((row) => ({
    group: row.isNew ? '신규' : '기존',
    name: row.name,
    status: row.status,
    joined_at: row.joined_at,
    m10: cellText(row, row.monthInfo[0]),
    m11: cellText(row, row.monthInfo[1]),
    m12: cellText(row, row.monthInfo[2]),
    met: cleanupMetText(row),
    verdict: row.verdict.text,
  }));
  downloadCsv('정리대상_2026-10_12.csv', rows, [
    ['group', '구분'],
    ['name', '이름'],
    ['status', '상태'],
    ['joined_at', '추가일'],
    ['m10', '10월'],
    ['m11', '11월'],
    ['m12', '12월'],
    ['met', '충족'],
    ['verdict', '판정'],
  ]);
});

// ---- 스트리머 심사 탭 (치지직 전용) ----
let screeningCandidates = [];
let screeningBulkResults = [];
let screeningManageMode = false;
let checkedScreeningIds = new Set();

async function loadScreening() {
  screeningCandidates = await api('/api/screening');
  renderScreeningTable();
}

function renderScreeningTable() {
  const el = document.getElementById('screeningBody');
  document.getElementById('screeningCheckboxHeader').innerHTML = screeningManageMode
    ? '<input type="checkbox" id="screeningCheckAll" />'
    : '';

  if (screeningCandidates.length === 0) {
    el.innerHTML = '<tr><td colspan="7" class="muted">심사 대상이 없습니다. 왼쪽에서 이름을 입력해 추가해주세요.</td></tr>';
    return;
  }

  el.innerHTML = screeningCandidates
    .map((c) => {
      const rowClass = c.result === 'fail' || c.result === 'error' ? 'screening-fail' : c.result === 'pending' ? 'screening-pending' : c.result === 'pass' ? 'screening-pass' : '';
      const resultLabel = { pending: '대기중', fail: '기준 미달', error: '집계 실패', pass: '통과' }[c.result] || c.result;
      return `<tr class="${rowClass}">
        <td>${screeningManageMode ? `<input type="checkbox" class="screening-check" data-id="${c.id}" ${checkedScreeningIds.has(c.id) ? 'checked' : ''} />` : ''}</td>
        <td>${escapeHtml(c.name)}</td>
        <td>${c.broadcast_hours ?? '-'}${c.broadcast_hours != null ? ' 시간' : ''}</td>
        <td>${c.avg_viewers ?? '-'}${c.avg_viewers != null ? ' 명' : ''}</td>
        <td>${c.max_viewers ?? '-'}${c.max_viewers != null ? ' 명' : ''}</td>
        <td>${resultLabel}</td>
        <td class="muted">${c.collected_at ? escapeHtml(formatKst(c.collected_at)) : '-'}</td>
      </tr>`;
    })
    .join('');

  if (screeningManageMode) {
    el.querySelectorAll('.screening-check').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = Number(cb.dataset.id);
        if (cb.checked) checkedScreeningIds.add(id);
        else checkedScreeningIds.delete(id);
      });
    });
    const checkAll = document.getElementById('screeningCheckAll');
    if (checkAll) {
      checkAll.addEventListener('change', () => {
        checkedScreeningIds = checkAll.checked ? new Set(screeningCandidates.map((c) => c.id)) : new Set();
        renderScreeningTable();
      });
    }
  }
}

document.getElementById('screeningManageBtn').addEventListener('click', () => {
  screeningManageMode = !screeningManageMode;
  checkedScreeningIds.clear();
  document.getElementById('screeningManageBtn').textContent = screeningManageMode ? '완료' : '관리';
  document.getElementById('screeningDeleteBar').style.display = screeningManageMode ? 'block' : 'none';
  renderScreeningTable();
});

document.getElementById('screeningDeleteSelectedBtn').addEventListener('click', async () => {
  if (checkedScreeningIds.size === 0) {
    toast('삭제할 항목을 선택해주세요.');
    return;
  }
  if (!confirm(`선택한 ${checkedScreeningIds.size}건을 심사 명단에서 삭제하시겠습니까?`)) return;
  await api('/api/screening/bulk-delete', { method: 'POST', body: JSON.stringify({ ids: [...checkedScreeningIds] }) });
  toast(`${checkedScreeningIds.size}건 삭제되었습니다.`);
  exitScreeningManageMode();
  await loadScreening();
});

function exitScreeningManageMode() {
  screeningManageMode = false;
  checkedScreeningIds.clear();
  document.getElementById('screeningManageBtn').textContent = '관리';
  document.getElementById('screeningDeleteBar').style.display = 'none';
}

// 심사 결과를 보고 사람이 고른 사람만 정식 스트리머로 옮긴다(자동 추가 없음).
document.getElementById('screeningPromoteSelectedBtn').addEventListener('click', async () => {
  if (checkedScreeningIds.size === 0) {
    toast('스트리머로 추가할 사람을 선택해주세요.');
    return;
  }
  const chosen = screeningCandidates.filter((c) => checkedScreeningIds.has(c.id));
  const notPassed = chosen.filter((c) => c.result !== 'pass');
  const names = chosen.map((c) => c.name).slice(0, 15).join(', ') + (chosen.length > 15 ? ` 외 ${chosen.length - 15}명` : '');
  const warn = notPassed.length
    ? `\n\n※ 이 중 ${notPassed.length}명은 '통과'가 아닙니다: ${notPassed.map((c) => c.name).slice(0, 5).join(', ')}${notPassed.length > 5 ? ' 등' : ''}`
    : '';
  if (!confirm(`선택한 ${chosen.length}명을 치지직 스트리머 목록에 크리에이터로 추가하고 심사 명단에서 뺄까요?\n\n${names}${warn}`)) return;
  const btn = document.getElementById('screeningPromoteSelectedBtn');
  btn.disabled = true;
  try {
    const result = await api('/api/screening/promote', { method: 'POST', body: JSON.stringify({ ids: [...checkedScreeningIds] }) });
    const skipPart = result.skipped.length ? ` (이미 등록돼 있어 명단에서만 뺀 ${result.skipped.length}명: ${result.skipped.join(', ')})` : '';
    toast(`${result.added}명을 스트리머 목록에 추가했습니다.${skipPart}`, 7000);
    exitScreeningManageMode();
    await loadScreening();
    await loadStreamers();
    loadChanges().catch(() => {});
  } catch (err) {
    toast('추가 실패: ' + err.message, 6000);
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('screeningCollectAllBtn').addEventListener('click', async () => {
  if (screeningCandidates.length === 0) {
    toast('심사 명단이 비어 있습니다.');
    return;
  }
  const btn = document.getElementById('screeningCollectAllBtn');
  btn.disabled = true;
  btn.textContent = '집계 요청 중...';
  const beforeCount = screeningCandidates.length;
  try {
    const { jobId } = await api('/api/screening/collect-all', { method: 'POST' });
    btn.textContent = 'PC에서 처리 중... (인원 수에 따라 최대 60분 소요)';
    const results = await pollJob(jobId, { timeoutMs: 60 * 60 * 1000 });
    const passCount = results.filter((r) => r.ok && r.broadcastHours >= 30 && r.avgViewers >= 30).length;
    const failCount = results.filter((r) => r.ok && !(r.broadcastHours >= 30 && r.avgViewers >= 30)).length;
    const errorCount = results.filter((r) => !r.ok).length;
    toast(
      `집계 완료: 통과 ${passCount}건 / 기준 미달 ${failCount}건${errorCount ? ` / 실패 ${errorCount}건` : ''}` +
        (passCount ? ' — 통과자는 관리 → "선택 스트리머로 추가"로 옮겨주세요.' : ''),
      10000
    );
    await loadScreening();
  } catch (err) {
    toast('집계 실패: ' + err.message, 8000);
  } finally {
    btn.disabled = false;
    btn.textContent = '지난달 활동 집계';
  }
});

function isScreeningLink(text) {
  return /^https?:\/\/|chzzk\.naver\.com|youtube\.com|youtu\.be/i.test(text);
}

function renderScreeningBulkReview() {
  const el = document.getElementById('screeningBulkReview');
  el.innerHTML = screeningBulkResults
    .map((r, i) => {
      if (r.status === 'pending') {
        return `<div class="bulk-row">${escapeHtml(r.name)} — <span class="muted">대기 중...</span></div>`;
      }
      if (r.status === 'error') {
        return `<div class="bulk-row muted">${escapeHtml(r.name)} — 검색 실패: ${escapeHtml(r.error)}</div>`;
      }
      return `
        <div class="bulk-row">
          <label>
            <input type="checkbox" class="screening-bulk-include" data-idx="${i}" ${r.include === false ? '' : 'checked'} />
            <strong>${escapeHtml(r.name)}</strong>
          </label>
          <select class="screening-bulk-candidate-select" data-idx="${i}">
            ${r.candidates
              .map((c, ci) => `<option value="${ci}" ${ci === r.chosenIdx ? 'selected' : ''}>${escapeHtml(c.text)}</option>`)
              .join('')}
          </select>
        </div>`;
    })
    .join('');

  el.querySelectorAll('.screening-bulk-include').forEach((cb) => {
    cb.addEventListener('change', () => {
      screeningBulkResults[Number(cb.dataset.idx)].include = cb.checked;
    });
  });
  el.querySelectorAll('.screening-bulk-candidate-select').forEach((sel) => {
    sel.addEventListener('change', () => {
      screeningBulkResults[Number(sel.dataset.idx)].chosenIdx = Number(sel.value);
    });
  });
}

document.getElementById('screeningBulkSearchBtn').addEventListener('click', async () => {
  const names = document
    .getElementById('screeningBulkNames')
    .value.split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (names.length === 0) {
    toast('이름이나 치지직 링크를 한 줄에 하나씩 입력해주세요.');
    return;
  }
  const btn = document.getElementById('screeningBulkSearchBtn');
  btn.disabled = true;
  document.getElementById('screeningBulkConfirmBtn').style.display = 'none';
  screeningBulkResults = names.map((name) => ({ name, status: 'pending' }));
  renderScreeningBulkReview();

  for (let i = 0; i < names.length; i++) {
    document.getElementById('screeningBulkProgress').textContent = `PC에서 검색 중... (${i + 1}/${names.length})`;
    try {
      if (isScreeningLink(names[i])) {
        // 링크는 이름 검색 없이(치지직만 받고, 그 외 링크는 서버가 안내 문구로 거절) 링크에서 바로 채널을 찾는다.
        const ch = await api('/api/screening/resolve-link', { method: 'POST', body: JSON.stringify({ link: names[i] }) });
        screeningBulkResults[i] = {
          name: ch.name,
          status: 'ok',
          candidates: [{ href: ch.href, text: `${ch.name} (치지직 링크)` }],
          chosenIdx: 0,
        };
        renderScreeningBulkReview();
        continue;
      }
      const { jobId } = await api('/api/search-jobs', { method: 'POST', body: JSON.stringify({ name: names[i] }) });
      const result = await pollJob(jobId);
      screeningBulkResults[i] = { name: names[i], status: 'ok', candidates: result.allCandidates, chosenIdx: 0 };
    } catch (err) {
      screeningBulkResults[i] = { name: names[i], status: 'error', error: err.message };
    }
    renderScreeningBulkReview();
  }

  document.getElementById('screeningBulkProgress').textContent = `검색 완료: 총 ${names.length}건`;
  btn.disabled = false;
  if (screeningBulkResults.some((r) => r.status === 'ok')) {
    document.getElementById('screeningBulkConfirmBtn').style.display = 'block';
  }
});

document.getElementById('screeningBulkConfirmBtn').addEventListener('click', async () => {
  const toAdd = screeningBulkResults.filter((r) => r.status === 'ok' && r.include !== false);
  if (toAdd.length === 0) {
    toast('추가할 항목이 없습니다.');
    return;
  }
  const btn = document.getElementById('screeningBulkConfirmBtn');
  btn.disabled = true;
  btn.textContent = '추가 중...';
  const candidates = toAdd.map((r) => {
    const chosen = r.candidates[r.chosenIdx];
    const match = chosen.href.match(/\/channel\/([^/]+)\/([^/?]+)/);
    return { name: r.name, platform: match[1], channelId: match[2], href: chosen.href };
  });
  try {
    const result = await api('/api/screening', { method: 'POST', body: JSON.stringify({ candidates }) });
    const dupPart = result.skipped ? ` (이미 등록/심사 중이라 제외된 ${result.skipped}건 포함)` : '';
    toast(`${result.count}건 심사 명단에 추가되었습니다.${dupPart}`, 6000);
    document.getElementById('screeningBulkNames').value = '';
    screeningBulkResults = [];
    renderScreeningBulkReview();
    btn.style.display = 'none';
    await loadScreening();
  } catch (err) {
    toast('추가 실패: ' + err.message, 6000);
  } finally {
    btn.disabled = false;
    btn.textContent = '심사 명단에 추가';
  }
});

document.getElementById('screeningTabBtn').style.display = currentPlatform === 'naverchzzk' ? '' : 'none';
updateCleanupTabVisibility();
updateCollectAllBtnLabel();
loadStreamers();
