#!/usr/bin/env python3
"""
Конвертер исходных справочников (Excel/CSV от заказчика) в JSON для seed-скрипта БД.

Вход  (каталог data/source/):
  - Dog-breeds.xlsx           — перечень пород с группами FCI (лист «Лист1»)
  - Health-features.xlsx      — ключевые проблемы здоровья пород и групп
  - *-Breeds.xlsx (5 файлов)  — болезни / риски / на что обратить внимание (RU+EN)
  - dog_foods_database.csv    — база кормов (ккал/100 г, БЖ, тип, сегменты)

Выход (каталог backend/prisma/seed-data/):
  - breeds.json, breed_health.json, group_health.json, foods.json

ВАЖНО ДЛЯ РАЗРАБОТЧИКА:
  * Весовые медианы (adult_weight_*) и черты породы (energy/trainability/independence)
    в исходных файлах отсутствуют. Ниже они заданы как ориентировочные значения
    из стандартов пород (seed-гипотеза). Согласно ТЗ §9.2 они ДОЛЖНЫ быть
    верифицированы ветеринаром-подрядчиком в админке (раздел «Породы»).
  * Скрипт идемпотентен: можно перезапускать после обновления Excel-файлов.
      python3 tools/convert_dictionaries.py
    затем: cd backend && npm run seed
"""
import csv, json, re, pathlib, glob
import openpyxl

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "source"
OUT = ROOT / "backend" / "prisma" / "seed-data"
OUT.mkdir(parents=True, exist_ok=True)

