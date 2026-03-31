const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { spawn } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3456;
const DATA_FILE = path.join(__dirname, 'tasks.json');
const LOGS_DIR = path.join(__dirname, 'logs');

// Ensure logs directory exists
if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR);

// Track running processes: taskId -> { proc, logFile }
const runningProcs = new Map();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// --- Data helpers ---

function readData() {
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (!raw.agents) raw.agents = [];
    return raw;
  } catch {
    return { tasks: [], activity: [], agents: [] };
  }
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function logActivity(data, action, details) {
  data.activity.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    action,
    details,
  });
  if (data.activity.length > 500) data.activity = data.activity.slice(0, 500);
}

// --- Agent Registry (static inventory) ---

const AGENT_REGISTRY = [
  { name: 'planner', domain: 'Planning', description: 'Implementation planning, scoping, decomposition, sequencing', icon: 'clipboard' },
  { name: 'architect', domain: 'Architecture', description: 'System design, tradeoffs, scalability decisions', icon: 'sitemap' },
  { name: 'tdd-guide', domain: 'Testing', description: 'Test-driven development, write tests first', icon: 'vial' },
  { name: 'code-reviewer', domain: 'Review', description: 'Code quality, maintainability, best practices', icon: 'search' },
  { name: 'security-reviewer', domain: 'Security', description: 'Auth, secrets, validation, OWASP Top 10', icon: 'shield' },
  { name: 'build-error-resolver', domain: 'Build', description: 'Fix compiler, build, and type check failures', icon: 'wrench' },
  { name: 'e2e-runner', domain: 'E2E Testing', description: 'Playwright browser testing, critical flows', icon: 'globe' },
  { name: 'refactor-cleaner', domain: 'Refactoring', description: 'Dead code cleanup, simplification', icon: 'broom' },
  { name: 'doc-updater', domain: 'Documentation', description: 'README, codemaps, changelogs', icon: 'book' },
  { name: 'chief-of-staff', domain: 'Communication', description: 'Triage email, Slack, multi-channel comms', icon: 'inbox' },
  { name: 'loop-operator', domain: 'Automation', description: 'Autonomous loops, monitoring, polling', icon: 'sync' },
  { name: 'harness-optimizer', domain: 'Config', description: 'Claude Code setup, cost, reliability, hooks', icon: 'sliders' },
  { name: 'python-reviewer', domain: 'Python', description: 'PEP 8, type hints, Pythonic idioms', icon: 'code' },
  { name: 'typescript-reviewer', domain: 'TypeScript', description: 'Type safety, async correctness, Node/web', icon: 'code' },
  { name: 'rust-reviewer', domain: 'Rust', description: 'Ownership, lifetimes, unsafe, idiomatic Rust', icon: 'code' },
  { name: 'go-reviewer', domain: 'Go', description: 'Idiomatic Go, concurrency, error handling', icon: 'code' },
  { name: 'cpp-reviewer', domain: 'C++', description: 'Memory safety, modern C++, concurrency', icon: 'code' },
  { name: 'java-reviewer', domain: 'Java', description: 'Spring Boot, JPA, layered architecture', icon: 'code' },
  { name: 'kotlin-reviewer', domain: 'Kotlin', description: 'Coroutines, Compose, clean architecture', icon: 'code' },
  { name: 'flutter-reviewer', domain: 'Flutter', description: 'Widget patterns, state management, Dart', icon: 'code' },
  { name: 'database-reviewer', domain: 'Database', description: 'PostgreSQL, query optimization, schema design', icon: 'database' },
  { name: 'ui-ux-pro-max', domain: 'UI/UX Design', description: '50+ styles, 161 palettes, font pairings, UX guidelines, accessibility', icon: 'palette' },
  { name: 'scrapling', domain: 'Web Scraping', description: 'Web scraping, data extraction, Cloudflare bypass, protected pages', icon: 'spider' },
];

// --- Agent auto-assignment ---

