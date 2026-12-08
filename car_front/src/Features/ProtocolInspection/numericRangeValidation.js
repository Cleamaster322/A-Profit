// Диапазоны по «Таблица диапазоны.xlsx» (templates/). Поля, которые в протоколе записаны
// статично (частота сети, ближний свет, указатели поворота, габариты, основной стоп-сигнал),
// и масса Drom не проверяются. Те же правила — в main/cars/numeric_validation.py.
import {isPetrolLikeVehicle} from "./electricVehicleFields.js";
import {calculateGasSampleVolumeValue} from "./gasSampleCalculations.js";

const NUMERIC_RANGE_RULES = {
    ambient_temp_c: {min: 19, max: 21, label: "Температура окружающей среды", unit: "°C"},
    ambient_humidity_pct: {min: 48, max: 66, label: "Относительная влажность", unit: "%"},
    atmospheric_pressure_kpa: {min: 93, max: 104, label: "Атмосферное давление", unit: "кПа"},
    road_ambient_temp_c: {min: -25, max: 40, label: "Температура окружающей среды на дороге", unit: "°C"},
    road_ambient_humidity_pct: {min: 15, max: 95, label: "Относительная влажность на дороге", unit: "%"},
    voltage_phase_a_zero: {min: 187, max: 242, label: "Фаза A–N", unit: "В"},
    voltage_phase_b_zero: {min: 187, max: 242, label: "Фаза B–N", unit: "В"},
    voltage_phase_c_zero: {min: 187, max: 242, label: "Фаза C–N", unit: "В"},
    voltage_phase_ab: {min: 332, max: 418, label: "Фаза A–B", unit: "В"},
    voltage_phase_bc: {min: 332, max: 418, label: "Фаза B–C", unit: "В"},
    voltage_phase_ac: {min: 332, max: 418, label: "Фаза A–C", unit: "В"},
    steering_backlash_deg: {min: 0, max: 9.5, label: "Люфт в рулевом управлении", unit: "°"},
    glass_transparency_right_pct: {min: 72, max: 95, label: "Светопропускание правого стекла", unit: "%"},
    glass_transparency_left_pct: {min: 72, max: 95, label: "Светопропускание левого стекла", unit: "%"},
    glass_transparency_windshield_pct: {min: 72, max: 95, label: "Светопропускание ветрового стекла", unit: "%"},
    service_brake_control_force_axle1_n: {min: 0, max: 465, label: "Усилие на органе рабочей тормозной системы, ось 1", unit: "Н"},
    service_brake_control_force_axle2_n: {min: 0, max: 465, label: "Усилие на органе рабочей тормозной системы, ось 2", unit: "Н"},
    service_brake_front_left_kn: {min: 0, max: 30, label: "Тормозная сила переднего левого колеса", unit: "кН"},
    service_brake_front_right_kn: {min: 0, max: 30, label: "Тормозная сила переднего правого колеса", unit: "кН"},
    service_brake_rear_left_kn: {min: 0, max: 30, label: "Тормозная сила заднего левого колеса", unit: "кН"},
    service_brake_rear_right_kn: {min: 0, max: 30, label: "Тормозная сила заднего правого колеса", unit: "кН"},
    parking_brake_left_kn: {min: 0, max: 30, label: "Тормозная сила стояночной системы, левое колесо", unit: "кН"},
    parking_brake_right_kn: {min: 0, max: 30, label: "Тормозная сила стояночной системы, правое колесо", unit: "кН"},
    low_beam_upper_point_mm: {min: 501, max: 1199, label: "Фара ближнего света по высоте вверх", unit: "мм"},
    low_beam_lower_point_mm: {min: 501, max: 1199, label: "Фара ближнего света по высоте вниз", unit: "мм"},
    fog_light_left_distance_mm: {min: 0, max: 399, label: "Передние противотуманные фары по ширине, левая", unit: "мм"},
    fog_light_right_distance_mm: {min: 0, max: 399, label: "Передние противотуманные фары по ширине, правая", unit: "мм"},
    fog_light_upper_point_mm: {min: 251, max: 799, label: "Передние противотуманные фары по высоте вверх", unit: "мм"},
    fog_light_lower_point_mm: {min: 251, max: 799, label: "Передние противотуманные фары по высоте вниз", unit: "мм"},
    left_34v_cd: {min: 100, max: 642, label: "Сила света фар 34′, левая", unit: "кд"},
    right_34v_cd: {min: 100, max: 642, label: "Сила света фар 34′, правая", unit: "кд"},
    left_52h_cd: {min: 1900, max: 110000, label: "Сила света фар 52′, левая", unit: "кд"},
    right_52h_cd: {min: 1900, max: 110000, label: "Сила света фар 52′, правая", unit: "кд"},
    left_high_beam_cd: {min: 5000, max: 112000, label: "Сила света фары дальнего света, левая", unit: "кд"},
    right_high_beam_cd: {min: 5000, max: 112000, label: "Сила света фары дальнего света, правая", unit: "кд"},
    bumper_to_body_distance_mm: {min: 0, max: 19, label: "Расстояние от края бампера до кузова", unit: "мм"},
    sun_strip_width_mm: {min: 0, max: 139, label: "Ширина светозащитной полосы", unit: "мм"},
    speed_by_speedometer_kmh: {min: 20, max: 25, allowedValues: [20, 25], label: "Скорость по спидометру", unit: "км/ч"},
    exhaust_noise_constant_db: {min: 0, max: 94, label: "Шум на постоянных оборотах", unit: "дБА"},
    exhaust_noise_deceleration_db: {min: 0, max: 94, label: "Шум при замедлении", unit: "дБА"},
    co_min_pct: {min: 0, max: 0.29, label: "CO на минимальных оборотах", unit: "%"},
    co_max_pct: {min: 0, max: 0.19, label: "CO на повышенных оборотах", unit: "%"},
    light_absorption_1: {min: 0, max: 1.5, label: "Дымность, замер 1", unit: "м⁻¹"},
    light_absorption_2: {min: 0, max: 1.5, label: "Дымность, замер 2", unit: "м⁻¹"},
    light_absorption_3: {min: 0, max: 1.5, label: "Дымность, замер 3", unit: "м⁻¹"},
    light_absorption_4: {min: 0, max: 1.5, label: "Дымность, замер 4", unit: "м⁻¹"},
    light_absorption_5: {min: 0, max: 1.5, label: "Дымность, замер 5", unit: "м⁻¹"},
    light_absorption_6: {min: 0, max: 1.5, label: "Дымность, замер 6", unit: "м⁻¹"},
    protruding_elements_doors_mm: {min: 0, max: 39, label: "Выступание ручек дверей и багажника", unit: "мм"},
    protruding_elements_front_left_mm: {min: 0, max: 39, label: "Выступание ручки передней левой двери", unit: "мм"},
    protruding_elements_front_right_mm: {min: 0, max: 39, label: "Выступание ручки передней правой двери", unit: "мм"},
    protruding_elements_rear_left_mm: {min: 0, max: 39, label: "Выступание ручки задней левой двери", unit: "мм"},
    protruding_elements_rear_right_mm: {min: 0, max: 39, label: "Выступание ручки задней правой двери", unit: "мм"},
    protruding_elements_trunk_mm: {min: 0, max: 39, label: "Выступание ручки багажника", unit: "мм"},
    protruding_elements_other_mm: {min: 0, max: 29, label: "Выступание остальных элементов", unit: "мм"},
    exhaust_pipe_protrusion_mm: {
        min: 0,
        label: "Выступание глушителя за вертикальную проекцию пола",
        unit: "мм",
        integer: true,
    },
    vehicle_length_mm: {min: 0, max: 8148, label: "Длина транспортного средства", unit: "мм"},
    vehicle_width_mm: {min: 0, max: 4499, label: "Ширина транспортного средства", unit: "мм"},
    vehicle_height_mm: {min: 0, max: 2799, label: "Высота транспортного средства", unit: "мм"},
    axle1_load_kg: {min: 0, max: 3500, label: "Нагрузка на ось 1 при взвешивании на весах", unit: "кг"},
    axle2_load_kg: {min: 0, max: 3500, label: "Нагрузка на ось 2 при взвешивании на весах", unit: "кг"},
    high_beam_count: {min: 2, max: 4, allowedValues: [2, 4], label: "Фара дальнего света", unit: "шт."},
    front_fog_count: {min: 0, max: 2, allowedValues: [0, 2], label: "Передние противотуманные фары", unit: "шт."},
    reverse_light_count: {min: 1, max: 2, allowedValues: [1, 2], label: "Фонарь заднего хода", unit: "шт."},
    additional_brake_signal_count: {min: 1, max: 2, allowedValues: [1, 2], label: "Дополнительный сигнал торможения", unit: "шт."},
    rear_fog_count: {min: 0, max: 2, allowedValues: [0, 1, 2], label: "Задние противотуманные фонари", unit: "шт."},
    plate_light_count: {min: 1, max: 2, allowedValues: [1, 2], label: "Фонарь освещения заднего номера", unit: "шт."},
    daytime_running_light_count: {min: 0, max: 2, allowedValues: [0, 2], label: "Дневные ходовые огни", unit: "шт."},
    parking_light_count: {min: 0, max: 2, allowedValues: [0, 2], label: "Передние стояночные огни", unit: "шт."},
    rear_parking_light_count: {min: 0, max: 2, allowedValues: [0, 2], label: "Задние стояночные огни", unit: "шт."},
    adaptive_front_lighting_count: {min: 0, max: 2, allowedValues: [0, 2], label: "Адаптивная система переднего освещения", unit: "шт."},
    brake_signal_left_distance_mm: {min: 0, max: 399, label: "Основной сигнал торможения, левый по ширине", unit: "мм"},
    brake_signal_right_distance_mm: {min: 0, max: 399, label: "Основной сигнал торможения, правый по ширине", unit: "мм"},
    brake_signal_upper_point_mm: {min: 351, max: 1499, label: "Основной сигнал торможения, верхняя точка", unit: "мм"},
    brake_signal_lower_point_mm: {min: 351, max: 1499, label: "Основной сигнал торможения, нижняя точка", unit: "мм"},
    additional_brake_signal_from_support_surface_mm: {min: 851, max: 2799, label: "Дополнительный сигнал торможения от опорной поверхности", unit: "мм"},
    additional_brake_signal_from_glass_edge_mm: {min: 0, max: 149, label: "Дополнительный сигнал торможения от края стекла", unit: "мм"},
    additional_brake_signal_optical_center_shift_mm: {min: 0, max: 149, label: "Смещение центра дополнительного сигнала торможения", unit: "мм"},
    rear_fog_upper_point_mm: {min: 251, max: 999, label: "Задние противотуманные фонари, верхняя точка", unit: "мм"},
    rear_fog_lower_point_mm: {min: 251, max: 999, label: "Задние противотуманные фонари, нижняя точка", unit: "мм"},
    bumper_to_body_distance_front_right_mm: {min: 0, max: 20, label: "Расстояние от бампера до кузова спереди справа", unit: "мм"},
    bumper_to_body_distance_front_left_mm: {min: 0, max: 20, label: "Расстояние от бампера до кузова спереди слева", unit: "мм"},
    bumper_to_body_distance_rear_right_mm: {min: 0, max: 20, label: "Расстояние от бампера до кузова сзади справа", unit: "мм"},
    bumper_to_body_distance_rear_left_mm: {min: 0, max: 20, label: "Расстояние от бампера до кузова сзади слева", unit: "мм"},
    exhaust_pipe_diameter_mm: {min: 0, max: 150, label: "Диаметр выхлопной трубы", unit: "мм"},
    exhaust_air_flow_speed_ms: {min: 0.5, max: 20, label: "Скорость потока воздуха", unit: "м/с"},
    turn_signal_frequency_hz: {min: 1.4, max: 1.6, allowedValues: [1.4, 1.5, 1.6], label: "Частота указателей поворота", unit: "Гц"},
    turn_signal_frequency_per_min: {min: 84, max: 96, allowedValues: [84, 90, 96], label: "Частота указателей поворота", unit: "проблесков/мин"},
};

