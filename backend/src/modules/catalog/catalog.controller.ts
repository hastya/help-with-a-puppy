import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Публичные справочники (только чтение, только опубликованные записи).
 * Наполняются администраторами/менеджерами в веб-админке (раздел «Справочники»).
 * Мобильное приложение кэширует их в локальной БД (Room) для offline-работы (SOS, стоп-лист).
 */
@ApiTags('catalog')
@Controller('catalog')
export class CatalogController {
  constructor(private prisma: PrismaService) {}

  /** Поиск пород по RU/EN/синонимам (ТЗ §2.4.1) */
  @Get('breeds')
  breeds(@Query('q') q?: string) {
    const where: Prisma.BreedWhereInput = { isPublished: true };
    if (q?.trim()) where.OR = [{ nameRu: { contains: q, mode: 'insensitive' } }, { nameEn: { contains: q, mode: 'insensitive' } }, { aliases: { has: q.toLowerCase() } }];
    return this.prisma.breed.findMany({ where, orderBy: [{ isMixed: 'desc' }, { nameRu: 'asc' }], select: { id: true, slug: true, nameRu: true, nameEn: true, sizeClass: true, isMixed: true, isHunting: true, fciGroup: true, adultWeightMaleMedian: true, adultWeightFemaleMedian: true } });
  }

  @Get('breeds/:id')
  breed(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.prisma.breed.findUniqueOrThrow({ where: { id }, include: { healthRisks: true, traits: true } });
  }

  @Get('regions')
  regions() {
    return this.prisma.region.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
  }

  @Get('foods')
  foods(@Query('q') q?: string, @Query('lifeStage') lifeStage?: string, @Query('breedSize') breedSize?: string) {
    const where: Prisma.FoodProductWhereInput = { isPublished: true };
    if (q) where.OR = [{ brand: { contains: q, mode: 'insensitive' } }, { name: { contains: q, mode: 'insensitive' } }];
    if (lifeStage) where.lifeStage = lifeStage;
    if (breedSize) where.breedSize = { in: [breedSize, 'all'] };
    return this.prisma.foodProduct.findMany({ where, orderBy: [{ brand: 'asc' }, { name: 'asc' }], take: 100 });
  }

  @Get('clinics')
  clinics(@Query('city') city?: string) {
    return this.prisma.clinic.findMany({ where: { isPublished: true, ...(city ? { city } : {}) }, orderBy: [{ is24h: 'desc' }, { name: 'asc' }] });
  }

  @Get('symptoms')
  symptoms() {
    return this.prisma.symptom.findMany({ where: { isPublished: true }, orderBy: [{ bodySystem: 'asc' }, { sortOrder: 'asc' }] });
  }

  @Get('forbidden-foods')
  forbidden() {
    return this.prisma.forbiddenFood.findMany({ where: { isPublished: true }, orderBy: { nameRu: 'asc' } });
  }

  @Get('skills')
  skills() {
    return this.prisma.skill.findMany({ where: { isPublished: true }, orderBy: [{ category: 'asc' }, { difficulty: 'asc' }] });
  }

  @Get('medications')
  medications(@Query('q') q?: string) {
    return this.prisma.medication.findMany({ where: { isPublished: true, ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) }, orderBy: { name: 'asc' }, take: 100 });
  }

  @Get('parasite-products')
  parasites() {
    return this.prisma.parasiteProduct.findMany({ where: { isPublished: true }, orderBy: { name: 'asc' } });
  }

  @Get('vaccine-types')
  vaccines() {
    return this.prisma.vaccineType.findMany({ where: { isActive: true } });
  }

  @Get('expense-categories')
  expenseCategories() {
    return this.prisma.expenseCategory.findMany({ orderBy: { nameRu: 'asc' } });
  }

  @Get('faq')
  faq() {
    return this.prisma.faqItem.findMany({ where: { isPublished: true }, orderBy: { sortOrder: 'asc' } });
  }

  /** Конфигурация приложения: минимальная версия (force-update), feature flags (порядок кнопок входа и т.д.) */
  @Get('app-config')
  async appConfig(@Query('flavor') flavor = 'rustore') {
    const [version, flags] = await Promise.all([this.prisma.appVersion.findUnique({ where: { flavor } }), this.prisma.featureFlag.findMany()]);
    return { version, flags: Object.fromEntries(flags.map((f) => [f.key, f.value])) };
  }

  /** Пакет для offline (SOS работает без сети — ТЗ §2.6.6): клиники, стоп-лист, симптомы */
  @Get('offline-bundle')
  async offline() {
    const [clinics, forbiddenFoods, symptoms] = await Promise.all([this.clinics(), this.forbidden(), this.symptoms()]);
    return { version: new Date().toISOString(), clinics, forbiddenFoods, symptoms };
  }
}
