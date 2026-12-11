import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { Actor, AuthenticatedActor } from '../../common/auth/actor.decorator';
import { AuthenticatedOnly } from '../../common/auth/public.decorator';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { NotificationsService } from './notifications.service';
import { OutboxPublisherService } from './outbox-publisher.service';
import { SiamedImportService } from './siamed-import.service';

export class CreateBatchDto {
  @IsIn(['PRODUCTS', 'MANUFACTURERS', 'IMPORTERS'])
  entityType: string;

  @IsString()
  sourceFileName: string;

  @IsOptional()
  @IsString()
  sourceSha256?: string;

  @IsOptional()
  @IsString()
  sourceEncoding?: string;
}

export class StageRowsDto {
  @IsArray()
  @ArrayMinSize(1)
  rows: Array<Record<string, unknown>>;
}

export class ReviewRowDto {
  @IsIn(['APPROVED', 'REJECTED'])
  decision: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  note?: string;
}

export class PublishOutboxDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

@Controller('integration')
export class IntegrationController {
  constructor(
    private readonly imports: SiamedImportService,
    private readonly notifications: NotificationsService,
    private readonly publisher: OutboxPublisherService,
  ) {}

  @Post('siamed/batches')
  @RequirePermission('integration.upload')
  createBatch(
    @Actor() actor: AuthenticatedActor,
    @Body() dto: CreateBatchDto,
  ) {
    return this.imports.createBatch(actor, {
      entityType: dto.entityType,
      sourceFileName: dto.sourceFileName,
      sourceSha256: dto.sourceSha256,
      sourceEncoding: dto.sourceEncoding,
    });
  }

  @Get('siamed/batches')
  @RequirePermission('integration.view')
  listBatches(@Query('limit') limit?: string) {
    return this.imports.listBatches(Number(limit ?? 50));
  }

  @Get('siamed/batches/:id')
  @RequirePermission('integration.view')
  getBatch(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.imports.getBatch(actor, id);
  }

  @Post('siamed/batches/:id/rows')
  @RequirePermission('integration.upload')
  stageRows(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Body() dto: StageRowsDto,
  ) {
    return this.imports.stageRows(actor, id, dto.rows);
  }

  @Get('siamed/batches/:id/rows')
  @RequirePermission('integration.view')
  listRows(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Query('validationStatus') validationStatus?: string,
    @Query('reviewStatus') reviewStatus?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.imports.listRows(actor, id, {
      validationStatus,
      reviewStatus,
      limit: Number(limit ?? 100),
      offset: Number(offset ?? 0),
    });
  }

  @Post('siamed/batches/:id/validate')
  @RequirePermission('integration.validate')
  validate(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.imports.validateBatch(actor, id);
  }

  @Post('siamed/batches/:id/dry-run')
  @RequirePermission('integration.validate')
  dryRun(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.imports.dryRun(actor, id);
  }

  @Post('siamed/batches/:id/rows/:rowId/review')
  @RequirePermission('integration.review')
  reviewRow(
    @Actor() actor: AuthenticatedActor,
    @Param('id') id: string,
    @Param('rowId') rowId: string,
    @Body() dto: ReviewRowDto,
  ) {
    return this.imports.reviewRow(actor, {
      batchId: id,
      rowId,
      decision: dto.decision,
    });
  }

  @Post('siamed/batches/:id/approve')
  @RequirePermission('integration.approve')
  approve(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.imports.approveBatch(actor, id);
  }

  @Post('siamed/batches/:id/commit')
  @RequirePermission('integration.execute')
  commit(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.imports.commitBatch(actor, id);
  }

  @Post('siamed/batches/:id/rollback')
  @RequirePermission('integration.rollback')
  rollback(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.imports.rollbackBatch(actor, id);
  }

  @Get('notifications')
  @AuthenticatedOnly()
  myNotifications(@Actor() actor: AuthenticatedActor) {
    return this.notifications.listMine(actor);
  }

  @Post('notifications/:id/read')
  @AuthenticatedOnly()
  markRead(@Actor() actor: AuthenticatedActor, @Param('id') id: string) {
    return this.notifications.markRead(actor, id);
  }

  @Post('outbox/publish')
  @RequirePermission('integration.execute')
  publish(@Body() dto?: PublishOutboxDto) {
    return this.publisher.processPending(dto?.limit ?? 50);
  }
}
