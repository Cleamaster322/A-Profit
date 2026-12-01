from django.db import migrations, models
from django.db.models import F


def copy_legacy_measurements(apps, schema_editor):
    ProtocolMeasurement = apps.get_model("cars", "ProtocolMeasurement")
    ProtocolMeasurement.objects.filter(
        bumper_to_body_distance_mm__isnull=False
    ).update(
        bumper_to_body_distance_front_right_mm=F("bumper_to_body_distance_mm"),
        bumper_to_body_distance_front_left_mm=F("bumper_to_body_distance_mm"),
        bumper_to_body_distance_rear_right_mm=F("bumper_to_body_distance_mm"),
        bumper_to_body_distance_rear_left_mm=F("bumper_to_body_distance_mm"),
    )
    ProtocolMeasurement.objects.filter(
        protruding_elements_doors_mm__isnull=False
    ).update(
        protruding_elements_front_left_mm=F("protruding_elements_doors_mm"),
        protruding_elements_front_right_mm=F("protruding_elements_doors_mm"),
        protruding_elements_rear_left_mm=F("protruding_elements_doors_mm"),
        protruding_elements_rear_right_mm=F("protruding_elements_doors_mm"),
        protruding_elements_trunk_mm=F("protruding_elements_doors_mm"),
    )


class Migration(migrations.Migration):

    dependencies = [
        ("cars", "0034_emblems_and_gas_sample_volume"),
    ]

    operations = [
        migrations.AddField(
            model_name="protocolmeasurement",
            name="bumper_to_body_distance_front_right_mm",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name="protocolmeasurement",
            name="bumper_to_body_distance_front_left_mm",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name="protocolmeasurement",
            name="bumper_to_body_distance_rear_right_mm",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name="protocolmeasurement",
            name="bumper_to_body_distance_rear_left_mm",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name="protocolmeasurement",
            name="protruding_elements_front_left_mm",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name="protocolmeasurement",
            name="protruding_elements_front_right_mm",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name="protocolmeasurement",
            name="protruding_elements_rear_left_mm",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name="protocolmeasurement",
            name="protruding_elements_rear_right_mm",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.AddField(
            model_name="protocolmeasurement",
            name="protruding_elements_trunk_mm",
            field=models.DecimalField(blank=True, decimal_places=2, max_digits=10, null=True),
        ),
        migrations.RunPython(copy_legacy_measurements, migrations.RunPython.noop),
    ]
