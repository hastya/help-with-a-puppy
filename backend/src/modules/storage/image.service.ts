import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * Обработка изображений на сервере (пакет sharp, добавлен в package.json — после обновления выполните npm install):
 *  - avatar(): автоматическая обрезка по центру/по значимой области в квадрат 512×512 и сжатие (WebP, качество 80) — требование правок «аватар: автообрезка и сжатие».
 *  - photo(): фото галереи — не более 2048 px по большей стороне, WebP, качество 82.
 *  - icon() (этап 3.3d-1): фавикон сайта и иконка приложения — квадрат size×size PNG БЕЗ обрезки (изображение вписывается, поля прозрачные).
 *  - rotate() применяет поворот по EXIF; метаданные (в т.ч. геолокация) при перекодировании не сохраняются.
 *  - Формат определяется по содержимому файла, а не по заголовку Content-Type. Поддерживаются JPEG, PNG, WebP (HEIC готовой сборкой sharp не декодируется).
 */
@Injectable()
export class ImageService {
  private sharp(): any {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      return require('sharp');
    } catch {
      throw new InternalServerErrorException({ code: 'image.engine', message: 'На сервере не установлен пакет sharp (выполните npm install в backend)' });
    }
  }

  private async run(buf: Buffer, build: (img: any) => any) {
    const sharp = this.sharp();
    try {
      const img = sharp(buf, { failOn: 'error', limitInputPixels: 60_000_000 }).rotate();
      const { data, info } = await build(img).toBuffer({ resolveWithObject: true });
      return { data: data as Buffer, width: info.width as number, height: info.height as number };
    } catch {
      throw new BadRequestException({ code: 'image.invalid', message: 'Не удалось обработать изображение: файл повреждён или формат не поддерживается (допустимы JPEG, PNG, WebP)' });
    }
  }

  avatar(buf: Buffer) {
    return this.run(buf, (i) => i.resize(512, 512, { fit: 'cover', position: 'attention' }).webp({ quality: 80 }));
  }

  photo(buf: Buffer) {
    return this.run(buf, (i) => i.resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }));
  }

  /** v0.2.0 ДОБАВЛЕНО (3.3d-1): иконка size×size PNG, изображение вписывается целиком, свободное место прозрачное */
  icon(buf: Buffer, size: number) {
    return this.run(buf, (i) => i.resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9 }));
  }
}
