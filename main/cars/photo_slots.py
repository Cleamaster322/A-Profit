"""
Фотофиксация протокола: фиксированный набор фото по схеме
templates/НОВЫЕ/ФОТО для нового протокола ВЛАД.xlsx.

Порядок списка — порядок на сайте и в DOCX. group — после какого блока страницы
протокола показывается фото. Коды старых типов (vin_photo, front_view, stand_test_photo
и т. д.) сохранены, чтобы уже загруженные фото попали в свои слоты.
"""

AFTER_HEADER = 'after_header'
AFTER_ENGINE = 'after_engine'
AFTER_STEERING_TRANSMISSION = 'after_steering_transmission'
AFTER_GAS_TEST = 'after_gas_test'
AFTER_BRAKES = 'after_brakes'
AFTER_LIGHTS_GEOMETRY = 'after_lights_geometry'
AFTER_LIGHTS_MAIN = 'after_lights_main'
AFTER_MISC = 'after_misc'

# Порядок и названия — по схеме «Блок 1 / Блок 2 / Блок 3»; group — место фото на странице протокола.
# Четыре ракурса 3/4 сохраняют старые коды: front_view — спереди слева, right_view — спереди справа,
# left_view — сзади слева, rear_view — сзади справа.
PHOTO_SLOTS = [
    ('acceptance_photo', 'Приемка ТС', 'Эксперт с открытым капотом ТС', AFTER_HEADER),
    ('vin_photo', 'Идентификационный номер (VIN) или серийный (заводской) номер', '', AFTER_HEADER),
    ('nameplate_photo', 'Шилдик завода изготовителя', '', AFTER_HEADER),
    (
        'air_conditioner_photo',
        'Проверка состава кондиционера',
        'Бирка с № фреона. Если нет то эксперт с открытым капотом ТС',
        AFTER_HEADER,
    ),
    (
        'completeness_photo',
        'Проверка требований комплектности',
        'Эксперт поднимает крышку подпола в багажнике ТС',
        AFTER_HEADER,
    ),
    (
        'fire_safety_photo',
        'Проверка требований пожарной безопасности',
        'Эксперт в смотровой яме. Делаем фото днища ТС где бензобак',
        AFTER_HEADER,
    ),
    ('odometer_photo', 'Одометр', '', AFTER_HEADER),
    ('chassis_photo', 'Проверка ходовой части', 'Вид ТС снизу (перед авто)', AFTER_HEADER),
    ('tire_size_label_photo', 'Шилдик размер колес', '', AFTER_HEADER),
    (
        'tire_marking_photo',
        'Маркировка шин',
        'Фото маркировки размера шины (только размер)',
        AFTER_HEADER,
    ),
    (
        'external_projections_photo',
        'Проверка травмобезопасности наружных выступов',
        'Эксперт катает Шар 100 мм в районе бампера ТС',
        AFTER_HEADER,
    ),
    (
        'steering_injury_photo',
        'Проверка травмобезопасности рулевого управления',
        'Эксперт на сидении, руки на руле ТС в одежде с длинными рукавами',
        AFTER_HEADER,
    ),
    ('anti_theft_photo', 'Проверка противоугонных устройств', 'Руки эксперта на руле ТС', AFTER_HEADER),
    ('seats_photo', 'Проверка сидений', 'Ручка регулировки сиденья ТС с рукой эксперта', AFTER_HEADER),
    (
        'door_locks_photo',
        'Проверка замков дверей',
        'Эксперт на сидении толкает дверь наружу, динамометр на панели ТС',
        AFTER_HEADER,
    ),
    (
        'glass_transmission_photo',
        'Измерение светопропускания стекла',
        'Эксперт замеряет Тоником светопропускание стекла',
        AFTER_LIGHTS_GEOMETRY,
    ),
    (
        'seat_belts_photo',
        'Проверка ремней безопасности',
        'Эксперт пристегивается ремнем безопасности',
        AFTER_ENGINE,
    ),
    (
        'interior_injury_photo',
        'Проверка травмобезопасности внутреннего оборудования',
        'Эксперт катает Шар 165 мм внутри салона ТС по потолку',
        AFTER_STEERING_TRANSMISSION,
    ),
    (
        'steering_suspension_photo',
        'Проверка рулевого управления и подвески',
        'Эксперт выставляет люфтометр перед ТС',
        AFTER_STEERING_TRANSMISSION,
    ),
    (
        'steering_backlash_photo',
        'Измерение суммарного люфта в рулевом управлении',
        'Эксперт на сидении, ИСЛ-М на руле ТС',
        AFTER_STEERING_TRANSMISSION,
    ),
    (
        'emergency_call_photo',
        'Проверка УВЭОС',
        'Если есть Глонасс. Фото эксперта нажимающего кнопку',
        AFTER_STEERING_TRANSMISSION,
    ),
    (
        'stand_test_photo',
        'Испытания на тормозном стенде',
        'Вид спереди. ТС передними колесами на тормозном стенде',
        AFTER_STEERING_TRANSMISSION,
    ),
    (
        'gas_test_photo',
        'Измерение параметров отработавших газов',
        'Зонд в выхлопной трубе ТС, на фоне тумбочка с прибором',
        AFTER_GAS_TEST,
    ),
    ('noise_test_photo', 'Измерение уровня шума', 'ТС с шумомером + шаблон', AFTER_BRAKES),
    ('front_view', '3/4 Спереди слева', '', AFTER_MISC),
    ('right_view', '3/4 Спереди справа', '', AFTER_MISC),
    ('left_view', '3/4 Сзади слева', '', AFTER_MISC),
    ('rear_view', '3/4 Сзади справа', '', AFTER_MISC),
    (
        'headlight_intensity_photo',
        'Измерение силы света фар',
        'Эксперт возле ИПФ, на ТС включены фары',
        AFTER_LIGHTS_MAIN,
    ),
    (
        'dimensions_photo',
        'Измерение габаритов ТС',
        'Эксперт держит строительный уровень (2м) на крыше ТС',
        AFTER_MISC,
    ),
    (
        'speed_photo',
        'Измерение скорости ТС',
        'Эксперт устанавливает ИСД на ТС на площадке ОП-1',
        AFTER_MISC,
    ),
]

