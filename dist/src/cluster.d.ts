/** Deterministic failure grouping: no AI needed, always on. */
import type { Cluster, ErrorInfo, TestCase } from './types.js';
/** Replace volatile parts of an error line so equal causes compare equal. */
export declare function normalizeLine(line: string): string;
/** Pull the locator a Playwright error talks about, if any. */
export declare function extractLocator(message: string): string | undefined;
/** The most specific error of one attempt: the first that is not a generic timeout. */
export declare function attemptError(errors: ErrorInfo[]): ErrorInfo | undefined;
/**
 * The attempt to diagnose: the last one that has an error. For a flaky test that is the failed
 * run before the passing retry.
 */
export declare function primaryAttempt(test: TestCase): {
    attempt: TestCase['attempts'][number];
    error: ErrorInfo;
} | undefined;
export declare function primaryError(test: TestCase): ErrorInfo | undefined;
export declare function errorSignature(err: ErrorInfo): string;
export declare function humanTitle(err: ErrorInfo): string;
/**
 * Group failed and flaky tests by signature. A flaky test is grouped by the error of its failed
 * attempt, so it joins a failure group with the same cause or forms a flaky-only group.
 * Groups with failures come first (so they get the AI budget first), ranked by failed tests,
 * then new failures, then tests affected.
 */
export declare function clusterFailures(tests: TestCase[]): Cluster[];
/** Groups with at least one failed test (the "failure groups" of a report). */
export declare function failureGroups(clusters: Cluster[]): Cluster[];
/** Groups made only of flaky tests. */
export declare function flakyGroups(clusters: Cluster[]): Cluster[];
