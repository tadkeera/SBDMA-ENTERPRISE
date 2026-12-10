import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { DocumentsCommandService } from './documents-command.service';

export class DocumentVersionDto {
  @IsString()
  storageKey: string;

  @IsString()
  originalFilename: string;

  @IsOptional()
  @IsString()
  mimeType?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  fileSizeBytes?: number;

  @IsOptional()
  @IsString()
  sha256?: string;
}

export class CreateDocumentDto {
  @IsOptional()
  @IsString()
  documentTypeCode?: string;

  @IsOptional()
  @IsString()
  documentNo?: string;

  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  issuer?: string;

  @IsOptional()
  @IsString()
  issueDate?: string;

  @IsOptional()
  @IsString()
  expiryDate?: string;

  @IsOptional()
  @IsIn(['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'])
  confidentiality?: string;

  @ValidateNested()
  @Type(() => DocumentVersionDto)
  version: DocumentVersionDto;
}

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsCommandService) {}

  @Post()
  @RequirePermission('documents.create')
  create(@Actor() actor: AuthenticatedActor, @Body() dto: CreateDocumentDto) {
    return this.documents.createDocument(actor, {
      documentTypeCode: dto.documentTypeCode,
      documentNo: dto.documentNo,
      title: dto.title,
      issuer: dto.issuer,
      issueDate: dto.issueDate,
      expiryDate: dto.expiryDate,
      confidentiality: dto.confidentiality,
      version: dto.version,
    });
  }

  @Get()
  @RequirePermission('documents.view')
  list(@Query('search') search?: string, @Query('limit') limit?: string) {
    return this.documents.listDocuments(search, Number(limit ?? 100));
  }
}