# EN-название из Dog-breeds.xlsx -> (медиана веса кобель, сука, энергия 1-5, обучаемость 1-5, независимость 1-5)
W = {
 "Australian Shepherd": (25,20,5,5,2), "Australian Cattle Dog": (20,17,5,4,3), "Australian Kelpie": (17,14,5,5,2),
 "White Swiss Shepherd Dog": (35,28,4,5,2), "Belgian Shepherd (Groenendael, Laekenois, Malinois, Tervuren)": (30,25,5,5,2),
 "Border Collie": (19,16,5,5,2), "Bearded Collie": (25,21,4,4,3), "Beauceron": (40,35,4,4,3), "Briard": (35,30,4,4,3),
 "Welsh Corgi (Cardigan, Pembroke)": (12,11,4,4,3), "East European Shepherd*": (45,35,4,5,2), "Dutch Shepherd": (30,26,5,5,2),
 "Rough Collie": (28,23,3,5,2), "Smooth Collie": (28,23,3,5,2), "Komondor": (55,45,3,2,5), "Kuvasz": (52,40,3,3,4),
 "Mudi": (12,10,5,5,2), "German Shepherd": (36,28,4,5,2), "Puli": (15,12,4,4,3), "Pumi": (12,10,5,4,3), "Schipperke": (7,6,4,3,3),
 "Old English Sheepdog (Bobtail)": (36,30,3,3,3), "Czechoslovakian Wolfdog": (30,22,5,3,4), "Shetland Sheepdog": (9,8,4,5,2),
 "South Russian Ovcharka": (50,45,3,2,5), "Affenpinscher": (4,4,3,3,4), "Bernese Mountain Dog": (45,40,3,4,2),
 "Great Swiss Mountain Dog": (60,50,3,3,3), "Dogue de Bordeaux": (55,48,2,2,4), "Bullmastiff": (55,48,2,2,4),
 "Dobermann": (40,35,4,5,2), "Italian Cane Corso": (48,42,3,3,3), "Ca de Bou (Majorca Mastiff)": (35,30,3,3,3),
 "Caucasian Shepherd Dog": (60,50,2,2,5), "Cane Corso": (48,42,3,3,3), "Leonberger": (65,52,3,3,3),
 "Mastiff (English Mastiff)": (80,70,2,2,3), "German Boxer": (32,27,4,3,3), "Great Dane": (70,55,3,3,3),
 "Newfoundland": (65,55,2,3,2), "Rottweiler": (55,42,3,4,3), "Russian Black Terrier": (55,45,3,3,3),
 "St. Bernard": (75,62,2,2,3), "Central Asian Shepherd Dog (Alabai)": (60,50,2,2,5), "Tibetan Mastiff": (65,52,2,1,5),
 "Miniature Pinscher": (4.5,4,5,3,4), "Miniature Schnauzer": (7,6,4,4,3), "Shar Pei": (24,20,2,2,5),
 "American Staffordshire Terrier": (30,25,4,3,3), "English Toy Terrier": (3.5,3,4,3,3), "Bedlington Terrier": (9,8,3,3,3),
 "Border Terrier": (6.5,5.5,4,4,3), "Bull Terrier": (28,24,4,2,4), "West Highland White Terrier": (8,7,4,3,4),
 "Jack Russell Terrier": (6.5,5.5,5,3,4), "Irish Terrier": (12,11,4,3,4), "Yorkshire Terrier": (3,2.7,4,3,3),
 "Kerry Blue Terrier": (17,15,4,3,4), "Norwich Terrier": (5.5,5,4,3,3), "Parson Russell Terrier": (7.5,6.5,5,3,4),
 "Skye Terrier": (11,10,3,3,4), "Scottish Terrier": (9.5,9,3,2,5), "Staffordshire Bull Terrier": (15,13,4,3,3),
 "Fox Terrier (Smooth, Wire)": (8,7.5,5,3,4), "Airedale Terrier": (25,21,4,3,4), "Japanese Terrier": (3.5,3,4,3,3),
 "Dachshund (Standard, Miniature, Rabbit; Smooth, Longhaired, Wirehaired)": (9,8,3,2,4), "Akita Inu": (40,32,3,2,5),
 "Alaskan Malamute": (38,34,5,2,5), "American Akita": (50,40,3,2,5), "Basenji": (11,9.5,5,2,5),
 "East Siberian Laika": (25,22,5,3,4), "Greenland Dog": (32,27,5,2,5), "Eurasier": (28,22,3,4,3),
 "West Siberian Laika": (22,19,5,3,4), "Icelandic Sheepdog": (14,12,4,4,3), "Korean Jindo": (20,17,4,2,5),
 "Norwegian Elkhound": (25,22,4,3,4), "Samoyed": (27,21,4,3,4), "Siberian Husky": (24,19,5,2,5),
 "Finnish Spitz": (13,10,4,3,4), "Chow Chow": (27,23,2,1,5), "Shiba Inu": (10,8,4,2,5),
 "American Raccoon Hound": (30,25,5,3,4), "English Foxhound": (32,29,5,2,4), "Basset Hound": (28,25,2,2,4),
 "Beagle": (12,10,5,3,4), "Bloodhound": (45,40,3,2,4), "Dalmatian": (27,23,5,3,3), "Borzoi": (45,35,4,2,4),
 "Russian Hound": (30,26,5,3,4), "Russian Piebald Hound": (28,25,5,3,4), "Foxhound": (32,29,5,2,4),
 "Estonian Hound": (17,15,4,3,3), "English Pointer": (28,24,5,4,3), "English Setter": (30,26,4,4,3),
 "Weimaraner": (32,27,5,4,3), "Irish Setter": (32,27,5,3,3), "German Shorthaired Pointer": (30,25,5,4,3),
 "German Wirehaired Pointer": (30,26,5,4,3), "Large Münsterländer": (28,25,4,4,3), "American Cocker Spaniel": (12.5,11,4,4,2),
 "English Cocker Spaniel": (14,13,4,4,2), "English Springer Spaniel": (23,20,5,4,2), "Golden Retriever": (32,28,4,5,1),
 "Labrador Retriever": (33,29,4,5,1), "Russian Hunting Spaniel*": (16,14,5,4,2), "Chesapeake Bay Retriever": (32,28,4,4,3),
 "Bolognese": (3.5,3,3,4,2), "Brussels Griffon": (4.5,4,3,3,3), "Cavalier King Charles Spaniel": (7,6.5,3,4,1),
 "Chinese Crested Dog": (5,4.5,3,3,2), "Italian Greyhound": (4.5,4,4,3,3), "Lhasa Apso": (7,6,3,2,4),
 "Maltese": (3.5,3,3,3,2), "Pug": (8,7,2,3,2), "Papillon": (3.5,3.2,4,5,2), "Pekingese": (5.5,5,2,2,4),
 "Pomeranian": (2.5,2.3,4,3,3), "Poodle (Standard, Medium, Miniature, Toy)": (10,8.5,4,5,2),
 "Russian Tsvetnaya Bolonka*": (3.5,3,3,4,2), "French Bulldog": (12.5,11,3,3,3), "Chihuahua": (2.3,2,3,2,4),
 "Shih Tzu": (6.5,5.5,2,2,3), "Japanese Chin": (3.5,3,2,3,3), "Afghan Hound": (27,23,4,1,5),
 "Greyhound": (33,28,3,3,3), "Irish Wolfhound": (60,50,3,3,2), "Saluki": (25,20,4,2,5), "Whippet": (15,12,4,3,3),
 "Hortaya Borzaya*": (30,26,4,2,4), "American Pit Bull Terrier": (25,20,5,3,3), "American Bulldog": (45,35,4,3,3),
 "Boerboel": (70,58,3,3,3), "Moscow Watchdog": (65,55,2,2,3), "Russian Toy": (2.5,2.2,4,3,3),
 "Khotosho (Buryat-Mongolian Dog)": (60,50,3,2,5),
}

