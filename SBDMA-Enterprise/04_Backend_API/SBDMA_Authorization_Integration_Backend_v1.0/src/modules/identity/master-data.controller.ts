import { Controller, Get } from '@nestjs/common';
import { RequirePermission } from '../../common/auth/permission.decorator';
import { DatabaseService } from '../../common/database/database.service';

/** Read-only master/reference data for Phase 5 scope item 1. */
@Controller('master-data')
@RequirePermission('masterdata.view')
export class MasterDataController {
  constructor(private readonly db: DatabaseService) {}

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
}
