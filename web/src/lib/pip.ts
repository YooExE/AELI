/**
 * Document Picture-in-Picture helpers.
 *
 * The PiP window is a second document that the browser draws as a small
 * always-on-top window. AELI renders the same React state into it through a
 * portal, so there is one voice engine, one microphone pipeline, one
 * conversation and one set of captions.
 */

interface DocumentPiP {
  requestWindow(options?: {
    width?: number;
    height?: number;
    disallowReturnToOpener?: boolean;
    preferInitialWindowPlacement?: boolean;
  }): Promise<Window>;
  window: Window | null;
}

function api(): DocumentPiP | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { documentPictureInPicture?: DocumentPiP }).documentPictureInPicture ?? null;
}

export function pipSupported(): boolean {
  return api() !== null;
}

export function currentPipWindow(): Window | null {
  return api()?.window ?? null;
}

/** Open a PiP window, copy the interface styles into it, and return it. */
export async function openPipWindow(width = 380, height = 600): Promise<Window | null> {
  const dpip = api();
  if (!dpip) return null;
  // Keep the PiP window in the same browser session, so the microphone
  // permission and the voice state are shared.
  const pipWin = await dpip.requestWindow({
    width,
    height,
    disallowReturnToOpener: false,
    preferInitialWindowPlacement: false,
  });
  const doc = pipWin.document;
  doc.title = "AELI";
  // Replace the blank document content.
  doc.head.innerHTML = "";
  doc.body.innerHTML = "";
  // Copy every stylesheet from the main page (Vite uses <style>, production uses <link>).
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      if (sheet.href) {
        const link = doc.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        doc.head.appendChild(link);
      } else {
        const rules = Array.from(sheet.cssRules)
          .map((rule) => rule.cssText)
          .join("\n");
        const style = doc.createElement("style");
        style.textContent = rules;
        doc.head.appendChild(style);
      }
    } catch {
      // A cross-origin stylesheet cannot be read. Link it instead.
      if (sheet.href) {
        const link = doc.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        doc.head.appendChild(link);
      }
    }
  }
  const meta = doc.createElement("meta");
  meta.name = "viewport";
  meta.content = "width=device-width, initial-scale=1";
  doc.head.appendChild(meta);
  doc.documentElement.className = "pip-doc";
  doc.body.className = "pip-body";
  return pipWin;
}
