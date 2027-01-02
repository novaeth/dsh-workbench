import dayjs from 'dayjs';

export function epochOf(value: string | number | Date): number {
  return dayjs(value).valueOf();
}
