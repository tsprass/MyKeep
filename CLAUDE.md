# MyKeep — Guide for Claude & Agents

MyKeep is a **100% Firebase-free, zero-login** Google Keep-style notes PWA (bilingual PT / EN) with checklists, reminders, color coding, tag automation, direct file storage (`mykeep-workspace.json`), and a built-in MCP server + REST API.

## Running Locally

```bash
npm install --legacy-peer-deps
npm run dev
```

- Opens immediately at **`http://localhost:3000`** with **no login screen and no Firebase**.
- Server entry point: `server.ts` (Express + Vite middleware on port 3000).

## Where Notes Live (Direct Automatic Persistence)

1. **Primary workspace file (`mykeep-workspace.json`)**:
   - Stored in `MYKEEP_DATA_DIR` (if set in `.env`), or `.mykeep-data/mykeep-workspace.json` by default.
   - **Google Drive for Desktop tip (Windows)**: Set `MYKEEP_DATA_DIR="G:\\My Drive\\MyKeep"` in `.env` so both MyKeep and Claude read/write **directly** to `G:\My Drive\MyKeep\mykeep-workspace.json` — Google Drive for Desktop syncs it automatically with zero OAuth, zero Firebase, and zero confirmation clicks!
   - The server also watches file `mtimeMs` so external syncs are picked up automatically.
2. **Direct Google Drive Sync (Mobile & Web — Zero Firebase)**:
   - Uses Google Identity Services (`src/lib/googleDrive.ts`) directly against Google Drive API v3 (`MyKeep/mykeep-workspace.json`) — zero Firebase, in-memory token only, and explicit confirmation modal before writing to Drive.
   - Set `GOOGLE_CLIENT_ID` (or `VITE_GOOGLE_CLIENT_ID`) in `.env` (local) or Cloud Run environment variables (published mobile app).
   - Once MyKeep creates `MyKeep/mykeep-workspace.json` in Drive, Google Drive for Desktop syncs that exact same file to `G:\My Drive\MyKeep\mykeep-workspace.json` on Windows, keeping PC, Claude, and mobile in sync.
3. **Browser offline cache**: `localStorage` (`src/lib/workspaceStore.ts`) — edits made offline auto-sync when back online.
4. **Every MCP edit saves directly to `mykeep-workspace.json`** AND pushes live updates to any open MyKeep browser tab via SSE (`/api/bridge/stream`).

## Connecting Claude via MCP

- **Endpoint**: `POST http://localhost:3000/mcp` (JSON-RPC 2.0 over HTTP)
- **Auth header**: `Authorization: Bearer kpr_...`
- **Generating a token**: Open `http://localhost:3000` → sidebar **Claude & Antigravity** → create a token.
- **Persistence**: Hashed tokens (SHA-256 only, never plaintext) are stored locally in `.mykeep-data/agent-tokens.json` (gitignored, mode `0600`), so tokens **persist across server restarts** and are never synced to Drive.

### Claude Desktop / Duet Config (`claude_desktop_config.json`)

Claude Desktop runs local MCP servers over **stdio** (do not register only via `claude mcp add --scope local` or Claude Desktop/Duet will ask for `claude remote-control`). Add this to `%APPDATA%\Claude\claude_desktop_config.json` (Windows) or `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS):

```json
{
  "mcpServers": {
    "mykeep": {
      "command": "node",
      "args": ["ABSOLUTE_PATH_TO_MYKEEP/mcp-stdio.mjs"],
      "env": {
        "MYKEEP_URL": "http://localhost:3000/mcp",
        "MYKEEP_TOKEN": "YOUR_KPR_TOKEN"
      }
    }
  }
}
```

Restart Claude Desktop once after saving `claude_desktop_config.json`.

### Claude Code CLI Config (Direct HTTP)

```json
{
  "mcpServers": {
    "mykeep": {
      "type": "http",
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_KPR_TOKEN"
      }
    }
  }
}
```

### Available MCP Tools (`server/mcp.ts`)

| Tool | Purpose |
| --- | --- |
| `list_notes` | List notes (optional filters: `tag`, `query`, `onlyReminders`, `includeArchived`, `includeTrashed`) |
| `get_note` | Fetch a single note by `id` |
| `create_note` | Create a text or checklist note (`title`, `content`, `isChecklist`, `checklist`, `tags`, `color`, `pinned`, `reminderAt`) — auto-applies matching tag rules |
| `batch_create_notes` | Create up to 50 notes in a single call (`notes: [...]`, `skipExistingTitles?: boolean`) |
| `update_note` | Patch an existing note (`id` + any note fields) |
| `delete_note` | Move to trash (`permanent: false`) or permanently delete (`permanent: true`) |
| `list_tags` | List all tags and automation rules |
| `upsert_tag_rule` | Create or update a keyword/color/pin automation rule for a tag |
| `organize_notes_by_tags` | Run AI/rule-based auto-organization across active notes |

### REST API (`server.ts`)

Same `Authorization: Bearer kpr_...` header:
- `GET /api/v1/notes` (`?tag=&q=`)
- `POST /api/v1/notes`
- `PATCH /api/v1/notes/:id`
- `DELETE /api/v1/notes/:id`
- `GET /api/v1/tags`
- `POST /api/v1/tags`
- `POST /api/v1/organize`

## Key Files

- `server.ts` — Express server, `/api/workspace`, `/mcp`, `/api/v1/*`, `/api/bridge/*`
- `server/mcp.ts` — MCP tool handlers & direct `mykeep-workspace.json` persistence
- `server/auth.ts` — Persisted SHA-256 `kpr_...` MCP agent tokens (zero Firebase)
- `mcp-stdio.mjs` — Zero-dependency stdio-to-HTTP bridge for Claude Desktop/Duet
- `src/lib/workspaceStore.ts` — Local cache, JSON import/export, and note helpers
- `src/lib/googleDrive.ts` — Direct Google Identity Services + Drive API v3 client (zero Firebase)
- `src/components/DriveSyncModal.tsx` — Explicit save confirmation & Google Cloud setup guide
- `src/lib/i18n.tsx` — Bilingual PT / EN language provider (`mykeep_lang`)
- `src/components/AgentsHub.tsx` — Token management, tag rules, MCP playground

## Notes for Claude on Windows

- Install with `npm install --legacy-peer-deps`. Optional AI auto-organize uses `GEMINI_API_KEY` in `.env`.
- Optional Google Drive direct file sync: set `MYKEEP_DATA_DIR="G:\\My Drive\\MyKeep"` in `.env` so notes save directly inside Google Drive for Desktop without OAuth or Firebase.
- Source data for project-idea notes: `notas-mykeep.json` in Google Drive (`G:\My Drive`).
