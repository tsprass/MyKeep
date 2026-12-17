#!/usr/bin/env node
/**
 * Zero-dependency MCP stdio-to-HTTP bridge for Claude Desktop.
 * Connects Claude Desktop directly to a local MyKeep server (http://localhost:3000/mcp)
 * without cloud proxies or `claude remote-control`.
 *
 * Environment variables:
 *   MYKEEP_URL   - Default: http://localhost:3000/mcp
 *   MYKEEP_TOKEN - Your kpr_... token from MyKeep -> Claude & Antigravity
 */
import readline from 'node:readline';

const MYKEEP_URL = (process.env.MYKEEP_URL || 'http://localhost:3000/mcp').trim();
const MYKEEP_TOKEN = (process.env.MYKEEP_TOKEN || '').trim();

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

function sendJson(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }

  const isNotification = msg.id === undefined || msg.id === null;

  // Handle initialize locally if server is unreachable? No — forward when reachable,
  // but strictly skip stdout response for JSON-RPC notifications per MCP stdio spec.
  if (isNotification) {
    if (MYKEEP_TOKEN) {
      fetch(MYKEEP_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${MYKEEP_TOKEN}`,
        },
        body: JSON.stringify(msg),
      }).catch(() => {});
    }
    return;
  }

  if (!MYKEEP_TOKEN) {
    sendJson({
      jsonrpc: '2.0',
      id: msg.id,
      error: {
        code: -32001,
        message:
          'MYKEEP_TOKEN is missing in claude_desktop_config.json env. Generate a token in MyKeep -> Claude & Antigravity.',
      },
    });
    return;
  }

  try {
    const res = await fetch(MYKEEP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${MYKEEP_TOKEN}`,
      },
      body: JSON.stringify(msg),
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      sendJson({
        jsonrpc: '2.0',
        id: msg.id,
        error: {
          code: -32002,
          message: `Unexpected response from ${MYKEEP_URL} (HTTP ${res.status}, ${contentType}). Make sure MYKEEP_URL points to http://localhost:3000/mcp.`,
        },
      });
      return;
    }

    const data = await res.json();
    if (!res.ok && !data.error) {
      sendJson({
        jsonrpc: '2.0',
        id: msg.id,
        error: {
          code: -32003,
          message: data.error || `HTTP ${res.status} from MyKeep server`,
        },
      });
      return;
    }

    // Ensure response carries the exact request id
    sendJson({ jsonrpc: '2.0', ...data, id: msg.id });
  } catch (err) {
    sendJson({
      jsonrpc: '2.0',
      id: msg.id,
      error: {
        code: -32000,
        message: `Could not reach MyKeep at ${MYKEEP_URL} (${err instanceof Error ? err.message : String(err)}). Make sure MyKeep is running locally (npm run dev).`,
      },
    });
  }
});
