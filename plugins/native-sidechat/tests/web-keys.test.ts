import { describe, expect, it, vi } from "vitest";
import { createComposerKeyHandler, resolveComposerKeyAction } from "../client/web-keys";

describe("resolveComposerKeyAction", () => {
  it("submits on plain Enter when draft has non-whitespace text", () => {
    expect(
      resolveComposerKeyAction({
        key: "Enter",
        shiftKey: false,
        isComposing: false,
        draftText: "Check this diff",
        hasReference: false,
        isRunning: false,
      }),
    ).toBe("submit");

    expect(
      resolveComposerKeyAction({
        key: "Enter",
        shiftKey: false,
        isComposing: false,
        draftText: "   \n  ",
        hasReference: true,
        isRunning: false,
      }),
    ).toBe("none");
  });

  it("returns none for Shift+Enter and IME composition", () => {
    expect(
      resolveComposerKeyAction({
        key: "Enter",
        shiftKey: true,
        isComposing: false,
        draftText: "Line 1",
        hasReference: false,
        isRunning: false,
      }),
    ).toBe("none");

    expect(
      resolveComposerKeyAction({
        key: "Enter",
        shiftKey: false,
        isComposing: true,
        draftText: "nihon",
        hasReference: false,
        isRunning: false,
      }),
    ).toBe("none");

    expect(
      resolveComposerKeyAction({
        key: "Escape",
        shiftKey: false,
        isComposing: true,
        draftText: "nihon",
        hasReference: false,
        isRunning: true,
      }),
    ).toBe("none");
  });

  it("handles Escape across running, draft/reference, and empty idle states", () => {
    expect(
      resolveComposerKeyAction({
        key: "Escape",
        draftText: "",
        hasReference: false,
        isRunning: true,
      }),
    ).toBe("stop");

    expect(
      resolveComposerKeyAction({
        key: "Escape",
        draftText: "unsent text",
        hasReference: false,
        isRunning: false,
      }),
    ).toBe("clear");

    expect(
      resolveComposerKeyAction({
        key: "Escape",
        draftText: "",
        hasReference: true,
        isRunning: false,
      }),
    ).toBe("clear");

    expect(
      resolveComposerKeyAction({
        key: "Escape",
        draftText: "",
        hasReference: false,
        isRunning: false,
      }),
    ).toBe("none");
  });
});

describe("createComposerKeyHandler", () => {
  it("wires web key events, ignores non-web, and respects keyCode 229 IME", () => {
    const onSubmit = vi.fn();
    const onStop = vi.fn();
    const onClear = vi.fn();
    const preventDefault = vi.fn();

    const nonWebHandler = createComposerKeyHandler({
      isWeb: false,
      draftText: "hello",
      hasReference: false,
      isRunning: false,
      onSubmit,
      onStop,
      onClear,
    });
    nonWebHandler({ nativeEvent: { key: "Enter", shiftKey: false }, preventDefault });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();

    const imeHandler = createComposerKeyHandler({
      isWeb: true,
      draftText: "hello",
      hasReference: false,
      isRunning: false,
      onSubmit,
      onStop,
      onClear,
    });
    imeHandler({ nativeEvent: { key: "Enter", keyCode: 229 }, preventDefault });
    expect(onSubmit).not.toHaveBeenCalled();

    const webSubmitHandler = createComposerKeyHandler({
      isWeb: true,
      draftText: "hello",
      hasReference: false,
      isRunning: false,
      onSubmit,
      onStop,
      onClear,
    });
    webSubmitHandler({ nativeEvent: { key: "Enter", shiftKey: false }, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledTimes(1);

    const webEscapeStop = createComposerKeyHandler({
      isWeb: true,
      draftText: "hello",
      hasReference: true,
      isRunning: true,
      onSubmit,
      onStop,
      onClear,
    });
    webEscapeStop({ nativeEvent: { key: "Escape" }, preventDefault });
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onClear).not.toHaveBeenCalled();
  });
});
