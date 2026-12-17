# MyKeep — Guide for Claude & Agents

MyKeep is a Google Keep-style notes PWA (bilingual PT / EN) with checklists, reminders, color coding, tag automation, Google Drive storage, and a built-in HTTP MCP server + REST API.

## Running Locally

```bash
npm install
npm run dev
```

- Opens at **`http://localhost:3000`** (use `localhost`, not `127.0.0.1`, so Firebase Google Sign-In works).
- Server entry point: `server.ts` (Express + Vite middleware on port 3000).

## Where Notes Live

1. **Google Drive (source of truth)**: `MyKeep/mykeep-workspace.json` in the signed-in user's Google Drive (`drive.file` scope — the app only touches its own `MyKeep` folder and always asks confirmation before writing/deleting in Drive).
2. **Browser offline cache**: `localStorage` per user (`src/lib/driveStore.ts`), synced to the local Express bridge while open.
3. **Local MCP bridge cache**: `.mykeep-data/bridge-workspaces.json` (gitignored, mode `0600`). Survives server restarts so Claude can read notes and queue new notes/edits even before the browser tab is opened. When the user opens `http://localhost:3000`, queued mutations appear immediately and can be saved to Google Drive with one click (**Salvar no Drive / Save to Drive**).

## Connecting Claude via MCP

- **Endpoint**: `POST http://localhost:3000/mcp` (JSON-RPC 2.0 over HTTP)
- **Auth header**: `Authorization: Bearer kpr_...`
- **Generating a token**: Open `http://localhost:3000` → sidebar **Claude & Antigravity** → create a token.
- **Persistence**: Hashed tokens (SHA-256 only, never plaintext) are stored in `.mykeep-data/agent-tokens.json` (gitignored), so tokens **persist across server restarts**.

### Claude Desktop Config (`claude_desktop_config.json`) — Recommended for Windows/Mac App

Claude Desktop runs local MCP servers over **stdio** (it does NOT connect directly to `http://localhost` URLs via cloud Connectors, which is why remote connectors fail or ask for `claude remote-control`). Use the included zero-dependency `mcp-stdio.mjs` bridge in `%APPDATA%\Claude\claude_desktop_config.json` (Windows) or `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS):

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
| `list_notes` | List notes (optional filters: `tag`, `search`, `includeArchived`, `includeTrashed`) |
| `get_note` | Fetch a single note by `noteId` |
| `create_note` | Create a text or checklist note (`title`, `content`, `isChecklist`, `checklist`, `tags`, `color`, `pinned`, `reminderAt`) — auto-applies matching tag rules |
| `update_note` | Patch an existing note (`noteId` + any note fields) |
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

- `server.ts` — Express server, `/mcp`, `/api/v1/*`, `/api/bridge/*` SSE stream
- `server/mcp.ts` — MCP tool handlers & persisted bridge workspace state
- `server/auth.ts` — Firebase ID token verification & persisted SHA-256 agent tokens
- `src/lib/driveStore.ts` — Google Drive v3 API + offline local cache
- `src/lib/firebase.ts` — Firebase Auth (`drive.file` scope, in-memory OAuth access token only)
- `src/lib/i18n.tsx` — Bilingual PT / EN language provider (`mykeep_lang`)
- `src/components/AgentsHub.tsx` — Token management, tag rules, MCP playground

## Rules to Preserve

- Never commit `.mykeep-data/`, `.env`, or plaintext `kpr_` tokens.
- Never store Google Drive OAuth access tokens in `localStorage` or `sessionStorage` (keep strictly in memory in `src/lib/firebase.ts`).
- Never perform Google Drive writes/deletions without explicit user confirmation via `DriveConfirmModal`.

## Notes for Claude on Windows (user workflow)

- Install with `npm install --legacy-peer-deps` (plain `npm install` hits peer-dep conflicts; bun is not installed). AI features need `GEMINI_API_KEY` in `.env` (copy `.env.example`).
- Add `localhost` to Firebase Console → Authentication → Settings → Authorized domains, or login fails.
- Creating many notes via MCP/API: send them **one at a time, ~2 s apart**, then `list_notes` and report the real count. Rapid parallel/sequential calls overwrite each other (`applyLocalMutation` reads stale `stateRef.current` in `src/App.tsx`). Skip titles that already exist.
- The `mykeep` MCP is registered per project (`claude mcp add --transport http --scope local mykeep http://localhost:3000/mcp --header "Authorization: Bearer <token>"`); it needs `npm run dev` running. If it returns 401, the token was revoked: generate a new one in the app.
- Source data for project-idea notes: `notas-mykeep.json` in Google Drive (`G:\My Drive`).
