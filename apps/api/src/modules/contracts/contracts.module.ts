import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../attachments/attachments.module';
import { ContractFilesController } from './contract-files.controller';
import { ContractPerformanceController } from './contract-performance.controller';
import { ContractsController } from './contracts.controller';

@Module({
  imports: [AttachmentsModule],
  controllers: [ContractsController, ContractPerformanceController, ContractFilesController],
})
export class ContractsModule {}
