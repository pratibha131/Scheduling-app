import { Controller, Get, Query, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { CurrentUser } from './current-user.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';
import { AuthService } from './auth.service';
import { SessionPayload } from './auth.types';

@ApiTags('authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get('microsoft/login')
  @ApiExcludeEndpoint()
  async login(@Res() response: Response) {
    const { authorizationUrl, transaction } = await this.auth.beginMicrosoftSignIn();
    response.cookie('oauth_transaction', transaction, this.cookieOptions(10 * 60 * 1000));
    response.redirect(authorizationUrl);
  }

  @Get('microsoft/callback')
  @ApiExcludeEndpoint()
  async callback(@Query('code') code: string, @Query('state') state: string, @Res() response: Response) {
    if (!code || !state || !response.req.cookies?.oauth_transaction) throw new UnauthorizedException('Missing Microsoft sign-in response');
    const session = await this.auth.finishMicrosoftSignIn(code, state, response.req.cookies.oauth_transaction);
    response.clearCookie('oauth_transaction', this.cookieOptions());
    response.cookie('scheduler_session', await this.auth.createSession(session), this.cookieOptions(8 * 60 * 60 * 1000));
    response.redirect(`${process.env.WEB_ORIGIN || 'http://localhost:3000'}?signedIn=1`);
  }

  @Get('dev-login')
  async devLogin(@Res() response: Response, @Query('email') email?: string) {
    const sessionPayload = await this.auth.devSignIn(email || 'dev.user@example.com');
    const token = await this.auth.createSession(sessionPayload);
    response.cookie('scheduler_session', token, this.cookieOptions(8 * 60 * 60 * 1000));
    response.json({ message: 'Developer session active', token, sessionPayload });
  }

  @Get('me')
  @ApiCookieAuth()
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() session: SessionPayload) {
    return session;
  }

  @Get('logout')
  @ApiCookieAuth()
  @UseGuards(JwtAuthGuard)
  async logout(@CurrentUser() session: SessionPayload, @Res() response: Response) {
    await this.auth.signOut(session.sub);
    response.clearCookie('scheduler_session', this.cookieOptions());
    response.status(204).send();
  }

  private cookieOptions(maxAge?: number) {
    return {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      path: '/',
      ...(maxAge ? { maxAge } : {}),
    };
  }
}
