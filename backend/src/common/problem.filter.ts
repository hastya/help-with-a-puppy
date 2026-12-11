import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';

/**
 * Ошибки в формате RFC 7807 (application/problem+json) с доменными кодами (ТЗ §8.1).
 * request_id показывается пользователю на экране ошибки (A-143) и ищется в логах.
 */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private log = new Logger('Error');

  catch(exception: any, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse();
    const req = ctx.getRequest();
    const requestId = req.headers['x-request-id'] ?? randomUUID();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'internal';
    let detail = 'Внутренняя ошибка сервера';
    let errors: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r: any = exception.getResponse();
      if (typeof r === 'string') detail = r;
      else {
        code = r.code ?? (status === 400 ? 'validation' : status === 404 ? 'not_found' : String(r.error ?? 'error').toLowerCase());
        detail = Array.isArray(r.message) ? 'Ошибка валидации' : r.message ?? detail;
        if (Array.isArray(r.message)) errors = r.message;
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2025') { status = 404; code = 'not_found'; detail = 'Запись не найдена'; }
      else if (exception.code === 'P2002') { status = 409; code = 'conflict'; detail = 'Запись с такими данными уже существует'; }
      else if (exception.code === 'P2003') { status = 409; code = 'fk_violation'; detail = 'Запись используется в других данных'; }
      else this.log.error(`[${requestId}] ${exception.code} ${exception.message}`);
    } else {
      // Не логируем тело запроса: в нём могут быть ПДн/OTP (ТЗ §3.5 п.15)
      this.log.error(`[${requestId}] ${req.method} ${req.url}: ${exception?.message}`, exception?.stack);
    }
    res.status(status).type('application/problem+json').json({ type: `https://helpwithapet.ru/errors/${code}`, title: code, status, detail, code, errors, request_id: requestId });
  }
}
