import { createAuthClient } from "better-auth/react";
import { twoFactorClient } from "better-auth/client/plugins";

/** Browser-side auth client. The app checks `twoFactorRedirect` after sign-in itself. */
export const authClient = createAuthClient({
  plugins: [twoFactorClient()],
});
