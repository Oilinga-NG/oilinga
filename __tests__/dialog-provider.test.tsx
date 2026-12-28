import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { DialogProvider, useDialog } from "@/components/ui/DialogProvider";

function Harness({ onReady }: { onReady: (dialog: ReturnType<typeof useDialog>) => void }) {
    const dialog = useDialog();
    const [message, setMessage] = useState("");
    useEffect(() => { onReady(dialog); }, [dialog, onReady]);
    return <p data-testid="result">{message}</p>;
}

function setup() {
    let api!: ReturnType<typeof useDialog>;
    render(<DialogProvider><Harness onReady={value => { api = value; }} /></DialogProvider>);
    return () => api;
}

describe("DialogProvider", () => {
    it("renders an Oilinga-styled alert modal and resolves on OK", async () => {
        const getApi = setup();
        let settled = false;
        let pending!: Promise<void>;
        act(() => { pending = getApi().alert("Upload failed", { title: "Upload error", tone: "error" }).then(() => { settled = true; }); });
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(screen.getByText("Error")).toBeTruthy();
        expect(screen.getByText("Upload error")).toBeTruthy();
        expect(screen.getByText("Upload failed")).toBeTruthy();
        expect(screen.getByRole("button", { name: "OK" }).className).toContain("oi-btn--danger");
        fireEvent.click(screen.getByRole("button", { name: "OK" }));
        await pending;
        expect(settled).toBe(true);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("resolves confirm true or false without native window.confirm", async () => {
        const getApi = setup();
        const confirmCall = vi.spyOn(window, "confirm");
        let accepted!: Promise<boolean>;
        act(() => { accepted = getApi().confirm("Delete this?", { confirmLabel: "Delete", cancelLabel: "Keep" }); });
        fireEvent.click(screen.getByRole("button", { name: "Delete" }));
        await expect(accepted).resolves.toBe(true);

        let declined!: Promise<boolean>;
        act(() => { declined = getApi().confirm("Delete that?"); });
        fireEvent.keyDown(window, { key: "Escape" });
        await expect(declined).resolves.toBe(false);
        expect(confirmCall).not.toHaveBeenCalled();
        confirmCall.mockRestore();
    });

    it("resolves prompt with typed text or null on cancel", async () => {
        const getApi = setup();
        const promptCall = vi.spyOn(window, "prompt");
        let submitted!: Promise<string | null>;
        act(() => { submitted = getApi().prompt("Enter a reason", { title: "Reject payout", defaultValue: "Duplicate" }); });
        const input = screen.getByRole("textbox") as HTMLInputElement;
        expect(input.value).toBe("Duplicate");
        fireEvent.change(input, { target: { value: "Duplicate payout" } });
        fireEvent.keyDown(input, { key: "Enter" });
        await expect(submitted).resolves.toBe("Duplicate payout");

        let cancelled!: Promise<string | null>;
        act(() => { cancelled = getApi().prompt("Enter another reason"); });
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        await expect(cancelled).resolves.toBeNull();
        expect(promptCall).not.toHaveBeenCalled();
        promptCall.mockRestore();
    });
});
