import type english from './locales/en.json';

export type ErrorKey = keyof typeof english.errors;

export class BookingError extends Error {
  constructor(readonly key: ErrorKey) {
    super(key);
  }
}