# Породы из списка 80 пород MVP (ТЗ §9.1), отсутствующие в Dog-breeds.xlsx — добавляются отдельно.
EXTRA = [
 ("Английский бульдог","English Bulldog","Группа 2: Пинчеры, Шнауцеры, Молоссы",(24,22,2,2,4)),
 ("Миттельшнауцер","Standard Schnauzer","Группа 2: Пинчеры, Шнауцеры, Молоссы",(18,15,4,4,3)),
 ("Ризеншнауцер","Giant Schnauzer","Группа 2: Пинчеры, Шнауцеры, Молоссы",(40,35,4,4,3)),
 ("Бостон-терьер","Boston Terrier","Группа 9: Компаньоны",(9,8,4,4,2)),
 ("Керн-терьер","Cairn Terrier","Группа 3: Терьеры",(7,6.5,4,3,4)),
 ("Ягдтерьер","German Hunting Terrier","Группа 3: Терьеры",(9,8,5,3,4)),
 ("Кеесхонд","Keeshond","Группа 5: Шпицы",(19,17,4,4,2)),
 ("Миниатюрный бультерьер","Miniature Bull Terrier","Группа 3: Терьеры",(14,12,4,2,4)),
 ("Бретонский эпаньоль","Brittany Spaniel","Группа 7: Легавые",(17,15,5,4,2)),
 ("Русско-европейская лайка","Russo-European Laika","Группа 5: Шпицы",(23,20,5,3,4)),
 ("Пудель той","Toy Poodle","Группа 9: Компаньоны",(2.5,2.3,4,5,2)),
 ("Пудель карликовый","Miniature Poodle","Группа 9: Компаньоны",(5.5,5,4,5,2)),
 ("Такса карликовая","Miniature Dachshund","Группа 4: Таксы",(4.5,4,3,2,4)),
 ("Самоедская собака","Samoyed (alias)","Группа 5: Шпицы",None),  # уже есть — пропускается ниже
]
HUNTING = {"East Siberian Laika","West Siberian Laika","Russo-European Laika","Russian Hound","Russian Piebald Hound",
 "Russian Hunting Spaniel*","German Shorthaired Pointer","German Wirehaired Pointer","English Setter","Irish Setter",
 "German Hunting Terrier","Brittany Spaniel","Borzoi","Hortaya Borzaya*","Estonian Hound","Siberian Husky","Alaskan Malamute",
 "Samoyed"}

