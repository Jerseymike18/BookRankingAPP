import { describe, expect, it } from "vitest";
import { isDeadLink, passwordError, requestError, resetToken } from "@/lib/password-reset";

describe("the token in a reset link", () => {
  it("is read from the fragment, with Supabase's pkce_ prefix kept", () => {
    expect(resetToken("#token_hash=pkce_0a1b2c")).toBe("pkce_0a1b2c");
    expect(resetToken("#token_hash=abc-DEF&type=recovery")).toBe("abc-DEF");
  });
  it("is null when missing, empty, or an unfilled template placeholder", () => {
    for (const h of ["", "#", "#token_hash=", "#other=1", "#token_hash={{ .TokenHash }}"]) {
      expect(resetToken(h)).toBeNull();
    }
  });
});

describe("a rejected link", () => {
  it("is dead when Supabase refuses it, but not when we were offline or throttled", () => {
    expect(isDeadLink({ code: "otp_expired", status: 403 })).toBe(true);
    expect(isDeadLink({ code: "over_request_rate_limit", status: 429 })).toBe(false);
    expect(isDeadLink({ status: 0 })).toBe(false);
    expect(isDeadLink({ status: 503 })).toBe(false);
    expect(isDeadLink({})).toBe(false);
  });
});

describe("messages", () => {
  it("never pass on that the mail service refused an address", () => {
    const msg = requestError({ code: "email_address_not_authorized", status: 400, message: "Email address not authorized" });
    expect(msg).toMatch(/Couldn’t send the email/);
  });
  it("tell throttled, offline and bad input apart", () => {
    expect(requestError({ code: "over_email_send_rate_limit", status: 429 })).toMatch(/Wait a minute/);
    expect(requestError({ status: 0 })).toMatch(/connection/);
    expect(requestError({ code: "email_address_invalid", status: 400 })).toMatch(/valid email/);
    expect(passwordError({ status: 0 })).toMatch(/connection/);
    expect(passwordError({ code: "same_password", status: 422 })).toMatch(/current password/);
  });
  it("say what a strong enough password needs, in the project's own words", () => {
    const message = "Password should be at least 10 characters.";
    expect(passwordError({ code: "weak_password", status: 422, message })).toBe(message);
  });
});
