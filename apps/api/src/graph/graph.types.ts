export interface GraphDateTimeTimeZone {
  dateTime: string;
  timeZone: string;
}

export interface GraphScheduleItem {
  status: string;
  start: GraphDateTimeTimeZone;
  end: GraphDateTimeTimeZone;
  subject?: string;
}

export interface GraphSchedule {
  scheduleId: string;
  availabilityView: string;
  scheduleItems: GraphScheduleItem[];
  workingHours?: unknown;
}

export interface GraphEvent {
  id: string;
  iCalUId?: string;
  subject: string;
  start: GraphDateTimeTimeZone;
  end: GraphDateTimeTimeZone;
  onlineMeeting?: { joinUrl?: string; conferenceId?: string; id?: string };
  attendees?: Array<{
    emailAddress: { address: string; name?: string };
    type: 'required' | 'optional' | 'resource';
    status: { response: string; time?: string };
  }>;
}

export interface GraphDirectoryUser {
  id: string;
  displayName: string;
  mail?: string;
  userPrincipalName: string;
  department?: string;
  jobTitle?: string;
}

export interface GraphEventPayload {
  subject: string;
  body: { contentType: 'HTML'; content: string };
  start: GraphDateTimeTimeZone;
  end: GraphDateTimeTimeZone;
  attendees: Array<{ emailAddress: { address: string; name?: string }; type: 'required' | 'optional' }>;
  isOnlineMeeting: true;
  onlineMeetingProvider: 'teamsForBusiness';
  allowNewTimeProposals: true;
  responseRequested: true;
  transactionId?: string;
  recurrence?: Record<string, unknown>;
}
