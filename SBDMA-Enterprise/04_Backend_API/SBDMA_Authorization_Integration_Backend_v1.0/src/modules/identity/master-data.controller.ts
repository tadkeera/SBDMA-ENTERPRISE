import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { PoolClient } from 'pg';
import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { DatabaseService } from '../../common/database/database.service';
import { OutboxService } from '../../common/outbox/outbox.service';

export class CreateManufacturerDto {
  @IsOptional()
  @IsString()
  nameAr?: string;

  @IsString()
  nameEn: string;

  @IsOptional()
  @IsString()
  countryCode?: string;
}

export class CreateImporterDto {
  @IsString()
  nameAr: string;

  @IsOptional()
  @IsString()
  nameEn?: string;

  @IsOptional()
  @IsString()
  localLicenseNo?: string;

  @IsOptional()
  @IsString()
  governorateCode?: string;
}

export class CreateProductDto {
  @IsString()
  tradeName: string;

  @IsOptional()
  @IsString()
  genericDisplayName?: string;

  @IsOptional()
  @IsString()
  mahName?: string;
}

export class CreateRegistrationDto {
  @IsUUID()
  productId: string;

  @IsString()
  siamedRegNo: string;

  @IsOptional()
  @IsUUID()
  manufacturerId?: string;

  @IsOptional()
  @IsUUID()
  importerId?: string;

  @IsOptional()
  @IsDateString()
  registrationDate?: string;

  @IsOptional()
  @IsDateString()
  expiryDate?: string;
}

export class UpdateRegistrationDto {
  @IsOptional()
  @IsIn(['UNREVIEWED', 'VALIDATED', 'RESTRICTED', 'SUSPENDED', 'CANCELLED'])
  localRegulatoryStatus?: string;

  @IsOptional()
  @IsDateString()
  expiryDate?: string;

  @IsOptional()
  @IsString()
  siamedStatus?: string;
}

/** Master/reference data reads (Phase 5) plus draft registrations (Phase 5b). */
@Controller('master-data')
@RequirePermission('masterdata.view')
export class MasterDataController {
  constructor(
    private readonly db: DatabaseService,
    private readonly runner: AuthorizationCommandRunner,
    private readonly outbox: OutboxService,
  ) {}

  @Get('organizations')
  async organizations() {
    const result = await this.db.query(
      `SELECT id, organization_code, name_ar, name_en, organization_type, is_active
         FROM core.organizations
        ORDER BY organization_code
        LIMIT 200`,
    );
    return result.rows;
  }

  @Get('facilities')
  async facilities() {
    const result = await this.db.query(
      `SELECT id, organization_id, facility_code, name_ar, name_en,
              facility_type, is_active, organizational_unit_id
         FROM core.facilities
        ORDER BY facility_code
        LIMIT 200`,
    );
    return result.rows;
  }

  @Get('importers')
  async importers() {
    const result = await this.db.query(
      `SELECT id, regulatory_uid, name_ar, name_en, local_license_no,
              local_operational_status
         FROM mdm.importers
        ORDER BY name_ar
        LIMIT 200`,
    );
    return result.rows;
  }

  @Get('products')
  async products() {
    const result = await this.db.query(
      `SELECT id, regulatory_uid, trade_name, generic_display_name
         FROM mdm.products
        ORDER BY trade_name
        LIMIT 200`,
    );
    return result.rows;
  }

