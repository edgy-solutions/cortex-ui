/**
 * The bound on one task-queue read, in its own leaf module so the client (which cancels the socket at it) and
 * the refresher (which settles the refresh at it) read ONE figure, and a test that mocks `@/api/client` cannot
 * take the bound away with it. See `createQueueRefresher` (`@/lib/humanTaskQueue`).
 */
export const QUEUE_READ_TIMEOUT_MS = 15_000;
