"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";

type DialogTone = "default" | "warning" | "danger" | "error";

const toneLabel: Record<Exclude<DialogTone, "default">, string> = {
    warning: "Warning",
    danger: "Warning",
    error: "Error",
};

function toneHeadingColor(tone: DialogTone) {
    if (tone === "danger" || tone === "error") return "var(--color-danger)";
    if (tone === "warning") return "var(--color-warning)";
    return undefined;
}

type DialogOptions = {
    title?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: DialogTone;
    placeholder?: string;
    defaultValue?: string;
};

type DialogState =
    | (Omit<DialogOptions, "tone"> & { tone: DialogTone; kind: "alert" | "confirm"; message: string; resolve: (value: boolean) => void })
    | (Omit<DialogOptions, "tone"> & { tone: DialogTone; kind: "prompt"; message: string; resolve: (value: string | null) => void });

interface DialogContextValue {
    alert: (message: string, options?: Omit<DialogOptions, "message">) => Promise<void>;
    confirm: (message: string, options?: Omit<DialogOptions, "message">) => Promise<boolean>;
    prompt: (message: string, options?: Omit<DialogOptions, "message">) => Promise<string | null>;
}

const DialogContext = createContext<DialogContextValue | null>(null);

/** Promise-based alert/confirm/prompt styled with Oilinga's existing modal components. */
export function DialogProvider({ children }: { children: ReactNode }) {
    const [dialog, setDialog] = useState<DialogState | null>(null);
    const [inputValue, setInputValue] = useState("");
    const dialogRef = useRef<DialogState | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const titleId = useId();

    const open = useCallback((next: DialogState, value: string) => {
        dialogRef.current = next;
        setInputValue(value);
        setDialog(next);
    }, []);

    const close = useCallback((value: boolean | string | null) => {
        const current = dialogRef.current;
        dialogRef.current = null;
        setDialog(null);
        if (!current) return;
        if (current.kind === "prompt") current.resolve(typeof value === "string" ? value : null);
        else current.resolve(Boolean(value));
    }, []);

    const alert = useCallback((message: string, options?: Omit<DialogOptions, "message">) => {
        return new Promise<void>(resolve => {
            open({
                kind: "alert",
                title: options?.title ?? "Notice",
                message,
                confirmLabel: options?.confirmLabel ?? "OK",
                tone: options?.tone ?? "default",
                resolve: () => resolve(),
            }, "");
        });
    }, [open]);

    const confirm = useCallback((message: string, options?: Omit<DialogOptions, "message">) => {
        return new Promise<boolean>(resolve => {
            open({
                kind: "confirm",
                title: options?.title ?? "Please confirm",
                message,
                confirmLabel: options?.confirmLabel ?? "Confirm",
                cancelLabel: options?.cancelLabel ?? "Cancel",
                tone: options?.tone ?? "default",
                resolve,
            }, "");
        });
    }, [open]);

    const prompt = useCallback((message: string, options?: Omit<DialogOptions, "message">) => {
        return new Promise<string | null>(resolve => {
            const next = options?.defaultValue ?? "";
            open({
                kind: "prompt",
                title: options?.title ?? "Input required",
                message,
                confirmLabel: options?.confirmLabel ?? "Continue",
                cancelLabel: options?.cancelLabel ?? "Cancel",
                tone: options?.tone ?? "default",
                placeholder: options?.placeholder,
                resolve,
            }, next);
        });
    }, [open]);

    useEffect(() => {
        (dialog?.kind === "prompt" ? inputRef.current : buttonRef.current)?.focus();
    }, [dialog]);

    useEffect(() => {
        if (!dialog) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                close(dialog.kind === "prompt" ? null : false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [dialog, close]);

    return (
        <DialogContext.Provider value={{ alert, confirm, prompt }}>
            {children}
            {dialog && (
                <div
                    className="oi-modal-overlay oi-dialog"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={titleId}
                    onMouseDown={event => { if (event.target === event.currentTarget) close(dialog.kind === "prompt" ? null : false); }}
                >
                    <div className="oi-modal">
                        {dialog.tone !== "default" && (
                            <span className={`oi-dialog__badge oi-dialog__badge--${dialog.tone === "error" ? "danger" : dialog.tone}`}>{toneLabel[dialog.tone]}</span>
                        )}
                        <h2 id={titleId} style={toneHeadingColor(dialog.tone) ? { color: toneHeadingColor(dialog.tone) } : undefined}>{dialog.title}</h2>
                        <p className="oi-dialog__message">{dialog.message}</p>
                        {dialog.kind === "prompt" && (
                            <div className="oi-field oi-dialog__field">
                                <label className="oi-field__label oi-sr-only" htmlFor={`${titleId}-input`}>{dialog.title}</label>
                                <input
                                    id={`${titleId}-input`}
                                    ref={inputRef}
                                    className="oi-input"
                                    type="text"
                                    value={inputValue}
                                    placeholder={dialog.placeholder}
                                    onChange={event => setInputValue(event.target.value)}
                                    onKeyDown={event => {
                                        if (event.key === "Enter") {
                                            event.preventDefault();
                                            close(inputValue);
                                        }
                                    }}
                                />
                            </div>
                        )}
                        <div className="oi-modal__actions">
                            {dialog.kind === "alert" ? (
                                <button
                                    ref={buttonRef}
                                    type="button"
                                    className={`oi-btn ${dialog.tone === "danger" || dialog.tone === "error" ? "oi-btn--danger" : "oi-btn--primary"}`}
                                    onClick={() => close(true)}
                                >
                                    {dialog.confirmLabel}
                                </button>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        className={`oi-btn ${dialog.tone === "danger" || dialog.tone === "error" ? "oi-btn--danger" : "oi-btn--primary"}`}
                                        onClick={() => close(dialog.kind === "prompt" ? inputValue : true)}
                                    >
                                        {dialog.confirmLabel}
                                    </button>
                                    <button
                                        ref={buttonRef}
                                        type="button"
                                        className="oi-btn oi-btn--outline"
                                        onClick={() => close(dialog.kind === "prompt" ? null : false)}
                                    >
                                        {dialog.cancelLabel}
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </DialogContext.Provider>
    );
}

export function useDialog() {
    const context = useContext(DialogContext);
    if (!context) throw new Error("useDialog must be used within a DialogProvider");
    return context;
}
