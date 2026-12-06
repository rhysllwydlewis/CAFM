import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../attachments/attachments.module';
import { DocumentSharesController, SharedDocumentsController } from './document-shares.controller';
import { DocumentsController } from './documents.controller';

@Module({
  imports: [AttachmentsModule],
  controllers: [DocumentsController, DocumentSharesController, SharedDocumentsController],
})
export class DocumentsModule {}
