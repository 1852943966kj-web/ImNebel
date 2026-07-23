import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import {
  EnvironmentSecretKeyProvider,
  SECRET_KEY_PROVIDER,
} from './secret-key.provider';
import { SecretProtectionService } from './secret-protection.service';

@Module({
  imports: [ConfigModule],
  providers: [
    EnvironmentSecretKeyProvider,
    {
      provide: SECRET_KEY_PROVIDER,
      useExisting: EnvironmentSecretKeyProvider,
    },
    SecretProtectionService,
  ],
  exports: [SecretProtectionService],
})
export class SecretProtectionModule {}
