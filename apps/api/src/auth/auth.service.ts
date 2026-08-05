import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, Role } from '@prisma/client';
import { randomBytes, randomUUID } from 'crypto';
import { TokenCipherService } from '../common/token-cipher.service';
import { PrismaService } from '../prisma/prisma.service';
import { MicrosoftProfile, MicrosoftTokenResponse, OAuthTransaction, SessionPayload } from './auth.types';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: TokenCipherService,
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
  ) {}

  async beginMicrosoftSignIn(): Promise<{ authorizationUrl: string; transaction: string }> {
    const state = randomUUID();
    const verifier = randomBytes(48).toString('base64url');
    const transaction = await this.jwt.signAsync({ state, verifier }, { expiresIn: '10m' });
    const tenantId = this.config.getOrThrow<string>('AZURE_TENANT_ID');
    const query = new URLSearchParams({
      client_id: this.config.getOrThrow<string>('AZURE_CLIENT_ID'),
      response_type: 'code',
      redirect_uri: this.config.getOrThrow<string>('AZURE_REDIRECT_URI'),
      response_mode: 'query',
      scope: this.scopes().join(' '),
      state,
      code_challenge: verifier,
      code_challenge_method: 'plain',
      prompt: 'select_account',
    });
    return { authorizationUrl: `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize?${query}`, transaction };
  }

  async finishMicrosoftSignIn(code: string, state: string, transaction: string): Promise<SessionPayload> {
    let verified: OAuthTransaction;
    try {
      verified = await this.jwt.verifyAsync<OAuthTransaction>(transaction);
    } catch {
      throw new UnauthorizedException('Sign-in request has expired; please try again');
    }
    if (verified.state !== state) throw new UnauthorizedException('Sign-in state validation failed');

    const tokens = await this.exchangeCode(code, verified.verifier);
    const profile = await this.fetchProfile(tokens.access_token);
    const email = profile.mail || profile.userPrincipalName;
    if (!email) throw new BadRequestException('The Microsoft profile did not include an email address');

    const existing = await this.prisma.user.findUnique({ where: { azureAdId: profile.id } });
    const adminIds = (this.config.get<string>('ADMIN_AAD_IDS') || '').split(',').map((id) => id.trim());
    const user = await this.prisma.user.upsert({
      where: { azureAdId: profile.id },
      create: {
        azureAdId: profile.id,
        email,
        displayName: profile.displayName || email,
        givenName: profile.givenName,
        surname: profile.surname,
        department: profile.department,
        jobTitle: profile.jobTitle,
        role: adminIds.includes(profile.id) ? Role.ADMIN : Role.USER,
      },
      update: {
        email,
        displayName: profile.displayName || email,
        givenName: profile.givenName,
        surname: profile.surname,
        department: profile.department,
        jobTitle: profile.jobTitle,
        isActive: true,
      },
    });
    await this.prisma.refreshToken.deleteMany({ where: { userId: user.id } });
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        encryptedRefreshToken: this.cipher.encrypt(tokens.refresh_token || ''),
        encryptedAccessToken: this.cipher.encrypt(tokens.access_token),
        accessTokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
        scopes: tokens.scope.split(' '),
      },
    });
    await this.audit(user.id, 'AUTH.LOGIN', 'User', user.id, { existing: Boolean(existing) });
    return { sub: user.id, aad: user.azureAdId, role: user.role, email: user.email };
  }

  async devSignIn(email: string = 'dev.user@example.com', role: Role = Role.ADMIN): Promise<SessionPayload> {
    let user = await this.prisma.user.findFirst({ where: { email } });
    if (!user) {
      user = await this.prisma.user.create({
        data: {
          azureAdId: `dev-${randomUUID()}`,
          email,
          displayName: 'Developer User',
          givenName: 'Developer',
          surname: 'User',
          department: 'Engineering',
          jobTitle: 'Software Engineer',
          role,
        },
      });
    }
    await this.audit(user.id, 'AUTH.DEV_LOGIN', 'User', user.id);
    return { sub: user.id, aad: user.azureAdId, role: user.role, email: user.email };
  }

  async createSession(payload: SessionPayload): Promise<string> {
    return this.jwt.signAsync(payload, { expiresIn: '8h' });
  }

  async getValidAccessToken(userId: string): Promise<string> {
    const record = await this.prisma.refreshToken.findFirst({
      where: { userId, revokedAt: null },
      orderBy: { updatedAt: 'desc' },
    });
    if (!record) throw new UnauthorizedException('Microsoft authorization is missing; please sign in again');
    if (record.accessTokenExpiresAt && record.accessTokenExpiresAt.getTime() > Date.now() + 90_000 && record.encryptedAccessToken) {
      return this.cipher.decrypt(record.encryptedAccessToken);
    }
    const refreshToken = this.cipher.decrypt(record.encryptedRefreshToken);
    if (!refreshToken) throw new UnauthorizedException('Microsoft authorization cannot be refreshed; please sign in again');
    const tenantId = this.config.getOrThrow<string>('AZURE_TENANT_ID');
    const response = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.config.getOrThrow<string>('AZURE_CLIENT_ID'),
        client_secret: this.config.getOrThrow<string>('AZURE_CLIENT_SECRET'),
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        scope: this.scopes().join(' '),
      }),
    });
    const refreshed = await response.json() as MicrosoftTokenResponse & { error?: string; error_description?: string };
    if (!response.ok || !refreshed.access_token) {
      await this.prisma.refreshToken.update({ where: { id: record.id }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException(refreshed.error_description || 'Microsoft session has expired; please sign in again');
    }
    await this.prisma.refreshToken.update({
      where: { id: record.id },
      data: {
        encryptedAccessToken: this.cipher.encrypt(refreshed.access_token),
        encryptedRefreshToken: refreshed.refresh_token ? this.cipher.encrypt(refreshed.refresh_token) : record.encryptedRefreshToken,
        accessTokenExpiresAt: new Date(Date.now() + refreshed.expires_in * 1000),
        scopes: refreshed.scope?.split(' ') || record.scopes,
      },
    });
    return refreshed.access_token;
  }

  async signOut(userId: string) {
    await this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit(userId, 'AUTH.LOGOUT', 'User', userId);
  }

  private async exchangeCode(code: string, verifier: string): Promise<MicrosoftTokenResponse> {
    const tenantId = this.config.getOrThrow<string>('AZURE_TENANT_ID');
    const response = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.config.getOrThrow<string>('AZURE_CLIENT_ID'),
        client_secret: this.config.getOrThrow<string>('AZURE_CLIENT_SECRET'),
        code,
        redirect_uri: this.config.getOrThrow<string>('AZURE_REDIRECT_URI'),
        grant_type: 'authorization_code',
        code_verifier: verifier,
        scope: this.scopes().join(' '),
      }),
    });
    const data = await response.json() as MicrosoftTokenResponse & { error_description?: string };
    if (!response.ok || !data.access_token) throw new UnauthorizedException(data.error_description || 'Microsoft sign-in failed');
    return data;
  }

  private async fetchProfile(accessToken: string): Promise<MicrosoftProfile> {
    const response = await fetch('https://graph.microsoft.com/v1.0/me?$select=id,displayName,givenName,surname,mail,userPrincipalName,department,jobTitle', {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) throw new UnauthorizedException('Microsoft Graph could not read the signed-in profile');
    return response.json() as Promise<MicrosoftProfile>;
  }

  private scopes(): string[] {
    return (this.config.get<string>('GRAPH_SCOPES') || 'openid profile offline_access User.Read Calendars.ReadWrite').split(/\s+/).filter(Boolean);
  }

  private audit(actorId: string, action: string, entity: string, entityId: string, metadata?: Record<string, unknown>) {
    return this.prisma.auditLog.create({ data: { actorId, action, entity, entityId, metadata: metadata as Prisma.InputJsonValue | undefined } });
  }
}
