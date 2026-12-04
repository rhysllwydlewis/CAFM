import { Module } from '@nestjs/common';
import { RamsController } from './rams.controller';

@Module({ controllers: [RamsController] })
export class SafetyModule {}
