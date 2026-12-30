import { IconButton } from '@vyoh/ui/icon-button';
import { ellipsisIcon } from '@vyoh/ui/icons';

type Props = { label: string; className?: string; onClick: () => void };

export const MoreButton = (props: Props) => <IconButton icon={ellipsisIcon} {...props} />;
