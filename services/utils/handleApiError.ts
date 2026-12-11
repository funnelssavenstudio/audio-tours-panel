import axios from "axios";

/**
 * Intenta sacar un mensaje legible del cuerpo del error del backend.
 * Soporta las formas comunes ({message}, {error}, {detail}, {msg}, o string).
 * Descarta HTML y payloads enormes para no mostrarle basura al usuario.
 */
function extractBackendMessage(data: unknown): string | null {
  let msg: string | null = null;
  if (typeof data === "string") {
    msg = data;
  } else if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    const cand = d.message ?? d.error ?? d.detail ?? d.msg;
    if (typeof cand === "string") msg = cand;
  }
  if (!msg) return null;
  msg = msg.trim();
  // Evitar páginas de error HTML o textos desmesurados.
  if (!msg || msg.length > 300 || msg.includes("<")) return null;
  return msg;
}

/**
 * Standard error handler for API service calls.
 * Converts Axios errors into serializable Error instances
 * that can cross the Server Action boundary safely.
 */
export function handleApiError(error: unknown): never {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const method = error.config?.method?.toUpperCase();
    const url = error.config?.url;
    console.error(
      `[api] ${method} ${url} failed with status ${status}`,
      error.response?.data ?? error.message,
    );

    // 401 se mantiene EXACTO: errorsHandler.ts hace signOut matcheando este literal.
    if (status === 401) {
      throw new Error("Token expired");
    }

    // Preferir el mensaje real del backend (validaciones, "idioma ya existe", etc.).
    const backendMsg = extractBackendMessage(error.response?.data);
    if (backendMsg) {
      throw new Error(backendMsg);
    }

    // Sin mensaje útil: fallback por familia de status.
    if (status && status >= 500) {
      throw new Error("Error del servidor. Intentá de nuevo en un momento.");
    }
    throw new Error(error.message || "La solicitud falló");
  }
  console.error("[api] Non-axios error:", error);
  throw error instanceof Error ? error : new Error(String(error));
}
