// Build-time feature flags.
// Changes Board is demo-only for now: enabled in dev, hidden in production builds unless VITE_FEATURE_BOARD=true.
const boardFlag = import.meta.env.VITE_FEATURE_BOARD;
export const FEATURE_BOARD = boardFlag === "true" || (import.meta.env.DEV && boardFlag !== "false");
