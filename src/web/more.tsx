import { Button } from '@vyoh/ui/button';

type Props = { label: string; className?: string; onClick: () => void };

export const MoreButton = ({ label, className, onClick }: Props) => (
  <Button variant="quiet" icon aria-label={label} className={className} onClick={onClick}>
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="size-4 fill-none stroke-current stroke-[2.5] [stroke-linecap:round]"
    >
      <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" />
    </svg>
  </Button>
);
