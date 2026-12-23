export class ExtractionError extends Error {
  readonly status: number
  readonly warnings: string[]

  constructor(message: string, status = 422, warnings: string[] = []) {
    super(message)
    this.name = 'ExtractionError'
    this.status = status
    this.warnings = warnings
  }
}

export function extractionError(
  message: string,
  warnings: string[] = [],
): ExtractionError {
  return new ExtractionError(message, 422, warnings)
}