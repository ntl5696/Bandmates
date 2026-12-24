"use client";

import { useEffect, type RefObject } from "react";

/**
 * Opens a <dialog> as a modal while it's on the page. Next.js keeps pages you've left in memory
 * and runs effects again when you come back, so it has to be closed on the way out: opening a
 * dialog that's already open is an error.
 */
export function useModal(ref: RefObject<HTMLDialogElement | null>, open = true) {
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, [ref, open]);
}
