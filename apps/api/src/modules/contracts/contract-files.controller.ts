import {
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { PermissionGuard, RequireFeature, RequirePermission, SessionGuard, TenantGuard } from '../../core/auth.guards';
import { type Upload, uploadOptions } from '../attachments/attachment-file';
import { AttachmentsService } from '../attachments/attachments.service';

/** The signed copy of a contract, variations and letters. For people who can see contracts. */
@Controller('contracts/:contractId/attachments')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contracts')
export class ContractFilesController {
  constructor(private readonly files: AttachmentsService) {}

  @Get()
  @RequirePermission('contracts.read')
  list(@Req() req: Request, @Param('contractId', ParseUUIDPipe) id: string) {
    return this.files.list(req, { type: 'contract', id });
  }

  @Put()
  @RequirePermission('contracts.manage')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  upload(@Req() req: Request, @Param('contractId', ParseUUIDPipe) id: string, @UploadedFile() file?: Upload) {
    return this.files.upload(req, { type: 'contract', id }, file);
  }

  @Get(':fileId')
  @RequirePermission('contracts.read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  download(
    @Req() req: Request,
    @Param('contractId', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.files.download(req, { type: 'contract', id }, fileId);
  }

  @Delete(':fileId')
  @RequirePermission('contracts.manage')
  remove(
    @Req() req: Request,
    @Param('contractId', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.files.removeFromContract(req, id, fileId);
  }
}
