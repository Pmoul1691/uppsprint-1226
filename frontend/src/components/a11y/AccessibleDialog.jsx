import { useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";

/**
 * Radix-backed modal behavior for legacy surfaces. Deliberately does not
 * portal, so existing host and Room theme scopes remain in effect.
 */
export default function AccessibleDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  className = "",
  overlayClassName = "",
  overlayStyle,
  style,
  fallbackRef,
  testId,
  overlayTestId,
  onCloseAutoFocus,
  onEscapeKeyDown,
  dismissOnOutside = true,
}) {
  const openingElement = useRef(null);

  const restoreFocus = (event) => {
    event.preventDefault();
    onCloseAutoFocus?.(event);
    requestAnimationFrame(() => {
      // A second popup may already own focus by this frame. Do not dismiss it
      // by moving focus back to the first popup's opener.
      const active = document.activeElement;
      if (active?.isConnected && active !== document.body && active !== document.documentElement) return;
      if (openingElement.current?.isConnected) {
        openingElement.current.focus({ preventScroll: true });
        return;
      }
      if (fallbackRef?.current?.isConnected) {
        fallbackRef.current.focus({ preventScroll: true });
        return;
      }
      const main = document.querySelector("main");
      if (main) {
        if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
        main.focus({ preventScroll: true });
      } else {
        document.body.setAttribute("tabindex", "-1");
        document.body.focus({ preventScroll: true });
      }
    });
  };
  const unnamedDialogProps = title
    ? {}
    : { "aria-labelledby": undefined, "aria-label": "Dialog" };
  const noDescriptionProps = description ? {} : { "aria-describedby": undefined };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange} modal>
      <>
        <Dialog.Overlay
          className={overlayClassName}
          style={overlayStyle}
          data-testid={overlayTestId || (testId ? `${testId}-overlay` : undefined)}
        >
          <Dialog.Content
            {...unnamedDialogProps}
            {...noDescriptionProps}
            aria-modal="true"
            className={className}
            style={style}
            data-testid={testId}
            onOpenAutoFocus={() => {
              openingElement.current = document.activeElement;
              if (openingElement.current === document.body) openingElement.current = null;
            }}
            onCloseAutoFocus={restoreFocus}
            onInteractOutside={(event) => {
              if (!dismissOnOutside) event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              onEscapeKeyDown?.(event);
            }}
          >
            {title && <Dialog.Title className="sr-only">{title}</Dialog.Title>}
            {description && <Dialog.Description className="sr-only">{description}</Dialog.Description>}
            {children}
          </Dialog.Content>
        </Dialog.Overlay>
      </>
    </Dialog.Root>
  );
}
