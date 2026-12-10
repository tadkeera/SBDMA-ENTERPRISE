import { Module } from '@nestjs/common';
import { DatabaseService } from '../../common/database/database.service';
import { DatabaseAccountLinker } from '../../common/identity/database-account-linker';
import { createIdentityProviderAdapter } from '../../common/identity/identity-provider.factory';
import {
  ACCOUNT_LINKER,
  IDENTITY_PROVIDER_ADAPTER,
} from '../../common/identity/identity.tokens';

@Module({
  providers: [
    {
      provide: IDENTITY_PROVIDER_ADAPTER,
      useFactory: () => createIdentityProviderAdapter(),
    },
    {
      provide: ACCOUNT_LINKER,
      useFactory: (db: DatabaseService) => new DatabaseAccountLinker(db),
      inject: [DatabaseService],
    },
  ],
  exports: [IDENTITY_PROVIDER_ADAPTER, ACCOUNT_LINKER],
})
export class IdentityModule {}
