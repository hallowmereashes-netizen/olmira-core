// Internal compatibility entry. Published consumers must use package exports,
// where the root is browser-safe and server code is available only via ./server.
export * from "./server.js";
