"""
Таблица оборудования (СИ, ИО, ВО) для шаблонов протокола и техзаписи.

В шаблоне по одной строке-образцу на раздел с плейсхолдерами eq_name, eq_ranges, eq_accuracy,
eq_specs, eq_verification, eq_code; рендер (renderer.expand_equipment_tables) размножает её под
каждое оборудование. Протокол — только оборудование, не исключённое условиями (services/equipment_rules.py);
техзапись — всё используемое оборудование.
"""
from .equipment_rules import excluded_equipment_codes
from .equipment_verification import chosen_verifications, equipment_sort_key, format_verification


def format_equipment_code(equipment):
    if equipment.code_end:
        return f'№ {equipment.code}-\n№ {equipment.code_end}'
    return f'№ {equipment.code}'


def build_equipment_rows(protocol, apply_conditions=True):
    """Значения плейсхолдеров по видам: {'si': [...], 'io': [...], 'vo': [...]}, внутри — по номеру."""
    from ..models import Equipment

    verifications = {
        equipment.id: verification
        for equipment, verification, _ in chosen_verifications(protocol, allow_missing=True)
    }
    excluded = excluded_equipment_codes(protocol) if apply_conditions else set()
    items = sorted(
        (item for item in Equipment.objects.filter(is_active=True) if item.code not in excluded),
        key=equipment_sort_key,
    )
    rows = {}
    for item in items:
        rows.setdefault(item.kind, []).append({
            'eq_name': item.document_name or item.name,
            'eq_ranges': item.ranges,
            'eq_accuracy': item.accuracy,
            'eq_specs': item.specs,
            'eq_verification': format_verification(item, verifications.get(item.id)),
            'eq_code': format_equipment_code(item),
        })
    return rows
