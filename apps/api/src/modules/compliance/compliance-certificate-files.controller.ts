import {
  Controller,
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

/** The scan or photo of a certificate, kept as its evidence. Visible to anyone who can see the requirement. */
@Controller('compliance/certificates/:certificateId/attachments')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('compliance_basic')
export class ComplianceCertificateFilesController {
  constructor(private readonly files: AttachmentsService) {}

  @Get()
  @RequirePermission('compliance.read')
  list(@Req() req: Request, @Param('certificateId', ParseUUIDPipe) id: string) {
    return this.files.list(req, { type: 'certificate', id });
  }

  @Put()
  @RequirePermission('compliance.manage')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  upload(@Req() req: Request, @Param('certificateId', ParseUUIDPipe) id: string, @UploadedFile() file?: Upload) {
    return this.files.upload(req, { type: 'certificate', id }, file);
  }

  @Get(':fileId')
  @RequirePermission('compliance.read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  download(
    @Req() req: Request,
    @Param('certificateId', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.files.download(req, { type: 'certificate', id }, fileId);
  }
}
