// Accounts that can open Debug Mode, by user id. This only hides the menu:
// anything that must stay private needs a database rule instead.
const DEBUG_USER_IDS = new Set(['b23bec9d-7b21-44f1-b5c2-6c9bf94bafdc']);

export const canUseDebugMode = (userId?: string | null) => !!userId && DEBUG_USER_IDS.has(userId);
