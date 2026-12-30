/** Leaving a deleted account: every refused request must end on the page that says why. */
import { beforeEach, expect, it, vi } from "vitest";

const auth = { getUser: vi.fn(), signOut: vi.fn() };
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowserClient: () => ({ auth }) }));
vi.mock("@/lib/predict-jobs", () => ({ clearPredictJobs: vi.fn() }));
vi.mock("@/lib/draft-storage", () => ({ clearAllDrafts: vi.fn() }));

const replace = vi.fn();
let leaveIfDeleted: () => Promise<boolean>;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal("window", { location: { replace } });
  auth.signOut.mockResolvedValue({ error: null });
  ({ leaveIfDeleted } = await import("@/lib/leave-deleted"));
});

it("signs out and explains when the account is gone", async () => {
  auth.getUser.mockResolvedValue({ error: { code: "user_not_found" } });
  expect(await leaveIfDeleted()).toBe(true);
  expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(replace).toHaveBeenCalledWith("/login?deleted=1");
});

it("gives requests refused together, and later ones, the same answer", async () => {
  auth.getUser
    .mockResolvedValueOnce({ error: { code: "user_not_found" } })
    .mockResolvedValue({ error: { code: undefined, name: "AuthSessionMissingError" } });
  expect(await Promise.all([leaveIfDeleted(), leaveIfDeleted()])).toEqual([true, true]);
  expect(await leaveIfDeleted()).toBe(true);
  expect(replace).toHaveBeenCalledTimes(1);
});

it.each([
  ["the account exists", { error: null }],
  ["the session merely expired", { error: { code: "bad_jwt" } }],
])("stays put when %s, and asks afresh next time", async (_, answer) => {
  auth.getUser.mockResolvedValue(answer);
  expect(await leaveIfDeleted()).toBe(false);
  expect(await leaveIfDeleted()).toBe(false);
  expect(auth.getUser).toHaveBeenCalledTimes(2);
  expect(auth.signOut).not.toHaveBeenCalled();
});

it("stays put when Supabase can't be reached", async () => {
  auth.getUser.mockRejectedValue(new Error("offline"));
  expect(await leaveIfDeleted()).toBe(false);
  expect(auth.signOut).not.toHaveBeenCalled();
});
