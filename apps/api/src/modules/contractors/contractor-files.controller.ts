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

/** The scan of a contractor's certificate. For people who can see contractors. */
@Controller('contractor-documents/:documentId/attachments')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('contractors')
export class ContractorFilesController {
  constructor(private readonly files: AttachmentsService) {}

  @Get()
  @RequirePermission('contractors.read')
  list(@Req() req: Request, @Param('documentId', ParseUUIDPipe) id: string) {
    return this.files.list(req, { type: 'contractorDocument', id });
  }

  @Put()
  @RequirePermission('contractors.manage')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  upload(@Req() req: Request, @Param('documentId', ParseUUIDPipe) id: string, @UploadedFile() file?: Upload) {
    return this.files.upload(req, { type: 'contractorDocument', id }, file);
  }

  @Get(':fileId')
  @RequirePermission('contractors.read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  download(
    @Req() req: Request,
    @Param('documentId', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.files.download(req, { type: 'contractorDocument', id }, fileId);
  }

  @Delete(':fileId')
  @RequirePermission('contractors.manage')
  remove(
    @Req() req: Request,
    @Param('documentId', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.files.removeFromContractorDocument(req, id, fileId);
  }
}
