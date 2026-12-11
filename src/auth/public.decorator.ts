import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marks a route or resolver as publicly accessible without an upstream API key.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
