import { Controller, Get, Module } from '@nestjs/common';
import { DatabaseService } from '../../common/database/database.service';

@Controller('health')
class HealthController {
  constructor(private readonly db: DatabaseService) {}
  @Get('live') live() { return { status: 'ok' }; }
  @Get('ready') async ready() {
    await this.db.query('SELECT 1');
    return { status: 'ready', database: 'reachable' };
  }
}
@Module({ controllers: [HealthController] })
export class HealthModule {}
