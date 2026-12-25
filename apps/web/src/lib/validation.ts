import type { ApiClientError } from '../api/client.js';

export type FieldErrorMap = Record<string, string>;

interface ZodSafeParseFailure {
  success: false;
  error: {
    issues: Array<{ path: Array<string | number>; message: string }>;
  };
}

export function extractZodFieldErrors(result: ZodSafeParseFailure): FieldErrorMap {
  const map: FieldErrorMap = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? '_form');
    if (!map[key]) {
      map[key] = issue.message;
    }
  }
  return map;
}

export function extractApiFieldErrors(error: ApiClientError): FieldErrorMap {
  const raw = error.details?.fieldErrors;
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const map: FieldErrorMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const rootKey = key.split('.')[0] || '_form';
    if (Array.isArray(value) && typeof value[0] === 'string' && !map[rootKey]) {
      map[rootKey] = value[0];
    }
  }
  return map;
}
