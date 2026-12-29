import { tell } from '@vyoh/ui/message';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

/** Longer than a browser waits between two events of a file that hangs above the page. */
const GONE = 600;

const hasFile = ({ dataTransfer }: DragEvent) => dataTransfer?.types.includes('Files') ?? false;

/**
 * Takes a file that someone drops anywhere on the page, also on an open dialog. Without it
 * the browser would leave the page and open the file.
 */
export function Drop({ text, onFile }: { text: string; onFile: (file: File) => void }) {
  const [isOver, setOver] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);

  const take = useEffectEvent((files: FileList | undefined) => {
    const [file, another] = files ?? [];
    if (another) tell('Drop one file at a time.');
    else if (file) onFile(file);
  });

  useEffect(() => {
    let gone: ReturnType<typeof setTimeout>;
    // Nothing says for sure that a file left the window, so it is gone when it says no more.
    const over = (event: DragEvent) => {
      if (!hasFile(event)) return;
      event.preventDefault();
      setOver(true);
      clearTimeout(gone);
      gone = setTimeout(() => setOver(false), GONE);
    };
    const drop = (event: DragEvent) => {
      if (!hasFile(event)) return;
      event.preventDefault();
      clearTimeout(gone);
      setOver(false);
      take(event.dataTransfer?.files);
    };
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => {
      clearTimeout(gone);
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
    };
  }, []);

  // A popover stands above an open dialog too.
  useEffect(() => {
    if (isOver) sheet.current?.showPopover();
    else sheet.current?.hidePopover();
  }, [isOver]);

  return (
    <div
      ref={sheet}
      popover="manual"
      // It takes no events, or the file would leave the page when it appears.
      className="pointer-events-none fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-background/90 p-6"
    >
      <p className="grid h-full place-items-center rounded-lg border-2 border-dashed border-brand p-4 text-center text-xl font-semibold text-foreground">
        {text}
      </p>
    </div>
  );
}
