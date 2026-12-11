import { Controller, Get, Module } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import {
  AuthenticatedOnly,
  Public,
} from '../../common/auth/public.decorator';
import { DatabaseService } from '../../common/database/database.service';

@SkipThrottle()
@Controller('health')
class HealthController {
  constructor(private readonly db: DatabaseService) {}
  @Public()
  @Get('live') live() { return { status: 'ok' }; }
  @AuthenticatedOnly()
  @Get('ready') async ready() {
    await this.db.query('SELECT 1');
    return { status: 'ready', database: 'reachable' };
  }
}
@Module({ controllers: [HealthController] })
export class HealthModule {}
