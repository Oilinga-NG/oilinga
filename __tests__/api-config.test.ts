import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn();

beforeEach(() => {
    window.localStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "");
    vi.resetModules();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("production API configuration", () => {
    it("fails with an actionable configuration error instead of targeting localhost", async () => {
        const { apiFetch, ApiConfigurationError, getApiState } = await import("@/lib/api-client");

        await expect(apiFetch("/reviews/stats")).rejects.toBeInstanceOf(ApiConfigurationError);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(getApiState()).toMatchObject({
            offline: false,
            error: expect.stringContaining("NEXT_PUBLIC_API_BASE_URL"),
        });
    });

    it("keeps the session when the API URL is missing during a token refresh", async () => {
        window.localStorage.setItem("oilinga_access_token", "access-token");
        const { apiFetch, ApiConfigurationError, subscribeSessionExpiry } = await import("@/lib/api-client");
        const onExpired = vi.fn();
        subscribeSessionExpiry(onExpired);

        await expect(apiFetch("/admin/dashboard")).rejects.toBeInstanceOf(ApiConfigurationError);
        expect(window.localStorage.getItem("oilinga_access_token")).toBe("access-token");
        expect(onExpired).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("includes the remote API host and CORS hint when a configured API is unreachable", async () => {
        vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.oilinga.test/api/v1");
        vi.resetModules();
        const { apiFetch, getApiState } = await import("@/lib/api-client");
        fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

        await expect(apiFetch("/reviews/stats")).rejects.toMatchObject({ name: "OfflineError", status: 0 });
        expect(getApiState().error).toBe(
            "Could not reach Oilinga at api.oilinga.test. Check the API URL and that FRONTEND_ORIGIN allows this site."
        );
    });

    it("suppresses expected connection errors in background read logs", async () => {
        vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.oilinga.test/api/v1");
        vi.resetModules();
        const { apiFetch, reportReadError } = await import("@/lib/api-client");
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
        fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

        const error = await apiFetch("/reviews/stats").catch(caught => caught);
        reportReadError("Ratings could not be loaded", error);
        expect(errorSpy).not.toHaveBeenCalled();

        reportReadError("Ratings could not be loaded", new Error("Unexpected failure"));
        expect(errorSpy).toHaveBeenCalledTimes(1);
    });
});
