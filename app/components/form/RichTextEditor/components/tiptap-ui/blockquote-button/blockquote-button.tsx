import { tr } from "~/components/form/RichTextEditor/lib/i18n";

import { forwardRef, useCallback } from "react";

// --- Tiptap UI ---
import type { UseBlockquoteConfig } from "~/components/form/RichTextEditor/components/tiptap-ui/blockquote-button";
import {
  BLOCKQUOTE_SHORTCUT_KEY,
  useBlockquote,
} from "~/components/form/RichTextEditor/components/tiptap-ui/blockquote-button";

// --- Hooks ---
import { useTiptapEditor } from "~/components/form/RichTextEditor/hooks/use-tiptap-editor";

// --- Lib ---
import { parseShortcutKeys } from "~/components/form/RichTextEditor/lib/tiptap-utils";

// --- UI Primitives ---
import type { ButtonProps } from "~/components/form/RichTextEditor/components/tiptap-ui-primitive/button";
import { Button } from "~/components/form/RichTextEditor/components/tiptap-ui-primitive/button";
import { Badge } from "~/components/form/RichTextEditor/components/tiptap-ui-primitive/badge";

export interface BlockquoteButtonProps extends Omit<ButtonProps, "type">, UseBlockquoteConfig {
  /**
   * Optional text to display alongside the icon.
   */
  text?: string;
  /**
   * Optional show shortcut keys in the button.
   * @default false
   */
  showShortcut?: boolean;
}

export function BlockquoteShortcutBadge({ shortcutKeys = BLOCKQUOTE_SHORTCUT_KEY }: { shortcutKeys?: string }) {
  return <Badge>{parseShortcutKeys({ shortcutKeys })}</Badge>;
}

/**
 * Button component for toggling blockquote in a Tiptap editor.
 *
 * For custom button implementations, use the `useBlockquote` hook instead.
 */
export const BlockquoteButton = forwardRef<HTMLButtonElement, BlockquoteButtonProps>(
  (
    {
      editor: providedEditor,
      text,
      hideWhenUnavailable = false,
      onToggled,
      showShortcut = false,
      onClick,
      children,
      ...buttonProps
    },
    ref
  ) => {
    const { editor } = useTiptapEditor(providedEditor);
    const { isVisible, canToggle, isActive, handleToggle, label, shortcutKeys, Icon } = useBlockquote({
      editor,
      hideWhenUnavailable,
      onToggled,
    });

    const handleClick = useCallback(
      (event: React.MouseEvent<HTMLButtonElement>) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        handleToggle();
      },
      [handleToggle, onClick]
    );

    if (!isVisible) {
      return null;
    }

    return (
      <Button
        type="button"
        variant="ghost"
        data-active-state={isActive ? "on" : "off"}
        role="button"
        tabIndex={-1}
        disabled={!canToggle}
        data-disabled={!canToggle}
        aria-label={tr(label)}
        aria-pressed={isActive}
        tooltip={tr("Blockquote")}
        onClick={handleClick}
        {...buttonProps}
        ref={ref}
      >
        {children ?? (
          <>
            <Icon className="tiptap-button-icon" />
            {text && <span className="tiptap-button-text">{text}</span>}
            {showShortcut && <BlockquoteShortcutBadge shortcutKeys={shortcutKeys} />}
          </>
        )}
      </Button>
    );
  }
);

BlockquoteButton.displayName = "BlockquoteButton";
