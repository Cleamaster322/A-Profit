from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('cars', '0040_load_equipment_rules'),
    ]

    operations = [
        migrations.RenameField(
            model_name='equipment',
            old_name='only_with_glonass',
            new_name='exclude_without_glonass',
        ),
        migrations.AlterField(
            model_name='equipment',
            name='exclude_without_glonass',
            field=models.BooleanField(default=False, verbose_name='Не включать: нет кнопки ГЛОНАСС (УВЭОС)'),
        ),
    ]