def size_class(m, f):
    med = (m + f) / 2
    if med <= 10: return "small"
    if med <= 25: return "medium"
    if med <= 40: return "large"
    return "giant"

def slugify(s):
    s = re.sub(r"[^a-z0-9]+", "-", s.lower().replace("*","")).strip("-")
    return s[:60]

def clean(s):
    if s is None: return None
    s = str(s).replace("\xa0", " ")
    s = re.sub(r"<br\s*/?>", "\n", s)
    s = re.sub(r"[*]", "", s)
    s = re.sub(r"🇷🇺|🇬🇧|🩺|🐾", "", s)
    return re.sub(r"[ \t]+", " ", s).strip()

def split_ru_en(s):
    """'🇷🇺 текст<br>🇬🇧 text' -> (ru, en)"""
    s = clean(s) or ""
    parts = [p.strip() for p in s.split("\n") if p.strip()]
    ru = parts[0] if parts else ""
    en = parts[1] if len(parts) > 1 else None
    return ru, en

# ---------- 1. Породы ----------
breeds, seen = [], set()
wb = openpyxl.load_workbook(SRC / "Dog-breeds.xlsx", data_only=True)
for grp, ru, en in wb["Лист1"].iter_rows(min_row=1, values_only=True):
    if not ru or ru == "Русское название" or not en: continue
    ru, en = clean(ru), clean(str(en))
    key = str(en).strip()
    raw_en = None
    for k in W:
        if k.replace("*", "") == key: raw_en = k
    if ru in ("Дворняжка", "Метис", "Дизайнерские породы"):
        continue  # «Метис / Дворняжка» добавляется отдельной записью (ТЗ §9.1)
    w = W.get(raw_en) if raw_en else None
    if not w:
        print("WARN: нет весов для", en); continue
    m, f, energy, train, indep = w
    slug = slugify(en.split("(")[0])
    if slug in seen: continue
    seen.add(slug)
    breeds.append(dict(slug=slug, nameRu=ru, nameEn=en, fciGroup=clean(grp) or "Вне FCI",
        sizeClass=size_class(m, f), adultWeightMaleMedian=m, adultWeightFemaleMedian=f,
        adultWeightMinKg=round(min(m, f) * 0.85, 1), adultWeightMaxKg=round(max(m, f) * 1.15, 1),
        energyLevel=energy, trainability=train, independence=indep,
        isHunting=raw_en in HUNTING, isPublished=True, curationWave=1))
for ru, en, grp, w in EXTRA:
    if not w: continue
    slug = slugify(en)
    if slug in seen: continue
    seen.add(slug)
    m, f, energy, train, indep = w
    breeds.append(dict(slug=slug, nameRu=ru, nameEn=en, fciGroup=grp, sizeClass=size_class(m, f),
        adultWeightMaleMedian=m, adultWeightFemaleMedian=f, adultWeightMinKg=round(min(m,f)*0.85,1),
        adultWeightMaxKg=round(max(m,f)*1.15,1), energyLevel=energy, trainability=train, independence=indep,
        isHunting=en in HUNTING, isPublished=True, curationWave=1))
# Метис / дворняжка — без породных норм, требует ожидаемого взрослого веса (ТЗ §2.2)
breeds.append(dict(slug="mixed", nameRu="Метис / Дворняжка", nameEn="Mixed breed / Mongrel", fciGroup="Вне классификации",
    sizeClass="medium", adultWeightMaleMedian=None, adultWeightFemaleMedian=None, adultWeightMinKg=None, adultWeightMaxKg=None,
    energyLevel=3, trainability=3, independence=3, isHunting=False, isPublished=True, curationWave=1, isMixed=True))

# Ручные сопоставления для групповых строк, которые не находятся по названию
OVERRIDES = {
 "кокер-спаниель / cocker spaniel": ["american-cocker-spaniel", "english-cocker-spaniel"],
 "кавказская": ["caucasian-shepherd-dog", "central-asian-shepherd-dog"],
 "питбуль": ["american-staffordshire-terrier", "american-pit-bull-terrier"],
}

