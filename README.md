# Workboard

A visual task orchestration board for [Claude Code](https://docs.anthropic.com/en/docs/claude-code). Create tasks, auto-assign specialist agents, execute them via the Claude CLI, and track results — all from a web UI.

![Board View](https://img.shields.io/badge/status-active-brightgreen) ![Node 18+](https://img.shields.io/badge/node-18%2B-blue)

## Features

- **Kanban board** with columns: Queued, In Progress, Needs Input, Completed, Failed
- **Auto agent assignment** — tasks are matched to specialist agents (planner, tdd-guide, security-reviewer, etc.) based on keyword analysis
- **Task execution** — spawns `claude -p` processes with the task prompt and assigned agent
- **Live output** — view agent stdout/stderr in real time while tasks run
- **Awaiting input flow** — when an agent needs user input (auth, confirmation), the task pauses and prompts you
- **Cron worker** — `worker.js` picks the next queued task and runs it (for scheduled/headless execution)
- **Agent inventory** — browse all 22+ specialist agents with descriptions
- **History & filtering** — search, filter by status/tag/agent, paginate
- **Keyboard shortcuts** — `n` = new task, `1/2/3` = switch tabs, `Esc` = close modals

## Prerequisites

- **Node.js 18+**
- **Claude CLI** (`claude`) in your PATH — required for task execution
  ```bash
  npm install -g @anthropic-ai/claude-code
  ```

## Quick Start

```bash
git clone https://github.com/FusedIcer8/workboard.git
cd workboard
./setup.sh        # installs deps, creates tasks.json, logs/
npm start          # http://localhost:3456
```

Or manually:

```bash
npm install
cp tasks.example.json tasks.json
mkdir -p logs
npm start
```

### Custom Port

```bash
PORT=8080 npm start
```

## Architecture

```
workboard/
├── server.js           # Express API + execution engine
├── worker.js           # Standalone cron worker (picks next queued task)
├── tasks.json          # Task data (gitignored, created on first run)
├── tasks.example.json  # Template for tasks.json
├── logs/               # Per-task agent output logs (gitignored)
├── public/
│   ├── index.html      # Single-page app shell
│   ├── style.css       # Dark theme, kanban layout
│   └── app.js          # Frontend logic (vanilla JS)
├── setup.sh            # One-command setup
└── package.json
```

## API

All endpoints return JSON.

### Tasks

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/tasks` | List all tasks |
| `POST` | `/api/tasks` | Create task (`title`, `prompt` required) |
| `PATCH` | `/api/tasks/:id` | Update task fields |
| `DELETE` | `/api/tasks/:id` | Delete task |
| `POST` | `/api/tasks/:id/start` | Start/execute a task |
| `POST` | `/api/tasks/:id/stop` | Stop a running task |
| `POST` | `/api/tasks/:id/respond` | Respond to awaiting_input task |
| `GET` | `/api/tasks/:id/log` | Get live output log |
| `GET` | `/api/tasks/:id/process` | Check if task process is running |
| `POST` | `/api/tasks/run-next` | Start highest-priority queued task |
| `POST` | `/api/tasks/run-all` | Start all queued tasks |

### Agents

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/agents/registry` | List all specialist agents |
| `GET` | `/api/agents/active` | Get currently running agents |
| `POST` | `/api/agents/auto-assign` | Preview auto-assignment for title/prompt |
| `POST` | `/api/agents/sessions` | Register agent session |
| `PATCH` | `/api/agents/sessions/:id` | Update agent session |

### Other

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/stats` | Task count by status |
| `GET` | `/api/activity` | Recent activity log |
| `GET` | `/api/history` | Paginated task history with filters |

### Creating a task via curl

```bash
curl -X POST http://localhost:3456/api/tasks \
  -H 'Content-Type: application/json' \
  -d '{
    "title": "Fix login bug",
    "prompt": "The login form submits but returns a 500 error. Debug the auth endpoint and fix it.",
    "priority": "high",
    "workingDir": "/path/to/my-app",
    "tags": ["bug", "auth"]
  }'
```

The agent field is auto-assigned based on keywords (this example would match `security-reviewer`). Override with `"agent": "tdd-guide"` if needed.

## Worker (Headless Execution)

`worker.js` processes the next queued task synchronously and exits. Run it on a schedule:

```bash
# One-shot
npm run worker

# Every 5 minutes via cron
*/5 * * * * cd /path/to/workboard && node worker.js >> /tmp/workboard-worker.log 2>&1
```

## Integration with Claude Code

Add the workboard API to your Claude Code workflow by configuring your `CLAUDE.md`:

```markdown
## Workboard Integration

All work must be logged to the workboard at `http://localhost:3456`.

- On task start: POST to `/api/tasks` with title, prompt, priority, workingDir, and tags.
- On task completion: PATCH the task with status `completed` and a result summary.
- On failure: PATCH with status `failed` and the error detail.
```

This makes Claude Code automatically log its work to the board.

## License

MIT
