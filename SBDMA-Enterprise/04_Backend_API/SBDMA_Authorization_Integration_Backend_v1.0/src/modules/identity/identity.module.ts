import { Module } from '@nestjs/common';
import { AuthorizationCommandRunner } from '../../common/authz/authorization-command.runner';
import { OutboxService } from '../../common/outbox/outbox.service';
import { AuthService } from '../../common/identity/auth.service';
import { PasswordHasher } from '../../common/identity/password-hasher';
import { RoleAdminService } from '../../common/identity/roles-admin.service';
import { SessionService } from '../../common/identity/session.service';
import { TotpService } from '../../common/identity/totp.service';
import { UserAdminService } from '../../common/identity/user-admin.service';
import { AuthController } from './auth.controller';
import {
  MatrixController,
  RolesAdminController,
} from './roles-admin.controller';
import { UsersAdminController } from './users-admin.controller';
import { MeController } from './me.controller';
import { MasterDataController } from './master-data.controller';

@Module({
  controllers: [
    AuthController,
    UsersAdminController,
    RolesAdminController,
    MatrixController,
    MeController,
    MasterDataController,
  ],
  providers: [
    PasswordHasher,
    TotpService,
    SessionService,
    AuthService,
    UserAdminService,
    RoleAdminService,
    AuthorizationCommandRunner,
    OutboxService,
  ],
  exports: [SessionService, AuthService],
})
export class IdentityModule {}
