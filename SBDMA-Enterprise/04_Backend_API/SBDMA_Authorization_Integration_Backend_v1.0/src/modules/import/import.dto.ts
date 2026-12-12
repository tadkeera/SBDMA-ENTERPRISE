import {
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Min,
  MinLength,
} from 'class-validator';

export class CreateImportRequestDto {
  @IsOptional()
  @IsIn(['IMPORT', 'EXPORT'])
  direction?: 'IMPORT' | 'EXPORT';

  @IsUUID()
  importerId: string;

  @IsOptional()
  @IsIn(['STANDARD', 'URGENT', 'TEMPORARY', 'RE_EXPORT'])
  requestType?: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  originCountryCode?: string;

  @IsOptional()
  @IsString()
  supplierName?: string;

  @IsOptional()
  @IsString()
  invoiceNo?: string;

  @IsOptional()
  @IsDateString()
  invoiceDate?: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  totalValue?: number;

  @IsOptional()
  @IsString()
  portOfEntry?: string;

  @IsOptional()
  @IsDateString()
  expectedArrivalDate?: string;

  @IsOptional()
  @IsString()
  justification?: string;
}

export class UpdateImportRequestDto {
  @IsOptional()
  @IsString()
  supplierName?: string;

  @IsOptional()
  @IsString()
  invoiceNo?: string;

  @IsOptional()
  @IsDateString()
  invoiceDate?: string;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  totalValue?: number;

  @IsOptional()
  @IsString()
  portOfEntry?: string;

  @IsOptional()
  @IsDateString()
  expectedArrivalDate?: string;

  @IsOptional()
  @IsString()
  justification?: string;
}

export class ReviewImportRequestDto {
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

export class IssuePermitDto {
  @IsDateString()
  validFrom: string;

  @IsDateString()
  validTo: string;

  @IsOptional()
  @IsString()
  conditions?: string;

  @IsOptional()
  @IsIn([
    'IMPORT_PERMIT',
    'EXPORT_PERMIT',
    'RE_EXPORT_PERMIT',
    'TEMPORARY_RELEASE',
  ])
  permitType?: string;
}

export class RevokePermitDto {
  @IsString()
  @MinLength(3)
  reason: string;
}

export class AddShipmentDocumentDto {
  @IsOptional()
  @IsUUID()
  documentId?: string;

  @IsOptional()
  @IsUUID()
  permitId?: string;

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

export class VerifyShipmentDocumentDto {
  @IsIn(['VERIFIED', 'REJECTED'])
  decision: 'VERIFIED' | 'REJECTED';

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateCustomsDeclarationDto {
  @IsString()
  declarationNo: string;

  @IsDateString()
  declarationDate: string;

  @IsOptional()
  @IsString()
  customsOffice?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  declaredValue?: number;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateArrivalDto {
  @IsString()
  arrivalNo: string;

  @IsDateString()
  arrivalDate: string;

  @IsOptional()
  @IsString()
  portOfEntry?: string;

  @IsOptional()
  @IsString()
  carrierName?: string;

  @IsOptional()
  @IsString()
  vehicleReference?: string;

  @IsOptional()
  @IsString()
  sealNo?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateConsignmentInspectionDto {
  @IsIn(['PASSED', 'FAILED', 'CONDITIONAL'])
  outcome: 'PASSED' | 'FAILED' | 'CONDITIONAL';

  @IsOptional()
  @IsString()
  findings?: string;

  @IsOptional()
  @IsUUID()
  inspectionId?: string;

  @IsOptional()
  @IsString()
  inspectionType?: string;
}

export class CreateQuantityReconciliationDto {
  @IsNumber()
  @Min(0)
  declaredQuantity: number;

  @IsNumber()
  @Min(0)
  arrivedQuantity: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  releasedQuantity?: number;

  @IsOptional()
  @IsString()
  unitCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateRegulatoryReleaseDto {
  @IsIn(['APPROVED', 'REJECTED', 'CONDITIONAL'])
  decision: 'APPROVED' | 'REJECTED' | 'CONDITIONAL';

  @IsOptional()
  @IsString()
  conditions?: string;

  @IsOptional()
  @IsDateString()
  validUntil?: string;
}
