/**
 * The part of the Cloudflare D1 binding the receiver uses (types only).
 * https://developers.cloudflare.com/d1/worker-api/
 *
 * @typedef {object} D1Statement
 * @property {(...values: unknown[]) => D1Statement} bind
 * @property {() => Promise<{ results: Record<string, unknown>[] }>} all
 * @property {() => Promise<unknown>} run
 *
 * @typedef {object} D1
 * @property {(sql: string) => D1Statement} prepare
 * @property {(statements: D1Statement[]) => Promise<unknown[]>} batch
 * @property {(sql: string) => Promise<unknown>} exec
 */

export {};
