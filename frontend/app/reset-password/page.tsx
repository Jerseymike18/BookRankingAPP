import type { Metadata } from "next";
import ResetPasswordClient from "./ResetPasswordClient";

export const metadata: Metadata = { title: "Reset your password" };

// Where the reset email's link lands: /reset-password#token_hash=<token>. All
// client-side, because the token lives in the URL fragment, which the server
// never sees. See lib/password-reset.ts.
export default function ResetPasswordPage() {
  return <ResetPasswordClient />;
}
