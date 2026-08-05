import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { SessionPayload } from './auth.types';

type AuthenticatedRequest = Request & { user?: SessionPayload };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    const token = request.cookies?.scheduler_session || (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
    if (!token) throw new UnauthorizedException('Sign in is required');
    try {
      request.user = await this.jwt.verifyAsync<SessionPayload>(token);
      return true;
    } catch {
      throw new UnauthorizedException('Your session has expired');
    }
  }
}
