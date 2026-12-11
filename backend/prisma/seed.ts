/**
 * Идемпотентный seed справочников (ТЗ §3.5 п.11). Безопасно запускать повторно:
 * записи ищутся по естественным ключам (slug/code/name) и обновляются, а не дублируются.
 *
 *   npm run seed            — dev (ts-node)
 *   npm run seed:prod       — prod (из собранного dist)
 *
 * Источники:
 *  - prisma/seed-data/*.json — сконвертированы из Excel/CSV заказчика скриптом tools/convert_dictionaries.py
 *    (породы, особенности здоровья, корма);
 *  - остальное ниже — стартовый контент (seed-гипотезы), требующий проверки ветеринаром в админке.
 *
 * ВНИМАНИЕ: клиники ниже — ДЕМО-записи для тестирования экрана SOS. Перед публикацией в RuStore
 * их нужно заменить реальным справочником (≥200 записей, прозвон 100%, ТЗ §2.6.6) через админку.
 */
import { PrismaClient } from '@prisma/client';
import { hash } from '@node-rs/argon2';
import { createCipheriv, createHmac, randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as calc from '../src/domain/pet-calc';

const prisma = new PrismaClient();
const dataDir = [path.join(__dirname, 'seed-data'), path.join(process.cwd(), 'prisma', 'seed-data')].find((d) => fs.existsSync(d))!;
const load = (f: string) => JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8'));

// Те же алгоритмы, что в CryptoService (seed не поднимает Nest-контекст)
const KEY = Buffer.from(process.env.PII_ENC_KEY ?? 'ZGV2LW9ubHktcGlpLWtleS0zMi1ieXRlcy1sb25nISE=', 'base64');
const PEPPER = process.env.HMAC_PEPPER ?? 'dev-only-pepper-change-me';
const enc = (s: string) => { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', KEY, iv); const ct = Buffer.concat([c.update(s, 'utf8'), c.final()]); return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.'); };
const hmac = (s: string) => createHmac('sha256', PEPPER).update(s).digest('hex');

