import { Body, Controller, Delete, ForbiddenException, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, UserAuthGuard, UserPrincipal } from '../../common/auth';
import { NutritionService, PlanInput } from './nutrition.service';
import { PetsService } from './pets.service';

const UUID = new ParseUUIDPipe();

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА (этап 2.10, «Питание»). Новый контроллер, чтобы не раздувать PetsController; маршруты не пересекаются с существующими
 * (в PetsController остались GET :id/nutrition, POST :id/nutrition/calc и POST :id/feedings).
 *  - GET    /nutrition/dictionaries                 — типы питания и виды пунктов для выпадающих списков
 *  - GET    /pets/:id/nutrition/plan                — активный план с пунктами, итогами калорийности и предупреждениями
 *  - PUT    /pets/:id/nutrition/plan                — сохранить ручной план (новая версия)
 *  - DELETE /pets/:id/nutrition/plan                — снять активный план
 *  - GET    /pets/:id/feedings?from=&to=            — журнал кормлений (по умолчанию сегодня)
 *  - POST   /pets/:id/feedings/:fid/cancel          — отменить кормление
 * Изменять план питания может владелец и совладелец; «помощник» (caretaker) только ведёт журнал кормлений.
 */
@ApiTags('nutrition')
@ApiBearerAuth()
@UseGuards(UserAuthGuard)
@Controller()
export class NutritionController {
  constructor(private pets: PetsService, private nutrition: NutritionService) {}

  @Get('nutrition/dictionaries')
  dictionaries() {
    return this.nutrition.dictionaries();
  }

  @Get('pets/:id/nutrition/plan')
  async plan(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.pets.assertAccess(u.sub, id);
    return this.nutrition.planView(id);
  }

  @Put('pets/:id/nutrition/plan')
  async save(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Body() b: PlanInput) {
    await this.planEditor(u.sub, id);
    return this.nutrition.savePlan(id, b ?? {});
  }

  @Delete('pets/:id/nutrition/plan')
  async remove(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string) {
    await this.planEditor(u.sub, id);
    return this.nutrition.deactivatePlan(id);
  }

  private async planEditor(userId: string, petId: string) {
    const { role } = await this.pets.assertAccess(userId, petId, true);
    if (role === 'caretaker') throw new ForbiddenException({ code: 'pet.role', message: 'Помощник не может менять план питания' });
  }

  @Get('pets/:id/feedings')
  async feedings(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Query('from') from?: string, @Query('to') to?: string) {
    await this.pets.assertAccess(u.sub, id);
    return this.nutrition.feedings(id, from, to);
  }

  @Post('pets/:id/feedings/:fid/cancel')
  async cancelFeeding(@CurrentUser() u: UserPrincipal, @Param('id', UUID) id: string, @Param('fid', UUID) fid: string) {
    await this.pets.assertAccess(u.sub, id, true);
    return this.nutrition.cancelFeeding(id, fid);
  }
}
