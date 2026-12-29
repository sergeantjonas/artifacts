import { dates, en, size } from '@vyoh/server/dates';
import type { Artifact } from '../contract/artifacts.ts';

// Only the owner uses this, so it has their zone and not that of a browser.
const { day, dayOf, moment } = dates('Europe/Brussels', en);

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

type Changed = Pick<Artifact, 'changedAt'>;

/** Such as "28 Dec 2026, 21:14". */
export const minuteOf = (at: string) => moment(at);

/** Such as "28 Dec 2026". */
export const dayChanged = ({ changedAt }: Changed) => day(dayOf(changedAt));

/** Such as "28 Dec", under the heading of its month. */
export const dayInMonth = ({ changedAt }: Changed) => day(dayOf(changedAt), { year: false });

/** The day of any moment, such as "28 Dec 2026". */
export const dayOfMoment = (at: string) => day(dayOf(at));

/** Such as "48.2 kB". */
export const fileSize = (bytes: number) => size(bytes, en);

/** The artifacts of each month, such as "December 2026", in the order that they have. */
export function byMonth(artifacts: readonly Artifact[]): Map<string, Artifact[]> {
  return Map.groupBy(artifacts, ({ changedAt }) => {
    const [year, month] = dayOf(changedAt).split('-');
    return `${MONTHS[Number(month) - 1]} ${year}`;
  });
}

/** In whole megabytes, or tenths below 10. Rounded up, so it never says that more fits. */
export function megabytes(bytes: number): string {
  const tenths = Math.ceil(bytes / 100_000);
  return String(tenths < 100 ? tenths / 10 : Math.ceil(bytes / 1_000_000));
}
