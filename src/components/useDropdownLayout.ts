import { useLayoutEffect, useRef } from 'react';

const VISIBLE_OPTIONS = 6;
const VIEWPORT_MARGIN = 8;
const MENU_GAP = 4;

// Measure actual rows so wrapped labels and the optional search bar fit too.
function placeMenu(button: HTMLButtonElement, popup: HTMLDivElement, list: HTMLUListElement, first: number) {
  const anchor = button.getBoundingClientRect();
  popup.style.width = `${anchor.width}px`;
  popup.style.left = `${anchor.left}px`;

  const rows = list.children;
  const last = Math.min(first + VISIBLE_OPTIONS, rows.length) - 1;
  const rowsHeight = rows.length
    ? rows[last].getBoundingClientRect().bottom - rows[first].getBoundingClientRect().top
    : 0;
  const height = popup.offsetHeight - list.offsetHeight + rowsHeight;
  const viewportTop = window.visualViewport?.offsetTop ?? 0;
  const viewportBottom = viewportTop + (window.visualViewport?.height ?? window.innerHeight);
  const below = viewportBottom - anchor.bottom - VIEWPORT_MARGIN - MENU_GAP;
  const above = anchor.top - viewportTop - VIEWPORT_MARGIN - MENU_GAP;
  const upward = below < height && above > below;
  popup.style.maxHeight = `${Math.max(0, Math.min(height, upward ? above : below))}px`;
  popup.style.top = upward ? 'auto' : `${anchor.bottom + MENU_GAP}px`;
  popup.style.bottom = upward ? `${window.innerHeight - anchor.top + MENU_GAP}px` : 'auto';
}

export function useDropdownLayout(open: boolean, active: number | undefined, query: string, count: number) {
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const initialRow = useRef(0);

  useLayoutEffect(() => {
    const trigger = button.current;
    const panel = popup.current;
    const menu = list.current;
    if (!open || !trigger || !panel || !menu) return;

    const first = Math.max(0, Math.min(initialRow.current - 1, count - VISIBLE_OPTIONS));
    const reposition = (event?: Event) => {
      if (event?.target !== menu) placeMenu(trigger, panel, menu, first);
    };
    reposition();
    const row = menu.children[first];
    if (row) menu.scrollTop += row.getBoundingClientRect().top - menu.getBoundingClientRect().top;

    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    window.visualViewport?.addEventListener('resize', reposition);
    window.visualViewport?.addEventListener('scroll', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
      window.visualViewport?.removeEventListener('resize', reposition);
      window.visualViewport?.removeEventListener('scroll', reposition);
    };
  }, [open, query, count]);

  useLayoutEffect(() => {
    const menu = list.current;
    const option = active === undefined ? undefined : menu?.children[active];
    if (!menu || !option) return;
    const bounds = menu.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    if (row.top < bounds.top) menu.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) menu.scrollTop += row.bottom - bounds.bottom;
  }, [active, query, count]);

  return { button, list, popup, initialRow };
}
