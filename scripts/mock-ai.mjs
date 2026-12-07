// Tiny stand-in for the Anthropic and OpenAI-compatible APIs, used by CI to run the
// real Action end to end without a key or network access. Node built-ins only.
//
//   node scripts/mock-ai.mjs [port] [logFile]
//
// Answers POST .../v1/messages (Anthropic) and POST .../chat/completions (OpenAI)
// with a fixed insight, and POST .../v1/oauth/token (Workload Identity Federation)
// with a fixed access token. Appends one JSON line per request to logFile.
import fs from 'node:fs';
import http from 'node:http';

const port = Number(process.argv[2] ?? 8787);
const logFile = process.argv[3] ?? 'mock-ai-requests.jsonl';

const insight = JSON.stringify({
  summary: 'Mock AI summary',
  likelyCause: 'Mock likely cause',
  suggestedFix: 'Mock suggested fix',
  category: 'timing',
  confidence: 0.5,
});

const FEDERATED_TOKEN = 'mock-federated-access-token';

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') return res.end('ok');
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    let json = {};
    try {
      json = JSON.parse(body || '{}');
    } catch {
      // logged as-is below
    }
    const path = req.url ?? '';
    const anthropic = path.endsWith('/v1/messages');
    const openai = path.endsWith('/chat/completions');
    const exchange = path.endsWith('/v1/oauth/token');
    fs.appendFileSync(
      logFile,
      JSON.stringify({
        path,
        model: json.model,
        // Record whether auth was sent, never the value.
        hasApiKeyHeader: Boolean(req.headers['x-api-key']),
        hasBearer: /^Bearer \S+/.test(req.headers.authorization ?? ''),
        federatedBearer: req.headers.authorization === `Bearer ${FEDERATED_TOKEN}`,
        ...(exchange
          ? {
              grantType: json.grant_type,
              assertionIsJwt: typeof json.assertion === 'string' && json.assertion.split('.').length === 3,
              federationRuleId: json.federation_rule_id,
            }
          : {}),
      }) + '\n',
    );
    res.setHeader('content-type', 'application/json');
    if (req.method === 'POST' && exchange) {
      return res.end(JSON.stringify({ access_token: FEDERATED_TOKEN, token_type: 'Bearer', expires_in: 600 }));
    }
    if (req.method !== 'POST' || (!anthropic && !openai)) {
      res.statusCode = 404;
      return res.end(JSON.stringify({ error: `mock-ai: no route for ${req.method} ${path}` }));
    }
    res.end(
      JSON.stringify(
        anthropic
          ? { content: [{ type: 'text', text: insight }] }
          : { choices: [{ message: { content: insight } }] },
      ),
    );
  });
});

server.listen(port, '127.0.0.1', () => console.log(`mock-ai listening on http://127.0.0.1:${port}, logging to ${logFile}`));
