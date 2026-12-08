// Minimal types for the part of Node's built-in `node:sqlite` that src/test/memoryDb.ts uses. Declared by
// hand so @types/node does not leak Node globals into the React Native app's types.
declare module 'node:sqlite' {
  export class StatementSync {
    columns(): unknown[];
    setReturnArrays(enabled: boolean): void;
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
  }
  export class DatabaseSync {
    constructor(path: string);
    prepare(sql: string): StatementSync;
    exec(sql: string): void;
    close(): void;
  }
}

// The few Node built-ins the nightly real-server suite uses (this package does not depend on @types/node).
declare module 'node:crypto' {
  export function randomUUID(): string;
}
declare module 'node:child_process' {
  export function execFileSync(
    file: string,
    args: string[],
    options?: { encoding: 'utf8'; input?: string },
  ): string;
}