const AGENT_RULES = [
  // Web scraping
  { agent: 'scrapling', keywords: ['scrape', 'scraping', 'crawl', 'extract data from', 'fetch page', 'web data', 'cloudflare', 'waf bypass'] },
  // UI/UX
  { agent: 'ui-ux-pro-max', keywords: ['ui', 'ux', 'design', 'layout', 'dashboard', 'landing page', 'frontend design', 'color palette', 'typography', 'glassmorphism', 'style', 'responsive', 'css', 'tailwind', 'shadcn', 'component design'] },
  // Security
  { agent: 'security-reviewer', keywords: ['security', 'auth', 'authentication', 'authorization', 'owasp', 'xss', 'csrf', 'injection', 'vulnerability', 'secrets', 'credential', 'penetration'] },
  // Database
  { agent: 'database-reviewer', keywords: ['sql', 'postgres', 'postgresql', 'mysql', 'database', 'schema', 'migration', 'query optimization', 'index', 'supabase'] },
  // Build errors
  { agent: 'build-error-resolver', keywords: ['build fail', 'build error', 'compile error', 'type error', 'tsc', 'typescript error', 'cannot find module'] },
  // E2E testing
  { agent: 'e2e-runner', keywords: ['e2e', 'end-to-end', 'playwright', 'browser test', 'integration test', 'user flow'] },
  // TDD
  { agent: 'tdd-guide', keywords: ['test', 'tdd', 'unit test', 'test coverage', 'write tests', 'jest', 'vitest', 'pytest', 'mocha'] },
  // Planning
  { agent: 'planner', keywords: ['plan', 'scope', 'decompose', 'break down', 'implementation plan', 'roadmap', 'design doc', 'architecture plan'] },
  // Architecture
  { agent: 'architect', keywords: ['architect', 'system design', 'scalab', 'microservice', 'monolith', 'tradeoff', 'infrastructure'] },
  // Documentation
  { agent: 'doc-updater', keywords: ['readme', 'documentation', 'docs', 'changelog', 'codemap', 'jsdoc', 'api docs'] },
  // Refactoring
  { agent: 'refactor-cleaner', keywords: ['refactor', 'dead code', 'cleanup', 'simplif', 'consolidat', 'remove unused', 'dedup'] },
  // Code review
  { agent: 'code-reviewer', keywords: ['review', 'code review', 'code quality', 'lint', 'best practice'] },
  // Python
  { agent: 'python-reviewer', keywords: ['python', '.py', 'pip', 'django', 'flask', 'fastapi', 'pep8', 'pytest'] },
  // TypeScript/JS
  { agent: 'typescript-reviewer', keywords: ['typescript', 'javascript', '.ts', '.tsx', '.js', 'react', 'next.js', 'nextjs', 'node', 'express', 'vue', 'svelte', 'angular'] },
  // Rust
  { agent: 'rust-reviewer', keywords: ['rust', 'cargo', '.rs', 'borrow checker', 'lifetime'] },
  // Go
  { agent: 'go-reviewer', keywords: ['golang', ' go ', '.go', 'goroutine', 'go module'] },
  // C++
  { agent: 'cpp-reviewer', keywords: ['c++', 'cpp', 'cmake', '.cpp', '.hpp', 'gcc', 'clang'] },
  // Java
  { agent: 'java-reviewer', keywords: ['java', 'spring boot', 'maven', 'gradle', '.java', 'jpa', 'hibernate'] },
  // Kotlin
  { agent: 'kotlin-reviewer', keywords: ['kotlin', '.kt', 'jetpack compose', 'ktor', 'coroutine'] },
  // Flutter
  { agent: 'flutter-reviewer', keywords: ['flutter', 'dart', '.dart', 'widget', 'riverpod', 'bloc'] },
  // Automation
  { agent: 'loop-operator', keywords: ['monitor', 'polling', 'autonomous', 'loop', 'recurring', 'watch', 'cron'] },
  // Communication
  { agent: 'chief-of-staff', keywords: ['email', 'slack', 'triage', 'inbox', 'communication', 'message'] },
  // Config
  { agent: 'harness-optimizer', keywords: ['config', 'settings', 'hook', 'mcp', 'claude code setup', 'optimization'] },
];

