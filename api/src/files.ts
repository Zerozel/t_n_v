import { Controller, Get, Param, Post, Req, UploadedFile, UseInterceptors, StreamableFile, BadRequestException, NotFoundException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { join } from 'node:path';
import { db, actor, secret } from './common.ts';
// Type is decided from the file's first bytes, never from its name or the client's header.
function sniff(b: Buffer) {
  if (b.subarray(0, 4).toString() === '%PDF') return 'application/pdf';
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  // MP4 and MOV share a header with HEIC photos, which are refused.
  if (b.subarray(4, 8).toString() === 'ftyp' && !/hei|mif|avif/.test(b.subarray(8, 12).toString())) return 'video/mp4';
  if (b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'video/webm';
  return null;
}
@Controller('files')
export class FilesController {
  // TODO: malware scanning and object storage before production.
  @Post() @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 30 * 1024 * 1024, files: 1 } }))
  async upload(@Req() req: any, @UploadedFile() file: any) {
    const a = await actor(req);
    const mime = file && sniff(file.buffer);
    if (!mime) throw new BadRequestException('use PDF, JPEG, PNG, MP4, MOV or WebM');
    const key = randomUUID(), dir = secret('FILE_DIR');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, key), file.buffer, { mode: 0o600 });
    const [f] = await db.$queryRaw<any[]>`INSERT INTO files (owner_id,storage_key,mime,bytes,sha256) VALUES (${a.id}::uuid,${key},${mime},${file.size}::bigint,${createHash('sha256').update(file.buffer).digest('hex')}) RETURNING id`;
    return f;
  }
  // Private: owner, or an MFA-verified admin. Anyone else gets "not found".
  @Get(':id') async download(@Req() req: any, @Param('id') id: string) {
    const a = await actor(req);
    const [f] = await db.$queryRaw<any[]>`SELECT owner_id,storage_key,mime FROM files WHERE id=${id}::uuid`;
    if (!f || !(f.owner_id === a.id || (a.mfa && a.roles.includes('ADMIN')))) throw new NotFoundException();
    return new StreamableFile(await readFile(join(secret('FILE_DIR'), f.storage_key)), { type: f.mime, disposition: 'attachment' });
  }
}