const TIRE_DEPTH_FIELDS = new Set([
    "tire_depth_fl_mm",
    "tire_depth_fr_mm",
    "tire_depth_rl_mm",
    "tire_depth_rr_mm",
]);

const UPPER_LOWER_MEASUREMENT_PAIRS = [
    {upper: "low_beam_upper_point_mm", lower: "low_beam_lower_point_mm", label: "Фара ближнего света"},
    {upper: "fog_light_upper_point_mm", lower: "fog_light_lower_point_mm", label: "Передние противотуманные фары"},
    {upper: "brake_signal_upper_point_mm", lower: "brake_signal_lower_point_mm", label: "Сигналы торможения"},
    {upper: "rear_fog_upper_point_mm", lower: "rear_fog_lower_point_mm", label: "Задние противотуманные фонари"},
];

function getNumericRule(fieldName, form) {
    if (TIRE_DEPTH_FIELDS.has(fieldName)) {
        if (form.tire_season === "summer") {
            return {min: 1.7, max: 10, label: "Глубина протектора летней шины", unit: "мм"};
        }
        if (form.tire_season === "winter") {
            return {min: 4.1, max: 10, label: "Глубина протектора зимней шины", unit: "мм"};
        }
        return null;
    }

    if (fieldName === "axle_1_brake_difference_pct") {
        return {min: 0, max: 14, label: "Относительная разность тормозных сил колес оси 1", unit: "%"};
    }

    if (fieldName === "axle_2_brake_difference_pct") {
        return {min: 0, max: 14, label: "Относительная разность тормозных сил колес оси 2", unit: "%"};
    }

    if (fieldName === "parking_brake_control_force_n") {
        if (form.parking_brake_type === "mechanical_hand") {
            return {min: 0, max: 373, label: "Усилие на ручном органе стояночной тормозной системы", unit: "Н"};
        }
        if (form.parking_brake_type === "mechanical_pedal") {
            return {min: 0, max: 465, label: "Усилие на ножном органе стояночной тормозной системы", unit: "Н"};
        }
        return null;
    }

    return NUMERIC_RANGE_RULES[fieldName] ?? null;
}

