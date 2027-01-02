import {
  DATA_DEFAULT_MAX_BYTES,
  DATA_DEFAULT_TIMEOUT_MS,
  DATA_MAX_MAX_BYTES,
  DATA_TIMEOUT_MAX_MS,
  DATA_TIMEOUT_MIN_MS,
} from './data-limits.js';

export const CHANNEL_API_VERSION = 1;

export const CHANNEL_CREDENTIAL_HEADERS = [
  'authorization',
  'cookie',
  'x-api-key',
  'x-auth-token',
  'x-csrf-token',
  'x-xsrf-token',
];

export const CHANNEL_ARGV = {
  api: '--api',
  url: '--url',
  jar: '--jar',
  cookie: '--cookie',
  place: '--place',
  prefix: '--prefix',
  headers: '--headers',
  kind: '--kind',
  timeout: '--timeout',
  maxBytes: '--maxBytes',
};

export const CHANNEL_DEFAULT_TIMEOUT_MS = DATA_DEFAULT_TIMEOUT_MS;
export const CHANNEL_MIN_TIMEOUT_MS = DATA_TIMEOUT_MIN_MS;
export const CHANNEL_MAX_TIMEOUT_MS = DATA_TIMEOUT_MAX_MS;
export const CHANNEL_DEFAULT_MAX_BYTES = DATA_DEFAULT_MAX_BYTES;
export const CHANNEL_MAX_MAX_BYTES = DATA_MAX_MAX_BYTES;
