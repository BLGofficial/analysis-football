// Vitest runs outside Next's "react-server" condition, where the real `server-only`
// package throws on import. Next enforces the boundary at build time; tests only need the import to resolve.
export {};
