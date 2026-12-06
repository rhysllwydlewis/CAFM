import { Module } from '@nestjs/common';
import { RetentionController } from './retention.controller';
import { SubjectAccessController } from './subject-access.controller';

@Module({ controllers: [RetentionController, SubjectAccessController] })
export class RetentionModule {}
