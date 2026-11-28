import { createAuthClient } from "better-auth/react";

/** Browser auth client – talks only to this app's /api/auth routes. */
export const authClient = createAuthClient();
