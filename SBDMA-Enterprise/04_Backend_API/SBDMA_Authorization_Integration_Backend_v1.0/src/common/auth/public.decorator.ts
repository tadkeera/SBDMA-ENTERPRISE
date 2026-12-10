import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'sbdma:is-public';

/** Marks a route as intentionally public. Everything else is deny-by-default. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const IS_AUTHENTICATED_ONLY_KEY = 'sbdma:authenticated-only';

/** Requires a verified actor but no specific permission (infra probes). */
export const AuthenticatedOnly = () =>
  SetMetadata(IS_AUTHENTICATED_ONLY_KEY, true);
