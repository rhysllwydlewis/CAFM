import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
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

/**
 * The photos and signature drawn for one question of an inspection. Anyone who can see the inspection can read them,
 * and the person doing it (or a manager) can add and remove them until it is completed.
 */
@Controller('inspections/:inspectionId/items/:key/attachments')
@UseGuards(SessionGuard, TenantGuard, PermissionGuard)
@RequireFeature('compliance')
export class InspectionFilesController {
  constructor(private readonly files: AttachmentsService) {}

  @Get()
  @RequirePermission('inspections.read')
  list(@Req() req: Request, @Param('inspectionId', ParseUUIDPipe) id: string, @Param('key') key: string) {
    return this.files.list(req, { type: 'inspection', id, key });
  }

  @Put()
  @RequirePermission('inspections.perform')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  upload(
    @Req() req: Request,
    @Param('inspectionId', ParseUUIDPipe) id: string,
    @Param('key') key: string,
    @UploadedFile() file?: Upload,
  ) {
    return this.files.upload(req, { type: 'inspection', id, key }, file);
  }

  @Get(':fileId')
  @RequirePermission('inspections.read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  download(
    @Req() req: Request,
    @Param('inspectionId', ParseUUIDPipe) id: string,
    @Param('key') key: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    return this.files.download(req, { type: 'inspection', id, key }, fileId);
  }

  @Delete(':fileId')
  @HttpCode(200)
  @RequirePermission('inspections.perform')
  async remove(
    @Req() req: Request,
    @Param('inspectionId', ParseUUIDPipe) id: string,
    @Param('key') key: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    await this.files.removeFromInspection(req, id, key, fileId);
    return { ok: true };
  }
}
