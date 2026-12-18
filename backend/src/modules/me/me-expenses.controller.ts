import { BadRequestException, Body, Controller, NotFoundException, Param, ParseUUIDPipe, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuditService } from '../../common/audit.service';
import { ClientIp, CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { PrismaService } from '../../prisma/prisma.service';

const UUID = new ParseUUIDPipe();
const AMOUNT_MAX = 10_000_000;

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 3.4c-1): правка расхода пользователем.
 *  - PATCH /api/v1/me/expenses/:eid { amount?, categoryId?, petId? (null — «общий»), title?, spentOn? } — меняются только переданные поля, обновляется Expense.updatedAt.
 *    Сумма: больше 0 и не более 10 000 000; описание до 200 символов; дата не позже завтрашнего дня (запас на часовые пояса); питомец — только доступный пользователю.
 *    Видимость (visibility) здесь не меняется.
 * Добавление и удаление расходов остались в MeController (POST /me/expenses, DELETE /me/expenses/:eid). Новый файл выбран вместо правки большого MeController; маршруты не пересекаются.
 */
@ApiTags('me-expenses')
@ApiBearerAuth()
@UseGuards(UserAuthGuard)
@Controller('me')
export class MeExpensesController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  @Patch('expenses/:eid')
  async update(
    @CurrentUser() u: UserPrincipal,
    @Param('eid', UUID) eid: string,
    @Body() b: { petId?: string | null; categoryId?: string; amount?: number | string; spentOn?: string; title?: string | null },
    @ClientIp() ip: string,
  ) {
    const body = b ?? {};
    const cur = await this.prisma.expense.findFirst({ where: { id: eid, userId: u.sub } });
    if (!cur) throw new NotFoundException({ code: 'expense.not_found', message: 'Расход не найден' });
    const data: any = { updatedAt: new Date() };

    if (body.amount !== undefined) {
      const n = Number(body.amount);
      if (!(n > 0) || n > AMOUNT_MAX) throw new BadRequestException({ code: 'expense.amount', message: 'Сумма должна быть больше 0 и не более 10 000 000' });
      data.amount = n;
    }
    if (body.categoryId !== undefined) {
      if (!body.categoryId) throw new BadRequestException({ code: 'expense.category', message: 'Выберите категорию' });
      data.categoryId = body.categoryId;
    }
    if ('petId' in body) {
      if (body.petId) {
        const pet = await this.prisma.pet.findFirst({ where: { id: body.petId, OR: [{ ownerUserId: u.sub }, { members: { some: { userId: u.sub } } }] } });
        if (!pet) throw new BadRequestException({ code: 'pet.forbidden', message: 'Нет доступа к питомцу' });
        data.petId = body.petId;
      } else {
        data.petId = null;
      }
    }
    if (body.spentOn !== undefined) {
      const d = new Date(body.spentOn);
      if (Number.isNaN(d.getTime())) throw new BadRequestException({ code: 'expense.date', message: 'Некорректная дата' });
      if (d.getTime() > Date.now() + 86_400_000) throw new BadRequestException({ code: 'expense.date_future', message: 'Дата расхода не может быть в будущем' });
      data.spentOn = d;
    }
    if (body.title !== undefined) {
      const t = String(body.title ?? '').trim();
      if (t.length > 200) throw new BadRequestException({ code: 'expense.title', message: 'Описание: не более 200 символов' });
      data.title = t;
    }

    let row;
    try {
      row = await this.prisma.expense.update({ where: { id: eid }, data, include: { category: true, pet: { select: { id: true, name: true } } } });
    } catch (e: any) {
      if (e?.code === 'P2003' || e?.code === 'P2025') throw new BadRequestException({ code: 'expense.category', message: 'Категория не найдена' });
      throw e;
    }
    await this.audit.user(u.sub, 'expense.update', 'expense', eid, ip);
    return { ...row, amount: Number(row.amount) };
  }
}
