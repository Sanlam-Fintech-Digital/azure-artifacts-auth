/** Bad arguments or flags. Exit code 2. */
export class UsageError extends Error {}

/** The sign-in or the configuration of a feed failed. Exit code 1. */
export class AuthError extends Error {}
