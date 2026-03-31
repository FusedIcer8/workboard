#!/usr/bin/env node

/**
 * Autonomous cron worker.
 * Picks the highest-priority queued task, runs it via `claude -p`, logs result.
 * Exit codes: 0 = processed or nothing to do, 1 = error.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const DATA_FILE = path.join(__dirname, 'tasks.json');
const PRIORITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };
const MAX_OUTPUT = 50000; // truncate claude output at 50k chars

function readData() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return { tasks: [], activity: [] };
  }
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function logActivity(data, action, details) {
  data.activity.unshift({
    id: require('crypto').randomUUID(),
    timestamp: new Date().toISOString(),
    action,
    details,
  });
  if (data.activity.length > 500) data.activity = data.activity.slice(0, 500);
}

function pickNextTask(tasks) {
  const queued = tasks.filter(t => t.status === 'queued');
  if (queued.length === 0) return null;
  queued.sort((a, b) => {
    const pa = PRIORITY_ORDER[a.priority] ?? 2;
    const pb = PRIORITY_ORDER[b.priority] ?? 2;
    if (pa !== pb) return pa - pb;
    return new Date(a.createdAt) - new Date(b.createdAt);
  });
  return queued[0];
}

function buildPrompt(task) {
  let prompt = task.prompt;
  if (task.workingDir) {
    prompt = `Working directory: ${task.workingDir}\n\n${prompt}`;
  }
  prompt += '\n\nAfter completing the task, provide a concise summary of what was done, files changed, and any issues encountered.';
  return prompt;
}

function runClaude(prompt, workingDir) {
  const cwd = workingDir && fs.existsSync(workingDir) ? workingDir : process.cwd();
  const escaped = prompt.replace(/'/g, "'\\''");
  const cmd = `claude -p '${escaped}' --output-format text`;
  const output = execSync(cmd, {
    cwd,
    encoding: 'utf8',
    timeout: 600000, // 10 min max per task
    maxBuffer: 1024 * 1024 * 10,
    env: { ...process.env },
  });
  return output.length > MAX_OUTPUT ? output.slice(0, MAX_OUTPUT) + '\n...[truncated]' : output;
}

// --- Main ---

function main() {
  const data = readData();
  const task = pickNextTask(data.tasks);

  if (!task) {
    console.log(`[${new Date().toISOString()}] No queued tasks. Exiting.`);
    logActivity(data, 'worker_idle', { message: 'No queued tasks found' });
    writeData(data);
    return;
  }

  console.log(`[${new Date().toISOString()}] Processing: "${task.title}" (priority: ${task.priority})`);

  // Mark in_progress
  task.status = 'in_progress';
  task.startedAt = new Date().toISOString();
  task.updatedAt = new Date().toISOString();
  logActivity(data, 'worker_started', { taskId: task.id, title: task.title, priority: task.priority });
  writeData(data);

  try {
    const prompt = buildPrompt(task);
    const result = runClaude(prompt, task.workingDir);

    task.status = 'completed';
    task.completedAt = new Date().toISOString();
    task.updatedAt = new Date().toISOString();
    task.result = result;
    logActivity(data, 'worker_completed', {
      taskId: task.id,
      title: task.title,
      duration: `${((new Date(task.completedAt) - new Date(task.startedAt)) / 1000).toFixed(1)}s`,
    });
    console.log(`[${new Date().toISOString()}] Completed: "${task.title}"`);
  } catch (err) {
    task.status = 'failed';
    task.updatedAt = new Date().toISOString();
    task.result = `Error: ${err.message}\n\n${err.stderr || ''}`.trim();
    logActivity(data, 'worker_failed', {
      taskId: task.id,
      title: task.title,
      error: err.message,
    });
    console.error(`[${new Date().toISOString()}] Failed: "${task.title}" - ${err.message}`);
  }

  writeData(data);
}

main();
