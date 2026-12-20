import {
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "./ui/drawer";
import { useIsDesktop } from "../hooks/use-is-desktop";

type ResponsiveModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  visibleTitle?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
  description?: string;
  desktopContentClassName?: string;
  desktopContentVariant?: ComponentProps<typeof DialogContent>["variant"];
  drawerContentClassName?: string;
  drawerContentVariant?: ComponentProps<typeof DrawerContent>["variant"];
  showCloseButton?: boolean;
  drawerDirection?: "bottom" | "top" | "left" | "right";
  drawerProps?: {
    modal?: boolean;
    shouldScaleBackground?: boolean;
    onEscapeKeyDown?: ComponentProps<typeof DrawerContent>["onEscapeKeyDown"];
  };
  children: ReactNode;
};

export function ResponsiveModal({
  open,
  onOpenChange,
  title,
  visibleTitle,
  returnFocusRef,
  description,
  desktopContentClassName,
  desktopContentVariant,
  drawerContentClassName,
  drawerContentVariant,
  showCloseButton = false,
  drawerDirection = "bottom",
  drawerProps,
  children,
}: ResponsiveModalProps) {
  const isDesktop = useIsDesktop();

  const isOpen = useRef(open);
  useLayoutEffect(() => {
    isOpen.current = open;
  }, [open]);

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          finalFocus={
            returnFocusRef ? () => (isOpen.current ? false : returnFocusRef.current) : undefined
          }
          showCloseButton={showCloseButton}
          variant={desktopContentVariant}
          className={desktopContentClassName}
        >
          <DialogTitle aria-hidden={visibleTitle} className="sr-only">
            {title}
          </DialogTitle>
          {description ? (
            <DialogDescription className="sr-only">{description}</DialogDescription>
          ) : null}
          {children}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Drawer
      open={open}
      direction={drawerDirection}
      onOpenChange={onOpenChange}
      modal={drawerProps?.modal ?? true}
      shouldScaleBackground={drawerProps?.shouldScaleBackground ?? false}
    >
      <DrawerContent
        onOpenAutoFocus={(event) => {
          if (!returnFocusRef || !(event.target instanceof HTMLElement)) return;
          event.preventDefault();
          event.target.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          if (!returnFocusRef) return;
          event.preventDefault();
          if (!isOpen.current) returnFocusRef.current?.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={drawerProps?.onEscapeKeyDown}
        variant={drawerContentVariant}
        className={drawerContentClassName}
      >
        <DrawerTitle aria-hidden={visibleTitle} className="sr-only">
          {title}
        </DrawerTitle>
        {description ? (
          <DrawerDescription className="sr-only">{description}</DrawerDescription>
        ) : null}
        {children}
      </DrawerContent>
    </Drawer>
  );
}
