export type ToastKind = "success" | "error" | "info";

export type ToastPayload = { kind: ToastKind; message: string };

const EVENT = "ia-toast";

function emit(kind: ToastKind, message: string) {
  window.dispatchEvent(new CustomEvent<ToastPayload>(EVENT, { detail: { kind, message } }));
}

export const notify = {
  success: (message: string) => emit("success", message),
  error: (message: string) => emit("error", message),
  info: (message: string) => emit("info", message),
};

export const TOAST_EVENT = EVENT;