function autoAssignAgent(title, prompt) {
  const text = `${title} ${prompt}`.toLowerCase();
  let bestMatch = null;
  let bestScore = 0;

  for (const rule of AGENT_RULES) {
    let score = 0;
    for (const kw of rule.keywords) {
      if (text.includes(kw.toLowerCase())) {
        // Longer keywords get more weight (more specific match)
        score += kw.length;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = rule.agent;
    }
  }

  return bestMatch;
}

// --- Task API ---

app.get('/api/tasks', (req, res) => {
  const data = readData();
  res.json(data.tasks);
});

app.get('/api/activity', (req, res) => {
  const data = readData();
  const limit = parseInt(req.query.limit) || 50;
  res.json(data.activity.slice(0, limit));
});

app.post('/api/tasks', (req, res) => {
  const { title, prompt, priority, workingDir, tags, agent } = req.body;
  if (!title || !prompt) {
    return res.status(400).json({ error: 'title and prompt are required' });
  }
  const data = readData();
  const task = {
    id: crypto.randomUUID(),
    title: title.trim(),
    prompt: prompt.trim(),
    priority: priority || 'medium',
    status: 'queued',
    workingDir: workingDir || '',
    tags: tags || [],
    agent: agent || autoAssignAgent(title, prompt),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    startedAt: null,
    completedAt: null,
    result: null,
  };
  data.tasks.push(task);
  logActivity(data, 'task_created', { taskId: task.id, title: task.title, priority: task.priority });
  writeData(data);
  res.status(201).json(task);
});

app.patch('/api/tasks/:id', (req, res) => {
  const data = readData();
  const task = data.tasks.find(t => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'task not found' });

  const allowed = ['title', 'prompt', 'priority', 'status', 'workingDir', 'tags', 'result', 'agent', 'runtime'];
  for (const key of allowed) {
    if (req.body[key] !== undefined) task[key] = req.body[key];
  }
  task.updatedAt = new Date().toISOString();

  if (req.body.status === 'in_progress' && !task.startedAt) {
    task.startedAt = new Date().toISOString();
  }
  if (req.body.status === 'completed' && !task.completedAt) {
    task.completedAt = new Date().toISOString();
  }

  logActivity(data, 'task_updated', {
    taskId: task.id,
    title: task.title,
    changes: Object.keys(req.body).filter(k => allowed.includes(k)),
  });
  writeData(data);
  res.json(task);
});

app.delete('/api/tasks/:id', (req, res) => {
  const data = readData();
  const idx = data.tasks.findIndex(t => t.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'task not found' });

  const removed = data.tasks.splice(idx, 1)[0];
  logActivity(data, 'task_deleted', { taskId: removed.id, title: removed.title });
  writeData(data);
  res.json({ ok: true });
});

// --- Machine info helper ---
function getMachineInfo() {
  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    user: os.userInfo().username,
    pid: process.pid,
    cpus: os.cpus().length,
    memGB: Math.round(os.totalmem() / (1024 ** 3)),
  };
}

function startTaskInPlace(task, data) {
  task.status = 'in_progress';
  task.startedAt = new Date().toISOString();
  task.updatedAt = new Date().toISOString();
  if (!task.agent) {
    task.agent = autoAssignAgent(task.title, task.prompt);
  }
  task.runtime = getMachineInfo();
  logActivity(data, 'task_started', {
    taskId: task.id,
    title: task.title,
    agent: task.agent,
    hostname: task.runtime.hostname,
  });
}

// --- Execution engine ---

function buildPrompt(task) {
  const parts = [];
  parts.push(task.prompt);
  if (task.agent) {
    parts.push(`\nUse the ${task.agent} agent/skill if available.`);
  }
  if (task.workingDir) {
    parts.push(`\nWorking directory: ${task.workingDir}`);
  }
  return parts.join('\n');
}

