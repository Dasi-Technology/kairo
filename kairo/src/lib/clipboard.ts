/**
 * Copies text to the system clipboard with a fallback for non-secure contexts
 * (e.g. HTTP over LAN/IP) or browsers where `navigator.clipboard` is unavailable.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    (typeof window === "undefined" || window.isSecureContext !== false) &&
    typeof navigator.clipboard?.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand when Clipboard API fails or is denied.
    }
  }

  return copyWithExecCommand(text);
}

function copyWithExecCommand(text: string): boolean {
  if (typeof document === "undefined" || !document.body) {
    return false;
  }

  const activeElement = document.activeElement as HTMLElement | null;
  const activeDialog =
    typeof activeElement?.closest === "function"
      ? activeElement.closest("dialog[open]")
      : null;
  const openDialogs =
    typeof document.querySelectorAll === "function"
      ? document.querySelectorAll("dialog[open]")
      : [];
  const container =
    activeDialog ??
    (openDialogs.length > 0 ? openDialogs[openDialogs.length - 1] : null) ??
    document.body;

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.width = "1px";
  textarea.style.height = "1px";
  textarea.style.padding = "0";
  textarea.style.border = "0";
  textarea.style.opacity = "0";
  textarea.style.fontSize = "16px";
  textarea.style.pointerEvents = "none";

  container.appendChild(textarea);

  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    if (typeof textarea.setSelectionRange === "function") {
      textarea.setSelectionRange(0, text.length);
    }
    return typeof document.execCommand === "function"
      ? document.execCommand("copy")
      : false;
  } catch {
    return false;
  } finally {
    if (textarea.parentNode === container) {
      container.removeChild(textarea);
    }
    if (activeElement?.isConnected && typeof activeElement.focus === "function") {
      try {
        activeElement.focus({ preventScroll: true });
      } catch {
        // Ignore focus restoration errors.
      }
    }
  }
}
