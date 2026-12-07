// Checks what the Action produced in the "Action end to end" CI job.
//
//   node scripts/check-action-e2e.mjs <reportDir> <anthropic|federation|openai|none> <mockLogFile>
//
// Env: OUT_TOTAL, OUT_PASSED, OUT_FAILED, OUT_FLAKY, OUT_PASS_RATE (the Action's outputs).
import fs from 'node:fs';
import path from 'node:path';

const [reportDir, mode, logFile] = process.argv.slice(2);
const errors = [];
const check = (ok, msg) => {
  if (!ok) errors.push(msg);
};

const report = JSON.parse(fs.readFileSync(path.join(reportDir, 'data', 'report.json'), 'utf8'));
check(fs.existsSync(path.join(reportDir, 'index.html')), 'index.html missing');
check(fs.existsSync(path.join(reportDir, 'summary.md')), 'summary.md missing');

// Fixture test/fixtures/action-e2e.xml: 5 tests, 1 passed, 2 failed, 1 flaky, 1 skipped,
// 2 failure groups plus 1 flaky-only group.
const s = report.stats;
check(s.total === 5 && s.passed === 1 && s.failed === 2 && s.flaky === 1 && s.skipped === 1, `unexpected stats ${JSON.stringify(s)}`);
const failureGroups = report.clusters.filter((c) => c.failed > 0).length;
const flakyGroups = report.clusters.filter((c) => c.failed === 0).length;
check(failureGroups === 2, `expected 2 failure groups, got ${failureGroups}`);
check(flakyGroups === 1, `expected 1 flaky group, got ${flakyGroups}`);
check(process.env.OUT_FAILURE_GROUPS === '2', `output failure-groups=${process.env.OUT_FAILURE_GROUPS}, expected 2`);

// The Action's outputs must match the report.
const outputs = { OUT_TOTAL: s.total, OUT_PASSED: s.passed, OUT_FAILED: s.failed, OUT_FLAKY: s.flaky };
for (const [name, want] of Object.entries(outputs)) check(process.env[name] === String(want), `output ${name}=${process.env[name]}, expected ${want}`);
check(process.env.OUT_PASS_RATE === '50.0', `output pass-rate=${process.env.OUT_PASS_RATE}, expected 50.0`);

const requests = fs.existsSync(logFile)
  ? fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  : [];

if (mode === 'none') {
  check(report.clusters.every((c) => !c.ai && !c.aiError), 'AI ran without an API key');
  check(requests.length === 0, `mock AI got ${requests.length} request(s) without an API key`);
} else {
  const anthropicLike = mode === 'anthropic' || mode === 'federation';
  const model = anthropicLike ? 'claude-haiku-5-5' : 'gpt-4.1-mini';
  // Federation: the SDK first exchanges the GitHub OIDC token, then calls with the access token.
  const exchanges = requests.filter((r) => r.path.endsWith('/v1/oauth/token'));
  if (mode === 'federation') {
    check(exchanges.length >= 1, 'federation: no token exchange reached the mock');
    for (const x of exchanges) {
      check(x.grantType === 'urn:ietf:params:oauth:grant-type:jwt-bearer', `federation: grant_type ${x.grantType}`);
      check(x.assertionIsJwt, 'federation: the assertion sent was not a JWT (GitHub OIDC token missing?)');
      check(x.federationRuleId === 'fdrl_mock', `federation: rule ${x.federationRuleId}, expected fdrl_mock`);
    }
  } else check(exchanges.length === 0, `${mode}: unexpected token exchange`);
  const calls = requests.filter((r) => !r.path.endsWith('/v1/oauth/token'));
  for (const c of report.clusters) {
    check(!c.aiError, `group "${c.title}" has aiError: ${c.aiError}`);
    check(c.ai?.summary === 'Mock AI summary', `group "${c.title}" has no AI insight`);
    // Empty ai-model input must fall back to the provider's default model.
    check(c.ai?.model === model, `group "${c.title}" model ${c.ai?.model}, expected ${model}`);
  }
  check(calls.length === report.clusters.length, `mock AI got ${calls.length} request(s), expected ${report.clusters.length}`);
  for (const r of calls) {
    // The Anthropic SDK sends the API key as x-api-key or, on current API versions, as a bearer token.
    if (mode === 'anthropic') check(r.path === '/v1/messages' && (r.hasApiKeyHeader || r.hasBearer), `bad Anthropic request ${JSON.stringify(r)}`);
    else if (mode === 'federation') check(r.path === '/v1/messages' && r.federatedBearer && !r.hasApiKeyHeader, `federation: call not made with the exchanged token ${JSON.stringify(r)}`);
    else check(r.path === '/v1/chat/completions' && r.hasBearer, `bad OpenAI request ${JSON.stringify(r)}`);
    check(r.model === model, `request used model ${r.model}, expected ${model}`);
  }
  const summary = fs.readFileSync(path.join(reportDir, 'summary.md'), 'utf8');
  check(summary.includes('**AI hint:** Mock AI summary'), 'summary.md has no AI hint');
}

if (errors.length) {
  for (const e of errors) console.error(`::error::${e}`);
  process.exit(1);
}
console.log(`Action end to end (${mode}): ${s.total} tests, ${report.clusters.length} groups, ${requests.length} AI request(s): OK`);
