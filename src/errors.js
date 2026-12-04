export class UserError extends Error {}

// Do not log interaction bodies, issue descriptions, or tokens.
export function logError(context, error) {
  console.error(context, { name: error?.name, code: error?.code, status: error?.status });
}