// --- Input detection patterns ---
const INPUT_PATTERNS = [
  /(?:need|require|waiting for|could you|please)\s+(?:your |user )?(?:approv|confirm|input|authori|authenti|login|sign in|consent|permission)/i,
  /(?:run|execute|type|enter)\s+(?:this |the |that )?(?:command |it )?(?:yourself|interactively|manually|in your terminal)/i,
  /(?:gh auth|gcloud auth|aws configure|docker login|npm login|ssh -T)\s/i,
  /\binteractive\b.*\b(?:required|needed|prompt)\b/i,
  /\bcannot proceed\b.*\b(?:without|until)\b/i,
  /\byou(?:'ll| will)?\s+need to\b/i,
  /\bblocked\b.*\b(?:auth|permission|credential|token)\b/i,
];

function detectInputNeeded(output) {
  for (const pat of INPUT_PATTERNS) {
    const match = output.match(pat);
    if (match) {
      // Extract the surrounding sentence as the question
      const idx = output.indexOf(match[0]);
      const start = Math.max(0, output.lastIndexOf('\n', idx - 1));
      const end = output.indexOf('\n', idx + match[0].length);
      const context = output.slice(start, end > 0 ? end : undefined).trim();
      return context || match[0];
    }
  }
  return null;
}

function executeTask(taskId) {
  const data = readData();
  const task = data.tasks.find(t => t.id === taskId);
  if (!task) return;

  const prompt = buildPrompt(task);
  const logFile = path.join(LOGS_DIR, `${taskId}.log`);
  const cwd = task.workingDir && fs.existsSync(task.workingDir) ? task.workingDir : process.cwd();

  // If this is a resume after user input, append the conversation context
  let fullPrompt = prompt;
  if (task.inputHistory && task.inputHistory.length) {
    const history = task.inputHistory.map(h =>
      `Previous agent output: ${h.question}\nUser responded: ${h.response}`
    ).join('\n\n');
    fullPrompt = `${prompt}\n\n--- Context from previous attempts ---\n${history}\n--- End context ---\n\nContinue with the task. The user has provided the above responses. Proceed accordingly.`;
  }

  const proc = spawn('claude', [
    '-p', fullPrompt,
    '--output-format', 'text',
    '--allowedTools', 'Bash(*),Read,Write,Edit,Glob,Grep,WebFetch,WebSearch',
  ], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env },
  });

  const chunks = [];
  const errChunks = [];

  proc.stdout.on('data', (chunk) => {
    chunks.push(chunk);
    fs.appendFileSync(logFile, chunk);
  });

  proc.stderr.on('data', (chunk) => {
    errChunks.push(chunk);
    fs.appendFileSync(logFile, chunk);
  });

  task.runtime = { ...task.runtime, agentPid: proc.pid };
  writeData(data);

  runningProcs.set(taskId, { proc, logFile });

  proc.on('close', (code) => {
    runningProcs.delete(taskId);

    const freshData = readData();
    const freshTask = freshData.tasks.find(t => t.id === taskId);
    if (!freshTask) return;

    const output = Buffer.concat(chunks).toString('utf8');
    const errOutput = Buffer.concat(errChunks).toString('utf8');
    const fullOutput = output || errOutput;

    // Check if agent needs user input
    const inputNeeded = detectInputNeeded(fullOutput);

    if (inputNeeded) {
      freshTask.status = 'awaiting_input';
      freshTask.updatedAt = new Date().toISOString();
      freshTask.inputRequest = {
        question: inputNeeded,
        fullOutput: fullOutput.slice(-3000),
        requestedAt: new Date().toISOString(),
      };
      freshTask.result = fullOutput.slice(-5000);
      logActivity(freshData, 'task_awaiting_input', {
        taskId: freshTask.id,
        title: freshTask.title,
        agent: freshTask.agent,
        question: inputNeeded.slice(0, 200),
      });
    } else if (code === 0) {
      freshTask.status = 'completed';
      freshTask.completedAt = new Date().toISOString();
      freshTask.result = output.slice(-5000);
      logActivity(freshData, 'task_completed', {
        taskId: freshTask.id,
        title: freshTask.title,
        agent: freshTask.agent,
        exitCode: code,
      });
    } else {
      freshTask.status = 'failed';
      freshTask.completedAt = new Date().toISOString();
      freshTask.result = (errOutput || output).slice(-5000);
      logActivity(freshData, 'task_failed', {
        taskId: freshTask.id,
        title: freshTask.title,
        agent: freshTask.agent,
        exitCode: code,
        error: (errOutput || '').slice(0, 500),
      });
    }
    freshTask.updatedAt = new Date().toISOString();
    writeData(freshData);
  });

  proc.on('error', (err) => {
    runningProcs.delete(taskId);
    const freshData = readData();
    const freshTask = freshData.tasks.find(t => t.id === taskId);
    if (!freshTask) return;
    freshTask.status = 'failed';
    freshTask.completedAt = new Date().toISOString();
    freshTask.result = `Process error: ${err.message}`;
    freshTask.updatedAt = new Date().toISOString();
    logActivity(freshData, 'task_failed', {
      taskId: freshTask.id,
      title: freshTask.title,
      error: err.message,
    });
    writeData(freshData);
  });
}

