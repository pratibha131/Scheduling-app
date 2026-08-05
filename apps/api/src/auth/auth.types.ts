import { Role } from '@prisma/client';

export interface SessionPayload {
  sub: string;
  aad: string;
  role: Role;
  email: string;
}

export interface OAuthTransaction {
  state: string;
  verifier: string;
}

export interface MicrosoftTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  token_type: string;
}

export interface MicrosoftProfile {
  id: string;
  displayName: string;
  givenName?: string;
  surname?: string;
  mail?: string;
  userPrincipalName: string;
  department?: string;
  jobTitle?: string;
}
