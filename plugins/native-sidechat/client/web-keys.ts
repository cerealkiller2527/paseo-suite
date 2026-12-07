import type { TextInputKeyPressEvent } from "react-native";

export type ComposerKeyAction = "submit" | "stop" | "clear" | "none";

export interface ComposerKeyInput {
  key: string;
  shiftKey?: boolean;
  isComposing?: boolean;
  draftText: string;
  hasReference: boolean;
  isRunning: boolean;
}

export function resolveComposerKeyAction({
  key,
  shiftKey = false,
  isComposing = false,
  draftText,
  hasReference,
  isRunning,
}: ComposerKeyInput): ComposerKeyAction {
  if (isComposing || key === "Process") {
    return "none";
  }

  if (key === "Enter") {
    if (shiftKey) return "none";
    return draftText.trim().length > 0 ? "submit" : "none";
  }

  if (key === "Escape") {
    if (isRunning) return "stop";
    return draftText.length > 0 || hasReference ? "clear" : "none";
  }

  return "none";
}

export interface WebKeyEventLike {
  key?: string;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  preventDefault?: () => void;
  nativeEvent?: {
    key?: string;
    shiftKey?: boolean;
    isComposing?: boolean;
    keyCode?: number;
  };
}

export interface ComposerKeyHandlerOptions {
  isWeb: boolean;
  draftText: string;
  hasReference: boolean;
  isRunning: boolean;
  onSubmit(): void;
  onStop(): void;
  onClear(): void;
}

// React Native Web forwards DOM KeyboardEvent fields onto e.nativeEvent inside onKeyPress.
export function createComposerKeyHandler(
  options: ComposerKeyHandlerOptions,
): (event: TextInputKeyPressEvent | WebKeyEventLike) => void {
  return (event) => {
    if (!options.isWeb) return;

    const webEvent = event as WebKeyEventLike;
    const raw = webEvent.nativeEvent ?? webEvent;
    const key = raw.key ?? "";
    const shiftKey = Boolean(raw.shiftKey);
    const isComposing = Boolean(raw.isComposing || raw.keyCode === 229 || key === "Process");

    const action = resolveComposerKeyAction({
      key,
      shiftKey,
      isComposing,
      draftText: options.draftText,
      hasReference: options.hasReference,
      isRunning: options.isRunning,
    });

    if (action === "submit") {
      webEvent.preventDefault?.();
      options.onSubmit();
      return;
    }

    if (action === "stop") {
      webEvent.preventDefault?.();
      options.onStop();
      return;
    }

    if (action === "clear") {
      webEvent.preventDefault?.();
      options.onClear();
      return;
    }

    // Prevent bare Enter from inserting a blank newline when the composer is empty.
    if (key === "Enter" && !shiftKey && !isComposing) {
      webEvent.preventDefault?.();
    }
  };
}
