import { primaryError } from './cluster.js';
import { redact } from './redact.js';
import { truncate } from './util.js';
/** Which Anthropic credential the environment offers besides an API key, if any. */
export function anthropicKeylessCredential(env) {
    const str = (name) => env[name]?.trim() || undefined;
    if (str('ANTHROPIC_AUTH_TOKEN'))
        return 'auth-token';
    if (str('ANTHROPIC_FEDERATION_RULE_ID') && str('ANTHROPIC_ORGANIZATION_ID'))
        return 'federation';
    if (str('ANTHROPIC_PROFILE'))
        return 'profile';
    return undefined;
}
export const DEFAULT_MODELS = {
    anthropic: 'claude-haiku-5-5',
    openai: 'gpt-4.1-mini',
};
/**
 * Reads AI settings from the environment. Empty values count as unset: the GitHub Action
 * passes every optional input through, so `SPECTRA_AI_PROVIDER=''` is the normal case.
 */
export function aiOptionsFromEnv(env = process.env, warn = (m) => console.error(m)) {
    const str = (name) => env[name]?.trim() || undefined;
    const ai = str('SPECTRA_AI')?.toLowerCase();
    if (ai === 'off' || ai === 'false')
        return undefined;
    let provider;
    const explicit = str('SPECTRA_AI_PROVIDER')?.toLowerCase();
    if (explicit === 'anthropic' || explicit === 'openai')
        provider = explicit;
    else {
        if (explicit)
            warn(`spectra: unknown SPECTRA_AI_PROVIDER "${explicit}" (expected anthropic or openai); choosing from the API key set`);
        provider =
            str('ANTHROPIC_API_KEY') || anthropicKeylessCredential(env) ? 'anthropic' : str('OPENAI_API_KEY') ? 'openai' : undefined;
    }
    if (!provider)
        return undefined;
    const apiKey = str('SPECTRA_AI_API_KEY') ?? str(provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'OPENAI_API_KEY');
    const baseUrl = str('SPECTRA_AI_BASE_URL');
    // Anthropic also works without a key: an auth token, federation, a named profile, or, when
    // the provider is chosen explicitly, the active `ant auth login` profile.
    const keyless = provider === 'anthropic' && (anthropicKeylessCredential(env) || explicit === 'anthropic');
    if (!apiKey && !baseUrl && !keyless) {
        if (explicit)
            warn(`spectra: SPECTRA_AI_PROVIDER is ${provider} but no API key or base URL is set; AI is off`);
        return undefined;
    }
    const num = (name, fallback, min) => {
        const raw = str(name);
        if (raw === undefined)
            return fallback;
        const n = Number(raw);
        if (Number.isFinite(n) && n >= min)
            return Math.floor(n);
        warn(`spectra: ignoring ${name}="${raw}" (expected a number >= ${min}); using ${fallback}`);
        return fallback;
    };
    return {
        provider,
        apiKey: apiKey ?? '',
        model: str('SPECTRA_AI_MODEL') ?? DEFAULT_MODELS[provider],
        baseUrl,
        maxClusters: num('SPECTRA_AI_MAX_CLUSTERS', 10, 0),
        maxChars: num('SPECTRA_AI_MAX_CHARS', 6000, 1),
        timeoutMs: num('SPECTRA_AI_TIMEOUT_MS', 30000, 1),
    };
}
export const SYSTEM_PROMPT = `You are a senior test automation engineer triaging failed end-to-end tests (usually Playwright).
You get one group of failures that share the same error signature.
Explain the most likely root cause and the most useful next step for the engineer.
Be concrete and short. Never invent file names or code that is not in the input.
Reply with ONLY a JSON object, no markdown, with exactly these keys:
{"summary": string (max 25 words, what is failing),
 "likelyCause": string (max 40 words),
 "suggestedFix": string (max 60 words, actionable; may include a short code hint),
 "category": one of "locator" | "timing" | "test-data" | "environment" | "product-bug" | "assertion" | "unknown",
 "confidence": number between 0 and 1}`;
