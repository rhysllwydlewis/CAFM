import { Module } from '@nestjs/common';
import { PermitsController } from './permits.controller';
import { RamsController } from './rams.controller';

@Module({ controllers: [RamsController, PermitsController] })
export class SafetyModule {}