// Start/run a task (execute=true spawns an agent, default true)
app.post('/api/tasks/:id/start', (req, res) => {
  const data = readData();
  const task = data.tasks.find(t => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'task not found' });
  if (task.status === 'in_progress') return res.json(task);

  const execute = req.body?.execute !== false; // default true
  startTaskInPlace(task, data);
  writeData(data);
  if (execute) executeTask(task.id);
  res.json(task);
});

// Run next — starts the highest-priority queued task
app.post('/api/tasks/run-next', (_req, res) => {
  const data = readData();
  const prio = { critical: 0, high: 1, medium: 2, low: 3 };
  const queued = data.tasks
    .filter(t => t.status === 'queued')
    .sort((a, b) => {
      const pa = prio[a.priority] ?? 2, pb = prio[b.priority] ?? 2;
      if (pa !== pb) return pa - pb;
      return new Date(a.createdAt) - new Date(b.createdAt);
    });

  if (!queued.length) return res.json({ ok: false, message: 'No queued tasks' });

  startTaskInPlace(queued[0], data);
  writeData(data);
  executeTask(queued[0].id);
  res.json(queued[0]);
});

// Run all queued tasks
app.post('/api/tasks/run-all', (_req, res) => {
  const data = readData();
  const started = [];
  for (const task of data.tasks) {
    if (task.status !== 'queued') continue;
    startTaskInPlace(task, data);
    started.push(task);
  }
  writeData(data);
  // Execute each (they run as separate processes)
  for (const task of started) {
    executeTask(task.id);
  }
  res.json({ ok: true, started: started.length });
});

// Stop a running task
app.post('/api/tasks/:id/stop', (req, res) => {
  const running = runningProcs.get(req.params.id);
  if (running) {
    running.proc.kill('SIGTERM');
    runningProcs.delete(req.params.id);
  }

  const data = readData();
  const task = data.tasks.find(t => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'task not found' });

  task.status = 'failed';
  task.completedAt = new Date().toISOString();
  task.updatedAt = new Date().toISOString();
  task.result = (task.result || '') + '\n[Stopped by user]';
  logActivity(data, 'task_stopped', { taskId: task.id, title: task.title });
  writeData(data);
  res.json(task);
});

// Respond to an awaiting_input task and resume execution
app.post('/api/tasks/:id/respond', (req, res) => {
  const { response } = req.body;
  if (!response) return res.status(400).json({ error: 'response is required' });

  const data = readData();
  const task = data.tasks.find(t => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'task not found' });
  if (task.status !== 'awaiting_input') {
    return res.status(400).json({ error: 'task is not awaiting input' });
  }

  // Store the input exchange in history
  if (!task.inputHistory) task.inputHistory = [];
  task.inputHistory.push({
    question: task.inputRequest?.question || '',
    response: response.trim(),
    respondedAt: new Date().toISOString(),
  });

  // Clear the request and resume
  task.inputRequest = null;
  task.status = 'in_progress';
  task.updatedAt = new Date().toISOString();

  logActivity(data, 'task_input_received', {
    taskId: task.id,
    title: task.title,
    response: response.slice(0, 200),
  });
  writeData(data);

  // Re-execute with the new context
  executeTask(task.id);

  res.json(task);
});

// Get live log for a running task
app.get('/api/tasks/:id/log', (req, res) => {
  const logFile = path.join(LOGS_DIR, `${req.params.id}.log`);
  const tail = parseInt(req.query.tail) || 100;
  try {
    const content = fs.readFileSync(logFile, 'utf8');
    const lines = content.split('\n');
    res.json({
      lines: lines.slice(-tail),
      total: lines.length,
      running: runningProcs.has(req.params.id),
    });
  } catch {
    res.json({ lines: [], total: 0, running: runningProcs.has(req.params.id) });
  }
});

