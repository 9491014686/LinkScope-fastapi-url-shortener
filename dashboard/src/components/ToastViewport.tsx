import { CheckCircle2, CircleAlert, X } from "lucide-react";
import { useUrlStore } from "../store/urlStore";

export function ToastViewport() {
  const toasts = useUrlStore((state) => state.toasts);
  const dismissToast = useUrlStore((state) => state.dismissToast);

  return (
    <div className="toast-viewport" aria-live="polite">
      {toasts.map((toast) => (
        <div
          className={`toast toast-${toast.tone}`}
          key={toast.id}
          role={toast.tone === "error" ? "alert" : "status"}
        >
          {toast.tone === "success" ? (
            <CheckCircle2 size={19} />
          ) : (
            <CircleAlert size={19} />
          )}
          <span>{toast.message}</span>
          <button
            aria-label="Dismiss notification"
            className="toast-close"
            onClick={() => dismissToast(toast.id)}
            type="button"
          >
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
