import { DictionaryDef, FieldDef } from './dictionaries.config';

/**
 * v0.2.0 ДОБАВЛЕН ФАЙЛ. ДЛЯ РАЗРАБОТЧИКА:
 * Дополнения к справочникам админки по правкам от 18.12.2026. Базовый dictionaries.config.ts не менялся —
 * withV020() добавляет новые справочники и точечно переопределяет поля существующих:
 *  - ДОБАВЛЕНО: dictionary-items (значения выпадающих списков), admin-roles (роли и права), field-guides (инструкции по полям),
 *    org-profile (контакты/реквизиты организации, фавикон), video-links и video-accounts (Rutube/VK).
 *  - ИЗМЕНЕНО: regions — добавлены поля начала/конца сезона клещей (MM-DD, выбор из календаря в UI), старые поля месяцев скрыты из таблицы;
 *    parasite-products — «Спектр» выбирается из справочника dictionary-items (group=spectrum);
 *    skills — добавлено поле «Видео из справочника» (videoLinkId).
 * Дополнительные свойства поля (optionsSource, multiple, input) — подсказки для веб-админки (этап 3); backend их не использует.
 */
export type FieldDefV020 = FieldDef & {
  optionsSource?: { dictionary: string; group: string };
  multiple?: boolean;
  input?: 'monthDay' | 'url';
};

const VIDEO_HELP = 'Вставьте ссылку на видео целиком. Примеры: https://rutube.ru/video/0123456789abcdef/ или https://vk.com/video-12345_67890. Подробная инструкция — в разделе «Инструкции по полям».';

const MGR = ['manager'];
const CONTENT = ['content', 'manager'];

const NEW_DICTIONARIES: DictionaryDef[] = [
  {
    name: 'dictionary-items', title: 'Значения списков', group: 'Общие', model: 'dictionaryItem', searchFields: ['nameRu', 'code', 'group'], orderBy: { group: 'asc' }, roles: MGR,
    fields: [
      { name: 'group', label: 'Список (spectrum, messenger, video_usage…)', type: 'string', required: true, list: true },
      { name: 'code', label: 'Код', type: 'string', required: true, list: true },
      { name: 'nameRu', label: 'Название (RU)', type: 'string', required: true, list: true },
      { name: 'nameEn', label: 'Название (EN)', type: 'string' },
      { name: 'sortOrder', label: 'Порядок', type: 'number' },
      { name: 'isActive', label: 'Активно', type: 'boolean', list: true },
    ],
  },
  {
    name: 'admin-roles', title: 'Роли сотрудников', group: 'Система', model: 'adminRole', searchFields: ['nameRu', 'code'], orderBy: { code: 'asc' }, roles: ['superadmin'],
    fields: [
      { name: 'code', label: 'Код роли (латиница)', type: 'string', required: true, list: true },
      { name: 'nameRu', label: 'Название роли', type: 'string', required: true, list: true },
      { name: 'description', label: 'Описание', type: 'text' },
      {
        name: 'permissions', label: 'Доступные разделы и функции', type: 'stringArray', list: true,
        help: 'Права по одному в строке: users.read, users.edit, pets.read, pets.edit, nutrition.edit, support.*, video.*, mail.read, org.edit, dict.<имя справочника>.edit. Маска «раздел.*» — всё в разделе, «*» — всё. Пример «Ветеринар»: pets.*, users.read, nutrition.edit (без доступа к контенту). Сотруднику можно назначить одну или несколько ролей; права объединяются. Изменения применяются при следующем входе сотрудника.',
      },
      { name: 'isSystem', label: 'Системная (нельзя удалить)', type: 'boolean', list: true },
    ],
  },
  {
    name: 'field-guides', title: 'Инструкции по полям', group: 'Система', model: 'fieldGuide', searchFields: ['titleRu', 'section', 'fieldKey'], orderBy: { section: 'asc' }, roles: MGR,
    fields: [
      { name: 'section', label: 'Раздел', type: 'string', required: true, list: true },
      { name: 'fieldKey', label: 'Поле (пусто — справка по разделу)', type: 'string', list: true },
      { name: 'titleRu', label: 'Заголовок', type: 'string', required: true, list: true },
      { name: 'helpRu', label: 'Инструкция', type: 'text', required: true },
      { name: 'maxLength', label: 'Макс. длина', type: 'number', list: true },
      { name: 'format', label: 'Формат / пример', type: 'string' },
      { name: 'requiredPermission', label: 'Показывать только с правом (пусто — всем)', type: 'string' },
      { name: 'sortOrder', label: 'Порядок', type: 'number' },
    ],
  },
  {
    name: 'org-profile', title: 'Организация и контакты', group: 'Общие', model: 'orgProfile', searchFields: ['brandName', 'legalName'], orderBy: { updatedAt: 'desc' }, roles: MGR,
    fields: [
      { name: 'brandName', label: 'Название сервиса', type: 'string', list: true },
      { name: 'supportPhone', label: 'Телефон поддержки (показывается в приложении и на сайте)', type: 'string', list: true },
      { name: 'supportEmail', label: 'Email поддержки', type: 'string', list: true },
      { name: 'legalName', label: 'Юридическое лицо', type: 'string' },
      { name: 'inn', label: 'ИНН', type: 'string' },
      { name: 'ogrn', label: 'ОГРН', type: 'string' },
      { name: 'kpp', label: 'КПП', type: 'string' },
      { name: 'legalAddress', label: 'Юридический адрес', type: 'text' },
      { name: 'actualAddress', label: 'Фактический адрес', type: 'text' },
      { name: 'extra', label: 'Прочие обязательные сведения (JSON)', type: 'json' },
      { name: 'faviconWebUrl', label: 'Фавикон web (загрузка — этап 3)', type: 'string' },
      { name: 'faviconAppUrl', label: 'Иконка мобильного приложения (загрузка — этап 3)', type: 'string' },
    ],
  },
  {
    name: 'video-links', title: 'Видео (Rutube / VK)', group: 'Контент', model: 'videoLink', searchFields: ['title', 'url'], orderBy: { createdAt: 'desc' }, roles: CONTENT,
    fields: [
      { name: 'provider', label: 'Ресурс', type: 'select', options: [{ value: 'rutube', label: 'Rutube' }, { value: 'vk', label: 'VK Видео' }], required: true, list: true },
      { name: 'url', label: 'Ссылка на видео', type: 'string', required: true, list: true, help: VIDEO_HELP },
      { name: 'title', label: 'Название', type: 'string', required: true, list: true },
      { name: 'description', label: 'Описание', type: 'text' },
      { name: 'usage', label: 'Где используется', type: 'select', options: [{ value: 'training', label: 'Дрессировка' }, { value: 'nutrition', label: 'Питание' }, { value: 'health', label: 'Здоровье' }, { value: 'other', label: 'Другое' }], list: true },
      { name: 'embedUrl', label: 'Адрес для встроенного плеера (если известен)', type: 'string' },
      { name: 'externalId', label: 'ID на ресурсе', type: 'string' },
      { name: 'accountId', label: 'Аккаунт', type: 'relation', relation: { dictionary: 'video-accounts', labelField: 'accountName' } },
      { name: 'isPublished', label: 'Опубликовано', type: 'boolean', list: true },
    ],
  },
  {
    name: 'video-accounts', title: 'Аккаунты Rutube / VK', group: 'Контент', model: 'videoAccount', searchFields: ['accountName'], orderBy: { provider: 'asc' }, roles: MGR,
    // Токен доступа (accessTokenEnc) намеренно НЕ выведен в форму: подключение аккаунта делается отдельным методом (этап 3).
    fields: [
      { name: 'provider', label: 'Ресурс', type: 'select', options: [{ value: 'rutube', label: 'Rutube' }, { value: 'vk', label: 'VK Видео' }], required: true, list: true },
      { name: 'accountName', label: 'Название аккаунта / канала', type: 'string', required: true, list: true },
      { name: 'status', label: 'Статус', type: 'select', options: [{ value: 'disconnected', label: 'Не подключён' }, { value: 'connected', label: 'Подключён' }], list: true },
    ],
  },
];

