import { tell } from '@vyoh/ui/message';
import { useEffect, useRef, useState } from 'react';
import { SANDBOX } from '../contract/sandbox.ts';
import { keep, nameFor } from './kept.ts';

type Props = {
  id: string;
  title: string;
  src: string;
  /** An older version sees what is kept and changes nothing of it. Undefined until it is known. */
  isKept: boolean | undefined;
};

/** An artifact, apart from the app. It shows one page: another one needs a frame of its own. */
export function Frame({ id, title, src, isKept }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const isFull = useRef(false);
  // It has to be there before the frame is, and what changes later is known in the frame.
  const [name] = useState(() => nameFor(id));

  const waiting = useRef<unknown[]>([]);

  useEffect(() => {
    if (isKept === false) {
      waiting.current = [];
      return;
    }
    const take = (data: unknown) => {
      if (isKept === undefined) waiting.current.push(data);
      else if (!keep(id, data) && !isFull.current) {
        isFull.current = true;
        tell(
          'There is no more room in this browser, so what this artifact keeps goes when it closes.',
        );
      }
    };
    const hear = ({ source, data }: MessageEvent) => {
      // Any window can send a message here. Only this one is the artifact, whatever it says.
      if (!source || source !== frame.current?.contentWindow) return;
      take(data);
    };
    if (isKept) for (const data of waiting.current.splice(0)) take(data);
    addEventListener('message', hear);
    return () => removeEventListener('message', hear);
  }, [id, isKept]);

  // Without the `*`, Chrome refuses a page in a sandbox both of these. `Canvas` is what a
  // browser puts behind a page without a background, white or dark.
  return (
    <iframe
      ref={frame}
      name={name}
      title={title}
      src={src}
      sandbox={SANDBOX}
      allow="clipboard-write *; fullscreen *"
      className="w-full flex-1 bg-[Canvas]"
    />
  );
}
