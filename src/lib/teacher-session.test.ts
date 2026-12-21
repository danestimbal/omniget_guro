import { describe, expect, it } from "vitest";
import { browserUrl, decideSession, readFrameMessage, sessionKey } from "./teacher-session";

const frame = {} as Window;
const other = {} as Window;

describe("readFrameMessage", () => {
  it("accepts state from the embedded dashboard only", () => {
    const data = { type: "gurohub-frame-state", uid: "u1" };
    expect(readFrameMessage({ origin: "https://gurohub.com", source: frame, data }, frame)).toEqual({ type: "gurohub-frame-state", uid: "u1", error: false });
    expect(readFrameMessage({ origin: "https://evil.example", source: frame, data }, frame)).toBeNull();
    expect(readFrameMessage({ origin: "https://gurohub.com", source: other, data }, frame)).toBeNull();
    expect(readFrameMessage({ origin: "https://gurohub.com", source: frame, data }, null)).toBeNull();
  });

  it("ignores unknown or malformed messages", () => {
    expect(readFrameMessage({ origin: "https://gurohub.com", source: frame, data: "hi" }, frame)).toBeNull();
    expect(readFrameMessage({ origin: "https://gurohub.com", source: frame, data: { type: "x" } }, frame)).toBeNull();
    expect(readFrameMessage({ origin: "https://gurohub.com", source: frame, data: { type: "gurohub-frame-url", href: 3 } }, frame)).toBeNull();
    expect(readFrameMessage({ origin: "https://gurohub.com", source: frame, data: { type: "gurohub-frame-state", uid: 5 } }, frame)).toEqual({ type: "gurohub-frame-state", uid: null, error: false });
  });
});

describe("decideSession", () => {
  it("hands the app's user over once when the dashboard differs", () => {
    expect(decideSession("a", null, new Set())).toBe("send");
    expect(decideSession("a", "b", new Set())).toBe("send");
    expect(decideSession("a", "b", new Set(["a"]))).toBe("none");
    expect(decideSession("a", "a", new Set())).toBe("none");
  });

  it("signs the dashboard out when the app has no user", () => {
    expect(decideSession(null, "b", new Set())).toBe("signout");
    expect(decideSession(null, null, new Set())).toBe("none");
  });
});

describe("helpers", () => {
  it("builds Firebase's session key", () => {
    expect(sessionKey("AIzaKey")).toBe("firebase:authUser:AIzaKey:[DEFAULT]");
  });

  it("opens only gurohub.com pages in the browser", () => {
    expect(browserUrl("https://gurohub.com/?tab=dll")).toBe("https://gurohub.com/?tab=dll");
    expect(browserUrl("https://gurohub.com.evil.example/")).toBe("https://gurohub.com/");
    expect(browserUrl("javascript:alert(1)")).toBe("https://gurohub.com/");
    expect(browserUrl(null)).toBe("https://gurohub.com/");
  });
});
