import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { AttendeeType, MeetingKind } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsEmail, IsEnum, IsIn, IsISO8601, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

export class ParticipantDto {
  @ApiProperty({ example: 'ada.lovelace@contoso.com' })
  @IsEmail()
  email!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  displayName?: string;

  @ApiPropertyOptional({ description: 'Application user ID when the participant has used the platform.' })
  @IsOptional()
  @IsString()
  userId?: string;

  @ApiProperty({ enum: AttendeeType })
  @IsEnum(AttendeeType)
  attendeeType!: AttendeeType;
}

export class AttachmentReferenceDto {
  @IsString()
  @MaxLength(255)
  fileName!: string;

  @IsString()
  @MaxLength(100)
  contentType!: string;

  @IsInt()
  @Min(1)
  sizeBytes!: number;

  @IsString()
  blobKey!: string;
}

export class CreateMeetingDto {
  @ApiProperty({ enum: MeetingKind })
  @IsEnum(MeetingKind)
  kind!: MeetingKind;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  title!: string;

  @IsOptional() @IsString() @MaxLength(10_000) agenda?: string;
  @IsOptional() @IsString() @MaxLength(10_000) objective?: string;
  @IsOptional() @IsString() @MaxLength(10_000) problemToDiscuss?: string;
  @IsOptional() @IsString() @MaxLength(20_000) description?: string;
  @IsOptional() @IsString() @MaxLength(10_000) notes?: string;
  @IsOptional() @IsString() projectId?: string;

  @ApiProperty({ example: '2026-09-01T10:00:00+05:30' })
  @IsISO8601()
  startsAt!: string;

  @ApiPropertyOptional({ example: '2026-09-01T12:00:00+05:30', description: 'Required for Team meetings.' })
  @ValidateIf((dto: CreateMeetingDto) => dto.kind === MeetingKind.TEAM)
  @IsISO8601()
  endsAt?: string;

  @ApiPropertyOptional({ enum: [30, 45, 60], description: 'Required for Individual meetings.' })
  @ValidateIf((dto: CreateMeetingDto) => dto.kind === MeetingKind.INDIVIDUAL)
  @IsInt()
  @IsIn([30, 45, 60])
  durationMinutes?: number;

  @IsString()
  @IsNotEmpty()
  timeZone = 'UTC';

  @ApiPropertyOptional({ description: 'Microsoft Graph recurrence object (pattern + range).' })
  @IsOptional()
  @IsObject()
  recurrence?: Record<string, unknown>;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ParticipantDto)
  participants!: ParticipantDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttachmentReferenceDto)
  attachments?: AttachmentReferenceDto[];

  @ApiProperty({ description: 'A UUID generated once by the client to make retries safe.' })
  @IsUUID()
  idempotencyKey!: string;
}

export class UpdateMeetingDto extends PartialType(CreateMeetingDto) {
  @ApiProperty({ description: 'Optimistic-lock version returned by the meeting read endpoint.' })
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsUUID()
  idempotencyKey?: string;
}

export class AvailableSlotsDto {
  @IsISO8601({ strict: true })
  date!: string;

  @IsInt()
  @IsIn([30, 45, 60])
  durationMinutes!: number;

  @IsString()
  timeZone = 'UTC';

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ParticipantDto)
  participants!: ParticipantDto[];
}