async function main() {
  console.log('Seed: data dir =', dataDir);

  // ---------------------------------------------------------------- регионы и стадии
  const regions = [
    { code: 'tyumen', nameRu: 'Тюменская область', nameEn: 'Tyumen Oblast', tickSeasonFrom: 4, tickSeasonTo: 10, sortOrder: 1 },
    { code: 'sverdlovsk', nameRu: 'Свердловская область', nameEn: 'Sverdlovsk Oblast', tickSeasonFrom: 4, tickSeasonTo: 10, sortOrder: 2 },
    { code: 'other', nameRu: 'Другой регион', nameEn: 'Other region', tickSeasonFrom: 4, tickSeasonTo: 10, sortOrder: 3 },
  ];
  for (const r of regions) await prisma.region.upsert({ where: { code: r.code }, create: r, update: r });

  const stages = [
    { sizeClass: 'small', puppyUntilM: 10, seniorFromM: 120 }, { sizeClass: 'medium', puppyUntilM: 12, seniorFromM: 96 },
    { sizeClass: 'large', puppyUntilM: 18, seniorFromM: 84 }, { sizeClass: 'giant', puppyUntilM: 24, seniorFromM: 72 },
  ];
  for (const s of stages) await prisma.lifeStageRule.upsert({ where: { sizeClass: s.sizeClass }, create: { ...s, approvedBy: 'seed (ТЗ §2.4.2)' }, update: {} });

  // ---------------------------------------------------------------- породы и здоровье (данные заказчика)
  const breeds: any[] = load('breeds.json');
  for (const b of breeds) {
    const data = { ...b, isMixed: !!b.isMixed, aliases: [b.nameRu.toLowerCase().split(' (')[0], b.nameEn.toLowerCase().split(' (')[0]] };
    await prisma.breed.upsert({ where: { slug: b.slug }, create: data, update: data });
  }
  const bySlug = new Map((await prisma.breed.findMany({ select: { id: true, slug: true } })).map((b) => [b.slug, b.id]));
  // Карточки здоровья загружаются только в пустую таблицу, чтобы не затереть правки ветеринаров из админки.
  // Для полной перезагрузки из Excel: SEED_RELOAD_HEALTH=true npm run seed
  if (process.env.SEED_RELOAD_HEALTH === 'true') await prisma.breedHealthRisk.deleteMany({ where: { source: { not: null } } });
  const seedHealth = (await prisma.breedHealthRisk.count()) === 0;
  const health: any[] = seedHealth ? load('breed_health.json') : [];
  for (const h of health) {
    for (const slug of h.breedSlugs) {
      const breedId = bySlug.get(slug);
      if (!breedId) continue;
      await prisma.breedHealthRisk.create({ data: { breedId, title: h.title, problemsRu: h.problemsRu ?? '', risksRu: h.risksRu, adviceRu: h.adviceRu, source: h.source } });
    }
  }
  // Групповые риски FCI → добавляем каждой породе группы как отдельную карточку
  const groups: any[] = seedHealth ? load('group_health.json') : [];
  for (const g of groups) {
    const num = (g.fciGroup.match(/Группа (\d+)/) ?? [])[1];
    if (!num) continue;
    const list = await prisma.breed.findMany({ where: { fciGroup: { startsWith: `Группа ${num}:` } } });
    for (const b of list) await prisma.breedHealthRisk.create({ data: { breedId: b.id, title: `Общие риски группы FCI ${num}`, problemsRu: g.risksRu, source: 'Health-features.xlsx (группа)' } });
  }
  console.log(`breeds: ${breeds.length}, health cards: ${await prisma.breedHealthRisk.count()}`);

  // ---------------------------------------------------------------- корма (данные заказчика)
  if ((await prisma.foodProduct.count({ where: { source: 'dog_foods_database.csv' } })) === 0) {
    const foods: any[] = load('foods.json');
    await prisma.foodProduct.createMany({ data: foods.map((f) => ({ ...f, source: 'dog_foods_database.csv' })) });
  }
  console.log(`foods: ${await prisma.foodProduct.count()}`);

  // ---------------------------------------------------------------- вакцины и протокол РФ
  const vaccines = [
    { code: 'DEWORM', nameRu: 'Дегельминтизация', minAgeWeeks: 2, revaccDays: 90, isLegallyRequired: false, manufacturers: ['Мильбемакс', 'Дронтал', 'Каниквантел'] },
    { code: 'DHPPIL', nameRu: 'Комплексная (чума, гепатит, парвовирус, парагрипп, лептоспироз)', minAgeWeeks: 6, revaccDays: 365, isLegallyRequired: false, manufacturers: ['Nobivac DHPPi+L', 'Эурикан DHPPi2-L', 'Мультикан-8', 'Вангард Плюс 5/L4'] },
    { code: 'RABIES', nameRu: 'Бешенство', minAgeWeeks: 12, revaccDays: 365, isLegallyRequired: true, manufacturers: ['Nobivac Rabies', 'Рабикан', 'Дефенсор 3'] },
    { code: 'KC', nameRu: 'Питомниковый кашель', minAgeWeeks: 8, revaccDays: 365, isLegallyRequired: false, manufacturers: ['Nobivac KC'] },
  ];
  for (const v of vaccines) await prisma.vaccineType.upsert({ where: { code: v.code }, create: v, update: v });
  const vt = new Map((await prisma.vaccineType.findMany()).map((v) => [v.code, v.id]));
  if ((await prisma.vaccineProtocolRule.count()) === 0) {
    await prisma.vaccineProtocolRule.createMany({
      data: [
        { regionCode: 'base', vaccineTypeId: vt.get('DHPPIL')!, doseNumber: 1, minAgeWeeks: 8, note: '6–8 недель' },
        { regionCode: 'base', vaccineTypeId: vt.get('DHPPIL')!, doseNumber: 2, minAgeWeeks: 11, intervalDaysFromPrev: 28, note: '+21–28 дней' },
        { regionCode: 'base', vaccineTypeId: vt.get('DHPPIL')!, doseNumber: 3, minAgeWeeks: 16, intervalDaysFromPrev: 21, note: 'финальная ≥16 недель' },
        { regionCode: 'base', vaccineTypeId: vt.get('RABIES')!, doseNumber: 1, minAgeWeeks: 12, note: 'вместе с дозой 2' },
        { regionCode: 'base', vaccineTypeId: vt.get('RABIES')!, doseNumber: 2, minAgeWeeks: 64, intervalDaysFromPrev: 365, note: 'ежегодно (требование РФ)' },
      ].map((r) => ({ ...r, approvedBy: 'seed — требует верификации ветеринаром' })),
    });
  }

  // ---------------------------------------------------------------- препараты от паразитов и лекарства
  if ((await prisma.parasiteProduct.count()) === 0) {
    await prisma.parasiteProduct.createMany({
      data: [
        { name: 'Бравекто (флураланер)', form: 'tablet', activeIngredient: ['флураланер'], spectrum: ['ticks', 'fleas'], durationDays: 84, minAgeWeeks: 8 },
        { name: 'Симпарика (сароланер)', form: 'tablet', activeIngredient: ['сароланер'], spectrum: ['ticks', 'fleas'], durationDays: 35, minAgeWeeks: 8 },
        { name: 'Некстгард (афоксоланер)', form: 'tablet', activeIngredient: ['афоксоланер'], spectrum: ['ticks', 'fleas'], durationDays: 30, minAgeWeeks: 8 },
        { name: 'Фронтлайн Комбо', form: 'drops', activeIngredient: ['фипронил', 'S-метопрен'], spectrum: ['ticks', 'fleas'], durationDays: 30, minAgeWeeks: 8 },
        { name: 'Форесто (ошейник)', form: 'collar', activeIngredient: ['имидаклоприд', 'флуметрин'], spectrum: ['ticks', 'fleas'], durationDays: 240, minAgeWeeks: 7 },
        { name: 'Мильбемакс', form: 'tablet', activeIngredient: ['милбемицин', 'празиквантел'], spectrum: ['helminths'], durationDays: 90, minAgeWeeks: 2 },
        { name: 'Дронтал Плюс', form: 'tablet', activeIngredient: ['празиквантел', 'пирантел', 'фебантел'], spectrum: ['helminths'], durationDays: 90, minAgeWeeks: 2 },
      ],
    });
  }
  if ((await prisma.medication.count()) === 0) {
    const meds = ['Мелоксикам', 'Карпрофен (Римадил)', 'Синулокс (амоксициллин+клавуланат)', 'Энрофлоксацин', 'Метронидазол', 'Омепразол', 'Церения (маропитант)', 'Апоквел (оклацитиниб)', 'Габапентин', 'Фуросемид', 'Ветмедин (пимобендан)', 'Энап (эналаприл)', 'Преднизолон', 'Супрастин', 'Смекта', 'Энтеросгель', 'Хилак форте', 'Канеферон', 'Тразодон', 'Левотироксин'];
    await prisma.medication.createMany({ data: meds.map((name) => ({ name, rxRequired: !['Смекта', 'Энтеросгель', 'Хилак форте'].includes(name) })) });
  }

  // ---------------------------------------------------------------- симптомы (триаж)
  const symptoms: [string, string, string, boolean, string, string?][] = [
    ['seizures', 'Судороги', 'Нервная', true, 'red', 'Не удерживайте пасть, уберите предметы вокруг, засеките время приступа.'],
    ['unconscious', 'Потеря сознания', 'Нервная', true, 'red'],
    ['bloat', 'Вздутие живота и безуспешные позывы к рвоте', 'ЖКТ', true, 'red', 'Возможен заворот желудка — счёт идёт на часы.'],
    ['dyspnea', 'Затруднённое дыхание', 'Дыхательная', true, 'red'],
    ['bleeding', 'Кровотечение', 'Травмы', true, 'red', 'Наложите давящую повязку.'],
    ['poisoning', 'Подозрение на отравление', 'Отравления', true, 'red', 'Не вызывайте рвоту без указания врача. Возьмите упаковку вещества.'],
    ['labor', 'Роды более 2 часов без появления щенка', 'Репродуктивная', true, 'red'],
    ['no_urination', 'Нет мочеиспускания более 24 часов', 'Мочевыделительная', true, 'red'],
    ['trauma', 'Травма / ДТП', 'Травмы', true, 'red'],
    ['heatstroke', 'Перегрев, температура выше 40 °C', 'Общие', true, 'red', 'Охладите прохладной (не ледяной) водой.'],
    ['vomiting', 'Рвота', 'ЖКТ', false, 'yellow', 'Не кормите 6–8 часов, обеспечьте доступ к воде.'],
    ['vomiting_blood', 'Рвота с кровью', 'ЖКТ', false, 'orange'],
    ['diarrhea', 'Диарея', 'ЖКТ', false, 'yellow'],
    ['diarrhea_blood', 'Диарея с кровью', 'ЖКТ', false, 'orange'],
    ['no_appetite', 'Отказ от еды более суток', 'Общие', false, 'yellow'],
    ['lethargy', 'Вялость, апатия', 'Общие', false, 'yellow'],
    ['fever', 'Повышенная температура (39.5–40 °C)', 'Общие', false, 'orange'],
    ['cough', 'Кашель', 'Дыхательная', false, 'yellow'],
    ['sneezing', 'Чихание, выделения из носа', 'Дыхательная', false, 'green'],
    ['limping', 'Хромота', 'Опорно-двигательная', false, 'yellow'],
    ['hind_weakness', 'Слабость задних лап / не может встать', 'Опорно-двигательная', false, 'orange'],
    ['itching', 'Зуд, расчёсы', 'Кожа', false, 'green'],
    ['hair_loss', 'Выпадение шерсти, проплешины', 'Кожа', false, 'green'],
    ['ear_shaking', 'Трясёт головой, чешет ухо', 'Уши', false, 'yellow'],
    ['eye_discharge', 'Выделения из глаз, покраснение', 'Глаза', false, 'yellow'],
    ['eye_injury', 'Травма глаза, выпадение глазного яблока', 'Глаза', false, 'red'],
    ['thirst', 'Сильная жажда и частое мочеиспускание', 'Мочевыделительная', false, 'orange'],
    ['tick_bite', 'Укус клеща', 'Паразиты', false, 'yellow', 'Удалите клеща выкручиванием, следите за температурой и цветом мочи 2–3 недели (бабезиоз).'],
    ['dark_urine', 'Тёмная / бурая моча после укуса клеща', 'Паразиты', false, 'red', 'Признак бабезиоза — нужна экстренная помощь.'],
    ['ate_forbidden', 'Съел запрещённый продукт', 'Отравления', false, 'orange'],
  ];
  for (const [i, s] of symptoms.entries()) {
    const d = { code: s[0], nameRu: s[1], bodySystem: s[2], isRedFlag: s[3], baseUrgency: s[4], adviceRu: s[5] ?? null, sortOrder: i };
    await prisma.symptom.upsert({ where: { code: d.code }, create: d, update: d });
  }

  // ---------------------------------------------------------------- стоп-лист
  if ((await prisma.forbiddenFood.count()) === 0) {
    const ff: [string, string, string, string, string][] = [
      ['Шоколад, какао', 'high', 'Теобромин, кофеин', 'Рвота, тахикардия, тремор, судороги', 'Срочно в клинику; токсичная доза теобромина ~20 мг/кг'],
      ['Ксилит (жвачка, сладости без сахара)', 'high', 'Ксилит', 'Гипогликемия, слабость, судороги, поражение печени', 'Немедленно в клинику — действует за 10–60 минут'],
      ['Виноград и изюм', 'high', 'Винная кислота', 'Рвота, острая почечная недостаточность', 'Срочно в клинику даже при малом количестве'],
      ['Лук и чеснок', 'high', 'Тиосульфаты', 'Гемолитическая анемия, слабость, тёмная моча', 'Обратитесь к ветеринару'],
      ['Алкоголь', 'high', 'Этанол', 'Угнетение ЦНС, гипотермия, кома', 'Срочно в клинику'],
      ['Кофе, энергетики', 'high', 'Кофеин', 'Возбуждение, тахикардия, судороги', 'Срочно в клинику'],
      ['Орехи макадамия', 'medium', 'Неизвестный токсин', 'Слабость задних лап, тремор, гипертермия', 'Обратитесь к ветеринару'],
      ['Авокадо', 'medium', 'Персин', 'Рвота, диарея', 'Наблюдение, при симптомах — к врачу'],
      ['Сырое дрожжевое тесто', 'high', 'Этанол, газообразование', 'Вздутие, опьянение', 'Срочно в клинику'],
      ['Трубчатые кости (птица), варёные кости', 'high', 'Механическое повреждение', 'Перфорация ЖКТ, кровь в кале, запор', 'Не вызывайте рвоту; к врачу'],
      ['Лекарства человека (ибупрофен, парацетамол)', 'high', 'НПВС, ацетаминофен', 'Язвы ЖКТ, поражение почек и печени', 'Срочно в клинику с упаковкой'],
      ['Солёное, чипсы', 'medium', 'Натрий', 'Жажда, рвота, судороги при больших дозах', 'Дайте воду, наблюдайте'],
      ['Жирная пища, сало', 'medium', 'Жиры', 'Панкреатит: рвота, боль в животе', 'Обратитесь к ветеринару при симптомах'],
      ['Косточки фруктов (абрикос, вишня)', 'medium', 'Амигдалин (цианиды)', 'Одышка, красные слизистые; непроходимость', 'Обратитесь к ветеринару'],
    ];
    await prisma.forbiddenFood.createMany({ data: ff.map(([nameRu, dangerLevel, toxicAgent, symptomsRu, actionRu]) => ({ nameRu, dangerLevel, toxicAgent, symptomsRu, actionRu })) });
  }

  // ---------------------------------------------------------------- навыки дрессировки
  const skills: [string, string, string, number, number, string[]][] = [
    ['name', 'Отклик на кличку', 'basic', 1, 2, ['Произнесите кличку весёлым голосом', 'Как только щенок посмотрел — маркер «Да!» и лакомство', 'Повторите 10 раз в тихом месте', 'Усложняйте: другие комнаты, двор']],
    ['sit', 'Команда «Сидеть»', 'basic', 1, 2, ['Поднесите лакомство к носу', 'Ведите руку вверх и назад', 'Когда попа коснётся пола — «Сидеть», маркер, награда', 'Постепенно убирайте приманку']],
    ['down', 'Команда «Лежать»', 'basic', 1, 3, ['Из положения «сидя» опустите лакомство к полу', 'Ведите руку вперёд вдоль пола', 'Как только лёг — маркер и награда', 'Добавьте команду «Лежать»']],
    ['come', 'Подзыв «Ко мне»', 'basic', 2, 2, ['Начните дома на 1–2 метра', 'Команда, присядьте, похлопайте по ноге', 'Щедро награждайте каждый подход', 'Увеличивайте расстояние, затем на улице на длинном поводке']],
    ['place', 'Команда «Место»', 'household', 2, 3, ['Положите лежанку', 'Приманите на неё и наградите', 'Добавьте команду «Место»', 'Увеличивайте время пребывания']],
    ['toilet', 'Приучение к туалету', 'household', 1, 2, ['Выводите после сна, еды и игры', 'Хвалите сразу после «дела»', 'Не ругайте за ошибки', 'Ведите дневник времени']],
    ['crate', 'Приучение к клетке / переноске', 'household', 1, 2, ['Кормите рядом с открытой клеткой', 'Бросайте лакомства внутрь', 'Закрывайте дверь на секунды', 'Увеличивайте время']],
    ['leash', 'Хождение на поводке без натяжения', 'obedience', 2, 3, ['Награждайте у ноги', 'При натяжении — остановка', 'Ослабил поводок — продолжаем', 'Меняйте направление']],
    ['heel', 'Команда «Рядом»', 'obedience', 3, 5, ['Удерживайте лакомство у бедра', 'Шаг — награда', 'Добавляйте шаги', 'Повороты и остановки']],
    ['stay', 'Выдержка «Ждать»', 'obedience', 2, 4, ['Посадите собаку', 'Ладонь вперёд и «Ждать»', '1 секунда — награда', 'Увеличивайте время и расстояние']],
    ['leave', 'Команда «Фу» / «Оставь»', 'obedience', 2, 3, ['Зажмите лакомство в кулаке', 'Ждите, пока собака отстанет', 'Маркер и награда из другой руки', 'Переходите к предметам на полу']],
    ['drop', 'Команда «Отдай»', 'obedience', 2, 3, ['Играйте игрушкой', 'Поднесите лакомство к носу', 'Отпустил — «Отдай», маркер', 'Возвращайте игрушку']],
    ['stand', 'Команда «Стоять»', 'obedience', 2, 4, ['Из «сидя» ведите лакомство вперёд', 'Встал — маркер', 'Удерживайте позу', 'Добавьте команду']],
    ['soc_people', 'Знакомство с людьми', 'socialization', 1, 2, ['Спокойные гости', 'Гости дают лакомство', 'Разные люди: дети, люди в шапках', 'Не заставляйте подходить']],
    ['soc_dogs', 'Знакомство с собаками', 'socialization', 2, 3, ['Только привитые спокойные собаки', 'Короткие встречи', 'Прерывайте при напряжении', 'Хвалите спокойствие']],
    ['soc_city', 'Городская среда и транспорт', 'socialization', 2, 4, ['Тихие улицы', 'Звуки машин издали', 'Короткие поездки', 'Награда за спокойствие']],
    ['handling', 'Груминг и осмотр (лапы, уши, зубы)', 'household', 1, 2, ['Касайтесь лап на секунду', 'Награда', 'Осмотр ушей и зубов', 'Стрижка одного когтя за раз']],
    ['alone', 'Спокойное одиночество', 'household', 2, 3, ['Выходите на 10 секунд', 'Возвращайтесь без эмоций', 'Увеличивайте время', 'Оставляйте жевательную игрушку']],
    ['no_bite', 'Отучение от покусываний', 'correction', 1, 2, ['При укусе — «Ай!» и пауза в игре', 'Предлагайте игрушку', 'Хвалите мягкий рот', 'Последовательность всей семьи']],
    ['no_jump', 'Не прыгать на людей', 'correction', 2, 4, ['Игнорируйте прыжки', 'Награждайте четыре лапы на полу', 'Просите «Сидеть» при встрече', 'Предупредите гостей']],
    ['no_pull', 'Коррекция тяги на поводке', 'correction', 3, 6, ['Остановка при натяжении', 'Смена направления', 'Награда у ноги', 'Короткие тренировки']],
    ['no_bark', 'Снижение лая', 'correction', 3, 6, ['Найдите триггер', 'Отработайте «Тихо»', 'Награждайте паузы', 'Снижайте возбуждение нагрузкой']],
    ['paw', 'Трюк «Дай лапу»', 'tricks', 1, 3, ['Зажмите лакомство в кулаке у пола', 'Тронул лапой — маркер', 'Поднимайте руку', 'Добавьте команду']],
    ['spin', 'Трюк «Покружись»', 'tricks', 2, 4, ['Ведите лакомство по кругу', 'Завершил круг — награда', 'Уменьшайте жест', 'Команда']],
    ['touch', 'Таргет «Нос к ладони»', 'tricks', 1, 2, ['Покажите ладонь', 'Коснулся носом — маркер', 'Меняйте положение ладони', 'Используйте для подзыва']],
    ['high5', 'Трюк «Дай пять»', 'tricks', 2, 4, ['Начните с «Дай лапу»', 'Поднимите ладонь выше', 'Награждайте касание', 'Команда']],
    ['roll', 'Трюк «Перевернись»', 'tricks', 3, 6, ['Из «Лежать» ведите лакомство к плечу', 'Перекат на бок — награда', 'Полный оборот', 'Команда']],
    ['muzzle', 'Приучение к наморднику', 'household', 2, 4, ['Лакомство внутри намордника', 'Короткое надевание', 'Застёгивание на секунды', 'Прогулки в наморднике']],
    ['vet_calm', 'Спокойствие у ветеринара', 'socialization', 2, 3, ['«Счастливые визиты» без процедур', 'Взвешивание на весах за лакомство', 'Осмотр дома', 'Хвалите спокойствие']],
    ['wait_door', 'Ожидание у двери', 'obedience', 2, 4, ['Просите «Ждать» перед дверью', 'Открывайте понемногу', 'Выход только по разрешению', 'Тренируйте у машины']],
  ];
  for (const [code, nameRu, category, difficulty, minAgeMonths, stepsRu] of skills) {
    const d = { code, nameRu, category, difficulty, minAgeMonths, stepsRu, commonMistakesRu: ['Слишком длинные занятия', 'Награда с опозданием', 'Повтор команды много раз подряд'], avgDaysToLearn: 5 + difficulty * 3 };
    await prisma.skill.upsert({ where: { code }, create: d, update: d });
  }

  // ---------------------------------------------------------------- категории расходов
  const cats = [['food', 'Корм', 'restaurant', '#E8A87C'], ['vet', 'Ветеринар', 'medical_services', '#E27D60'], ['meds', 'Лекарства', 'medication', '#C38D9E'], ['grooming', 'Груминг', 'content_cut', '#85CDCA'], ['toys', 'Игрушки и аксессуары', 'toys', '#41B3A3'], ['training', 'Дрессировка', 'school', '#F4D35E'], ['insurance', 'Страховка', 'shield', '#7A9E7E'], ['other', 'Прочее', 'more_horiz', '#A8A8A8']];
  for (const [code, nameRu, icon, colorHex] of cats) await prisma.expenseCategory.upsert({ where: { code }, create: { code, nameRu, icon, colorHex }, update: { nameRu, icon, colorHex } });

  // ---------------------------------------------------------------- ДЕМО-клиники (заменить реальными!)
  if ((await prisma.clinic.count()) === 0) {
    await prisma.clinic.createMany({
      data: [
        { name: 'ДЕМО: Круглосуточная ветклиника (Екатеринбург, центр)', city: 'Екатеринбург', address: 'ДЕМО-адрес, заполнить в админке', phone: '+7 000 000-00-01', is24h: true, lat: 56.8389, lng: 60.6057, curationStatus: 'draft' },
        { name: 'ДЕМО: Ветцентр (Екатеринбург, Уралмаш)', city: 'Екатеринбург', address: 'ДЕМО-адрес, заполнить в админке', phone: '+7 000 000-00-02', is24h: false, workingHours: '09:00–21:00', lat: 56.8890, lng: 60.6110, curationStatus: 'draft' },
        { name: 'ДЕМО: Круглосуточная ветклиника (Тюмень)', city: 'Тюмень', address: 'ДЕМО-адрес, заполнить в админке', phone: '+7 000 000-00-03', is24h: true, lat: 57.1530, lng: 65.5343, curationStatus: 'draft' },
        { name: 'ДЕМО: Ветеринарный кабинет (Тюмень)', city: 'Тюмень', address: 'ДЕМО-адрес, заполнить в админке', phone: '+7 000 000-00-04', is24h: false, workingHours: '10:00–20:00', lat: 57.1300, lng: 65.5600, curationStatus: 'draft' },
      ],
    });
  }

  // ---------------------------------------------------------------- FAQ, шаблоны, флаги, версии
  if ((await prisma.faqItem.count()) === 0) {
    await prisma.faqItem.createMany({
      data: [
        { question: 'Это платно?', answer: 'Нет. Приложение распространяется бесплатно, платных функций и подписок нет.', sortOrder: 1 },
        { question: 'Заменяет ли приложение ветеринара?', answer: 'Нет. Сервис не оказывает ветеринарные услуги и не заменяет очный осмотр. Симптом-чекер подсказывает срочность обращения.', sortOrder: 2 },
        { question: 'Где хранятся мои данные?', answer: 'На серверах в России (152-ФЗ). ФИО и email хранятся в зашифрованном виде.', sortOrder: 3 },
        { question: 'Почему не приходят напоминания?', answer: 'Проверьте разрешение на уведомления и точные будильники, отключите оптимизацию батареи для приложения (Настройки → Уведомления → Диагностика).', sortOrder: 4 },
      ],
    });
  }
  const templates = [
    { code: 'med_reminder', category: 'health', title: 'Напоминание о приёме лекарства', body: 'Пора дать лекарство питомцу', channelId: 'health_reminder', deeplink: 'hwp://health/meds' },
    { code: 'vaccination_reminder', category: 'health', title: 'Скоро прививка', body: 'Плановая вакцинация через {days} дн.', channelId: 'health_reminder', deeplink: 'hwp://health/vaccinations' },
    { code: 'weigh_reminder', category: 'health', title: 'Время взвешивания', body: 'Внесите текущий вес питомца', channelId: 'health_reminder', deeplink: 'hwp://health/weight' },
    { code: 'tick_season', category: 'marketing', title: 'Начался сезон клещей', body: 'Проверьте, когда была последняя обработка от клещей', channelId: 'system', deeplink: 'hwp://health/treatments' },
  ];
  for (const t of templates) await prisma.notificationTemplate.upsert({ where: { code: t.code }, create: t, update: {} });
  const flags = [
    { key: 'auth.provider_order', value: { rustore: ['yandex', 'vk', 'email'], play: ['google', 'yandex', 'vk', 'email'] }, description: 'Порядок кнопок входа по flavor (ТЗ §2.1.1)' },
    { key: 'auth.providers_enabled', value: { yandex: false, vk: false, google: false, email: true }, description: 'Включённые способы входа (OAuth включается после регистрации приложений)' },
    { key: 'push.provider_priority', value: ['rustore', 'fcm', 'hms'], description: 'Приоритет push-провайдеров' },
    { key: 'notifications.poll_minutes', value: 15, description: 'Период опроса центра уведомлений приложением (fallback без push)' },
  ];
  for (const f of flags) await prisma.featureFlag.upsert({ where: { key: f.key }, create: f as any, update: {} });
  for (const flavor of ['rustore', 'play']) await prisma.appVersion.upsert({ where: { flavor }, create: { flavor, minVersionCode: 1, latestVersionCode: 1, latestVersionName: '0.1.0' }, update: {} });

  // ---------------------------------------------------------------- первый администратор
  if ((await prisma.adminUser.count()) === 0) {
    const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@helpwithapet.local').toLowerCase();
    const password = process.env.SEED_ADMIN_PASSWORD ?? 'Admin12345!';
    await prisma.adminUser.create({ data: { email, fullName: 'Главный администратор', roles: ['superadmin'], passwordHash: await hash(password) } });
    await prisma.adminUser.create({ data: { email: 'manager@helpwithapet.local', fullName: 'Менеджер (тест)', roles: ['manager', 'content', 'support'], passwordHash: await hash('Manager12345!') } });
    console.log(`Создан администратор ${email} (пароль из SEED_ADMIN_PASSWORD) и тестовый менеджер manager@helpwithapet.local`);
  }

  // ---------------------------------------------------------------- демо-пользователь для проверки
  const demoEmail = (process.env.REVIEW_ACCOUNT_EMAIL ?? 'demo@helpwithapet.ru').toLowerCase();
  const demoHash = hmac(demoEmail);
  if (!(await prisma.user.findUnique({ where: { emailHash: demoHash } }))) {
    const corgi = await prisma.breed.findFirst({ where: { slug: { startsWith: 'welsh-corgi' } } });
    const u = await prisma.user.create({
      data: {
        emailEnc: enc(demoEmail), emailHash: demoHash, emailMasked: `${demoEmail[0]}***@${demoEmail.split('@')[1]}`, displayName: 'Анна (демо)', firstNameEnc: enc('Анна'), lastNameEnc: enc('Демонстрационная'),
        birthYear: 1990, sex: 'female', regionCode: 'sverdlovsk', experienceLevel: 'basic', goals: ['basic', 'socialization'], onboardingCompletedAt: new Date(),
        settings: { create: { marketingPushOptIn: true } },
        consents: { create: [{ docType: 'terms', docVersion: '1.0', action: 'granted', source: 'seed' }, { docType: 'privacy', docVersion: '1.0', action: 'granted', source: 'seed' }] },
      },
    });
    // Демо-питомец: корги 6 мес (как экран A-04 «Демо» в ТЗ) — с графиком прививок, планом и весом
    if (corgi) {
      const birth = new Date(Date.now() - 183 * 86_400_000);
      const ageM = calc.ageMonths(birth);
      const stage = calc.lifeStage(ageM, corgi.sizeClass as calc.SizeClass);
      const pet = await prisma.pet.create({
        data: {
          ownerUserId: u.id, name: 'Бублик', breedId: corgi.id, birthDate: birth, sex: 'male', currentWeightKg: 8.4, activityLevel: 'high', regionCode: 'sverdlovsk',
          lifeStage: stage, sizeClass: corgi.sizeClass, members: { create: { userId: u.id, role: 'owner' } },
          stageHistory: { create: { toStage: stage, reason: 'created' } },
          weightLogs: { create: [3.1, 4.6, 5.9, 7.0, 7.8, 8.4].map((w, i) => ({ measuredAt: new Date(birth.getTime() + (i + 2) * 30 * 86_400_000 - 20 * 86_400_000), weightKg: w })) },
        },
      });
      const vt2 = new Map((await prisma.vaccineType.findMany()).map((v) => [v.code, v.id]));
      const today = new Date();
      await prisma.petVaccination.createMany({ data: calc.vaccinationPlan(birth, today).map((e) => ({ petId: pet.id, title: e.title, doseNumber: e.doseNumber, vaccineTypeId: vt2.get(e.code), plannedDate: e.date, status: e.date < today ? 'done' : 'planned', performedDate: e.date < today ? e.date : null, source: 'protocol' })) });
      const sk = await prisma.skill.findMany();
      const plan = calc.buildTrainingPlan({ ageM, stage, experience: 'basic', goals: ['basic', 'socialization'], energyLevel: corgi.energyLevel, trainability: corgi.trainability, skills: sk });
      await prisma.trainingPlan.create({ data: { petId: pet.id, goals: ['basic', 'socialization'], startDate: today, endDate: new Date(today.getTime() + plan.weeks * 7 * 86_400_000), dailyMinutes: plan.dailyMinutes, items: { create: plan.items } } });
      await prisma.userSettings.update({ where: { userId: u.id }, data: { activePetId: pet.id } });
    }
    console.log(`Демо-пользователь ${demoEmail} с питомцем «Бублик» создан.`);
  }
  console.log('Seed завершён.');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