export function buildPrompt(cluster, tests, maxChars, extra = []) {
    const parts = [];
    parts.push(`Error signature: ${cluster.signature}`);
    parts.push(`Tests affected: ${cluster.testIds.length} (${cluster.newFailures} new since the previous run)`);
    const list = tests.slice(0, 10).map((t) => `- ${[t.project, t.file, ...t.titlePath].filter(Boolean).join(' > ')}`);
    parts.push(`Affected tests:\n${list.join('\n')}${tests.length > 10 ? `\n- ...and ${tests.length - 10} more` : ''}`);
    for (const [i, t] of tests.slice(0, 3).entries()) {
        const err = primaryError(t);
        const lastAttempt = t.attempts[t.attempts.length - 1];
        const failedSteps = lastAttempt ? flattenSteps(lastAttempt.steps).filter((s) => s.error).map((s) => s.title) : [];
        const recentSteps = lastAttempt ? flattenSteps(lastAttempt.steps).slice(-8).map((s) => s.title) : [];
        parts.push([
            `Example ${i + 1}: ${t.titlePath.join(' > ')}`,
            `Retries: ${t.attempts.length - 1}. History (oldest first): ${(t.history ?? []).slice(-10).map((h) => h.status).join(', ') || 'none'}`,
            err ? `Error:\n${truncate(err.message, 1500)}` : '',
            err?.snippet ? `Code snippet:\n${truncate(err.snippet, 1200)}` : '',
            failedSteps.length ? `Failed steps: ${failedSteps.join(' | ')}` : '',
            recentSteps.length ? `Last steps: ${recentSteps.join(' | ')}` : '',
        ]
            .filter(Boolean)
            .join('\n'));
    }
    return truncate(redact(parts.join('\n\n'), extra), maxChars);
}
function flattenSteps(steps) {
    const out = [];
    for (const s of steps) {
        out.push(s);
        out.push(...flattenSteps(s.steps));
    }
    return out;
}
const CATEGORIES = ['locator', 'timing', 'test-data', 'environment', 'product-bug', 'assertion', 'unknown'];
export function parseInsight(text, model) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start)
        throw new Error('AI reply contained no JSON object');
    const obj = JSON.parse(text.slice(start, end + 1));
    const str = (v, max) => truncate(typeof v === 'string' ? v.trim() : '', max);
    const category = CATEGORIES.includes(obj.category) ? obj.category : 'unknown';
    const confidence = Math.min(1, Math.max(0, Number(obj.confidence) || 0));
    const insight = {
        summary: str(obj.summary, 300),
        likelyCause: str(obj.likelyCause, 500),
        suggestedFix: str(obj.suggestedFix, 800),
        category,
        confidence,
        model,
    };
    if (!insight.summary && !insight.likelyCause)
        throw new Error('AI reply was missing summary and likelyCause');
    return insight;
}
/** One SDK client per options object, so a federation token is exchanged once per run. */
const clients = new WeakMap();
let sdk;
function loadSdk() {
    sdk ??= import('@anthropic-ai/sdk').catch((e) => {
        sdk = undefined;
        throw new Error(`the Anthropic SDK (@anthropic-ai/sdk) could not be loaded: ${e?.message ?? e}`);
    });
    return sdk;
}
async function anthropicClient(opts, fetchImpl) {
    const known = fetchImpl ? undefined : clients.get(opts);
    if (known)
        return known;
    const { default: AnthropicClient } = await loadSdk();
    const client = new AnthropicClient({
        // An explicit key wins. Undefined lets the SDK read ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN,
        // federation or a profile, in its documented order. Empty env values count as unset.
        apiKey: opts.apiKey || undefined,
        baseURL: opts.baseUrl?.replace(/\/$/, '') || undefined,
        timeout: opts.timeoutMs,
        ...(opts.maxRetries !== undefined ? { maxRetries: opts.maxRetries } : {}),
        ...(fetchImpl ? { fetch: adaptFetch(fetchImpl) } : {}),
    });
    if (!fetchImpl)
        clients.set(opts, client);
    return client;
}
/** Lets a FetchLike stand in for the fetch the SDK expects. */
function adaptFetch(fetchImpl) {
    return (async (input, init = {}) => {
        const res = await fetchImpl(String(input instanceof Request ? input.url : input), {
            method: init.method ?? 'GET',
            headers: Object.fromEntries(new Headers(init.headers)),
            body: typeof init.body === 'string' ? init.body : '',
            signal: init.signal ?? undefined,
        });
        if (res instanceof Response)
            return res;
        return new Response(await res.text(), { status: res.status, headers: { 'content-type': 'application/json' } });
    });
}
export async function callModel(prompt, opts, fetchImpl) {
    if (opts.provider === 'anthropic') {
        const client = await anthropicClient(opts, fetchImpl);
        const { APIError } = await loadSdk();
        let message;
        try {
            message = await client.messages.create({
                model: opts.model,
                max_tokens: 700,
                system: SYSTEM_PROMPT,
                messages: [{ role: 'user', content: prompt }],
            });
        }
        catch (e) {
            if (e instanceof APIError)
                throw new Error(`Anthropic API ${e.status ?? 'error'}: ${truncate(e.message, 300)}`);
            throw e;
        }
        return message.content
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('');
    }
    const signal = AbortSignal.timeout(opts.timeoutMs);
    const doFetch = fetchImpl ?? fetch;
    const url = `${(opts.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`;
    const headers = { 'content-type': 'application/json' };
    if (opts.apiKey)
        headers.authorization = `Bearer ${opts.apiKey}`;
    const res = await doFetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            model: opts.model,
            temperature: 0.2,
            max_tokens: 700,
            messages: [
                { role: 'system', content: SYSTEM_PROMPT },
                { role: 'user', content: prompt },
            ],
        }),
        signal,
    });
    const body = await res.text();
    if (!res.ok)
        throw new Error(`OpenAI-compatible API ${res.status}: ${truncate(body, 300)}`);
    const json = JSON.parse(body);
    return json.choices?.[0]?.message?.content ?? '';
}
/**
 * A usable cached insight for this signature, or undefined. Signatures come from error
 * text, so only own keys count: "__proto__" or "constructor" must not match built-ins
 * of Object. The cache is read from history.json, so entries are checked too.
 */
