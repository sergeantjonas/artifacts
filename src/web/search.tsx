import { useNavigate } from '@tanstack/react-router';
import { Icon } from '@vyoh/ui/icon';
import { searchIcon } from '@vyoh/ui/icons';
import { useEffect, useRef } from 'react';

/** How long nobody types before the server is asked, in milliseconds. */
const PAUSE = 200;

/** The browser keeps what is typed, and the address follows a moment later. */
export function Search({ q = '', label }: { q?: string | undefined; label: string }) {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** What this field gave to the address, from the last one that is there now on. */
  const sent = useRef([q]);
  const hasStep = useRef(q !== '');

  useEffect(() => () => clearTimeout(waiting.current), []);
  useEffect(() => {
    const at = sent.current.indexOf(q);
    if (at >= 0) {
      sent.current = sent.current.slice(at);
      return;
    }
    // It comes from elsewhere, such as from going back.
    clearTimeout(waiting.current);
    sent.current = [q];
    hasStep.current = q !== '';
    if (input.current) input.current.value = q;
  }, [q]);

  const send = () => {
    clearTimeout(waiting.current);
    waiting.current = undefined;
    // A browser can say that a field lost the focus while it goes with its page.
    if (!input.current) return;
    const words = input.current.value.trim();
    if (words === sent.current.at(-1)) return;
    sent.current.push(words);
    void navigate({
      to: '/',
      search: (now) => ({ ...now, q: words || undefined }),
      // One step back leaves the search, and not one letter of it.
      replace: hasStep.current,
      resetScroll: false,
    });
    hasStep.current = true;
  };
  const look = () => {
    clearTimeout(waiting.current);
    waiting.current = setTimeout(send, PAUSE);
  };

  return (
    <span className="relative min-w-0 flex-1">
      <Icon
        of={searchIcon}
        className="pointer-events-none absolute inset-y-0 left-2.5 my-auto text-sm text-muted-foreground"
      />
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={200}
        defaultValue={q}
        onChange={look}
        // What someone does next, such as changing a row, has to know what is looked for.
        onBlur={() => {
          if (waiting.current !== undefined) send();
        }}
        className="ui-input w-full pl-8.5! text-ellipsis"
      />
    </span>
  );
}
