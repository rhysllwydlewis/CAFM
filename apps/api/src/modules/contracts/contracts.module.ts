import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../attachments/attachments.module';
import { ContractFilesController } from './contract-files.controller';
import { ContractPerformanceController } from './contract-performance.controller';
import { ContractsController } from './contracts.controller';
import { SorController } from './sor.controller';

@Module({
  imports: [AttachmentsModule],
  controllers: [ContractsController, ContractPerformanceController, SorController, ContractFilesController],
})
export class ContractsModule {}