PHOTO_SLOT_CODES = [code for code, _, _, _ in PHOTO_SLOTS]
PHOTO_SLOT_TITLES = {code: title for code, title, _, _ in PHOTO_SLOTS}
PHOTO_SLOT_ORDER = {code: index for index, code in enumerate(PHOTO_SLOT_CODES)}

# Дополнительные фото для оператора (нюансы машины): любое количество, у каждого свое название.
# В протокол и другие документы НЕ попадают.
EXTRA_PHOTO_TYPE = 'extra'
EXTRA_PHOTO_TITLE_MAX_LENGTH = 150
PHOTO_TYPE_CHOICES = [(code, title) for code, title, _, _ in PHOTO_SLOTS] + [
    (EXTRA_PHOTO_TYPE, 'Дополнительное фото'),
]


def slot_photos(protocol):
    """Фото протокола из схемы в порядке слотов; старые типы («Другое» и т. п.) отбрасываются."""
    photos = protocol.photos.filter(photo_type__in=PHOTO_SLOT_CODES)
    return sorted(photos, key=lambda photo: (PHOTO_SLOT_ORDER[photo.photo_type], photo.id))


def extra_photos(protocol):
    return list(protocol.photos.filter(photo_type=EXTRA_PHOTO_TYPE).order_by('created_at', 'id'))


def photo_slots_payload():
    return [
        {'photo_type': code, 'title': title, 'description': description, 'group': group}
        for code, title, description, group in PHOTO_SLOTS
    ]
