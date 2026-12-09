"""
Перенос описания оборудования (диапазон, погрешность, характеристики, назначение) из таблицы
protocol_template_v2.docx в БД и добавление вспомогательного оборудования (ВО).
Поверки не трогаем. СИ, которых нет в таблице шаблона, помечаются неиспользуемыми.
"""
from django.db import migrations

from ._equipment_template_data import EQUIPMENT_ROWS

VO_SORT_START = 100


def load_equipment_catalog(apps, schema_editor):
    Equipment = apps.get_model('cars', 'Equipment')
    template_codes = set()

    for index, row in enumerate(EQUIPMENT_ROWS):
        template_codes.add(row['code'])
        defaults = {
            'code_end': row['code_end'],
            'document_name': row['document_name'],
            'ranges': row.get('ranges', ''),
            'accuracy': row.get('accuracy', ''),
            'specs': row.get('specs', ''),
            'is_active': True,
        }
        if row['kind'] == 'vo':
            defaults.update(
                kind='vo',
                name=' '.join(row['document_name'].split())[:255],
                sort_order=VO_SORT_START + index,
            )
        equipment, created = Equipment.objects.get_or_create(code=row['code'], defaults={
            **defaults,
            'kind': row['kind'],
            'name': ' '.join(row['document_name'].split())[:255],
            'sort_order': VO_SORT_START + index,
        })
        if not created:
            for field, value in defaults.items():
                setattr(equipment, field, value)
            equipment.save()

    Equipment.objects.exclude(code__in=template_codes).update(is_active=False)


class Migration(migrations.Migration):

    dependencies = [
        ('cars', '0037_equipment_catalog_fields'),
    ]

    operations = [
        migrations.RunPython(load_equipment_catalog, migrations.RunPython.noop),
    ]
