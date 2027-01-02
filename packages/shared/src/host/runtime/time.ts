import dayjs from 'dayjs';
import { epochOf } from '../../lib/time.js';
import utc from 'dayjs/plugin/utc.js';

dayjs.extend(utc);


export function clockOf(value: string | number | Date): string {
  return dayjs(value).utc().format('HH:mm:ss');
}


export function clockStampOf(value: string | number | Date): string {
  return `${clockOf(value)}Z`;
}


export { epochOf };


export function now(): number {
  return Date.now();
}


export function nowIso(): string {
  return new Date(now()).toISOString();
}
