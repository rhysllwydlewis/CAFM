import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../attachments/attachments.module';
import { DocumentsController } from './documents.controller';

@Module({ imports: [AttachmentsModule], controllers: [DocumentsController] })
export class DocumentsModule {}
