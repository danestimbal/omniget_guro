// Talks to the GuroHub teacher dashboard embedded in /study. The helper that
// answers lives in src-tauri/src/teacher_frame.js and runs inside that frame.

export const DASHBOARD_ORIGIN = "https://gurohub.com";
export const DASHBOARD_URL = `${DASHBOARD_ORIGIN}/`;

export type FrameMessage =
  | { type: "gurohub-frame-state"; uid: string | null; error?: boolean }
  | { type: "gurohub-frame-url"; href: string };

/** Firebase's saved-session key for the default app with this web API key. */
export function sessionKey(apiKey: string): string {
  return `firebase:authUser:${apiKey}:[DEFAULT]`;
}

/** A message from the embedded dashboard, or null if it is anything else. */
export function readFrameMessage(
  event: Pick<MessageEvent, "origin" | "source" | "data">,
  frameWindow: Window | null | undefined,
): FrameMessage | null {
  if (event.origin !== DASHBOARD_ORIGIN || !frameWindow || event.source !== frameWindow) return null;
  const data = event.data as Record<string, unknown> | null;
  if (!data || typeof data !== "object") return null;
  if (data.type === "gurohub-frame-state") {
    const uid = typeof data.uid === "string" ? data.uid : null;
    return { type: "gurohub-frame-state", uid, error: data.error === true };
  }
  if (data.type === "gurohub-frame-url" && typeof data.href === "string") {
    return { type: "gurohub-frame-url", href: data.href };
  }
  return null;
}

export type SessionAction = "send" | "signout" | "none";

/**
 * What to do once the dashboard says who is signed in there.
 * Sends the app's user at most once per app user, so a failed hand-off can't
 * reload the dashboard over and over; the teacher can still sign in there.
 */
export function decideSession(appUid: string | null, frameUid: string | null, sentFor: ReadonlySet<string>): SessionAction {
  if (appUid) return frameUid !== appUid && !sentFor.has(appUid) ? "send" : "none";
  return frameUid ? "signout" : "none";
}

/** Only gurohub.com pages may be opened in the browser from the dashboard bar. */
export function browserUrl(href: string | null | undefined): string {
  if (!href) return DASHBOARD_URL;
  try {
    const url = new URL(href);
    return url.origin === DASHBOARD_ORIGIN ? url.href : DASHBOARD_URL;
  } catch {
    return DASHBOARD_URL;
  }
}
