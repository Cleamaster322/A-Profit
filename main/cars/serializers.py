from decimal import Decimal, ROUND_HALF_UP
from uuid import uuid4

from rest_framework import serializers
from django.contrib.auth.models import User, Group
from django.conf import settings
from django.db import transaction
from django.urls import reverse
from django.utils import timezone

from .employee_names import (
    format_employee_full_name,
    format_employee_short_name,
    get_employee_middle_name,
)
from .photo_slots import EXTRA_PHOTO_TYPE, PHOTO_SLOT_TITLES, extra_photos, slot_photos
from .services.equipment_verification import normalize_verification_number, verification_end_date
from .services.protocol_docx.calculations import (
    calc_axle_mass_range_kg,
    calc_drom_full_mass_kg,
    format_mass_kg,
)
from .models import (
    Brand,
    Model,
    Generation,
    Configuration,
    CarData,
    EquipmentVerification,
    EmployeeProfile,
    Protocol,
    ProtocolMeasurement,
    ProtocolBrake,
    ProtocolLight,
    ProtocolPhoto,
    ProtocolTestCondition,
    ProtocolRoadCondition,
    ProtocolPowerSupply,
)
from .numeric_validation import (
    BRAKE_RANGES,
    CONDITION_RANGES,
    MEASUREMENT_RANGES,
    NON_HEADLIGHT_LIGHT_COUNT_RANGES,
    NON_HEADLIGHT_LIGHT_RANGES,
    POWER_SUPPLY_RANGES,
    validate_numeric_ranges,
    tire_depth_rule,
)
from .services.protocol_docx.calculations import calc_gas_sample_volume_l_per_h


# =========================
# Общие helpers
# =========================

def normalize_body_mark_value(value):
    """
    Преобразует японскую маркировку кузова в код кузова для протокола.

    Примеры:
    5BA-B43W  -> B43W
    CBA-TD54W -> TD54W
    DBA-Z12   -> Z12
    B43W      -> B43W
    """
    if not value:
        return None

    value = str(value).strip()

    if '-' in value:
        return value.split('-')[-1].strip()

    return value


class DashFieldsSerializerMixin:
    """
    Общая проверка dash_fields для блоков протокола.

    dash_fields хранит имена полей, где пользователь явно поставил "-".

    Логика:
    - значение самого поля сохраняется как NULL;
    - имя поля добавляется в dash_fields;
    - при повторной загрузке frontend видит NULL + имя в dash_fields и показывает "-";
    - если NULL есть, но имени в dash_fields нет, frontend показывает пустую строку.
    """

    def validate_dash_fields(self, value):
        if value in (None, ''):
            return []

        if not isinstance(value, list):
            raise serializers.ValidationError(
                'dash_fields должен быть списком строк'
            )

        cleaned = []

        for item in value:
            if not isinstance(item, str):
                raise serializers.ValidationError(
                    'Каждое значение в dash_fields должно быть строкой'
                )

            field_name = item.strip()

            if field_name and field_name not in cleaned:
                cleaned.append(field_name)

        return cleaned


class NumericRangeValidationMixin:
    numeric_range_rules = {}

    def get_numeric_range_rules(self, attrs):
        return dict(self.numeric_range_rules)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        validate_numeric_ranges(self, attrs, self.get_numeric_range_rules(attrs))
        return attrs


# =========================
# Справочник автомобилей
# =========================

class BrandSerializer(serializers.ModelSerializer):
    class Meta:
        model = Brand
        fields = '__all__'


class ModelSerializer(serializers.ModelSerializer):
    class Meta:
        model = Model
        fields = '__all__'


class GenerationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Generation
        fields = '__all__'


class GenerationCardSerializer(serializers.ModelSerializer):
    image_url = serializers.SerializerMethodField()

    class Meta:
        model = Generation
        fields = [
            'id',
            'model',
            'name',
            'link',
            'body_code',
            'region',
            'body_type',
            'is_hybrid',
            'generation_num',
            'restyling_num',
            'date_start',
            'date_end',
            'image_path',
            'image_url',
        ]

    def normalize_image_path(self, value):
        if not value:
            return None

        value = str(value).strip().replace("\\", "/")

        if value.startswith("http://") or value.startswith("https://"):
            return value

        if "/main/media/" in value:
            value = value.split("/main/media/", 1)[1]
        elif value.startswith("main/media/"):
            value = value.replace("main/media/", "", 1)
        elif value.startswith("/main/media/"):
            value = value.replace("/main/media/", "", 1)
        elif "/media/" in value:
            value = value.split("/media/", 1)[1]

        return value.lstrip("/")

    def get_image_url(self, obj):
        if not obj.image_path:
            return None

        normalized_path = self.normalize_image_path(obj.image_path)

        if not normalized_path:
            return None

        if normalized_path.startswith("http://") or normalized_path.startswith("https://"):
            return normalized_path

        url = f"{settings.MEDIA_URL.rstrip('/')}/{normalized_path}"

        request = self.context.get("request")

        if request:
            return request.build_absolute_uri(url)

        return url


