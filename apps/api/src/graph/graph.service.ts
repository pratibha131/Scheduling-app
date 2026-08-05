import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DateTime } from 'luxon';
import { AuthService } from '../auth/auth.service';
import { GraphError } from './graph-error';
import { GraphDirectoryUser, GraphEvent, GraphEventPayload, GraphSchedule } from './graph.types';

@Injectable()
export class GraphService {
  private readonly baseUrl = 'https://graph.microsoft.com/v1.0';

  constructor(private readonly auth: AuthService) {}

  async getSchedule(userId: string, emails: string[], startsAt: Date, endsAt: Date): Promise<GraphSchedule[]> {
    if (!emails.length) return [];
    const body = {
      schedules: [...new Set(emails.map((email) => email.toLowerCase()))],
      startTime: this.graphDateTime(startsAt),
      endTime: this.graphDateTime(endsAt),
      availabilityViewInterval: 15,
    };
    const response = await this.request<{ value: GraphSchedule[] }>(userId, '/me/calendar/getSchedule', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return response.value;
  }

  createCalendarMeeting(userId: string, payload: GraphEventPayload) {
    return this.request<GraphEvent>(userId, '/me/events', { method: 'POST', body: JSON.stringify(payload) });
  }

  updateCalendarMeeting(userId: string, eventId: string, payload: Partial<GraphEventPayload>) {
    return this.request<GraphEvent>(userId, `/me/events/${encodeURIComponent(eventId)}`, { method: 'PATCH', body: JSON.stringify(payload) });
  }

  async deleteCalendarMeeting(userId: string, eventId: string) {
    await this.request<void>(userId, `/me/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
  }

  getCalendarMeeting(userId: string, eventId: string) {
    return this.request<GraphEvent>(userId, `/me/events/${encodeURIComponent(eventId)}?$select=id,iCalUId,subject,start,end,attendees,onlineMeeting`);
  }

  async findOrganizationUsers(userId: string, search: string): Promise<GraphDirectoryUser[]> {
    const escaped = search.replace(/['\\]/g, '\\$&');
    const path = `/users?$search=${encodeURIComponent(`\"displayName:${escaped}\"`)}&$select=id,displayName,mail,userPrincipalName,department,jobTitle&$top=20`;
    const result = await this.request<{ value: GraphDirectoryUser[] }>(userId, path, { headers: { ConsistencyLevel: 'eventual' } });
    return result.value;
  }

  async sendReminder(userId: string, recipients: string[], subject: string, html: string) {
    if (!recipients.length) return;
    await this.request<void>(userId, '/me/sendMail', {
      method: 'POST',
      body: JSON.stringify({
        message: {
          subject,
          body: { contentType: 'HTML', content: html },
          toRecipients: recipients.map((address) => ({ emailAddress: { address } })),
        },
        saveToSentItems: true,
      }),
    });
  }

  async addFileAttachment(userId: string, eventId: string, fileName: string, contentType: string, contentBytes: string) {
    return this.request(userId, `/me/events/${encodeURIComponent(eventId)}/attachments`, {
      method: 'POST',
      body: JSON.stringify({ '@odata.type': '#microsoft.graph.fileAttachment', name: fileName, contentType, contentBytes }),
    });
  }

  createCalendarSubscription(userId: string, notificationUrl: string, clientState: string) {
    return this.request<{ id: string; resource: string; expirationDateTime: string }>(userId, '/subscriptions', {
      method: 'POST',
      body: JSON.stringify({
        changeType: 'created,updated,deleted',
        notificationUrl,
        resource: 'me/events',
        clientState,
        expirationDateTime: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    });
  }

  renewSubscription(userId: string, subscriptionId: string) {
    return this.request<{ id: string; expirationDateTime: string }>(userId, `/subscriptions/${encodeURIComponent(subscriptionId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ expirationDateTime: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString() }),
    });
  }

  private async request<T>(userId: string, path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.auth.getValidAccessToken(userId);
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/json',
          ...(init.body ? { 'content-type': 'application/json' } : {}),
          ...init.headers,
        },
      });
    } catch (error) {
      throw new ServiceUnavailableException('Microsoft Graph is unavailable', { cause: error as Error });
    }
    if (response.status === 204) return undefined as T;
    const body = await response.json().catch(() => undefined);
    if (!response.ok) {
      const message = (body as { error?: { message?: string } } | undefined)?.error?.message || `Microsoft Graph request failed (${response.status})`;
      throw new GraphError(response.status, message, body);
    }
    return body as T;
  }

  private graphDateTime(value: Date) {
    return { dateTime: DateTime.fromJSDate(value).toUTC().toFormat("yyyy-LL-dd'T'HH:mm:ss"), timeZone: 'UTC' };
  }
}