  @Post('manufacturers')
  @RequirePermission('masterdata.create')
  createManufacturer(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateManufacturerDto,
  ) {
    return this.runner.run(actor, 'masterdata.create', {}, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO mdm.manufacturers(name_ar, name_en, country_code)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [dto.nameAr ?? null, dto.nameEn, dto.countryCode ?? null],
      );
      const manufacturerId = created.rows[0].id;
      await this.audit(client, actor, 'MANUFACTURER_CREATED', { manufacturerId });
      await this.outbox.record(client, {
        aggregateSchema: 'mdm',
        aggregateTable: 'manufacturers',
        aggregateId: manufacturerId,
        eventType: 'masterdata.manufacturer.created',
        payload: { manufacturerId },
      });
      return { manufacturerId };
    });
  }

  @Post('importers')
  @RequirePermission('masterdata.create')
  createImporter(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateImporterDto,
  ) {
    return this.runner.run(actor, 'masterdata.create', {}, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO mdm.importers(
           name_ar, name_en, local_license_no, governorate_code)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [
          dto.nameAr,
          dto.nameEn ?? null,
          dto.localLicenseNo ?? null,
          dto.governorateCode ?? null,
        ],
      );
      const importerId = created.rows[0].id;
      await this.audit(client, actor, 'IMPORTER_CREATED', { importerId });
      await this.outbox.record(client, {
        aggregateSchema: 'mdm',
        aggregateTable: 'importers',
        aggregateId: importerId,
        eventType: 'masterdata.importer.created',
        payload: { importerId },
      });
      return { importerId };
    });
  }

  @Post('products')
  @RequirePermission('registration.create')
  createProduct(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateProductDto,
  ) {
    return this.runner.run(actor, 'registration.create', {}, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO mdm.products(trade_name, generic_display_name, mah_name)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [dto.tradeName, dto.genericDisplayName ?? null, dto.mahName ?? null],
      );
      const productId = created.rows[0].id;
      await this.audit(client, actor, 'PRODUCT_CREATED', { productId });
      await this.outbox.record(client, {
        aggregateSchema: 'mdm',
        aggregateTable: 'products',
        aggregateId: productId,
        eventType: 'masterdata.product.created',
        payload: { productId },
      });
      return { productId };
    });
  }

  @Get('registrations')
  @RequirePermission('registration.view')
  async registrations() {
    const result = await this.db.query(
      `SELECT pr.id, pr.product_id, p.trade_name, pr.siamed_reg_no,
              pr.manufacturer_id, pr.importer_id, pr.registration_date,
              pr.expiry_date, pr.siamed_status, pr.local_regulatory_status
         FROM mdm.product_registrations pr
         JOIN mdm.products p ON p.id = pr.product_id
        ORDER BY pr.created_at DESC
        LIMIT 200`,
    );
    return result.rows;
  }

  @Post('registrations')
  @RequirePermission('registration.create')
  createRegistration(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateRegistrationDto,
  ) {
    return this.runner.run(actor, 'registration.create', {}, async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO mdm.product_registrations(
           product_id, siamed_reg_no, manufacturer_id, importer_id,
           registration_date, expiry_date, source_system)
         VALUES ($1, $2, $3, $4, $5, $6, 'LOCAL')
         RETURNING id`,
        [
          dto.productId,
          dto.siamedRegNo,
          dto.manufacturerId ?? null,
          dto.importerId ?? null,
          dto.registrationDate ?? null,
          dto.expiryDate ?? null,
        ],
      );
      const registrationId = created.rows[0].id;
      await this.audit(client, actor, 'REGISTRATION_CREATED', { registrationId });
      await this.outbox.record(client, {
        aggregateSchema: 'mdm',
        aggregateTable: 'product_registrations',
        aggregateId: registrationId,
        eventType: 'masterdata.registration.created',
        payload: { registrationId, productId: dto.productId },
      });
      return { registrationId };
    });
  }

  @Patch('registrations/:id')
  @RequirePermission('registration.update')
  updateRegistration(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Body() dto: UpdateRegistrationDto,
  ) {
    return this.runner.run(actor, 'registration.update', {}, async (client) => {
      const sets: string[] = [];
      const params: unknown[] = [id];
      if (dto.localRegulatoryStatus !== undefined) {
        params.push(dto.localRegulatoryStatus);
        sets.push(`local_regulatory_status = $${params.length}`);
      }
      if (dto.expiryDate !== undefined) {
        params.push(dto.expiryDate);
        sets.push(`expiry_date = $${params.length}`);
      }
      if (dto.siamedStatus !== undefined) {
        params.push(dto.siamedStatus);
        sets.push(`siamed_status = $${params.length}`);
      }
      if (sets.length === 0) {
        throw new BadRequestException({ code: 'NO_FIELDS_TO_UPDATE' });
      }
      const updated = await client.query<{ id: string; local_regulatory_status: string }>(
        `UPDATE mdm.product_registrations
            SET ${sets.join(', ')}, updated_at = now()
          WHERE id = $1
          RETURNING id, local_regulatory_status`,
        params,
      );
      const row = updated.rows[0];
      if (!row) {
        throw new NotFoundException({ code: 'REGISTRATION_NOT_FOUND' });
      }
      await this.audit(client, actor, 'REGISTRATION_UPDATED', { registrationId: id });
      return { registrationId: row.id, localRegulatoryStatus: row.local_regulatory_status };
    });
  }

  private async audit(
    client: PoolClient,
    actor: AuthenticatedActor,
    action: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    await client.query(
      `INSERT INTO audit.security_events(
         event_type, outcome, actor_user_id, request_id, reason_code, details)
       VALUES ('ADMIN_SECURITY_CHANGE', 'SUCCESS', $1, $2, $3, $4::jsonb)`,
      [actor.userId, actor.requestId, action, JSON.stringify(details)],
    );
  }
}
