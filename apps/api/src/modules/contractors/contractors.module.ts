import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../attachments/attachments.module';
import { ContractorDocumentsController } from './contractor-documents.controller';
import { ContractorFilesController } from './contractor-files.controller';
import { ContractorsController } from './contractors.controller';

@Module({
  imports: [AttachmentsModule],
  controllers: [ContractorsController, ContractorDocumentsController, ContractorFilesController],
})
export class ContractorsModule {}
