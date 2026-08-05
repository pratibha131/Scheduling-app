import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { SessionPayload } from './auth.types';

export const CurrentUser = createParamDecorator((_: unknown, context: ExecutionContext): SessionPayload => {
  return context.switchToHttp().getRequest().user as SessionPayload;
});