def find_breeds(text):
    """Сопоставление строки 'Немецкий дог / Сенбернар' или 'Bulldog, French Bulldog' со slug пород."""
    t = (text or "").lower().replace("ё", "е")
    found = []
    for k, v in OVERRIDES.items():
        if t.startswith(k) or (k in t and len(k) < 12): found += v
    for b in breeds:
        ru = b["nameRu"].lower().replace("ё", "е").split("(")[0].strip()
        en = b["nameEn"].lower().split("(")[0].strip().replace("*", "")
        base_ru = ru.replace("ская собака", "").strip()
        if (len(base_ru) > 3 and base_ru in t) or (len(en) > 3 and re.search(r"\b" + re.escape(en) + r"\b", t)):
            found.append(b["slug"])
    return sorted(set(found))

# ---------- 2. Здоровье пород ----------
health, group_health = [], []
wb = openpyxl.load_workbook(SRC / "Health-features.xlsx", data_only=True)
cur_group = None
for a, b, c in wb["Лист1"].iter_rows(values_only=True):
    a = clean(a)
    if not a: continue
    if a.startswith("Группа") or a.startswith("Особые"):
        cur_group = a; continue
    if a.startswith("Общие риски группы"):
        group_health.append(dict(fciGroup=cur_group, risksRu=a.split(":", 1)[1].strip())); continue
    if a.startswith("Порода") or a == "Категория": continue
    slugs = find_breeds(a)
    if a.lower().startswith("дворняжка") or a.lower().startswith("метис"): slugs = ["mixed"]
    health.append(dict(title=a, breedSlugs=slugs, problemsRu=clean(b), adviceRu=clean(c), source="Health-features.xlsx"))

for f in sorted(x for x in SRC.glob("*.xlsx") if x.name not in ("Dog-breeds.xlsx", "Health-features.xlsx")):
    wb = openpyxl.load_workbook(f, data_only=True)
    for row in wb.worksheets[0].iter_rows(min_row=2, values_only=True):
        if not row[0]: continue
        name_ru, name_en = split_ru_en(row[0])
        dis_ru, dis_en = split_ru_en(row[1]); cons_ru, cons_en = split_ru_en(row[2]); foc_ru, foc_en = split_ru_en(row[3])
        slugs = find_breeds(name_ru + " " + (name_en or ""))
        if "метис" in name_ru.lower() or "дворн" in name_ru.lower(): slugs = ["mixed"]
        health.append(dict(title=f"{name_ru} / {name_en}", breedSlugs=slugs, problemsRu=dis_ru, problemsEn=dis_en,
            risksRu=cons_ru, risksEn=cons_en, adviceRu=foc_ru, adviceEn=foc_en, source=f.name))

# ---------- 3. Корма ----------
SIZE = {"мелкие":"small","миниатюрные":"small","средние":"medium","крупные":"large","гигантские":"giant","разные":"all"}
AGE = {"щенки":"puppy","взрослые":"adult","пожилые":"senior"}
foods = []
with open(SRC / "dog_foods_database.csv", encoding="utf-8-sig") as fh:
    for r in csv.DictReader(fh, delimiter=";"):
        try: kcal = float(r["Ккал/100г"])
        except (ValueError, TypeError): continue
        foods.append(dict(brand=r["Бренд"].strip(), name=r["Линейка"].strip(), flavor=r["Вкус"].strip(),
            breedSize=SIZE.get(r["Размер породы"].strip(), "all"), lifeStage=AGE.get(r["Возраст"].strip(), "adult"),
            foodType=r["Тип корма"].strip(), kcalPer100g=kcal,
            proteinPct=float(r["Белок %"] or 0), fatPct=float(r["Жир %"] or 0)))

for name, data in [("breeds", breeds), ("breed_health", health), ("group_health", group_health), ("foods", foods)]:
    (OUT / f"{name}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{name}: {len(data)} записей")
unmatched = [h["title"] for h in health if not h["breedSlugs"]]
print("Не сопоставлены с породой:", unmatched)
