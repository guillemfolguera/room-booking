import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';

interface DropdownOption {
  value: string;
  label: string;
}

interface DropdownProps {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  label: string;
}

// Comfortable list height when there's room for it - matches the old
// `max-h-52` (13rem). Below the button is preferred; the list only flips
// above it when there isn't PREFERRED_HEIGHT of room below AND there's more
// room above than below.
const PREFERRED_HEIGHT_PX = 208;
const VIEWPORT_MARGIN_PX = 8;

interface MenuPosition {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
}

/**
 * Styled replacement for a plain <select> - used for Room, Start time and
 * End time in BookingModal. Closed by default like a normal dropdown
 * (unlike the old `size={3}` listbox the time pickers used), but drawn with
 * the app's own look - rounded corners, the same blue accent (#0033CC) as
 * the rest of the UI - instead of raw OS chrome.
 *
 * The option list is rendered through a portal into document.body and
 * positioned with `fixed` coordinates read off the button. Both matter for
 * the same reason: this sits inside BookingModal, whose card is
 * `overflow-y-auto` - an absolutely positioned child would get clipped
 * the moment the list ran past the modal's own scroll bounds. Escaping to
 * body sidesteps that entirely.
 */
export const Dropdown: React.FC<DropdownProps> = ({ value, options, onChange, label }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuRect, setMenuRect] = useState<MenuPosition>({ left: 0, width: 0, maxHeight: PREFERRED_HEIGHT_PX });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selectedOption = options.find(option => option.value === value);

  // Picks a side (below by default, above if that's tighter) and clamps the
  // height to whatever room is actually there, so the list is never taller
  // than the space available and never runs off the bottom of the screen -
  // which is what happened before when it always opened downward at a fixed
  // height regardless of where the button sat on the page.
  const reposition = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;

    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN_PX;
    const spaceAbove = rect.top - VIEWPORT_MARGIN_PX;
    const openUpward = spaceBelow < PREFERRED_HEIGHT_PX && spaceAbove > spaceBelow;
    const maxHeight = Math.max(0, Math.min(PREFERRED_HEIGHT_PX, openUpward ? spaceAbove : spaceBelow));

    setMenuRect({
      left: rect.left,
      width: rect.width,
      maxHeight,
      top: openUpward ? undefined : rect.bottom + 4,
      bottom: openUpward ? window.innerHeight - rect.top + 4 : undefined
    });
  };

  const openMenu = () => {
    reposition();
    setIsOpen(true);
  };

  // Outside click and Escape close the menu; scroll/resize instead
  // REPOSITION it - closing there was tried first, but scroll/resize can
  // fire as a side effect of the menu itself opening (a layout nudge from
  // the portal content, a focus-driven scroll into view), which closed it
  // in the same tick it opened. Following the button instead of vanishing
  // is also just better behaviour if the modal's own scroll container
  // moves under it.
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    // capture:true so this also catches scrolling inside the modal's own
    // overflow-y-auto card, which doesn't bubble a 'scroll' event to window.
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [isOpen]);

  // Land on the current value instead of always opening scrolled to the top.
  useEffect(() => {
    if (!isOpen) return;
    listRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [isOpen]);

  return (
    <>
      <button
        type="button"
        ref={buttonRef}
        onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={label}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 border border-gray-300 rounded-md bg-white text-sm sm:text-base text-left focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
      >
        <span className="truncate">{selectedOption?.label ?? value}</span>
        <ChevronDown
          size={16}
          className={`shrink-0 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen && createPortal(
        <ul
          ref={listRef}
          role="listbox"
          aria-label={label}
          style={{
            position: 'fixed',
            top: menuRect.top,
            bottom: menuRect.bottom,
            left: menuRect.left,
            width: menuRect.width,
            maxHeight: menuRect.maxHeight
          }}
          className="z-[60] overflow-y-auto bg-white border border-gray-300 rounded-md shadow-lg py-1"
        >
          {options.map(option => {
            const isSelected = option.value === value;
            return (
              <li
                key={option.value}
                role="option"
                aria-selected={isSelected}
                data-selected={isSelected}
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
                className={`px-3 py-2 text-sm sm:text-base cursor-pointer ${
                  isSelected ? 'bg-blue-50 text-[#0033CC] font-medium' : 'text-gray-900 hover:bg-gray-50'
                }`}
              >
                {option.label}
              </li>
            );
          })}
        </ul>,
        document.body
      )}
    </>
  );
};
