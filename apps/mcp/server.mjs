// MCP server over stdio: one JSON-RPC message per line. stdout carries the protocol only.
import { createInterface } from 'node:readline';
import { expiryNotice } from './client.mjs';
import { checkArgs, tools } from './tools.mjs';

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const send = (message) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

async function callTool({ name, arguments: args = {}, _meta }) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
  let step = 0;
  const progress = (message) => {
    if (_meta?.progressToken === undefined) return;
    const params = { progressToken: _meta.progressToken, progress: ++step, message };
    send({ method: 'notifications/progress', params });
  };
  try {
    checkArgs(tool.inputSchema, args);
    const result = await tool.run(args, progress);
    const texts = [JSON.stringify(result, null, 2), expiryNotice()].filter(Boolean);
    return { content: texts.map((text) => ({ type: 'text', text })) };
  } catch (error) {
    // Tool failures are results, so the model can read them and act.
    return { content: [{ type: 'text', text: error.message }], isError: true };
  }
}

async function handle(method, params = {}) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: VERSIONS.includes(params.protocolVersion)
          ? params.protocolVersion
          : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'infu-foundry', version: '0.1.0' },
      };
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: tools.map(({ run: _run, ...tool }) => tool) };
    case 'tools/call':
      return callTool(params);
    default:
      throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }
}

createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({ id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  // Notifications and stray responses need no answer.
  if (message?.id === undefined || !message.method) return;
  try {
    send({ id: message.id, result: await handle(message.method, message.params) });
  } catch (error) {
    send({ id: message.id, error: { code: error.code ?? -32603, message: error.message } });
  }
});
