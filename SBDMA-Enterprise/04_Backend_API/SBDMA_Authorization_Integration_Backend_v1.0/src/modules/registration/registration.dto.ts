import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  MinLength,
} from 'class-validator';

export class CreateRegistrationApplicationDto {
  @IsOptional()
  @IsIn(['NEW', 'RENEWAL', 'VARIATION'])
  applicationType?: 'NEW' | 'RENEWAL' | 'VARIATION';

  @IsOptional()
  @IsIn(['NORMAL', 'URGENT'])
  priority?: string;

  @IsUUID()
  productId: string;

  @IsOptional()
  @IsUUID()
  manufacturerId?: string;

  @IsOptional()
  @IsUUID()
  importerId?: string;

  @IsOptional()
  @IsString()
  mahName?: string;

  @IsOptional()
  @IsString()
  applicantName?: string;

  @IsOptional()
  @IsUUID()
  previousApplicationId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  requestedValidityYears?: number;

  @IsOptional()
  @IsString()
  justification?: string;
}

export class UpdateRegistrationApplicationDto {
  @IsOptional()
  @IsIn(['NORMAL', 'URGENT'])
  priority?: string;

  @IsOptional()
  @IsString()
  mahName?: string;

  @IsOptional()
  @IsString()
  applicantName?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  requestedValidityYears?: number;

  @IsOptional()
  @IsString()
  justification?: string;
}

export class ReviewRegistrationApplicationDto {
  @IsString()
  @MinLength(3)
  notes: string;

  @IsOptional()
  @IsIn(['FORWARD', 'RETURN'])
  decision?: 'FORWARD' | 'RETURN';
}

export class DecisionDto {
  @IsString()
  @MinLength(3)
  reason: string;
}

export class RegistrationDecisionDto {
  @IsString()
  @MinLength(3)
  reason: string;

  @IsOptional()
  @IsString()
  conditions?: string;

  @IsOptional()
  @IsDateString()
  validUntil?: string;
}

export class IssueCertificateDto {
  @IsDateString()
  validFrom: string;

  @IsDateString()
  validTo: string;

  @IsOptional()
  @IsString()
  conditions?: string;
}

export class RevokeCertificateDto {
  @IsString()
  @MinLength(3)
  reason: string;
}

export class AddApplicationDocumentDto {
  @IsOptional()
  @IsUUID()
  documentId?: string;

  @IsOptional()
  @IsUUID()
  certificateId?: string;

  @IsOptional()
  @IsString()
  documentTypeCode?: string;

  @IsOptional()
  @IsString()
  documentNo?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  issuer?: string;

  @IsOptional()
  @IsDateString()
  issueDate?: string;

  @IsOptional()
  @IsDateString()
  expiryDate?: string;
}

export class VerifyApplicationDocumentDto {
  @IsIn(['VERIFIED', 'REJECTED'])
  decision: 'VERIFIED' | 'REJECTED';

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateTechnicalReviewDto {
  @IsIn(['RECOMMENDED', 'NOT_RECOMMENDED', 'CONDITIONAL'])
  outcome: 'RECOMMENDED' | 'NOT_RECOMMENDED' | 'CONDITIONAL';

  @IsOptional()
  @IsString()
  findings?: string;
}
