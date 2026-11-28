import { captureRouterTransitionStart } from '@sentry/nextjs';
import { initializeSentry } from './lib/sentry';

initializeSentry('browser');
export const onRouterTransitionStart = captureRouterTransitionStart;