/** v0.2.0: добавляет новые справочники и переопределяет поля существующих (см. описание файла) */
export function withV020(base: DictionaryDef[]): DictionaryDef[] {
  const patched = base.map((d): DictionaryDef => {
    if (d.name === 'regions') {
      const seasonFields: FieldDefV020[] = [
        { name: 'seasonStartMd', label: 'Сезон клещей: начало (выбор из календаря)', type: 'string', list: true, input: 'monthDay', help: 'Формат MM-DD, например 04-15. В форме выбирается из календаря, год не важен.' },
        { name: 'seasonEndMd', label: 'Сезон клещей: конец (выбор из календаря)', type: 'string', list: true, input: 'monthDay', help: 'Формат MM-DD, например 10-31.' },
      ];
      const old = d.fields.map((f) => (f.name === 'tickSeasonFrom' || f.name === 'tickSeasonTo' ? { ...f, list: false, help: 'Устарело в v0.2.0 — используйте поля начала и конца сезона' } : f));
      return { ...d, fields: [...old, ...(seasonFields as FieldDef[])] };
    }
    if (d.name === 'parasite-products') {
      return {
        ...d,
        fields: d.fields.map((f) =>
          f.name === 'spectrum'
            ? ({ ...f, label: 'Спектр действия', type: 'stringArray', required: true, multiple: true, optionsSource: { dictionary: 'dictionary-items', group: 'spectrum' }, help: 'Выберите одно или несколько значений из списка. Список редактируется в разделе «Значения списков» (group = spectrum).' } as FieldDef)
            : f,
        ),
      };
    }
    if (d.name === 'skills') {
      const videoField: FieldDefV020 = { name: 'videoLinkId', label: 'Видео из справочника (Rutube/VK)', type: 'relation', relation: { dictionary: 'video-links', labelField: 'title' }, help: VIDEO_HELP };
      return { ...d, fields: [...d.fields, videoField as FieldDef] };
    }
    return d;
  });
  return [...patched, ...NEW_DICTIONARIES];
}
