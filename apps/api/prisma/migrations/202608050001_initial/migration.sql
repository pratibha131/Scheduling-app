-- Initial enterprise scheduler schema. Generated from prisma/schema.prisma.
CREATE SCHEMA IF NOT EXISTS "public";

CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN');
CREATE TYPE "MeetingKind" AS ENUM ('INDIVIDUAL', 'TEAM');
CREATE TYPE "MeetingStatus" AS ENUM ('DRAFT', 'SCHEDULING', 'SCHEDULED', 'CANCELLED', 'COMPLETED', 'FAILED');
CREATE TYPE "AttendeeType" AS ENUM ('REQUIRED', 'OPTIONAL');
CREATE TYPE "AvailabilityStatus" AS ENUM ('AVAILABLE', 'BUSY', 'TENTATIVE', 'OUT_OF_OFFICE', 'UNKNOWN');
CREATE TYPE "ResponseStatus" AS ENUM ('NONE', 'ACCEPTED', 'TENTATIVE', 'DECLINED', 'NOT_RESPONDED');
CREATE TYPE "ProjectType" AS ENUM ('VCP', 'DMB');
CREATE TYPE "NotificationKind" AS ENUM ('INVITATION', 'REMINDER_24H', 'REMINDER_1H', 'REMINDER_15M');

CREATE TABLE "User" (
  "id" TEXT NOT NULL, "azureAdId" TEXT NOT NULL, "email" TEXT NOT NULL, "displayName" TEXT NOT NULL,
  "givenName" TEXT, "surname" TEXT, "department" TEXT, "jobTitle" TEXT, "photoUrl" TEXT,
  "role" "Role" NOT NULL DEFAULT 'USER', "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RefreshToken" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "encryptedRefreshToken" TEXT NOT NULL, "encryptedAccessToken" TEXT,
  "accessTokenExpiresAt" TIMESTAMP(3), "scopes" TEXT[], "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Project" (
  "id" TEXT NOT NULL, "name" TEXT NOT NULL, "code" TEXT NOT NULL, "projectType" "ProjectType" NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Meeting" (
  "id" TEXT NOT NULL, "organizerId" TEXT NOT NULL, "projectId" TEXT, "kind" "MeetingKind" NOT NULL,
  "status" "MeetingStatus" NOT NULL DEFAULT 'DRAFT', "title" TEXT NOT NULL, "agenda" TEXT, "objective" TEXT,
  "problemToDiscuss" TEXT, "description" TEXT, "notes" TEXT, "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL, "timeZone" TEXT NOT NULL DEFAULT 'UTC', "recurrence" JSONB,
  "graphEventId" TEXT, "graphICalUId" TEXT, "onlineMeetingId" TEXT, "teamsJoinUrl" TEXT,
  "idempotencyKey" TEXT NOT NULL, "version" INTEGER NOT NULL DEFAULT 1, "cancelledAt" TIMESTAMP(3),
  "cancellationReason" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MeetingParticipant" (
  "id" TEXT NOT NULL, "meetingId" TEXT NOT NULL, "userId" TEXT, "email" TEXT NOT NULL, "displayName" TEXT,
  "attendeeType" "AttendeeType" NOT NULL, "availability" "AvailabilityStatus" NOT NULL DEFAULT 'UNKNOWN',
  "responseStatus" "ResponseStatus" NOT NULL DEFAULT 'NOT_RESPONDED', "respondedAt" TIMESTAMP(3),
  "graphResponse" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "MeetingParticipant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Attachment" (
  "id" TEXT NOT NULL, "meetingId" TEXT NOT NULL, "fileName" TEXT NOT NULL, "contentType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL, "blobKey" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AvailabilityCache" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "startsAt" TIMESTAMP(3) NOT NULL, "endsAt" TIMESTAMP(3) NOT NULL,
  "status" "AvailabilityStatus" NOT NULL, "source" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "AvailabilityCache_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Notification" (
  "id" TEXT NOT NULL, "meetingId" TEXT NOT NULL, "userId" TEXT, "kind" "NotificationKind" NOT NULL,
  "scheduledAt" TIMESTAMP(3) NOT NULL, "sentAt" TIMESTAMP(3), "failedAt" TIMESTAMP(3), "attempts" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MeetingHistory" (
  "id" TEXT NOT NULL, "meetingId" TEXT NOT NULL, "actorId" TEXT, "action" TEXT NOT NULL, "before" JSONB,
  "after" JSONB, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "MeetingHistory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditLog" (
  "id" TEXT NOT NULL, "actorId" TEXT, "action" TEXT NOT NULL, "entity" TEXT NOT NULL, "entityId" TEXT NOT NULL,
  "metadata" JSONB, "ipAddress" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GraphSubscription" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "graphId" TEXT NOT NULL, "resource" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL, "clientStateHash" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "GraphSubscription_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "User_azureAdId_key" ON "User"("azureAdId");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "RefreshToken_userId_revokedAt_idx" ON "RefreshToken"("userId", "revokedAt");
CREATE UNIQUE INDEX "Project_code_key" ON "Project"("code");
CREATE UNIQUE INDEX "Meeting_graphEventId_key" ON "Meeting"("graphEventId");
CREATE UNIQUE INDEX "Meeting_graphICalUId_key" ON "Meeting"("graphICalUId");
CREATE UNIQUE INDEX "Meeting_idempotencyKey_key" ON "Meeting"("idempotencyKey");
CREATE INDEX "Meeting_organizerId_startsAt_idx" ON "Meeting"("organizerId", "startsAt");
CREATE INDEX "Meeting_kind_status_startsAt_idx" ON "Meeting"("kind", "status", "startsAt");
CREATE INDEX "Meeting_projectId_startsAt_idx" ON "Meeting"("projectId", "startsAt");
CREATE UNIQUE INDEX "MeetingParticipant_meetingId_email_key" ON "MeetingParticipant"("meetingId", "email");
CREATE INDEX "MeetingParticipant_userId_meetingId_idx" ON "MeetingParticipant"("userId", "meetingId");
CREATE INDEX "MeetingParticipant_email_meetingId_idx" ON "MeetingParticipant"("email", "meetingId");
CREATE INDEX "AvailabilityCache_userId_startsAt_endsAt_idx" ON "AvailabilityCache"("userId", "startsAt", "endsAt");
CREATE INDEX "AvailabilityCache_expiresAt_idx" ON "AvailabilityCache"("expiresAt");
CREATE UNIQUE INDEX "Notification_meetingId_kind_key" ON "Notification"("meetingId", "kind");
CREATE INDEX "Notification_scheduledAt_sentAt_idx" ON "Notification"("scheduledAt", "sentAt");
CREATE INDEX "MeetingHistory_meetingId_createdAt_idx" ON "MeetingHistory"("meetingId", "createdAt");
CREATE INDEX "AuditLog_entity_entityId_createdAt_idx" ON "AuditLog"("entity", "entityId", "createdAt");
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");
CREATE UNIQUE INDEX "GraphSubscription_graphId_key" ON "GraphSubscription"("graphId");
CREATE INDEX "GraphSubscription_userId_expiresAt_idx" ON "GraphSubscription"("userId", "expiresAt");

ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MeetingParticipant" ADD CONSTRAINT "MeetingParticipant_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MeetingParticipant" ADD CONSTRAINT "MeetingParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AvailabilityCache" ADD CONSTRAINT "AvailabilityCache_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MeetingHistory" ADD CONSTRAINT "MeetingHistory_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
