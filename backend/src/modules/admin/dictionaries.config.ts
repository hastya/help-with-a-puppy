/**
 * Конфигурация справочников для универсального CRUD в админке.
 *
 * ДЛЯ РАЗРАБОТЧИКА: чтобы добавить новый справочник, достаточно описать его здесь —
 * бэкенд (AdminDictionariesController) и веб-админка (страница /admin/dictionaries/[name])
 * построят таблицу и форму редактирования автоматически по этому описанию.
 *  - model   — имя делегата Prisma (prisma[model])
 *  - fields  — поля формы; list=true — колонка в таблице; type определяет контрол и приведение типов
 *  - roles   — какие роли могут редактировать (чтение доступно всем сотрудникам)
 */
export type FieldType = 'string' | 'text' | 'number' | 'boolean' | 'select' | 'stringArray' | 'date' | 'json' | 'relation';

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  list?: boolean;
  options?: { value: string; label: string }[];
  relation?: { dictionary: string; labelField: string };
  help?: string;
}

export interface DictionaryDef {
  name: string;
  title: string;
  group: string;
  model: string;
  idField?: string;
  searchFields: string[];
  orderBy: Record<string, 'asc' | 'desc'>;
  roles: string[];
  fields: FieldDef[];
}

const SIZE = [{ value: 'small', label: 'Мелкая (≤10 кг)' }, { value: 'medium', label: 'Средняя (10–25)' }, { value: 'large', label: 'Крупная (25–40)' }, { value: 'giant', label: 'Гигантская (>40)' }];
const URG = [{ value: 'red', label: 'RED — экстренно' }, { value: 'orange', label: 'ORANGE — 24 ч' }, { value: 'yellow', label: 'YELLOW — наблюдение' }, { value: 'green', label: 'GREEN — домашний уход' }];
const STAGE = [{ value: 'puppy', label: 'Щенок' }, { value: 'adult', label: 'Взрослая' }, { value: 'senior', label: 'Пожилая' }];
const MED = ['content', 'veterinarian', 'manager'];

