// Объем анализируемой смеси для газоанализатора, л/ч (как в main/cars/services/protocol_docx/calculations.py
// и во вкладке «Расчет объема» шаблона «Таблица для техзаписи.xlsx»):
// площадь сечения выхлопной трубы π·d²/4 (d в метрах, π = 3,14) × скорость потока, м/с × 3600 × 1000.
const GAS_SAMPLE_PI = 3.14;

function parseNumber(value) {
    if (value === null || value === undefined) return null;

    const normalized = String(value).trim().replace(/\s/g, "").replace(",", ".");
    if (!normalized || normalized === "-") return null;

    const number = Number(normalized);
    return Number.isFinite(number) ? number : null;
}

export function calculateGasSampleVolumeValue(diameterMm, airFlowSpeedMs) {
    const diameter = parseNumber(diameterMm);
    const speed = parseNumber(airFlowSpeedMs);
    if (diameter === null || speed === null) return null;

    const diameterM = diameter / 1000;
    const areaM2 = (GAS_SAMPLE_PI * diameterM * diameterM) / 4;
    return speed * areaM2 * 3600 * 1000;
}

export function calculateGasSampleVolumeLPerH(diameterMm, airFlowSpeedMs) {
    const volume = calculateGasSampleVolumeValue(diameterMm, airFlowSpeedMs);
    return volume === null ? "" : String(Math.round(volume));
}
