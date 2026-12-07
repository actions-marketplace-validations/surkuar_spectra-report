import type { AiInsight, Cluster, TestCase } from './types.js';
export type AiProvider = 'anthropic' | 'openai';
export interface AiOptions {
    provider: AiProvider;
    /** Empty for Anthropic means: let the SDK resolve a token, federation or a profile. */
    apiKey: string;
    model: string;
    baseUrl?: string;
    maxClusters: number;
    maxChars: number;
    timeoutMs: number;
    /** Retries per call on 429, 5xx and connection errors (Anthropic, via the SDK). Default: SDK's. */
    maxRetries?: number;
    extraRedactions?: RegExp[];
}
/** Which Anthropic credential the environment offers besides an API key, if any. */
export declare function anthropicKeylessCredential(env: NodeJS.ProcessEnv): 'auth-token' | 'federation' | 'profile' | undefined;
export declare const DEFAULT_MODELS: Record<AiProvider, string>;
/**
 * Reads AI settings from the environment. Empty values count as unset: the GitHub Action
 * passes every optional input through, so `SPECTRA_AI_PROVIDER=''` is the normal case.
 */
export declare function aiOptionsFromEnv(env?: NodeJS.ProcessEnv, warn?: (msg: string) => void): AiOptions | undefined;
export declare const SYSTEM_PROMPT = "You are a senior test automation engineer triaging failed end-to-end tests (usually Playwright).\nYou get one group of failures that share the same error signature.\nExplain the most likely root cause and the most useful next step for the engineer.\nBe concrete and short. Never invent file names or code that is not in the input.\nReply with ONLY a JSON object, no markdown, with exactly these keys:\n{\"summary\": string (max 25 words, what is failing),\n \"likelyCause\": string (max 40 words),\n \"suggestedFix\": string (max 60 words, actionable; may include a short code hint),\n \"category\": one of \"locator\" | \"timing\" | \"test-data\" | \"environment\" | \"product-bug\" | \"assertion\" | \"unknown\",\n \"confidence\": number between 0 and 1}";
export declare function buildPrompt(cluster: Cluster, tests: TestCase[], maxChars: number, extra?: RegExp[]): string;
export declare function parseInsight(text: string, model?: string): AiInsight;
/** Injectable fetch, for tests and proxies. Headers arrive as a plain object with lower-case names. */
export type FetchLike = (url: string, init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
}) => Promise<{
    ok: boolean;
    status: number;
    text(): Promise<string>;
}>;
export declare function callModel(prompt: string, opts: AiOptions, fetchImpl?: FetchLike): Promise<string>;
export interface ExplainResult {
    calls: number;
    cacheHits: number;
    errors: number;
}
/**
 * Adds `ai` to each cluster. Cached answers (by signature) are reused without a call.
 * Failures are recorded on the cluster as `aiError` and never thrown.
 */
export declare function explainClusters(clusters: Cluster[], testsById: Map<string, TestCase>, opts: AiOptions, cache: Record<string, AiInsight>, fetchImpl?: FetchLike, log?: (msg: string) => void): Promise<ExplainResult>;
