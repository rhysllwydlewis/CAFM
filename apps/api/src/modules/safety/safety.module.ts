import { Module } from '@nestjs/common';
import { PermitsController } from './permits.controller';
import { RamsPortalController } from './rams-portal.controller';
import { RamsController } from './rams.controller';

@Module({ controllers: [RamsController, RamsPortalController, PermitsController] })
export class SafetyModule {}
