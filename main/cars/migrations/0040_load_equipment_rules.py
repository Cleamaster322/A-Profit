"""Перенос прежних условий (были в коде) в чекбоксы оборудования."""
from django.db import migrations

# поле -> инв. № оборудования, для которого оно включается
RULES = {
    'exclude_petrol': ['СИ003'],
    'exclude_diesel': ['СИ005', 'СИ042'],
    'exclude_electric': ['СИ003', 'СИ005', 'СИ042', 'СИ014', 'СИ015', 'СИ034', 'СИ022', 'СИ043', 'ИО011'],
    'exclude_low_mileage': ['СИ003', 'СИ005', 'СИ042'],
    'exclude_foot_or_electric_parking_brake': ['ВО011'],
    'only_with_glonass': ['ВО081'],
}


def load_rules(apps, schema_editor):
    Equipment = apps.get_model('cars', 'Equipment')
    for field, codes in RULES.items():
        Equipment.objects.filter(code__in=codes).update(**{field: True})


class Migration(migrations.Migration):

    dependencies = [
        ('cars', '0039_equipment_exclusion_rules'),
    ]

    operations = [
        migrations.RunPython(load_rules, migrations.RunPython.noop),
    ]
