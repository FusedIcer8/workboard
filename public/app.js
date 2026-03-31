// --- State ---
let tasks = [];
let editingId = null;
let agentRegistry = [];
let currentHistoryPage = 1;

// --- API ---
async function api(method, path, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(`/api${path}`, opts);
  return res.json();
}

// --- Tab Navigation ---
function switchTab(tab) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  document.querySelector(`[data-tab="${tab}"]`).classList.add('active');
  document.getElementById(`tab-${tab}`).classList.add('active');

  if (tab === 'agents') loadAgents();
  if (tab === 'history') loadHistory();
}

// --- Time helpers ---
function timeAgo(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function shortTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

function duration(startIso, endIso) {
  if (!startIso) return '-';
  const start = new Date(startIso).getTime();
  const end = endIso ? new Date(endIso).getTime() : Date.now();
  const secs = Math.floor((end - start) / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

// --- Escaping ---
function esc(s) {
  if (!s) return '';
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

// --- Agent icon map ---
const ICON_MAP = {
  clipboard: '\u{1F4CB}', sitemap: '\u{1F3D7}', vial: '\u{1F9EA}', search: '\u{1F50D}',
  shield: '\u{1F6E1}', wrench: '\u{1F527}', globe: '\u{1F310}', broom: '\u{1F9F9}',
  book: '\u{1F4D6}', inbox: '\u{1F4E5}', sync: '\u{1F504}', sliders: '\u{2699}',
  code: '\u{1F4BB}', database: '\u{1F5C4}', palette: '\u{1F3A8}', spider: '\u{1F578}',
};

// ============================================================
// BOARD TAB
// ============================================================

function renderCard(task) {
  const tags = (task.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('');
  const dir = task.workingDir ? `<span class="card-dir" title="${esc(task.workingDir)}">${esc(task.workingDir)}</span>` : '';
  const agent = task.agent ? `<span class="card-agent">${esc(task.agent)}</span>` : '';
  const runBtn = task.status === 'queued'
    ? `<button class="btn btn-run-sm btn-sm" onclick="event.stopPropagation(); startTask('${task.id}')" title="Run now">Run</button>`
    : '';

  // Enhanced in-progress card with runtime info
  if (task.status === 'in_progress') {
    const elapsed = duration(task.startedAt, null);
    const shortDir = task.workingDir ? task.workingDir.split('/').slice(-2).join('/') : '';
    const rt = task.runtime || {};
    const host = rt.hostname || 'unknown';
    const platform = rt.platform || '';
    const user = rt.user || '';
    const pid = rt.pid || '';
    const cpus = rt.cpus || '';
    const mem = rt.memGB || '';
    return `
      <div class="card card-active" onclick="showDetail('${task.id}')">
        <div class="card-active-bar"></div>
        <div class="card-title">
          <span>${esc(task.title)}</span>
          <div style="display:flex;gap:4px;align-items:center">
            <button class="btn btn-danger btn-sm" onclick="event.stopPropagation(); stopTask('${task.id}')" title="Stop">Stop</button>
            <span class="priority-badge priority-${task.priority}">${task.priority}</span>
          </div>
        </div>
        <div class="card-active-agent">
          <span class="card-active-dot"></span>
          <span class="card-agent">${esc(task.agent || 'unassigned')}</span>
          <span class="card-elapsed">${elapsed}</span>
        </div>
        <div class="card-runtime">
          <span class="runtime-host" title="${esc(platform)}">${esc(host)}</span>
          ${user ? `<span class="runtime-user">${esc(user)}</span>` : ''}
          ${pid ? `<span class="runtime-pid">PID ${pid}</span>` : ''}
        </div>
        ${task.workingDir ? `<div class="card-active-dir" title="${esc(task.workingDir)}">${esc(shortDir)}</div>` : ''}
        ${cpus || mem ? `<div class="card-runtime-hw">${cpus ? `${cpus} cores` : ''}${cpus && mem ? ' · ' : ''}${mem ? `${mem}GB RAM` : ''}</div>` : ''}
        <div class="card-meta">
          ${tags}
        </div>
      </div>
    `;
  }

  // Awaiting input card
  if (task.status === 'awaiting_input') {
    const question = task.inputRequest?.question || 'Agent needs your input';
    return `
      <div class="card card-awaiting" onclick="openRespond('${task.id}')">
        <div class="card-awaiting-bar"></div>
        <div class="card-title">
          <span>${esc(task.title)}</span>
          <span class="priority-badge priority-${task.priority}">${task.priority}</span>
        </div>
        <div class="card-awaiting-question">${esc(question)}</div>
        <div style="display:flex;justify-content:space-between;align-items:center">
          ${agent}
          <button class="card-respond-btn" onclick="event.stopPropagation(); openRespond('${task.id}')">Respond</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="card" onclick="showDetail('${task.id}')">
      <div class="card-title">
        <span>${esc(task.title)}</span>
        <div style="display:flex;gap:4px;align-items:center">
          ${runBtn}
          <span class="priority-badge priority-${task.priority}">${task.priority}</span>
        </div>
      </div>
      <div class="card-meta">
        ${agent}
        <span>${timeAgo(task.createdAt)}</span>
        ${dir}
        ${tags}
      </div>
    </div>
  `;
}

function renderBoard() {
  const buckets = { queued: [], in_progress: [], awaiting_input: [], completed: [], failed: [] };
  for (const t of tasks) {
    (buckets[t.status] || buckets.queued).push(t);
  }

  const prio = { critical: 0, high: 1, medium: 2, low: 3 };
  for (const key of Object.keys(buckets)) {
    buckets[key].sort((a, b) => {
      const pa = prio[a.priority] ?? 2, pb = prio[b.priority] ?? 2;
      if (pa !== pb) return pa - pb;
      return new Date(a.createdAt) - new Date(b.createdAt);
    });
  }

  for (const [status, list] of Object.entries(buckets)) {
    const el = document.getElementById(`list-${status}`);
    if (el) el.innerHTML = list.map(renderCard).join('');
    const count = document.getElementById(`count-${status}`);
    if (count) count.textContent = list.length;
  }
}

function renderStats() {
  const s = { queued: 0, in_progress: 0, awaiting_input: 0, completed: 0, failed: 0 };
  tasks.forEach(t => s[t.status] = (s[t.status] || 0) + 1);
  document.getElementById('stats').innerHTML = `
    <span>Total: ${tasks.length}</span>
    <span>Queue: ${s.queued}</span>
    <span>Active: ${s.in_progress}</span>
    ${s.awaiting_input ? `<span style="color:var(--orange)">Needs Input: ${s.awaiting_input}</span>` : ''}
    <span>Done: ${s.completed}</span>
    ${s.failed ? `<span style="color:var(--red)">Failed: ${s.failed}</span>` : ''}
  `;
}

async function renderActivity() {
  const logs = await api('GET', '/activity?limit=50');
  const el = document.getElementById('activity-log');
  if (!logs.length) {
    el.innerHTML = '<div class="log-entry"><span class="log-detail">No activity yet</span></div>';
    return;
  }
  el.innerHTML = logs.map(l => `
    <div class="log-entry">
      <span class="log-time">${shortTime(l.timestamp)}</span>
      <span class="log-action ${l.action}">${l.action.replace(/_/g, ' ')}</span>
      <span class="log-detail">${esc(l.details?.title || l.details?.agentName || l.details?.message || l.details?.error || '')}</span>
    </div>
  `).join('');
}

// ============================================================
// AGENTS TAB
// ============================================================

async function loadAgents() {
  const [registryData, activeData] = await Promise.all([
    api('GET', '/agents/registry'),
    api('GET', '/agents/active'),
  ]);
  agentRegistry = registryData;
  renderActiveAgents(activeData);
  renderRecentSessions(activeData);
  renderAgentInventory();
}

function renderActiveAgents(data) {
  const el = document.getElementById('active-agents');
  const active = [
    ...(data.sessions || []).map(s => ({
      name: s.name,
      task: s.taskTitle || 'Running',
      startedAt: s.startedAt,
      workingDir: s.workingDir,
    })),
    ...(data.agentTasks || []).map(t => ({
      name: t.agentName,
      task: t.taskTitle,
      startedAt: t.startedAt,
      workingDir: t.workingDir,
    })),
  ];

  // Update badge
  const badge = document.getElementById('active-agent-count');
  if (active.length > 0) {
    badge.textContent = active.length;
    badge.style.display = '';
  } else {
    badge.style.display = 'none';
  }

  if (!active.length) {
    el.innerHTML = '<div class="empty-state">No agents currently running</div>';
    return;
  }

  el.innerHTML = active.map(a => `
    <div class="agent-card-active">
      <div class="agent-name">${esc(a.name)}</div>
      <div class="agent-task">${esc(a.task)}</div>
      <div class="agent-meta">
        <span>Running ${timeAgo(a.startedAt)}</span>
        ${a.workingDir ? `<span style="color:var(--purple);font-family:monospace">${esc(a.workingDir)}</span>` : ''}
      </div>
    </div>
  `).join('');
}

function renderRecentSessions(data) {
  const el = document.getElementById('recent-sessions');
  // Combine sessions + completed agent tasks from task history
  const completedTasks = tasks
    .filter(t => t.agent && (t.status === 'completed' || t.status === 'failed'))
    .sort((a, b) => new Date(b.completedAt || b.updatedAt) - new Date(a.completedAt || a.updatedAt))
    .slice(0, 20)
    .map(t => ({
      name: t.agent,
      status: t.status,
      task: t.title,
      time: t.completedAt || t.updatedAt,
    }));

  const sessions = [
    ...(data.sessions || [])
      .filter(s => s.status !== 'running')
      .map(s => ({
        name: s.name,
        status: s.status,
        task: s.taskTitle || '',
        time: s.completedAt || s.startedAt,
      })),
    ...completedTasks,
  ].sort((a, b) => new Date(b.time) - new Date(a.time)).slice(0, 20);

  if (!sessions.length) {
    el.innerHTML = '<div class="empty-state" style="padding:20px;text-align:center;color:var(--text-muted)">No recent sessions</div>';
    return;
  }

  el.innerHTML = sessions.map(s => `
    <div class="session-entry">
      <span class="session-status ${s.status}"></span>
      <span class="session-name">${esc(s.name)}</span>
      <span class="session-task">${esc(s.task)}</span>
      <span class="session-time">${shortTime(s.time)}</span>
    </div>
  `).join('');
}

function renderAgentInventory() {
  const el = document.getElementById('agent-inventory');
  el.innerHTML = agentRegistry.map(a => `
    <div class="agent-card">
      <div class="agent-icon">${ICON_MAP[a.icon] || '\u{1F916}'}</div>
      <div class="agent-info">
        <div class="name">${esc(a.name)}</div>
        <div class="domain">${esc(a.domain)}</div>
        <div class="desc">${esc(a.description)}</div>
      </div>
    </div>
  `).join('');
}

// Agent dropdown removed — auto-assignment handles this

// ============================================================
// HISTORY TAB
// ============================================================

async function loadHistory() {
  const q = document.getElementById('history-search').value;
  const status = document.getElementById('history-status').value;
  const tag = document.getElementById('history-tag').value;

  let url = `/history?page=${currentHistoryPage}&limit=25`;
  if (q) url += `&q=${encodeURIComponent(q)}`;
  if (status) url += `&status=${status}`;
  if (tag) url += `&tag=${encodeURIComponent(tag)}`;

  const result = await api('GET', url);
  renderHistoryTable(result.tasks);
  renderHistoryPagination(result);
  populateTagFilter();
}

function renderHistoryTable(items) {
  const el = document.getElementById('history-body');
  if (!items.length) {
    el.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:32px">No tasks found</td></tr>';
    return;
  }

  el.innerHTML = items.map(t => `
    <tr onclick="showDetail('${t.id}')">
      <td>
        <span class="status-pill ${t.status}">
          <span class="status-pill-dot"></span>
          ${t.status === 'in_progress' ? 'active' : t.status}
        </span>
      </td>
      <td>${esc(t.title)}</td>
      <td>${t.agent ? `<span class="history-agent">${esc(t.agent)}</span>` : '<span style="color:var(--text-muted)">-</span>'}</td>
      <td><span class="priority-badge priority-${t.priority}">${t.priority}</span></td>
      <td>${(t.tags || []).map(tg => `<span class="tag">${esc(tg)}</span>`).join(' ')}</td>
      <td style="white-space:nowrap">${shortTime(t.createdAt)}</td>
      <td style="white-space:nowrap;color:var(--text-muted)">${duration(t.startedAt, t.completedAt)}</td>
    </tr>
  `).join('');
}

function renderHistoryPagination(result) {
  const el = document.getElementById('history-pagination');
  if (result.pages <= 1) { el.innerHTML = ''; return; }

  let html = '';
  for (let i = 1; i <= result.pages; i++) {
    html += `<button class="page-btn ${i === result.page ? 'active' : ''}" onclick="goToPage(${i})">${i}</button>`;
  }
  el.innerHTML = html;
}

function goToPage(p) {
  currentHistoryPage = p;
  loadHistory();
}

function populateTagFilter() {
  const sel = document.getElementById('history-tag');
  if (sel.options.length > 1) return;
  const allTags = new Set();
  tasks.forEach(t => (t.tags || []).forEach(tg => allTags.add(tg)));
  for (const tag of [...allTags].sort()) {
    const opt = document.createElement('option');
    opt.value = tag;
    opt.textContent = tag;
    sel.appendChild(opt);
  }
}

// ============================================================
// AUTO-AGENT DETECTION
// ============================================================

let autoDetectTimer = null;

function setupAutoDetect() {
  const titleEl = document.getElementById('form-title');
  const promptEl = document.getElementById('form-prompt');

  const handler = () => {
    clearTimeout(autoDetectTimer);
    autoDetectTimer = setTimeout(() => detectAgent(), 400);
  };

  titleEl.addEventListener('input', handler);
  promptEl.addEventListener('input', handler);
}

async function detectAgent() {
  const title = document.getElementById('form-title').value;
  const prompt = document.getElementById('form-prompt').value;
  const display = document.getElementById('auto-agent-display');
  const hidden = document.getElementById('form-agent');

  if (!title && !prompt) {
    display.innerHTML = '<span class="auto-agent-placeholder">Start typing to auto-detect agent...</span>';
    display.classList.remove('matched');
    hidden.value = '';
    return;
  }

  const result = await api('POST', '/agents/auto-assign', { title, prompt });

  if (result.agent) {
    const reg = agentRegistry.find(a => a.name === result.agent);
    const domain = reg ? reg.domain : '';
    display.innerHTML = `
      <span class="auto-agent-dot"></span>
      <span class="auto-agent-name">${esc(result.agent)}</span>
      <span class="auto-agent-domain">${esc(domain)}</span>
    `;
    display.classList.add('matched');
    hidden.value = result.agent;
  } else {
    display.innerHTML = '<span class="auto-agent-placeholder">No matching agent — will be assigned on review</span>';
    display.classList.remove('matched');
    hidden.value = '';
  }
}

// ============================================================
// MODALS
// ============================================================

function openModal(id) {
  editingId = id || null;
  document.getElementById('modal-title').textContent = id ? 'Edit Task' : 'New Task';
  document.getElementById('form-submit').textContent = id ? 'Save Changes' : 'Create Task';

  if (id) {
    const t = tasks.find(t => t.id === id);
    if (!t) return;
    document.getElementById('form-id').value = t.id;
    document.getElementById('form-title').value = t.title;
    document.getElementById('form-prompt').value = t.prompt;
    document.getElementById('form-priority').value = t.priority;
    document.getElementById('form-agent').value = t.agent || '';
    document.getElementById('form-dir').value = t.workingDir || '';
    document.getElementById('form-tags').value = (t.tags || []).join(', ');
    // Show current agent assignment
    if (t.agent) {
      const reg = agentRegistry.find(a => a.name === t.agent);
      const display = document.getElementById('auto-agent-display');
      display.innerHTML = `
        <span class="auto-agent-dot"></span>
        <span class="auto-agent-name">${esc(t.agent)}</span>
        <span class="auto-agent-domain">${reg ? esc(reg.domain) : ''}</span>
      `;
      display.classList.add('matched');
    }
  } else {
    document.getElementById('task-form').reset();
    document.getElementById('form-id').value = '';
    document.getElementById('form-agent').value = '';
    const display = document.getElementById('auto-agent-display');
    display.innerHTML = '<span class="auto-agent-placeholder">Start typing to auto-detect agent...</span>';
    display.classList.remove('matched');
  }
  // Ensure registry loaded for display
  if (agentRegistry.length === 0) {
    api('GET', '/agents/registry').then(r => { agentRegistry = r; });
  }
  document.getElementById('modal-overlay').classList.add('open');
  document.getElementById('form-title').focus();
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
  editingId = null;
}

async function handleSubmit(e) {
  e.preventDefault();
  const body = {
    title: document.getElementById('form-title').value,
    prompt: document.getElementById('form-prompt').value,
    priority: document.getElementById('form-priority').value,
    agent: document.getElementById('form-agent').value || null,
    workingDir: document.getElementById('form-dir').value,
    tags: document.getElementById('form-tags').value.split(',').map(s => s.trim()).filter(Boolean),
  };

  if (editingId) {
    await api('PATCH', `/tasks/${editingId}`, body);
  } else {
    await api('POST', '/tasks', body);
  }

  closeModal();
  await refresh();
}

function showDetail(id) {
  const t = tasks.find(t => t.id === id);
  if (!t) return;

  document.getElementById('detail-title').textContent = t.title;
  document.getElementById('detail-body').innerHTML = `
    <dl class="detail-meta">
      <dt>Status</dt><dd><span class="col-dot ${t.status}" style="display:inline-block;vertical-align:middle;margin-right:4px"></span>${t.status}</dd>
      <dt>Priority</dt><dd><span class="priority-badge priority-${t.priority}">${t.priority}</span></dd>
      <dt>Created</dt><dd>${shortTime(t.createdAt)}</dd>
      <dt>Updated</dt><dd>${shortTime(t.updatedAt)}</dd>
      ${t.startedAt ? `<dt>Started</dt><dd>${shortTime(t.startedAt)}</dd>` : ''}
      ${t.completedAt ? `<dt>Completed</dt><dd>${shortTime(t.completedAt)}</dd>` : ''}
      ${t.agent ? `<dt>Agent</dt><dd style="color:var(--cyan);font-weight:500">${esc(t.agent)}</dd>` : ''}
      ${t.workingDir ? `<dt>Directory</dt><dd style="font-family:monospace;color:var(--purple)">${esc(t.workingDir)}</dd>` : ''}
      ${t.runtime ? `<dt>Host</dt><dd style="font-family:monospace">${esc(t.runtime.hostname || '')}</dd>` : ''}
      ${t.runtime ? `<dt>Platform</dt><dd>${esc(t.runtime.platform || '')} (${esc(t.runtime.arch || '')})</dd>` : ''}
      ${t.runtime ? `<dt>User / PID</dt><dd style="font-family:monospace">${esc(t.runtime.user || '')} / ${t.runtime.pid || ''}</dd>` : ''}
      ${t.runtime ? `<dt>Resources</dt><dd>${t.runtime.cpus || '?'} cores, ${t.runtime.memGB || '?'}GB RAM</dd>` : ''}
    </dl>

    <div class="detail-section">
      <h3>Prompt</h3>
      <div class="detail-prompt">${esc(t.prompt)}</div>
    </div>

    ${t.result ? `
    <div class="detail-section">
      <h3>Result</h3>
      <div class="detail-result">${esc(t.result)}</div>
    </div>` : ''}

    ${(t.tags || []).length ? `
    <div class="detail-section">
      <h3>Tags</h3>
      <div>${t.tags.map(tg => `<span class="tag">${esc(tg)}</span>`).join(' ')}</div>
    </div>` : ''}

    ${t.status === 'in_progress' ? `
    <div class="detail-section">
      <h3>Live Output <button class="btn btn-secondary btn-sm" onclick="refreshLog('${t.id}')" style="margin-left:8px">Refresh</button></h3>
      <div class="detail-log" id="detail-log-${t.id}">Loading...</div>
    </div>` : ''}

    ${t.status === 'awaiting_input' ? `
    <div class="detail-section">
      <h3 style="color:var(--orange)">Agent Needs Input</h3>
      <div class="respond-question">${esc(t.inputRequest?.question || 'Input needed')}</div>
    </div>` : ''}

    ${t.inputHistory?.length ? `
    <div class="detail-section">
      <h3>Input History</h3>
      ${t.inputHistory.map(h => `
        <div style="margin-bottom:8px;padding:8px;background:var(--surface2);border-radius:6px;font-size:12px">
          <div style="color:var(--orange);margin-bottom:4px">Q: ${esc(h.question?.slice(0, 200) || '')}</div>
          <div style="color:var(--green)">A: ${esc(h.response)}</div>
        </div>
      `).join('')}
    </div>` : ''}

    <div class="detail-actions">
      ${t.status === 'queued' ? `<button class="btn btn-run btn-sm" onclick="startTask('${t.id}')">Run Now</button>` : ''}
      ${t.status === 'awaiting_input' ? `<button class="btn btn-sm" onclick="closeDetail(); openRespond('${t.id}')" style="background:var(--orange);color:#fff;border-color:var(--orange)">Respond</button>` : ''}
      ${t.status === 'in_progress' ? `<button class="btn btn-danger btn-sm" onclick="stopTask('${t.id}')">Stop</button>` : ''}
      <button class="btn btn-secondary btn-sm" onclick="openModalFromDetail('${t.id}')">Edit</button>
      ${t.status === 'failed' || t.status === 'completed' ? `<button class="btn btn-secondary btn-sm" onclick="requeueTask('${t.id}')">Requeue</button>` : ''}
      <button class="btn btn-danger btn-sm" onclick="deleteTask('${t.id}')">Delete</button>
    </div>
  `;
  document.getElementById('detail-overlay').classList.add('open');

  // Auto-load log for in-progress tasks
  if (t.status === 'in_progress') {
    refreshLog(t.id);
  }
}

async function refreshLog(taskId) {
  const el = document.getElementById(`detail-log-${taskId}`);
  if (!el) return;
  const result = await api('GET', `/tasks/${taskId}/log?tail=80`);
  if (result.lines && result.lines.length) {
    el.textContent = result.lines.join('\n');
    el.scrollTop = el.scrollHeight;
  } else {
    el.textContent = result.running ? 'Agent starting...' : 'No output yet';
  }
}

// ============================================================
// RESPOND MODAL (awaiting_input)
// ============================================================

let respondingTaskId = null;

function openRespond(id) {
  const t = tasks.find(t => t.id === id);
  if (!t) return;
  respondingTaskId = id;

  const question = t.inputRequest?.question || 'Agent needs your input to continue';
  const context = t.inputRequest?.fullOutput || t.result || '';

  document.getElementById('respond-body').innerHTML = `
    <div style="margin-bottom:12px">
      <span class="card-agent" style="font-size:14px">${esc(t.agent || 'agent')}</span>
      <span style="color:var(--text-muted);margin-left:8px">${esc(t.title)}</span>
    </div>

    <div class="respond-question">${esc(question)}</div>

    ${context ? `
    <details style="margin-bottom:16px">
      <summary style="color:var(--text-muted);cursor:pointer;font-size:13px;margin-bottom:8px">Full agent output</summary>
      <div class="respond-context">${esc(context)}</div>
    </details>` : ''}

    <div class="respond-quick-actions">
      <button class="respond-quick-btn approve" onclick="quickRespond('Approved. Proceed.')">Approve</button>
      <button class="respond-quick-btn deny" onclick="quickRespond('Denied. Do not proceed with this action.')">Deny</button>
      <button class="respond-quick-btn" onclick="quickRespond('Skip this step and continue with the rest of the task.')">Skip</button>
      <button class="respond-quick-btn" onclick="quickRespond('I have completed this step manually. Continue from where you left off.')">Done manually</button>
    </div>

    <textarea class="respond-input" id="respond-text" placeholder="Type your response to the agent..."></textarea>

    <div class="form-actions">
      <button class="btn btn-secondary" onclick="closeRespond()">Cancel</button>
      <button class="btn btn-primary" onclick="submitRespond()" style="background:var(--orange);border-color:var(--orange)">Send & Resume</button>
    </div>
  `;

  document.getElementById('respond-overlay').classList.add('open');
  setTimeout(() => document.getElementById('respond-text')?.focus(), 100);
}

function closeRespond() {
  document.getElementById('respond-overlay').classList.remove('open');
  respondingTaskId = null;
}

function quickRespond(text) {
  const el = document.getElementById('respond-text');
  if (el) el.value = text;
}

async function submitRespond() {
  const text = document.getElementById('respond-text')?.value;
  if (!text || !respondingTaskId) return;

  await api('POST', `/tasks/${respondingTaskId}/respond`, { response: text });
  closeRespond();
  await refresh();
}

function closeDetail() {
  document.getElementById('detail-overlay').classList.remove('open');
}

function openModalFromDetail(id) {
  closeDetail();
  openModal(id);
}

async function startTask(id) {
  await api('POST', `/tasks/${id}/start`);
  closeDetail();
  await refresh();
}

async function stopTask(id) {
  if (!confirm('Stop this running task?')) return;
  await api('POST', `/tasks/${id}/stop`);
  closeDetail();
  await refresh();
}

async function runNext() {
  const result = await api('POST', '/tasks/run-next');
  if (result.ok === false) {
    alert(result.message || 'No queued tasks');
  }
  await refresh();
}

async function runAll() {
  if (!confirm('Start all queued tasks?')) return;
  await api('POST', '/tasks/run-all');
  await refresh();
}

async function deleteTask(id) {
  if (!confirm('Delete this task?')) return;
  await api('DELETE', `/tasks/${id}`);
  closeDetail();
  await refresh();
}

async function requeueTask(id) {
  await api('PATCH', `/tasks/${id}`, { status: 'queued', result: null });
  closeDetail();
  await refresh();
}

// ============================================================
// REFRESH & INIT
// ============================================================

async function refresh() {
  tasks = await api('GET', '/tasks');
  renderBoard();
  renderStats();
  renderActivity();

  // Update active agent count badge passively
  api('GET', '/agents/active').then(data => {
    const count = (data.sessions || []).length + (data.agentTasks || []).length;
    const badge = document.getElementById('active-agent-count');
    if (count > 0) {
      badge.textContent = count;
      badge.style.display = '';
    } else {
      badge.style.display = 'none';
    }
  });
}

refresh();
setupAutoDetect();
setInterval(refresh, 10000);

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeModal();
    closeDetail();
    closeRespond();
  }
  if (e.key === 'n' && !e.ctrlKey && !e.metaKey && document.activeElement.tagName === 'BODY') {
    openModal();
  }
  // Tab shortcuts: 1=Board, 2=Agents, 3=History
  if (document.activeElement.tagName === 'BODY') {
    if (e.key === '1') switchTab('board');
    if (e.key === '2') switchTab('agents');
    if (e.key === '3') switchTab('history');
  }
});
