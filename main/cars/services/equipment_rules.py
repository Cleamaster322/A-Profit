"""Условия исключения оборудования из списка протокола: хранятся в самом оборудовании (админка)."""
from decimal import Decimal

PETROL_FUELS = {'petrol', 'hybrid_petrol'}
DIESEL_FUELS = {'diesel', 'hybrid_diesel'}
LOW_MILEAGE_KM = 3000
NON_HAND_BRAKE_TYPES = {'mechanical_pedal', 'electric'}


def excluded_equipment_codes(protocol):
    """Инв. № оборудования, которое по условиям протокола в список не включается."""
    from ..models import Equipment, ProtocolBrake, ProtocolMeasurement

    measurement = ProtocolMeasurement.objects.filter(protocol=protocol).first()
    brake = ProtocolBrake.objects.filter(protocol=protocol).first()

    fuel_type = getattr(measurement, 'fuel_type', None)
    mileage = getattr(measurement, 'mileage_km', None)
    active = {
        'exclude_petrol': fuel_type in PETROL_FUELS,
        'exclude_diesel': fuel_type in DIESEL_FUELS,
        'exclude_electric': fuel_type == 'electric',
        'exclude_low_mileage': mileage is not None and Decimal(str(mileage)) < LOW_MILEAGE_KM,
        'exclude_foot_or_electric_parking_brake': getattr(brake, 'parking_brake_type', None) in NON_HAND_BRAKE_TYPES,
    }
    has_glonass = getattr(measurement, 'glonass_button_present', None) is True

    excluded = set()
    for equipment in Equipment.objects.all():
        if any(getattr(equipment, field) for field, is_on in active.items() if is_on):
            excluded.add(equipment.code)
        elif equipment.exclude_without_glonass and not has_glonass:
            excluded.add(equipment.code)
    return excluded
