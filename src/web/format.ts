import { dates, en, size } from '@vyoh/server/dates';
import type { Artifact } from '../contract/artifacts.ts';

// Only the owner uses this, so it has their zone and not that of a browser.
const { day, dayOf } = dates('Europe/Brussels', en);

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Such as "28 Dec 2026". */
export const dayAdded = ({ createdAt }: Artifact) => day(dayOf(createdAt));

/** Such as "28 Dec", under the heading of its month. */
export const dayInMonth = ({ createdAt }: Artifact) => day(dayOf(createdAt), { year: false });

export const fileSize = (artifact: Artifact) => size(artifact.size, en);

/** The artifacts of each month, such as "December 2026", in the order that they have. */
export function byMonth(artifacts: readonly Artifact[]): Map<string, Artifact[]> {
  return Map.groupBy(artifacts, ({ createdAt }) => {
    const [year, month] = dayOf(createdAt).split('-');
    return `${MONTHS[Number(month) - 1]} ${year}`;
  });
}
