import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';

dayjs.extend(utc);


export function clockOf(value: string | number | Date): string {
  return dayjs(value).utc().format('HH:mm:ss');
}


export function clockStampOf(value: string | number | Date): string {
  return `${clockOf(value)}Z`;
}


export function epochOf(value: string | number | Date): number {
  return dayjs(value).valueOf();
}


export function now(): number {
  return Date.now();
}


export function nowIso(): string {
  return new Date(now()).toISOString();
}