function parseNumericValue(rawValue) {
    if (rawValue === null || rawValue === undefined) return null;
    const text = String(rawValue).trim();
    if (!text || text === "-") return null;
    const normalized = text.replace(/\s/g, "").replace(",", ".");
    const value = Number(normalized);
    return Number.isFinite(value) ? value : Number.NaN;
}

function formatBound(value) {
    return String(value).replace(".", ",");
}

export function getNumericRangeError(fieldName, form) {
    const rule = getNumericRule(fieldName, form);
    if (!rule) return "";

    const rawValue = form[fieldName];
    const value = parseNumericValue(rawValue);
    if (value === null) return "";

    const hasMaximum = Number.isFinite(rule.max);
    const range = hasMaximum
        ? `от ${formatBound(rule.min)} до ${formatBound(rule.max)} ${rule.unit}`
        : `не менее ${formatBound(rule.min)} ${rule.unit}`;
    if (!Number.isFinite(value)) {
        return `${rule.label}: введите число; допустимый диапазон ${range}.`;
    }
    const allowedValues = rule.allowedValues;
    const rawText = String(rawValue).trim();
    if (rule.integer && (!Number.isInteger(value) || !/^-?\d+$/.test(rawText))) {
        return `${rule.label}: введите целое число ${rule.unit}.`;
    }
    if (value < rule.min || (hasMaximum && value > rule.max) || (allowedValues && !allowedValues.includes(value))) {
        const allowedText = allowedValues
            ? ` Допустимые варианты: ${allowedValues.map(formatBound).join(" или ")}.`
            : "";
        return `${rule.label}: допустимый диапазон ${range}.${allowedText}`;
    }
    return "";
}