// Get running process info
app.get('/api/tasks/:id/process', (req, res) => {
  const running = runningProcs.get(req.params.id);
  if (!running) return res.json({ running: false });
  res.json({
    running: true,
    pid: running.proc.pid,
    logFile: running.logFile,
  });
});

app.get('/api/stats', (req, res) => {
  const data = readData();
  const tasks = data.tasks;
  res.json({
    total: tasks.length,
    queued: tasks.filter(t => t.status === 'queued').length,
    in_progress: tasks.filter(t => t.status === 'in_progress').length,
    completed: tasks.filter(t => t.status === 'completed').length,
    failed: tasks.filter(t => t.status === 'failed').length,
    awaiting_input: tasks.filter(t => t.status === 'awaiting_input').length,
  });
});

// --- Agent API ---

// Auto-assign agent preview
app.post('/api/agents/auto-assign', (req, res) => {
  const { title, prompt } = req.body;
  const agent = autoAssignAgent(title || '', prompt || '');
  res.json({ agent });
});

// Get agent inventory (static registry)
app.get('/api/agents/registry', (_req, res) => {
  res.json(AGENT_REGISTRY);
});

// Get active agent sessions (derived from in_progress tasks with agent field)
app.get('/api/agents/active', (_req, res) => {
  const data = readData();
  const active = data.agents.filter(a => a.status === 'running');
  // Also include tasks that are in_progress and have an agent assigned
  const agentTasks = data.tasks
    .filter(t => t.status === 'in_progress' && t.agent)
    .map(t => ({
      agentName: t.agent,
      taskId: t.id,
      taskTitle: t.title,
      startedAt: t.startedAt,
      workingDir: t.workingDir,
    }));
  res.json({ sessions: active, agentTasks });
});

// Register an agent session (called when we spawn a sub-agent)
app.post('/api/agents/sessions', (req, res) => {
  const { name, taskId, taskTitle, workingDir } = req.body;
  if (!name) return res.status(400).json({ error: 'name is required' });
  const data = readData();
  const session = {
    id: crypto.randomUUID(),
    name,
    status: 'running',
    taskId: taskId || null,
    taskTitle: taskTitle || null,
    workingDir: workingDir || '',
    startedAt: new Date().toISOString(),
    completedAt: null,
  };
  data.agents.push(session);
  logActivity(data, 'agent_started', { agentName: name, sessionId: session.id, taskTitle });
  // Keep last 100 agent sessions
  if (data.agents.length > 100) data.agents = data.agents.slice(-100);
  writeData(data);
  res.status(201).json(session);
});

// Update agent session status
app.patch('/api/agents/sessions/:id', (req, res) => {
  const data = readData();
  const session = data.agents.find(a => a.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'session not found' });

  if (req.body.status) session.status = req.body.status;
  if (req.body.result) session.result = req.body.result;
  if (req.body.status === 'completed' || req.body.status === 'failed') {
    session.completedAt = new Date().toISOString();
  }
  logActivity(data, `agent_${session.status}`, { agentName: session.name, sessionId: session.id });
  writeData(data);
  res.json(session);
});

// Get task history (all tasks, newest first, with optional filters)
app.get('/api/history', (req, res) => {
  const data = readData();
  let tasks = [...data.tasks];

  // Filter by status
  if (req.query.status) {
    tasks = tasks.filter(t => t.status === req.query.status);
  }
  // Filter by tag
  if (req.query.tag) {
    tasks = tasks.filter(t => (t.tags || []).includes(req.query.tag));
  }
  // Filter by agent
  if (req.query.agent) {
    tasks = tasks.filter(t => t.agent === req.query.agent);
  }
  // Search by title
  if (req.query.q) {
    const q = req.query.q.toLowerCase();
    tasks = tasks.filter(t => t.title.toLowerCase().includes(q) || (t.prompt || '').toLowerCase().includes(q));
  }

  // Sort newest first
  tasks.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 25;
  const start = (page - 1) * limit;

  res.json({
    tasks: tasks.slice(start, start + limit),
    total: tasks.length,
    page,
    pages: Math.ceil(tasks.length / limit),
  });
});

app.listen(PORT, () => {
  console.log(`Workboard running at http://localhost:${PORT}`);
});