class ConfigurationSerializer(serializers.ModelSerializer):
    drive_type = serializers.SerializerMethodField()
    fuel_type = serializers.SerializerMethodField()
    engine_model = serializers.SerializerMethodField()
    transmission = serializers.SerializerMethodField()
    seats_count = serializers.SerializerMethodField()
    engine_power_kw = serializers.SerializerMethodField()
    engine_power_hp = serializers.SerializerMethodField()
    cylinder_layout = serializers.SerializerMethodField()
    cylinders_count = serializers.SerializerMethodField()
    turbo_present = serializers.SerializerMethodField()
    front_tires = serializers.SerializerMethodField()
    rear_tires = serializers.SerializerMethodField()
    body_type = serializers.SerializerMethodField()
    body_mark = serializers.SerializerMethodField()
    manufacture_year = serializers.SerializerMethodField()
    vehicle_length_mm = serializers.SerializerMethodField()
    vehicle_width_mm = serializers.SerializerMethodField()
    vehicle_height_mm = serializers.SerializerMethodField()
    vehicle_weight_kg = serializers.SerializerMethodField()

    class Meta:
        model = Configuration
        fields = [
            'id',
            'generation',
            'name',
            'link',
            'engine_name',
            'date_start',
            'date_end',

            # данные из car_data для отображения и выбора комплектации
            'drive_type',
            'fuel_type',
            'engine_model',
            'transmission',
            'seats_count',
            'engine_power_kw',
            'engine_power_hp',
            'cylinder_layout',
            'cylinders_count',
            'turbo_present',
            'front_tires',
            'rear_tires',
            'body_type',
            'body_mark',
            'manufacture_year',
            'vehicle_length_mm',
            'vehicle_width_mm',
            'vehicle_height_mm',
            'vehicle_weight_kg',
        ]

    def get_car_data(self, obj):
        return CarData.objects.filter(configuration_id=obj.id).first()

    def get_drive_type(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.drive_type if car_data else None

    def get_fuel_type(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.fuel_type if car_data else None

    def get_engine_model(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.engine_model if car_data else None

    def get_transmission(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.transmission if car_data else None

    def get_seats_count(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.seats_count if car_data else None

    def get_engine_power_kw(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.engine_power_kw if car_data else None

    def get_engine_power_hp(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.engine_power_hp if car_data else None

    def get_cylinder_layout(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.cylinder_layout if car_data else None

    def get_cylinders_count(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.cylinders_count if car_data else None

    def get_turbo_present(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.turbo_present if car_data else None

    def get_front_tires(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.front_tires if car_data else None

    def get_rear_tires(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.rear_tires if car_data else None

    def get_body_type(self, obj):
        car_data = self.get_car_data(obj)

        if car_data and car_data.body_type:
            return car_data.body_type

        if obj.generation and obj.generation.body_type:
            return obj.generation.body_type

        return None

    def get_body_mark(self, obj):
        car_data = self.get_car_data(obj)

        if car_data and car_data.body_mark:
            return normalize_body_mark_value(car_data.body_mark)

        return None

    def get_manufacture_year(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.manufacture_year if car_data else None

    def get_vehicle_length_mm(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.vehicle_length_mm if car_data else None

    def get_vehicle_width_mm(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.vehicle_width_mm if car_data else None

    def get_vehicle_height_mm(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.vehicle_height_mm if car_data else None

    def get_vehicle_weight_kg(self, obj):
        car_data = self.get_car_data(obj)
        return car_data.vehicle_weight_kg if car_data else None


class CarDataSerializer(serializers.ModelSerializer):
    class Meta:
        model = CarData
        fields = '__all__'


class CarDataProtocolSerializer(serializers.ModelSerializer):
    brand_name = serializers.CharField(
        source='configuration.generation.model.brand.name',
        read_only=True
    )
    model_name = serializers.CharField(
        source='configuration.generation.model.name',
        read_only=True
    )
    generation_id = serializers.IntegerField(
        source='configuration.generation.id',
        read_only=True
    )
    generation_name = serializers.CharField(
        source='configuration.generation.name',
        read_only=True
    )
    configuration_id = serializers.IntegerField(
        source='configuration.id',
        read_only=True
    )
    normalized_body_mark = serializers.SerializerMethodField()

    class Meta:
        model = CarData
        fields = [
            'id',
            'configuration_id',
            'brand_name',
            'model_name',
            'generation_id',
            'generation_name',

            'configuration_name',
            'manufacture_year',
            'body_type',
            'body_mark',
            'normalized_body_mark',

            'front_tires',
            'rear_tires',

            'fuel_type',
            'transmission',
            'drive_type',
            'seats_count',
            'clearance',

            'vehicle_weight_kg',

            'engine_model',
            'engine_capacity',
            'engine_power_hp',
            'engine_power_kw',
            'cylinder_layout',
            'cylinders_count',
            'turbo_present',

            'front_brakes',
            'rear_brakes',

            'vehicle_length_mm',
            'vehicle_width_mm',
            'vehicle_height_mm',
        ]

    def get_normalized_body_mark(self, obj):
        return normalize_body_mark_value(obj.body_mark)


# =========================
# Протокол
# =========================

def normalize_owner_name(value):
    if value is None:
        return ""

    if isinstance(value, str):
        return value.strip()

    return value


class ProtocolSerializer(DashFieldsSerializerMixin, serializers.ModelSerializer):
    locked_by_username = serializers.CharField(
        source='locked_by.username',
        read_only=True
    )
    locked_by_full_name = serializers.SerializerMethodField()
    cancelled_by_full_name = serializers.SerializerMethodField()

    class Meta:
        model = Protocol
        fields = '__all__'
        read_only_fields = [
            'id',
            'protocol_number',
            'status',
            'files_location',
            'files_folder',
            'user',
            'locked_by',
            'locked_at',
            'cancelled_by',
            'cancelled_at',
            'created_at',
            'updated_at',
            # Дата отбора и дата протокола ставятся автоматически; исправить — только в админке.
            'protocol_date',
            'first_generated_date',
        ]

    def validate_status(self, value):
        if value in {'approved', 'cancelled'}:
            raise serializers.ValidationError(
                'Этот статус устанавливается только специальным действием.'
            )

        return value

    def validate(self, attrs):
        attrs = super().validate(attrs)
        errors = {}

        for field_name in ('expert_1', 'expert_2'):
            employee = attrs.get(field_name)
            if employee is None:
                continue

            current_id = getattr(self.instance, f'{field_name}_id', None)
            if employee.pk == current_id:
                continue

            is_eligible_expert = (
                employee.is_active
                and not employee.is_superuser
                and employee.groups.filter(name__in=['measurer', 'manager']).exists()
            )
            if not is_eligible_expert:
                errors[field_name] = (
                    'Можно выбрать только действующего сотрудника с ролью '
                    '«Замерщик» или «Руководитель».'
                )

        if errors:
            raise serializers.ValidationError(errors)

        return attrs

    def validate_owner_name(self, value):
        return normalize_owner_name(value)

    def get_locked_by_full_name(self, obj):
        if not obj.locked_by:
            return None

        full_name = format_employee_short_name(obj.locked_by)

        if full_name:
            return full_name

        return obj.locked_by.username

    def get_cancelled_by_full_name(self, obj):
        if not obj.cancelled_by:
            return None

        full_name = format_employee_short_name(obj.cancelled_by)

        if full_name:
            return full_name

        return obj.cancelled_by.username


class ProtocolMeasurementSerializer(
    NumericRangeValidationMixin,
    DashFieldsSerializerMixin,
    serializers.ModelSerializer,
):
    numeric_range_rules = MEASUREMENT_RANGES

    def get_numeric_range_rules(self, attrs):
        rules = super().get_numeric_range_rules(attrs)
        protocol = attrs.get("protocol")
        if protocol is None and self.instance is not None:
            protocol = self.instance.protocol
        season = getattr(protocol, "tire_season", None)
        for field_name in (
            "tire_depth_fl_mm",
            "tire_depth_fr_mm",
            "tire_depth_rl_mm",
            "tire_depth_rr_mm",
        ):
            rule = tire_depth_rule(field_name, season)
            if rule is not None:
                rules[field_name] = rule
        return rules

    def validate(self, attrs):
        attrs = super().validate(attrs)
        protocol = attrs.get("protocol")
        if protocol is None and self.instance is not None:
            protocol = self.instance.protocol

        fuel_type = attrs.get("fuel_type", getattr(self.instance, "fuel_type", None))
        if fuel_type in {"petrol", "hybrid_petrol"}:
            gas_sample_volume = calc_gas_sample_volume_l_per_h({
                "exhaust_pipe_diameter_mm": attrs.get(
                    "exhaust_pipe_diameter_mm",
                    getattr(self.instance, "exhaust_pipe_diameter_mm", None),
                ),
                "exhaust_air_flow_speed_ms": attrs.get(
                    "exhaust_air_flow_speed_ms",
                    getattr(self.instance, "exhaust_air_flow_speed_ms", None),
                ),
            })
            if gas_sample_volume is not None and gas_sample_volume < Decimal("60"):
                raise serializers.ValidationError({
                    "exhaust_air_flow_speed_ms": (
                        "Расчетный объем анализируемой смеси должен быть не менее 60 л/ч."
                    )
                })

        drom_mass = attrs.get(
            "vehicle_weight_kg",
            getattr(self.instance, "vehicle_weight_kg", None),
        )
        if protocol is not None and protocol.configuration_id:
            car_data = getattr(protocol, "car", None)
            if car_data is None:
                car_data = CarData.objects.filter(
                    configuration_id=protocol.configuration_id
                ).first()
            drom_mass = car_data.vehicle_weight_kg if car_data else None

        # Drom дает массу пустой ТС, а на оси ставят загруженную: расчетная масса
        # (ось 1 + ось 2) должна быть на 1–5 % меньше массы Drom + места * 75 кг.
        # Без массы Drom или мест проверка пропускается.
        seats_count = attrs.get("seats_count", getattr(self.instance, "seats_count", None))
        mass_range = calc_axle_mass_range_kg(calc_drom_full_mass_kg(drom_mass, seats_count))

        # Проверяем, только когда в запросе есть нагрузки на оси (сохранение блока 7).
        # Иначе ошибка массы всплывала бы при любом другом сохранении замеров,
        # например в окне «Проверка данных автомобиля».
        # У замерщика проверки нет: массы он не видит, проверяет оператор.
        axles_in_request = (
            ("axle1_load_kg" in attrs or "axle2_load_kg" in attrs)
            and not self.context.get("skip_drom_mass_check")
        )
        axle1_mass = attrs.get("axle1_load_kg", getattr(self.instance, "axle1_load_kg", None))
        axle2_mass = attrs.get("axle2_load_kg", getattr(self.instance, "axle2_load_kg", None))
        if axles_in_request and mass_range is not None and axle1_mass is not None and axle2_mass is not None:
            calculated_mass = Decimal(str(axle1_mass)) + Decimal(str(axle2_mass))
            min_mass, max_mass = mass_range
            if not min_mass <= calculated_mass <= max_mass:
                raise serializers.ValidationError({
                    "axle1_load_kg": (
                        f"Расчетная масса {format_mass_kg(calculated_mass)} кг вне диапазона "
                        f"{format_mass_kg(min_mass)}–{format_mass_kg(max_mass)} кг "
                        "(на 1–5 % меньше массы Drom с учетом мест)."
                    )
                })

        speedometer_speed = attrs.get(
            "speed_by_speedometer_kmh",
            getattr(self.instance, "speed_by_speedometer_kmh", None),
        )
        if speedometer_speed is None:
            attrs["actual_speed_kmh"] = None
        else:
            attrs["actual_speed_kmh"] = (
                Decimal(str(speedometer_speed)) * Decimal("0.95")
            ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        return attrs

    class Meta:
        model = ProtocolMeasurement
        fields = '__all__'
        read_only_fields = ['id']


class ProtocolBrakeSerializer(
    NumericRangeValidationMixin,
    DashFieldsSerializerMixin,
    serializers.ModelSerializer,
):
    numeric_range_rules = BRAKE_RANGES

    def get_numeric_range_rules(self, attrs):
        rules = super().get_numeric_range_rules(attrs)
        for field_name in ("axle_1_brake_difference_pct", "axle_2_brake_difference_pct"):
            label = "Относительная разность тормозных сил колес оси 1" if field_name.startswith("axle_1") else "Относительная разность тормозных сил колес оси 2"
            rules[field_name] = ("0", "14", label, "%")

        parking_type = attrs.get(
            "parking_brake_type",
            getattr(self.instance, "parking_brake_type", None),
        )
        if parking_type == "mechanical_hand":
            rules["parking_brake_control_force_n"] = (
                "0", "373", "Усилие на ручном органе управления стояночной тормозной системой", "Н"
            )
        elif parking_type == "mechanical_pedal":
            rules["parking_brake_control_force_n"] = (
                "0", "465", "Усилие на ножном органе управления стояночной тормозной системой", "Н"
            )
        return rules

    class Meta:
        model = ProtocolBrake
        fields = '__all__'
        read_only_fields = ['id']


class ProtocolLightSerializer(
    NumericRangeValidationMixin,
    DashFieldsSerializerMixin,
    serializers.ModelSerializer,
):
    numeric_range_rules = {
        **NON_HEADLIGHT_LIGHT_COUNT_RANGES,
        **NON_HEADLIGHT_LIGHT_RANGES,
    }

    class Meta:
        model = ProtocolLight
        fields = '__all__'
        read_only_fields = ['id']


class ProtocolPhotoSerializer(serializers.ModelSerializer):
    file_url = serializers.SerializerMethodField()
    caption = serializers.SerializerMethodField()

    class Meta:
        model = ProtocolPhoto
        fields = [
            'id',
            'protocol',
            'photo_type',
            'title',
            'file_path',
            'file_url',
            'caption',
            'sort_order',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'protocol',
            'title',
            'file_path',
            'file_url',
            'caption',
            'sort_order',
            'created_at',
        ]

    def get_file_url(self, obj):
        """
        Фото отдаются через защищённый адрес (нужен JWT), а не через MEDIA_URL:
        файлы лежат в папках протоколов вне media и должны открываться при DEBUG=false.
        """
        if not obj.file_path:
            return None

        return reverse('protocol-photo-file', kwargs={'photo_id': obj.id})

    def get_caption(self, obj):
        if obj.photo_type == EXTRA_PHOTO_TYPE:
            return obj.title
        return PHOTO_SLOT_TITLES.get(obj.photo_type, obj.photo_type)


class SlotPhotosMixin(serializers.Serializer):
    # Фото из схемы фотофиксации и дополнительные фото; старые типы не отдаём.
    photos = serializers.SerializerMethodField()

    def get_photos(self, obj):
        return ProtocolPhotoSerializer(
            slot_photos(obj) + extra_photos(obj),
            many=True,
            context=self.context,
        ).data


class ProtocolTestConditionSerializer(
    NumericRangeValidationMixin,
    DashFieldsSerializerMixin,
    serializers.ModelSerializer,
):
    numeric_range_rules = CONDITION_RANGES

    class Meta:
        model = ProtocolTestCondition
        fields = '__all__'
        read_only_fields = ['id']


class ProtocolRoadConditionSerializer(
    NumericRangeValidationMixin,
    DashFieldsSerializerMixin,
    serializers.ModelSerializer,
):
    numeric_range_rules = {
        "road_ambient_temperature_c": CONDITION_RANGES["road_ambient_temperature_c"],
        "road_relative_humidity_pct": CONDITION_RANGES["road_relative_humidity_pct"],
    }

    class Meta:
        model = ProtocolRoadCondition
        fields = '__all__'
        read_only_fields = ['id']


class ProtocolPowerSupplySerializer(
    NumericRangeValidationMixin,
    DashFieldsSerializerMixin,
    serializers.ModelSerializer,
):
    numeric_range_rules = POWER_SUPPLY_RANGES

    class Meta:
        model = ProtocolPowerSupply
        fields = '__all__'
        read_only_fields = ['id']


# =========================
# Полный / детальный протокол
# =========================

class ProtocolDetailSerializer(SlotPhotosMixin, DashFieldsSerializerMixin, serializers.ModelSerializer):
    locked_by_username = serializers.CharField(
        source='locked_by.username',
        read_only=True
    )

    locked_by_full_name = serializers.SerializerMethodField()
    cancelled_by_full_name = serializers.SerializerMethodField()

    measurement = ProtocolMeasurementSerializer(read_only=True)
    brake = ProtocolBrakeSerializer(read_only=True)
    light = ProtocolLightSerializer(read_only=True)
    test_conditions = ProtocolTestConditionSerializer(read_only=True)
    road_conditions = ProtocolRoadConditionSerializer(read_only=True)
    power_supply = ProtocolPowerSupplySerializer(read_only=True)

    class Meta:
        model = Protocol
        fields = '__all__'

    def get_locked_by_full_name(self, obj):
        if not obj.locked_by:
            return None

        full_name = format_employee_short_name(obj.locked_by)

        if full_name:
            return full_name

        return obj.locked_by.username

    def get_cancelled_by_full_name(self, obj):
        if not obj.cancelled_by:
            return None

        full_name = format_employee_short_name(obj.cancelled_by)

        if full_name:
            return full_name

        return obj.cancelled_by.username


class ProtocolFullSerializer(SlotPhotosMixin, DashFieldsSerializerMixin, serializers.ModelSerializer):
    locked_by_username = serializers.CharField(
        source='locked_by.username',
        read_only=True
    )

    locked_by_full_name = serializers.SerializerMethodField()
    cancelled_by_full_name = serializers.SerializerMethodField()

    measurement = ProtocolMeasurementSerializer(read_only=True)
    brake = ProtocolBrakeSerializer(read_only=True)
    light = ProtocolLightSerializer(read_only=True)
    test_conditions = ProtocolTestConditionSerializer(read_only=True)
    road_conditions = ProtocolRoadConditionSerializer(read_only=True)
    power_supply = ProtocolPowerSupplySerializer(read_only=True)

    class Meta:
        model = Protocol
        fields = '__all__'

    def get_locked_by_full_name(self, obj):
        if not obj.locked_by:
            return None

        full_name = format_employee_short_name(obj.locked_by)

        if full_name:
            return full_name

        return obj.locked_by.username

    def get_cancelled_by_full_name(self, obj):
        if not obj.cancelled_by:
            return None

        full_name = format_employee_short_name(obj.cancelled_by)

        if full_name:
            return full_name

        return obj.cancelled_by.username


# =========================
# Создание протокола
# =========================

class ProtocolCreateSerializer(DashFieldsSerializerMixin, serializers.ModelSerializer):
    configuration_id = serializers.IntegerField(write_only=True, required=False)

    class Meta:
        model = Protocol
        fields = [
            'id',
            'configuration_id',

            'protocol_number',
            'protocol_date',
            'status',
            'user',
            'model',
            'car',

            'owner_type',
            'owner_name',
            'owner_last_name',
            'owner_first_name',
            'owner_middle_name',
            'owner_address',
            'owner_document',
            'owner_phone',
            'owner_legal_entity',
            'owner_requisites',
            'manufacturer_info',
            'header_document_selections',
            'header_documents_other',

            'appendix_number',
            'commercial_name',
            'brand_name',
            'vehicle_category',
            'body_type',

            'vin',
            'chassis_number',
            'body_number',
            'engine_number',
            'registration_number',

            'wheel_marking_front',
            'wheel_marking_rear',
            'tire_season',
            'has_spikes',

            'manufacture_year',
            'manufacture_date',
            'color',
            'inspection_place',
            'comment',

            # Список полей верхнего блока Protocol, где пользователь поставил "-"
            'dash_fields',

            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'protocol_number',
            'status',
            'user',
            'created_at',
            'updated_at',
        ]

    def validate_owner_name(self, value):
        return normalize_owner_name(value)

    def normalize_body_mark(self, value):
        return normalize_body_mark_value(value)

    def normalize_fuel_type(self, value):
        if not value:
            return None

        value = str(value).lower()

        # Гибрид проверяем первым: «гибрид дизель» содержит и «диз».
        if 'гибрид' in value or 'hybrid' in value:
            if 'диз' in value or 'diesel' in value:
                return 'hybrid_diesel'
            return 'hybrid_petrol'
        if 'бенз' in value or 'petrol' in value or 'gasoline' in value:
            return 'petrol'
        if 'диз' in value or 'diesel' in value:
            return 'diesel'
        if 'элект' in value or 'electric' in value:
            return 'electric'

        return None

    def normalize_transmission(self, value):
        if not value:
            return None

        value = str(value).lower()

        if 'вариатор' in value or 'cvt' in value:
            return 'variator'
        if 'механ' in value or 'мкпп' in value or 'manual' in value:
            return 'manual'
        if 'робот' in value or 'robot' in value:
            return 'robot'
        if 'редуктор' in value or 'reductor' in value:
            return 'reductor'
        if 'автомат' in value or 'акпп' in value or 'automatic' in value:
            return 'automatic'

        return None

    def normalize_wheel_formula(self, value):
        if not value:
            return None

        value = str(value).lower()

        if 'перед' in value or 'front' in value:
            return '4x2_front'
        if 'зад' in value or 'rear' in value:
            return '4x2_rear'
        if 'полн' in value or 'full' in value or '4wd' in value or 'awd' in value or '4x4' in value:
            return '4x4'

        return None

    def normalize_cylinder_layout(self, value):
        if not value:
            return None

        value = str(value).lower()

        if 'ряд' in value or 'inline' in value:
            return 'inline'
        if 'оппозит' in value or 'opposed' in value:
            return 'opposed'
        if 'v' in value or 'v-' in value or 'v образ' in value:
            return 'v_shape'

        return None

    def normalize_service_brake_type(self, front_brakes, rear_brakes):
        front = str(front_brakes or '').lower()
        rear = str(rear_brakes or '').lower()

        front_is_disc = 'диск' in front or 'disc' in front
        rear_is_disc = 'диск' in rear or 'disc' in rear
        rear_is_drum = 'барабан' in rear or 'drum' in rear

        if front_is_disc and rear_is_disc:
            return 'disc_disc'

        if front_is_disc and rear_is_drum:
            return 'disc_drum'

        return None

    def get_car_data_defaults(self, car_data):
        configuration = car_data.configuration
        generation = configuration.generation
        model = generation.model
        brand = model.brand
        body_type = (
            self.normalize_body_mark(car_data.body_mark)
            or car_data.body_type
            or generation.body_type
        )

        return {
            "protocol": {
                "brand_name": brand.name,
                "commercial_name": model.name,
                "body_type": body_type,
                "wheel_marking_front": car_data.front_tires,
                "wheel_marking_rear": car_data.rear_tires,
                "manufacture_year": car_data.manufacture_year,
            },
            "measurement": {
                "wheel_formula": self.normalize_wheel_formula(car_data.drive_type),
                "seats_count": car_data.seats_count,
                "engine_model": car_data.engine_model or configuration.engine_name,
                "engine_power_kw": car_data.engine_power_kw,
                "fuel_type": self.normalize_fuel_type(car_data.fuel_type),
                "cylinder_layout": self.normalize_cylinder_layout(car_data.cylinder_layout),
                "cylinders_count": car_data.cylinders_count,
                "turbo_present": car_data.turbo_present,
                "transmission_type": self.normalize_transmission(car_data.transmission),
                "vehicle_length_mm": car_data.vehicle_length_mm,
                "vehicle_width_mm": car_data.vehicle_width_mm,
                "vehicle_height_mm": car_data.vehicle_height_mm,
                "vehicle_weight_kg": car_data.vehicle_weight_kg,
            },
            "brake": {
                "service_brake_type": self.normalize_service_brake_type(
                    car_data.front_brakes,
                    car_data.rear_brakes,
                ),
            },
        }

    def get_default_light_values(self):
        """
        Дефолтные значения под актуальный шаблон протокола.
        Пользователь потом может изменить их на странице осмотра.
        """
        return {
            'low_beam_count': 2,
            'low_beam_color': 'белый',

            'high_beam_count': None,
            'high_beam_color': 'белый',

            'turn_signal_count': 2,
            'turn_signal_color': 'автожелтый',

            'front_position_light_count': 2,
            'front_position_light_color': 'белый',

            'rear_position_light_count': 2,
            'rear_position_light_color': 'красный',

            'main_brake_signal_count': 2,
            'main_brake_signal_color': 'красный',

            'rear_parking_light_count': None,
            'rear_parking_light_color': 'красный',

            'parking_light_count': None,
            'parking_light_color': 'белый',

            'front_fog_count': None,
            'front_fog_color': 'белый',

            'reverse_light_count': None,
            'reverse_light_color': 'белый',

            'additional_brake_signal_count': None,
            'additional_brake_signal_color': 'красный',

            'rear_fog_count': None,
            'rear_fog_color': 'красный',

            'plate_light_count': None,
            'plate_light_color': 'белый',

            'daytime_running_light_count': None,
            'daytime_running_light_color': 'белый',

            'adaptive_front_lighting_count': None,
            'adaptive_front_lighting_color': 'белый',
        }

    def create(self, validated_data):
        configuration_id = validated_data.pop('configuration_id', None)

        car_data = None
        configuration = None

        if configuration_id:
            car_data = (
                CarData.objects
                .select_related(
                    'configuration',
                    'configuration__generation',
                    'configuration__generation__model',
                    'configuration__generation__model__brand',
                )
                .filter(configuration_id=configuration_id)
                .first()
            )

            if not car_data:
                raise serializers.ValidationError({
                    'configuration_id': 'Для выбранной комплектации не найдены данные car_data'
                })

            defaults = self.get_car_data_defaults(car_data)
            validated_data['car'] = car_data

            for field_name, value in defaults["protocol"].items():
                if validated_data.get(field_name) in (None, "") and value is not None:
                    validated_data[field_name] = value

        if not validated_data.get('protocol_number'):
            validated_data['protocol_number'] = f"TEMP-{uuid4().hex[:12]}"

        protocol = Protocol.objects.create(**validated_data)

        protocol.protocol_number = str(protocol.id).zfill(5)

        if not protocol.appendix_number:
            protocol.appendix_number = protocol.protocol_number

        protocol.save(update_fields=['protocol_number', 'appendix_number'])

        measurement_defaults = defaults["measurement"] if car_data else {}

        ProtocolMeasurement.objects.create(
            protocol=protocol,
            **measurement_defaults
        )

        brake_defaults = {
            key: value
            for key, value in (defaults["brake"] if car_data else {}).items()
            if value is not None
        }

        ProtocolBrake.objects.create(
            protocol=protocol,
            **brake_defaults
        )

        ProtocolLight.objects.create(
            protocol=protocol,
            **self.get_default_light_values()
        )

        ProtocolTestCondition.objects.create(protocol=protocol)
        ProtocolRoadCondition.objects.create(protocol=protocol)
        # Частота сети почти всегда 50 Гц — подставляем сразу, менять можно.
        ProtocolPowerSupply.objects.create(protocol=protocol, frequency_hz=Decimal("50"))

        return protocol


# =========================
# Пользователь
# =========================
USER_ROLE_CHOICES = [
    ('measurer', 'Замерщик'),
    ('operator', 'Оформитель'),
    ('manager', 'Руководитель'),
    ('executive_director', 'Исполнительный директор'),
]

USER_ROLE_LABELS = dict(USER_ROLE_CHOICES)


def ensure_user_role_groups():
    for role_value, role_label in USER_ROLE_CHOICES:
        Group.objects.get_or_create(
            name=role_value
        )


def get_user_role(user):
    if user.is_superuser:
        return 'superuser'

    role_names = set(user.groups.values_list('name', flat=True))

    for role_value, _role_label in USER_ROLE_CHOICES:
        if role_value in role_names:
            return role_value

    return None


def get_user_role_label(user):
    if user.is_superuser:
        return 'Суперпользователь'

    role = get_user_role(user)

    if not role:
        return 'Без роли'

    return USER_ROLE_LABELS.get(role, role)


class UserSerializer(serializers.ModelSerializer):
    role = serializers.SerializerMethodField()
    role_label = serializers.SerializerMethodField()
    middle_name = serializers.SerializerMethodField()
    has_middle_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id',
            'username',
            'first_name',
            'last_name',
            'middle_name',
            'has_middle_name',
            'email',
            'is_staff',
            'is_superuser',
            'is_active',
            'date_joined',
            'role',
            'role_label',
        ]
        read_only_fields = [
            'id',
            'is_staff',
            'is_superuser',
            'date_joined',
            'role',
            'role_label',
        ]

    def get_role(self, obj):
        return get_user_role(obj)

    def get_role_label(self, obj):
        return get_user_role_label(obj)

    def get_middle_name(self, obj):
        return get_employee_middle_name(obj)

    def get_has_middle_name(self, obj):
        profile = getattr(obj, 'employee_profile', None)
        return bool(profile and profile.has_middle_name)


class CreateUserSerializer(serializers.Serializer):
    username = serializers.CharField(
        max_length=150,
        required=True
    )
    password = serializers.CharField(
        min_length=4,
        required=True,
        write_only=True
    )
    first_name = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True
    )
    last_name = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True
    )
    middle_name = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True
    )
    has_middle_name = serializers.BooleanField(
        required=False,
        default=False
    )
    email = serializers.EmailField(
        required=False,
        allow_blank=True
    )
    role = serializers.ChoiceField(
        choices=USER_ROLE_CHOICES,
        required=True
    )

    def validate(self, attrs):
        middle_name = attrs.get('middle_name', '').strip()
        has_middle_name = attrs.get('has_middle_name', False)

        if has_middle_name and not middle_name:
            raise serializers.ValidationError({
                'middle_name': 'Введите отчество или снимите флажок «Есть отчество».'
            })

        if not has_middle_name and middle_name:
            raise serializers.ValidationError({
                'middle_name': 'Отметьте флажок «Есть отчество» для сохранения отчества.'
            })

        attrs['middle_name'] = middle_name
        attrs['has_middle_name'] = has_middle_name
        return attrs

    def validate_username(self, value):
        username = value.strip()

        if not username:
            raise serializers.ValidationError('Логин не может быть пустым')

        if User.objects.filter(username=username).exists():
            raise serializers.ValidationError('Пользователь с таким логином уже существует')

        return username

    def create(self, validated_data):
        ensure_user_role_groups()

        password = validated_data.pop('password')
        role = validated_data.pop('role')
        middle_name = validated_data.pop('middle_name')
        has_middle_name = validated_data.pop('has_middle_name')

        with transaction.atomic():
            user = User.objects.create_user(
                username=validated_data.get('username'),
                password=password,
                first_name=validated_data.get('first_name', ''),
                last_name=validated_data.get('last_name', ''),
                email=validated_data.get('email', ''),
                is_staff=False,
                is_superuser=False,
                is_active=True,
            )

            group = Group.objects.get(name=role)
            user.groups.add(group)
            EmployeeProfile.objects.create(
                user=user,
                middle_name=middle_name,
                has_middle_name=has_middle_name,
            )

        return user


class UpdateUserSerializer(serializers.Serializer):
    first_name = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True
    )
    last_name = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True
    )
    middle_name = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True
    )
    has_middle_name = serializers.BooleanField(
        required=False
    )
    email = serializers.EmailField(
        required=False,
        allow_blank=True
    )
    role = serializers.ChoiceField(
        choices=USER_ROLE_CHOICES,
        required=True
    )
    new_password = serializers.CharField(
        min_length=4,
        required=False,
        allow_blank=True,
        write_only=True
    )
    current_password = serializers.CharField(
        required=True,
        write_only=True
    )

    def validate_current_password(self, value):
        request = self.context.get("request")

        if not request or not request.user:
            raise serializers.ValidationError("Не удалось определить текущего пользователя")

        if not request.user.check_password(value):
            raise serializers.ValidationError("Неверный пароль текущего пользователя")

        return value

    def validate(self, attrs):
        profile = getattr(self.instance, 'employee_profile', None)
        has_middle_name = attrs.get(
            'has_middle_name',
            bool(profile and profile.has_middle_name),
        )
        middle_name = attrs.get(
            'middle_name',
            profile.middle_name if profile else '',
        ).strip()

        if has_middle_name and not middle_name:
            raise serializers.ValidationError({
                'middle_name': 'Введите отчество или снимите флажок «Есть отчество».'
            })

        if 'has_middle_name' in attrs or 'middle_name' in attrs:
            attrs['has_middle_name'] = has_middle_name
            attrs['middle_name'] = middle_name if has_middle_name else ''

        return attrs

    def update(self, instance, validated_data):
        ensure_user_role_groups()

        validated_data.pop("current_password", None)

        new_password = validated_data.pop("new_password", "")
        role = validated_data.pop("role")
        middle_name = validated_data.pop("middle_name", None)
        has_middle_name = validated_data.pop("has_middle_name", None)

        with transaction.atomic():
            instance.first_name = validated_data.get("first_name", "")
            instance.last_name = validated_data.get("last_name", "")
            instance.email = validated_data.get("email", "")

            if new_password:
                instance.set_password(new_password)

            instance.save()

            instance.groups.clear()
            group = Group.objects.get(name=role)
            instance.groups.add(group)

            if middle_name is not None and has_middle_name is not None:
                profile, _created = EmployeeProfile.objects.get_or_create(user=instance)
                profile.middle_name = middle_name
                profile.has_middle_name = has_middle_name
                profile.save(update_fields=['middle_name', 'has_middle_name'])
                instance.employee_profile = profile

        return instance


# =========================
# Поверки оборудования
# =========================

class EquipmentVerificationSerializer(serializers.ModelSerializer):
    end_date = serializers.DateField(read_only=True)

    class Meta:
        model = EquipmentVerification
        fields = [
            'id', 'equipment', 'number', 'start_date', 'months', 'end_date',
            'supersedes_previous', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'equipment', 'end_date', 'created_at', 'updated_at']

    def validate_number(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('Укажите номер свидетельства / протокола.')

        # Номер уникален: «С-АЭ/03-12-2025/ 486235847» и «с-аэ/03-12-2025/486235847» — один номер.
        key = normalize_verification_number(value)
        others = EquipmentVerification.objects.select_related('equipment')
        if self.instance is not None:
            others = others.exclude(pk=self.instance.pk)
        duplicate = next(
            (item for item in others if normalize_verification_number(item.number) == key),
            None,
        )
        if duplicate:
            raise serializers.ValidationError(
                f'Поверка с таким номером уже есть: {duplicate.equipment.code} {duplicate.equipment.name} '
                f'(от {duplicate.start_date:%d.%m.%Y}).'
            )
        return value

    def validate_months(self, value):
        if not 1 <= value <= 240:
            raise serializers.ValidationError('Срок — от 1 до 240 месяцев.')
        return value

    def validate(self, attrs):
        # Выбор при пересечении у закончившейся поверки менять нельзя (ни включить, ни снять):
        # иначе в уже выпущенных протоколах при пересборке сменится свидетельство.
        if 'supersedes_previous' not in attrs:
            return attrs

        instance = self.instance
        if instance is not None and attrs['supersedes_previous'] == instance.supersedes_previous:
            return attrs
        if instance is None and not attrs['supersedes_previous']:
            return attrs

        start = attrs.get('start_date', getattr(instance, 'start_date', None))
        months = attrs.get('months', getattr(instance, 'months', None))
        ends = [verification_end_date(start, months)] if start and months else []
        if instance is not None:
            ends.append(instance.end_date)

        if any(end < timezone.localdate() for end in ends):
            raise serializers.ValidationError({
                'supersedes_previous': 'Поверка уже закончилась — выбирать ее для пересечения нельзя.',
            })
        return attrs
