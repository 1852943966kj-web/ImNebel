import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AiProviderEntity,
  AiProviderHealthLogEntity,
  AiProviderSecretVersionEntity,
  AiProviderUsageLogEntity,
  OperationLogEntity,
} from '../../database/entities';
import { SecretProtectionModule } from '../security/secret-protection/secret-protection.module';
import { AiProviderService } from './ai-provider.service';
import {
  AI_PROVIDER_DNS_RESOLVER,
  AiProviderEgressService,
  SystemAiProviderDnsResolver,
} from './ai-provider-egress.service';
import { AiProviderHttpsTransportService } from './ai-provider-https-transport.service';
import { AiProviderRequestLimiterService } from './ai-provider-request-limiter.service';
import { OpenAiCompatibleClientService } from './openai-compatible-client.service';
import { AiProviderAdminService } from './ai-provider-admin.service';
import { AiProviderController } from './ai-provider.controller';

@Module({
  imports: [
    SecretProtectionModule,
    TypeOrmModule.forFeature([
      AiProviderEntity,
      AiProviderSecretVersionEntity,
      AiProviderHealthLogEntity,
      AiProviderUsageLogEntity,
      OperationLogEntity,
    ]),
  ],
  providers: [
    AiProviderService,
    SystemAiProviderDnsResolver,
    {
      provide: AI_PROVIDER_DNS_RESOLVER,
      useExisting: SystemAiProviderDnsResolver,
    },
    AiProviderEgressService,
    AiProviderHttpsTransportService,
    AiProviderRequestLimiterService,
    OpenAiCompatibleClientService,
    AiProviderAdminService,
  ],
  controllers: [AiProviderController],
  exports: [AiProviderService, OpenAiCompatibleClientService],
})
export class AiProviderModule {}