export const DICTIONARIES: DictionaryDef[] = [
  {
    name: 'breeds', title: 'Породы', group: 'Питомцы', model: 'breed', searchFields: ['nameRu', 'nameEn', 'slug'], orderBy: { nameRu: 'asc' }, roles: MED,
    fields: [
      { name: 'nameRu', label: 'Название (RU)', type: 'string', required: true, list: true },
      { name: 'nameEn', label: 'Название (EN)', type: 'string', required: true, list: true },
      { name: 'slug', label: 'Код (slug)', type: 'string', required: true },
      { name: 'aliases', label: 'Синонимы для поиска', type: 'stringArray' },
      { name: 'fciGroup', label: 'Группа FCI', type: 'string', list: true },
      { name: 'sizeClass', label: 'Размерный класс', type: 'select', options: SIZE, required: true, list: true },
      { name: 'isMixed', label: 'Метис (без породных норм)', type: 'boolean' },
      { name: 'adultWeightMaleMedian', label: 'Медиана веса кобеля, кг', type: 'number', list: true },
      { name: 'adultWeightFemaleMedian', label: 'Медиана веса суки, кг', type: 'number', list: true },
      { name: 'adultWeightMinKg', label: 'Вес взрослой, мин, кг', type: 'number' },
      { name: 'adultWeightMaxKg', label: 'Вес взрослой, макс, кг', type: 'number' },
      { name: 'lifeExpectancyYears', label: 'Продолжительность жизни, лет', type: 'number' },
      { name: 'energyLevel', label: 'Энергичность 1–5', type: 'number' },
      { name: 'trainability', label: 'Обучаемость 1–5', type: 'number' },
      { name: 'independence', label: 'Независимость 1–5', type: 'number' },
      { name: 'isHunting', label: 'Охотничья / ездовая', type: 'boolean' },
      { name: 'descriptionRu', label: 'Описание', type: 'text' },
      { name: 'isPublished', label: 'Опубликована', type: 'boolean', list: true },
    ],
  },
  {
    name: 'breed-health-risks', title: 'Особенности здоровья пород', group: 'Питомцы', model: 'breedHealthRisk', searchFields: ['title', 'problemsRu'], orderBy: { title: 'asc' }, roles: MED,
    fields: [
      { name: 'breedId', label: 'Порода', type: 'relation', relation: { dictionary: 'breeds', labelField: 'nameRu' }, required: true, list: true },
      { name: 'title', label: 'Заголовок', type: 'string', required: true, list: true },
      { name: 'problemsRu', label: 'Распространённые болезни', type: 'text', required: true },
      { name: 'risksRu', label: 'Минусы и риски', type: 'text' },
      { name: 'adviceRu', label: 'На что обратить внимание', type: 'text' },
      { name: 'source', label: 'Источник', type: 'string', list: true },
      { name: 'vetReviewedBy', label: 'Проверено ветеринаром (ФИО)', type: 'string' },
    ],
  },
  {
    name: 'life-stage-rules', title: 'Пороги возрастных стадий', group: 'Питомцы', model: 'lifeStageRule', searchFields: ['sizeClass'], orderBy: { puppyUntilM: 'asc' }, roles: ['veterinarian'],
    fields: [
      { name: 'sizeClass', label: 'Размерный класс', type: 'select', options: SIZE, required: true, list: true },
      { name: 'puppyUntilM', label: 'Щенок до, мес', type: 'number', required: true, list: true },
      { name: 'seniorFromM', label: 'Пожилая с, мес', type: 'number', required: true, list: true },
      { name: 'version', label: 'Версия', type: 'number', list: true },
      { name: 'approvedBy', label: 'Утвердил', type: 'string', list: true },
    ],
  },
  {
    name: 'regions', title: 'Регионы', group: 'Общие', model: 'region', searchFields: ['nameRu', 'code'], orderBy: { sortOrder: 'asc' }, roles: ['manager'],
    fields: [
      { name: 'code', label: 'Код', type: 'string', required: true, list: true },
      { name: 'nameRu', label: 'Название (RU)', type: 'string', required: true, list: true },
      { name: 'nameEn', label: 'Название (EN)', type: 'string', required: true },
      { name: 'tickSeasonFrom', label: 'Сезон клещей с (месяц)', type: 'number', list: true },
      { name: 'tickSeasonTo', label: 'Сезон клещей по (месяц)', type: 'number', list: true },
      { name: 'sortOrder', label: 'Порядок', type: 'number' },
      { name: 'isActive', label: 'Активен', type: 'boolean', list: true },
    ],
  },
  {
    name: 'vaccine-types', title: 'Вакцины', group: 'Здоровье', model: 'vaccineType', searchFields: ['nameRu', 'code'], orderBy: { code: 'asc' }, roles: MED,
    fields: [
      { name: 'code', label: 'Код', type: 'string', required: true, list: true },
      { name: 'nameRu', label: 'Название', type: 'string', required: true, list: true },
      { name: 'manufacturers', label: 'Производители / препараты', type: 'stringArray' },
      { name: 'minAgeWeeks', label: 'Мин. возраст, нед', type: 'number', required: true, list: true },
      { name: 'revaccDays', label: 'Ревакцинация через, дней', type: 'number', list: true },
      { name: 'isLegallyRequired', label: 'Обязательна по закону', type: 'boolean', list: true },
      { name: 'isActive', label: 'Активна', type: 'boolean' },
    ],
  },
  {
    name: 'vaccine-protocol-rules', title: 'Протоколы вакцинации', group: 'Здоровье', model: 'vaccineProtocolRule', searchFields: ['regionCode', 'note'], orderBy: { minAgeWeeks: 'asc' }, roles: ['veterinarian'],
    fields: [
      { name: 'regionCode', label: 'Регион (base/tyumen/sverdlovsk)', type: 'string', required: true, list: true },
      { name: 'vaccineTypeId', label: 'Вакцина', type: 'relation', relation: { dictionary: 'vaccine-types', labelField: 'nameRu' }, required: true, list: true },
      { name: 'doseNumber', label: 'Доза №', type: 'number', required: true, list: true },
      { name: 'minAgeWeeks', label: 'Мин. возраст, нед', type: 'number', required: true, list: true },
      { name: 'intervalDaysFromPrev', label: 'Интервал от предыдущей, дней', type: 'number', list: true },
      { name: 'isMandatory', label: 'Обязательная', type: 'boolean' },
      { name: 'note', label: 'Примечание', type: 'text' },
      { name: 'approvedBy', label: 'Утвердил ветеринар', type: 'string' },
    ],
  },
  {
    name: 'parasite-products', title: 'Препараты от паразитов', group: 'Здоровье', model: 'parasiteProduct', searchFields: ['name'], orderBy: { name: 'asc' }, roles: MED,
    fields: [
      { name: 'name', label: 'Название', type: 'string', required: true, list: true },
      { name: 'form', label: 'Форма', type: 'select', options: [{ value: 'tablet', label: 'Таблетка' }, { value: 'drops', label: 'Капли' }, { value: 'collar', label: 'Ошейник' }, { value: 'spray', label: 'Спрей' }], required: true, list: true },
      { name: 'activeIngredient', label: 'Действующие вещества', type: 'stringArray' },
      { name: 'spectrum', label: 'Спектр (ticks, fleas, helminths)', type: 'stringArray', list: true },
      { name: 'durationDays', label: 'Длительность действия, дней', type: 'number', required: true, list: true },
      { name: 'minAgeWeeks', label: 'Мин. возраст, нед', type: 'number' },
      { name: 'weightRanges', label: 'Весовые диапазоны (JSON)', type: 'json', help: '[{"fromKg":2,"toKg":4.5,"dose":"1 таб"}]' },
      { name: 'contraindications', label: 'Противопоказания', type: 'text' },
      { name: 'isPublished', label: 'Опубликован', type: 'boolean', list: true },
    ],
  },
  {
    name: 'medications', title: 'Лекарства', group: 'Здоровье', model: 'medication', searchFields: ['name', 'inn'], orderBy: { name: 'asc' }, roles: MED,
    fields: [
      { name: 'name', label: 'Название', type: 'string', required: true, list: true },
      { name: 'inn', label: 'МНН', type: 'string', list: true },
      { name: 'form', label: 'Форма', type: 'string', list: true },
      { name: 'defaultDoseUnit', label: 'Единица дозы (mg/ml/tab/cap/IU)', type: 'string' },
      { name: 'dosePerKg', label: 'Доза на кг', type: 'number' },
      { name: 'rxRequired', label: 'Рецептурный', type: 'boolean', list: true },
      { name: 'instructionsRu', label: 'Инструкция', type: 'text' },
      { name: 'isPublished', label: 'Опубликован', type: 'boolean' },
    ],
  },
  {
    name: 'symptoms', title: 'Симптомы и триаж', group: 'Здоровье', model: 'symptom', searchFields: ['nameRu', 'code'], orderBy: { sortOrder: 'asc' }, roles: ['veterinarian'],
    fields: [
      { name: 'code', label: 'Код', type: 'string', required: true },
      { name: 'nameRu', label: 'Название', type: 'string', required: true, list: true },
      { name: 'bodySystem', label: 'Система организма', type: 'string', required: true, list: true },
      { name: 'isRedFlag', label: 'Red flag (немедленно RED)', type: 'boolean', list: true },
      { name: 'baseUrgency', label: 'Базовый уровень', type: 'select', options: URG, required: true, list: true },
      { name: 'adviceRu', label: 'Рекомендация', type: 'text' },
      { name: 'sortOrder', label: 'Порядок', type: 'number' },
      { name: 'isPublished', label: 'Опубликован', type: 'boolean' },
    ],
  },
  {
    name: 'clinics', title: 'Ветклиники (SOS)', group: 'Здоровье', model: 'clinic', searchFields: ['name', 'address', 'city'], orderBy: { name: 'asc' }, roles: ['manager', 'content'],
    fields: [
      { name: 'name', label: 'Название', type: 'string', required: true, list: true },
      { name: 'city', label: 'Город', type: 'select', options: [{ value: 'Тюмень', label: 'Тюмень' }, { value: 'Екатеринбург', label: 'Екатеринбург' }], required: true, list: true },
      { name: 'address', label: 'Адрес', type: 'string', required: true, list: true },
      { name: 'phone', label: 'Телефон', type: 'string', required: true, list: true },
      { name: 'website', label: 'Сайт', type: 'string' },
      { name: 'workingHours', label: 'Часы работы', type: 'string' },
      { name: 'is24h', label: 'Круглосуточно', type: 'boolean', list: true },
      { name: 'lat', label: 'Широта', type: 'number' },
      { name: 'lng', label: 'Долгота', type: 'number' },
      { name: 'curationStatus', label: 'Статус верификации', type: 'select', options: [{ value: 'draft', label: 'Черновик' }, { value: 'verified', label: 'Проверена (прозвон)' }, { value: 'stale', label: 'Устарела' }], list: true },
      { name: 'callVerifiedAt', label: 'Дата прозвона', type: 'date' },
      { name: 'isPublished', label: 'Опубликована', type: 'boolean' },
    ],
  },
  {
    name: 'skills', title: 'Навыки дрессировки', group: 'Дрессировка', model: 'skill', searchFields: ['nameRu', 'code'], orderBy: { category: 'asc' }, roles: ['content', 'manager'],
    fields: [
      { name: 'code', label: 'Код', type: 'string', required: true },
      { name: 'nameRu', label: 'Название', type: 'string', required: true, list: true },
      { name: 'category', label: 'Категория', type: 'select', options: [{ value: 'basic', label: 'Базовые' }, { value: 'obedience', label: 'Послушание' }, { value: 'household', label: 'Бытовые' }, { value: 'socialization', label: 'Социализация' }, { value: 'tricks', label: 'Трюки' }, { value: 'correction', label: 'Коррекция' }], required: true, list: true },
      { name: 'difficulty', label: 'Сложность 1–5', type: 'number', list: true },
      { name: 'minAgeMonths', label: 'С возраста, мес', type: 'number', list: true },
      { name: 'maxAgeMonths', label: 'До возраста, мес', type: 'number' },
      { name: 'descriptionRu', label: 'Описание', type: 'text' },
      { name: 'stepsRu', label: 'Шаги урока (5–9)', type: 'stringArray' },
      { name: 'commonMistakesRu', label: 'Частые ошибки', type: 'stringArray' },
      { name: 'videoUrl', label: 'Видео (RUTUBE)', type: 'string' },
      { name: 'avgDaysToLearn', label: 'Дней на освоение', type: 'number' },
      { name: 'isPublished', label: 'Опубликован', type: 'boolean', list: true },
    ],
  },
  {
    name: 'food-products', title: 'Корма', group: 'Питание', model: 'foodProduct', searchFields: ['brand', 'name'], orderBy: { brand: 'asc' }, roles: ['content', 'manager'],
    fields: [
      { name: 'brand', label: 'Бренд', type: 'string', required: true, list: true },
      { name: 'name', label: 'Линейка', type: 'string', required: true, list: true },
      { name: 'flavor', label: 'Вкус', type: 'string', list: true },
      { name: 'foodType', label: 'Тип', type: 'string' },
      { name: 'lifeStage', label: 'Возраст', type: 'select', options: STAGE, required: true, list: true },
      { name: 'breedSize', label: 'Размер породы', type: 'select', options: [...SIZE, { value: 'all', label: 'Все' }], required: true, list: true },
      { name: 'kcalPer100g', label: 'Ккал / 100 г', type: 'number', required: true, list: true },
      { name: 'proteinPct', label: 'Белок, %', type: 'number' },
      { name: 'fatPct', label: 'Жир, %', type: 'number' },
      { name: 'isPublished', label: 'Опубликован', type: 'boolean' },
    ],
  },
  {
    name: 'forbidden-foods', title: 'Стоп-лист продуктов', group: 'Питание', model: 'forbiddenFood', searchFields: ['nameRu'], orderBy: { nameRu: 'asc' }, roles: ['veterinarian', 'content'],
    fields: [
      { name: 'nameRu', label: 'Продукт', type: 'string', required: true, list: true },
      { name: 'dangerLevel', label: 'Опасность', type: 'select', options: [{ value: 'high', label: 'Высокая' }, { value: 'medium', label: 'Средняя' }, { value: 'low', label: 'Низкая' }], required: true, list: true },
      { name: 'toxicAgent', label: 'Токсин', type: 'string', list: true },
      { name: 'symptomsRu', label: 'Симптомы', type: 'text' },
      { name: 'actionRu', label: 'Что делать', type: 'text' },
      { name: 'isPublished', label: 'Опубликован', type: 'boolean' },
    ],
  },
  {
    name: 'expense-categories', title: 'Категории расходов', group: 'Общие', model: 'expenseCategory', searchFields: ['nameRu', 'code'], orderBy: { nameRu: 'asc' }, roles: ['manager'],
    fields: [
      { name: 'code', label: 'Код', type: 'string', required: true, list: true },
      { name: 'nameRu', label: 'Название', type: 'string', required: true, list: true },
      { name: 'icon', label: 'Иконка (Material)', type: 'string' },
      { name: 'colorHex', label: 'Цвет (#RRGGBB)', type: 'string', list: true },
    ],
  },
  {
    name: 'faq', title: 'FAQ', group: 'Общие', model: 'faqItem', searchFields: ['question'], orderBy: { sortOrder: 'asc' }, roles: ['support', 'content', 'manager'],
    fields: [
      { name: 'question', label: 'Вопрос', type: 'string', required: true, list: true },
      { name: 'answer', label: 'Ответ', type: 'text', required: true },
      { name: 'category', label: 'Категория', type: 'string', list: true },
      { name: 'sortOrder', label: 'Порядок', type: 'number' },
      { name: 'isPublished', label: 'Опубликован', type: 'boolean', list: true },
    ],
  },
  {
    name: 'notification-templates', title: 'Шаблоны push', group: 'Уведомления', model: 'notificationTemplate', searchFields: ['code', 'title'], orderBy: { code: 'asc' }, roles: ['manager', 'content'],
    fields: [
      { name: 'code', label: 'Код', type: 'string', required: true, list: true },
      { name: 'category', label: 'Категория', type: 'select', options: [{ value: 'health', label: 'Здоровье' }, { value: 'feeding', label: 'Питание' }, { value: 'training', label: 'Дрессировка' }, { value: 'marketing', label: 'Новости и акции' }, { value: 'system', label: 'Системные' }], required: true, list: true },
      { name: 'locale', label: 'Язык', type: 'select', options: [{ value: 'ru', label: 'RU' }, { value: 'en', label: 'EN' }], list: true },
      { name: 'title', label: 'Заголовок', type: 'string', required: true, list: true },
      { name: 'body', label: 'Текст', type: 'text', required: true },
      { name: 'deeplink', label: 'Deeplink (hwp://...)', type: 'string' },
      { name: 'channelId', label: 'Канал Android', type: 'select', options: ['health_critical', 'health_reminder', 'feeding', 'training', 'achievements', 'system'].map((v) => ({ value: v, label: v })) },
      { name: 'isActive', label: 'Активен', type: 'boolean', list: true },
    ],
  },
  {
    name: 'feature-flags', title: 'Feature flags', group: 'Система', model: 'featureFlag', idField: 'key', searchFields: ['key'], orderBy: { key: 'asc' }, roles: ['superadmin'],
    fields: [
      { name: 'key', label: 'Ключ', type: 'string', required: true, list: true },
      { name: 'value', label: 'Значение (JSON)', type: 'json', required: true, list: true },
      { name: 'description', label: 'Описание', type: 'string', list: true },
    ],
  },
  {
    name: 'app-versions', title: 'Версии приложения', group: 'Система', model: 'appVersion', idField: 'flavor', searchFields: ['flavor'], orderBy: { flavor: 'asc' }, roles: ['superadmin', 'manager'],
    fields: [
      { name: 'flavor', label: 'Сборка (rustore/play)', type: 'string', required: true, list: true },
      { name: 'minVersionCode', label: 'Минимальный versionCode (force-update)', type: 'number', required: true, list: true },
      { name: 'latestVersionCode', label: 'Последний versionCode', type: 'number', list: true },
      { name: 'latestVersionName', label: 'Последняя версия', type: 'string', list: true },
      { name: 'storeUrl', label: 'Ссылка в магазине', type: 'string' },
    ],
  },
];
