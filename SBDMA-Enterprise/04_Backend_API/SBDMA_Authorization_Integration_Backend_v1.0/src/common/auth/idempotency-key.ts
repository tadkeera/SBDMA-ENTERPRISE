import { BadRequestException } from '@nestjs/common';

/** Every state-changing Phase 5 endpoint requires an Idempotency-Key header (min length 8, matching the engine). */
export function requireIdempotencyKey(
  value: string | string[] | undefined,
): string {
  const single = Array.isArray(value) ? value[0] : value;
  if (!single?.trim() || single.trim().length < 8) {
    throw new BadRequestException({ code: 'IDEMPOTENCY_KEY_REQUIRED' });
  }
  return single.trim();
}
