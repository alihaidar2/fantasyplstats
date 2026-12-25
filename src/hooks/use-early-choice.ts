"use client";

import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react";

/**
 * For a controlled select or text field on a static page. The page shows
 * before React runs, so a visitor can choose something in the control first.
 * React then takes the page over with its own starting value and hears of no
 * change, while the control goes on showing the choice. This looks once, as
 * React takes over, and passes on what the control shows if it isn't `value`.
 *
 * Give the returned ref to the control. `take` does what `onChange` does.
 */
export function useEarlyChoice<T extends HTMLSelectElement | HTMLInputElement>(value: string, take: (shown: string) => void): RefObject<T | null> {
  const control = useRef<T>(null);
  const look = useEffectEvent(() => {
    const shown = control.current?.value;
    if (shown !== undefined && shown !== value) take(shown);
  });
  useLayoutEffect(() => look(), []);
  return control;
}
