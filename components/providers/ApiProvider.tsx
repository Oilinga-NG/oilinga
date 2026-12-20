"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { clearApiError, getApiState, getServerApiState, retryOfflineRequests, subscribeApiState } from "@/lib/api-client";

export function ApiProvider({ children }: { children: ReactNode }) {
    const state = useSyncExternalStore(subscribeApiState, getApiState, getServerApiState);
    return <>
        {state.pending > 0 && <div className="oi-api-progress" aria-label="Loading data" role="progressbar" />}
        {state.offline
            ? <div className="oi-api-error oi-api-error--offline" role="status">
                <span>You’re offline. We’ll reload your data when the connection returns.</span>
                <button type="button" onClick={() => { void retryOfflineRequests(); }} aria-label="Retry connection">Retry</button>
            </div>
            : state.error && <div className="oi-api-error" role="alert"><span>{state.error}</span><button type="button" onClick={clearApiError} aria-label="Dismiss API error">×</button></div>}
        {children}
    </>;
}
