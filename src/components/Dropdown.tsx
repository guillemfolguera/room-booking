import { FieldError } from './FieldError';
import { KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search } from 'lucide-react';
import { useDropdownLayout } from './useDropdownLayout';

interface DropdownOption {
  value: string;
  label: string;
  searchLabel?: string;
  searchTerms?: string[];
}

interface DropdownProps {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  label: string;
  error?: string;
  placeholder?: string;
  suggestedValue?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  search?: { label: string; empty: string; onOpen?: () => void };
}

function normalizeSearch(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[/_]/g, ' ').trim();
}

export function Dropdown({
  value, options, onChange, label, error, placeholder, suggestedValue, required, disabled, className = '', search: searchConfig,
}: DropdownProps) {
  const listId = useId();
  const id = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const typeahead = useRef({ text: '', lastKey: 0 });
  const [active, setActive] = useState<number>();
  const [query, setQuery] = useState('');
  const selectedIndex = options.findIndex(option => option.value === value);
  const selected = options[selectedIndex];
  const suggestedIndex = !value && suggestedValue !== undefined
    ? options.findIndex(option => option.value === suggestedValue) : -1;
  const initialIndex = Math.max(selectedIndex, suggestedIndex);
  const term = normalizeSearch(query);
  const matches = term ? options.flatMap(option => {
    const terms = [option.searchLabel ?? option.label, ...(option.searchTerms ?? [])].map(normalizeSearch);
    if (!term.split(/\s+/).every(word => terms.some(candidate => candidate.includes(word)))) return [];
    const name = terms[0];
    const rank = name === term ? 0 : name.startsWith(term) ? 1 : option.value === value ? 2 : 3;
    return [{ option, rank }];
  }).sort((a, b) => a.rank - b.rank).map(match => match.option) : options;
  const isDisabled = disabled || options.length === 0;
  const isOpen = active !== undefined && !isDisabled;
  const activeOptionId = isOpen && matches[active] ? `${listId}-${active}` : undefined;
  const { button, list, popup, initialRow } = useDropdownLayout(isOpen, active, term, matches.length);

  function openMenu(index = Math.max(0, initialIndex), initialQuery = '') {
    if (isDisabled || !button.current) return;
    typeahead.current = { text: '', lastKey: 0 };
    initialRow.current = index;
    searchConfig?.onOpen?.();
    setQuery(initialQuery);
    setActive(index);
  }

  function closeMenu() {
    setActive(undefined);
    setQuery('');
  }

  function choose(index: number) {
    closeMenu();
    button.current?.focus({ preventScroll: true });
    if (matches[index]) onChange(matches[index].value);
  }

  useEffect(() => {
    if (!isOpen) return;
    function dismissOutside(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (!button.current?.contains(event.target) && !popup.current?.contains(event.target)) closeMenu();
    }
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [isOpen, button, popup]);

  useLayoutEffect(() => {
    if (isOpen) searchInput.current?.focus({ preventScroll: true });
  }, [isOpen]);

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (isOpen) choose(active);
      else openMenu();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      if (isOpen) move(direction);
      else openMenu(initialIndex >= 0 || direction > 0 ? Math.max(0, initialIndex) : options.length - 1);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const index = event.key === 'Home' ? 0 : options.length - 1;
      if (isOpen) setActive(index);
      else openMenu(index);
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (searchConfig) {
        openMenu(0, event.key);
        return;
      }
      const now = Date.now();
      const text = ((now - typeahead.current.lastKey < 600 ? typeahead.current.text : '') + event.key).toLowerCase();
      const match = options.findIndex(option => {
        const label = option.label.toLowerCase();
        return label.startsWith(text) || label.split('/').slice(1).some(part => part.startsWith(text));
      });
      if (match >= 0) {
        if (isOpen) setActive(match);
        else openMenu(match);
      }
      typeahead.current = { text, lastKey: now };
    }
  }

  function move(direction: number) {
    setActive(Math.max(0, Math.min(matches.length - 1, (active ?? 0) + direction)));
  }

  function handleSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active !== undefined && matches[active]) choose(active);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
      }
      button.current?.focus({ preventScroll: true });
      closeMenu();
    }
  }

  function closeOnBlur(next: EventTarget | null) {
    if (!(next instanceof Node) || (!popup.current?.contains(next) && next !== button.current)) closeMenu();
  }

  return <div className={`min-w-0 ${className}`}>
    <label htmlFor={id} className="block text-sm font-medium text-gray-700">{label}</label>
    <button type="button" ref={button} id={id} role="combobox" disabled={isDisabled}
      aria-haspopup="listbox" aria-expanded={isOpen} aria-label={label} aria-required={required}
      aria-controls={isOpen ? listId : undefined} aria-activedescendant={searchConfig ? undefined : activeOptionId}
      aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
      onBlur={event => closeOnBlur(event.relatedTarget)} onKeyDown={handleKey}
      onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        if (isOpen) closeMenu();
        else openMenu();
      }}
      className="dropdown-trigger mt-1.5 min-h-11 w-full min-w-0 flex items-center justify-between gap-2 px-3 py-2 border border-gray-300 rounded-md bg-white text-gray-900 text-sm sm:text-base text-left focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent">
      <span className={searchConfig ? 'min-w-0 break-words' : 'truncate'}>
        {selected?.label ?? (value || placeholder)}
      </span>
      <ChevronDown size={16} aria-hidden="true"
        className={`shrink-0 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
    </button>
    <FieldError id={`${id}-error`} message={error} />
    {isOpen && createPortal(
      <div ref={popup} className="fixed z-[60] flex flex-col bg-white border border-gray-300 rounded-md shadow-lg overflow-hidden">
        {searchConfig && <div className="shrink-0 flex items-center gap-2 px-3 border-b border-gray-200 focus-within:border-[var(--primary)] text-gray-500">
          <Search size={16} aria-hidden="true" className="shrink-0" />
          <input ref={searchInput} type="text" role="combobox" aria-label={searchConfig.label}
            aria-autocomplete="list" aria-expanded="true" aria-controls={listId} aria-activedescendant={activeOptionId}
            autoComplete="off" placeholder={searchConfig.label} value={query}
            className="flex-1 !min-w-0 !h-11 !px-0 !border-0 !rounded-none !outline-none !text-base sm:!text-sm text-gray-900"
            onBlur={event => closeOnBlur(event.relatedTarget)} onKeyDown={handleSearchKey}
            onChange={event => {
              setQuery(event.target.value);
              setActive(0);
              initialRow.current = 0;
            }} />
        </div>}
        {searchConfig && !matches.length &&
          <p role="status" className="px-3 py-3 text-sm !text-gray-600">{searchConfig.empty}</p>}
        <ul ref={list} id={listId} role="listbox" aria-label={label}
          className="min-h-0 overflow-y-auto overscroll-contain">
          {matches.map((option, index) => {
            const isSelected = option.value === value;
            const isActive = index === active;
            const highlight = isSelected || (isActive && !value && option.value === suggestedValue);
            return <li key={option.value} id={`${listId}-${index}`} role="option" aria-selected={isSelected}
              onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}
              className={`flex items-baseline justify-between gap-2 px-3 py-2 text-sm sm:text-base cursor-pointer ${highlight
                ? 'bg-blue-50 text-[var(--primary)] font-medium' : isActive ? 'bg-gray-100 text-gray-900' : 'text-gray-900 hover:bg-gray-50'}`}>
              <span className="min-w-0 break-words">{option.label}</span>
            </li>;
          })}
        </ul>
      </div>,
      // A native modal sits above the document. Its popup must stay inside it.
      button.current?.closest('dialog') ?? document.body
    )}
  </div>;
}
