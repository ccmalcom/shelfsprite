import type { KeyboardEvent } from 'react';

/**
 * Keeps Tab inside a full-screen layer: the app's own navigation is still there, underneath.
 * Use as the layer's onKeyDown.
 */
export function trapTab(e: KeyboardEvent<HTMLElement>): void {
  if (e.key !== 'Tab') return;
  const stops = [
    ...e.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input'),
  ];
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last?.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first?.focus();
  }
}