function cachedInsight(cache, signature) {
    if (!Object.prototype.hasOwnProperty.call(cache, signature))
        return undefined;
    const v = cache[signature];
    if (!v || typeof v !== 'object')
        return undefined;
    if (typeof v.summary !== 'string' && typeof v.likelyCause !== 'string')
        return undefined;
    return {
        summary: typeof v.summary === 'string' ? v.summary : '',
        likelyCause: typeof v.likelyCause === 'string' ? v.likelyCause : '',
        suggestedFix: typeof v.suggestedFix === 'string' ? v.suggestedFix : '',
        category: CATEGORIES.includes(v.category) ? v.category : 'unknown',
        confidence: Math.min(1, Math.max(0, Number(v.confidence) || 0)),
        model: typeof v.model === 'string' ? v.model : undefined,
    };
}
/**
 * Adds `ai` to each cluster. Cached answers (by signature) are reused without a call.
 * Failures are recorded on the cluster as `aiError` and never thrown.
 */
export async function explainClusters(clusters, testsById, opts, cache, fetchImpl, log = () => { }) {
    const result = { calls: 0, cacheHits: 0, errors: 0 };
    for (const c of clusters) {
        const cached = cachedInsight(cache, c.signature);
        if (cached) {
            c.ai = { ...cached, cached: true };
            result.cacheHits++;
            continue;
        }
        if (result.calls >= opts.maxClusters)
            continue;
        result.calls++;
        try {
            const tests = c.testIds.map((id) => testsById.get(id)).filter((t) => !!t);
            const text = await callModel(buildPrompt(c, tests, opts.maxChars, opts.extraRedactions), opts, fetchImpl);
            c.ai = parseInsight(text, opts.model);
            // defineProperty, not `cache[key] =`: a signature such as "__proto__" must become
            // an ordinary entry, not replace the object's prototype.
            Object.defineProperty(cache, c.signature, { value: { ...c.ai, cached: undefined }, enumerable: true, writable: true, configurable: true });
        }
        catch (e) {
            result.errors++;
            c.aiError = truncate(String(e?.message ?? e), 300);
            log(`spectra: AI analysis skipped for "${truncate(c.title, 60)}": ${c.aiError}`);
        }
    }
    return result;
}
