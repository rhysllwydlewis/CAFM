import { Module } from '@nestjs/common';
import { ApiKeyGuard } from './api-key.guard';
import { ApiKeysController } from './api-keys.controller';
import { PublicApiController } from './public-api.controller';

@Module({ controllers: [ApiKeysController, PublicApiController], providers: [ApiKeyGuard] })
export class IntegrationModule {}