function getUpperLowerOrderError(fieldName, form) {
    const pair = UPPER_LOWER_MEASUREMENT_PAIRS.find(
        ({upper, lower}) => fieldName === upper || fieldName === lower,
    );
    if (!pair) return "";

    const upperValue = parseNumericValue(form[pair.upper]);
    const lowerValue = parseNumericValue(form[pair.lower]);
    if (!Number.isFinite(upperValue) || !Number.isFinite(lowerValue) || upperValue > lowerValue) {
        return "";
    }

    return `${pair.label}: верхнее значение должно быть больше нижнего.`;
}

function getGasSampleVolumeError(form) {
    if (!isPetrolLikeVehicle(form)) return "";

    const volume = calculateGasSampleVolumeValue(
        form.exhaust_pipe_diameter_mm,
        form.exhaust_air_flow_speed_ms,
    );
    if (volume === null || volume >= 60) return "";

    return "Расчетный объем анализируемой смеси должен быть не менее 60 л/ч.";
}

export function getNumericFieldError(fieldName, form) {
    const gasVolumeError = ["exhaust_pipe_diameter_mm", "exhaust_air_flow_speed_ms"].includes(fieldName)
        ? getGasSampleVolumeError(form)
        : "";
    return getNumericRangeError(fieldName, form) || gasVolumeError || getUpperLowerOrderError(fieldName, form);
}

export function validateProtocolNumericRanges(form) {
    const errors = [];
    for (const fieldName of Object.keys(NUMERIC_RANGE_RULES)) {
        const message = getNumericRangeError(fieldName, form);
        if (message) errors.push({fieldName, message});
    }
    for (const fieldName of TIRE_DEPTH_FIELDS) {
        const message = getNumericRangeError(fieldName, form);
        if (message) errors.push({fieldName, message});
    }
    for (const pair of UPPER_LOWER_MEASUREMENT_PAIRS) {
        const message = getUpperLowerOrderError(pair.upper, form);
        if (message) errors.push({fieldName: pair.upper, message});
    }
    const gasVolumeError = getGasSampleVolumeError(form);
    if (gasVolumeError) {
        errors.push({fieldName: "exhaust_air_flow_speed_ms", message: gasVolumeError});
    }
    const actual = parseNumericValue(form.actual_speed_kmh);
    const speedometer = parseNumericValue(form.speed_by_speedometer_kmh);
    if (actual !== null && speedometer !== null && Number.isFinite(actual) && Number.isFinite(speedometer) && actual >= speedometer) {
        errors.push({
            fieldName: "actual_speed_kmh",
            message: "Фактическая скорость должна быть меньше скорости по спидометру.",
        });
    }
    return errors;
}
