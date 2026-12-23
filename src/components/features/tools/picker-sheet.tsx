"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";

const PHONE = "(width < 64rem)";
const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/** Whether the screen is too narrow for the squad and the player list side by side. Only for components mounted in the browser. */
export const useNarrowScreen = (): boolean =>
  React.useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );

/**
 * The player list as a sheet that slides over the page from the bottom, for
 * narrow screens: a modal dialog, so the keyboard stays inside it, Escape
 * closes it and focus goes back where `onClosed` puts it.
 */
export function PickerSheet({
  open,
  title,
  onClose,
  onClosed,
  children,
}: Readonly<{
  open: boolean;
  title: string;
  onClose: () => void;
  /** After the sheet has closed: put the keyboard's focus somewhere sensible. */
  onClosed: () => void;
  children: React.ReactNode;
}>) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[#000]/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="panel fixed inset-x-0 bottom-0 z-40 flex max-h-[92dvh] min-h-[60dvh] flex-col rounded-b-none"
          // Not the search field: on a phone that would open the keyboard over the list.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onClosed();
          }}
          tabIndex={-1}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-row-line py-2.5 pr-2.5 pl-3.5">
            <Dialog.Title className="min-w-0 truncate text-base font-bold text-fg">{title}</Dialog.Title>
            <Dialog.Close className="btn shrink-0">Done</Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
