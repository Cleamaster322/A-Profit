import json
import logging
import math
import mimetypes
import shutil
import tempfile
from datetime import date, timedelta

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.contrib.auth.models import User
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.http import FileResponse, HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.middleware.csrf import get_token
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from pathlib import Path

from django.conf import settings

from .employee_names import format_employee_full_name, format_employee_short_name
from .models import (
    Brand,
    Model,
    Generation,
    Configuration,
    CarData,
    Equipment,
    EquipmentVerification,
    Protocol,
    ProtocolMeasurement,
    ProtocolBrake,
    ProtocolLight,
    ProtocolFormSettings,
    ProtocolPhoto,
    ProtocolTestCondition,
    ProtocolRoadCondition,
    ProtocolPowerSupply,
)
from .pagination import Pagination
from .photo_slots import (
    EXTRA_PHOTO_TITLE_MAX_LENGTH,
    EXTRA_PHOTO_TYPE,
    PHOTO_SLOT_ORDER,
    PHOTO_SLOT_TITLES,
    extra_photos,
    photo_slots_payload,
    slot_photos,
)
from .serializers import (
    BrandSerializer,
    EquipmentVerificationSerializer,
    ModelSerializer,
    GenerationSerializer,
    ConfigurationSerializer,
    CarDataSerializer,
    GenerationCardSerializer,
    CarDataProtocolSerializer,
    ProtocolSerializer,
    ProtocolCreateSerializer,
    ProtocolMeasurementSerializer,
    ProtocolBrakeSerializer,
    ProtocolLightSerializer,
    ProtocolPhotoSerializer,
    ProtocolFullSerializer,
    ProtocolTestConditionSerializer,
    ProtocolRoadConditionSerializer,
    ProtocolPowerSupplySerializer,
    UserSerializer,
    CreateUserSerializer,
    UpdateUserSerializer,
)
from .services.equipment_verification import (
    MissingVerificationError,
    VerificationNotActiveError,
    build_equipment_verification_values,
    equipment_sort_key,
    protocol_sample_date,
    protocols_with_pinned,
    use_verification_now,
    verification_on,
    verification_status,
)
from .services.protocol_docx_generator import generate_protocol_docx, generate_protocol_documents
from .services.protocol_storage import (
    COMPLETED,
    IN_PROGRESS,
    ProtocolFileBusyError,
    ProtocolStorageError,
    create_protocol_dir,
    delete_photo_file,
    photo_absolute_path,
    protocol_file_dirs,
    protocol_files_moved_to,
    protocol_number_label,
    remove_dirs,
    rename_extra_photo_file,
    save_extra_photo_file,
    save_photo_file,
    sync_protocol_folder,
)
from .services.protocol_pdf import cleanup_pdf_preview, convert_docx_to_pdf
from .word_utils import create_car_word_doc


logger = logging.getLogger(__name__)


def internal_server_error():
    return Response(
        {'error': 'Внутренняя ошибка сервера.'},
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


# =========================================================
# --- HELPERS ---
# =========================================================

def notify_protocol_status_changed(protocol):
    channel_layer = get_channel_layer()

    locked_by_full_name = None

    if protocol.locked_by:
        locked_by_full_name = (
            format_employee_short_name(protocol.locked_by)
            or protocol.locked_by.username
        )

    cancelled_by_full_name = None

    if protocol.cancelled_by:
        cancelled_by_full_name = (
            format_employee_short_name(protocol.cancelled_by)
            or protocol.cancelled_by.username
        )

    async_to_sync(channel_layer.group_send)(
        "protocols",
        {
            "type": "protocol_status_changed",
            "protocol": {
                "id": protocol.id,
                "status": protocol.status,

                "locked_by": protocol.locked_by_id,
                "locked_by_id": protocol.locked_by_id,
                "locked_by_username": (
                    protocol.locked_by.username
                    if protocol.locked_by
                    else None
                ),
                "locked_by_full_name": locked_by_full_name,

                "returned_for_revision": protocol.returned_for_revision,
                "revision_comment": protocol.revision_comment,
                "cancelled_at": (
                    protocol.cancelled_at.isoformat()
                    if protocol.cancelled_at
                    else None
                ),
                "cancelled_by": protocol.cancelled_by_id,
                "cancelled_by_id": protocol.cancelled_by_id,
                "cancelled_by_username": (
                    protocol.cancelled_by.username
                    if protocol.cancelled_by
                    else None
                ),
                "cancelled_by_full_name": cancelled_by_full_name,
            },
        },
    )


def is_superuser_request(request):
    return bool(
        request.user
        and request.user.is_authenticated
        and request.user.is_superuser
    )


def user_has_role(user, role_name):
    if not user or not user.is_authenticated:
        return False

    return user.groups.filter(name=role_name).exists()


def is_measurer_request(request):
    return bool(
        request.user
        and request.user.is_authenticated
        and not request.user.is_superuser
        and user_has_role(request.user, 'measurer')
    )


def is_manager_or_superuser_request(request):
    return bool(
        request.user
        and request.user.is_authenticated
        and (
                request.user.is_superuser
                or user_has_role(request.user, 'manager')
        )
    )


def is_executive_director_or_superuser_request(request):
    return bool(
        request.user
        and request.user.is_authenticated
        and (
                request.user.is_superuser
                or user_has_role(request.user, 'executive_director')
        )
    )

def is_protocol_reviewer_or_superuser_request(request):
    return bool(
        request.user
        and request.user.is_authenticated
        and (
            request.user.is_superuser
            or user_has_role(request.user, 'manager')
            or user_has_role(request.user, 'executive_director')
        )
    )


def user_can_access_protocol(request, protocol):
    if not request.user or not request.user.is_authenticated:
        return False

    if is_measurer_request(request):
        return protocol.user_id == request.user.id

    return True


def user_can_edit_protocol(request, protocol):
    if is_superuser_request(request):
        return True

    return (
        request.user
        and request.user.is_authenticated
        and protocol.status in {'measurement', 'operator', 'revision', 'review'}
        and protocol.locked_by_id == request.user.id
    )


class ProtocolAccessPermission(BasePermission):
    def has_permission(self, request, view):
        protocol_id = view.kwargs.get('protocol_id', view.kwargs.get('pk'))

        if protocol_id is None and view.kwargs.get('photo_id') is not None:
            protocol_id = (
                ProtocolPhoto.objects
                .filter(pk=view.kwargs['photo_id'])
                .values_list('protocol_id', flat=True)
                .first()
            )

        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return False

        if is_superuser_request(request):
            return True

        if not user_can_access_protocol(request, protocol):
            return False

        path = request.path.rstrip('/')
        if path.endswith(('/manager-release-lock', '/approve', '/cancel')):
            return is_protocol_reviewer_or_superuser_request(request)

        if path.endswith('/return-to-draft') and protocol.status in {'approved', 'cancelled'}:
            return is_protocol_reviewer_or_superuser_request(request)

        # Занять протокол и продлить/вернуть блокировку: занят ли он другим, решает сам view.
        if path.endswith(('/start-editing', '/heartbeat')):
            return protocol.status not in {'approved', 'cancelled'}

        if path.endswith('/generate-docx') or request.method == 'GET':
            return True

        return user_can_edit_protocol(request, protocol)


def protocol_access_required(view_func):
    view_func.cls.permission_classes = [IsAuthenticated, ProtocolAccessPermission]
    return view_func

# Heartbeat идет раз в 30 с: блокировка без него держится 2 минуты (4 пропуска).
LOCK_TIMEOUT_MINUTES = 2


def is_protocol_lock_expired(protocol):
    if not protocol.locked_by_id:
        return False

    if not protocol.locked_at:
        return True

    return protocol.locked_at < timezone.now() - timedelta(minutes=LOCK_TIMEOUT_MINUTES)


def clear_expired_protocol_lock(protocol):
    protocol.locked_by = None
    protocol.locked_at = None
    protocol.save(update_fields=['locked_by', 'locked_at'])

def release_expired_protocol_locks():
    expiration_time = timezone.now() - timedelta(minutes=LOCK_TIMEOUT_MINUTES)
    released_protocols = []

    with transaction.atomic():
        protocols = (
            Protocol.objects
            .select_for_update()
            .exclude(status__in=['approved', 'cancelled'])
            .exclude(locked_by__isnull=True)
            .filter(Q(locked_at__isnull=True) | Q(locked_at__lt=expiration_time))
        )

        for protocol in protocols:
            clear_expired_protocol_lock(protocol)
            released_protocols.append(protocol)

    for protocol in released_protocols:
        notify_protocol_status_changed(protocol)

    return len(released_protocols)

def normalize_region_name(region):
    if not region:
        return ''

    mapping = {
        'japan': 'Япония',
        'china': 'Китай',
        'south-korea': 'Южная Корея',
    }

    return mapping.get(region, region)


def normalize_bool_param(value):
    if value is None or value == '':
        return None

    value = str(value).lower().strip()

    if value in ['true', '1', 'yes', 'да']:
        return True

    if value in ['false', '0', 'no', 'нет']:
        return False

    return None


def normalize_body_mark(value):
    if not value:
        return None

    value = str(value).strip()

    if '-' in value:
        return value.split('-')[-1].strip()

    return value


def extract_year_from_drom_date(value):
    if not value:
        return None

    value = str(value).strip()

    if value in ['н.в.', 'н.в', 'present', 'now', '-']:
        return None

    parts = value.split('.')

    if len(parts) == 2 and parts[1].isdigit():
        return int(parts[1])

    if value.isdigit() and len(value) == 4:
        return int(value)

    return None


def configuration_matches_year(configuration, year):
    if not year:
        return True

    try:
        year = int(year)
    except (TypeError, ValueError):
        return True

    start_year = extract_year_from_drom_date(configuration.date_start)
    end_year = extract_year_from_drom_date(configuration.date_end)

    if start_year and year < start_year:
        return False

    if end_year and year > end_year:
        return False

    return True


def extract_month_from_drom_date(value):
    if not value:
        return None

    value = str(value).strip()

    if value in ['н.в.', 'н.в', 'present', 'now', '-']:
        return None

    parts = value.split('.')

    if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
        month = int(parts[0])
        year = int(parts[1])
        if 1 <= month <= 12:
            return date(year, month, 1)

    return None


def configuration_matches_month(configuration, manufacture_date):
    if not manufacture_date:
        return True

    start_date = extract_month_from_drom_date(configuration.date_start)
    end_date = extract_month_from_drom_date(configuration.date_end)

    if start_date and manufacture_date < start_date:
        return False

    if end_date and manufacture_date > end_date:
        return False

    return True


# =========================================================
# --- CSRF ---
# =========================================================

@api_view(['GET'])
@permission_classes([AllowAny])
def get_csrf_token(request):
    token = get_token(request)
    return Response({'csrf_token': token})


@api_view(['POST'])
@permission_classes([AllowAny])
def logout(request):
    refresh_token = request.data.get('refresh')

    if not refresh_token:
        return Response({'detail': 'Refresh token is required.'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        RefreshToken(refresh_token).blacklist()
    except TokenError:
        return Response({'detail': 'Refresh token is invalid.'}, status=status.HTTP_401_UNAUTHORIZED)

    return Response(status=status.HTTP_204_NO_CONTENT)


# =========================================================
# --- BRAND FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_all_brands(request):
    try:
        queryset = Brand.objects.all()

        name = request.GET.get('name')
        if name:
            queryset = queryset.filter(name__icontains=name)

        ordering = request.GET.get('ordering')
        if ordering:
            queryset = queryset.order_by(ordering)

        paginator = Pagination()
        paginated = paginator.paginate_queryset(queryset, request)
        serializer = BrandSerializer(paginated, many=True)
        return paginator.get_paginated_response(serializer.data)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_brand(request, pk):
    try:
        brand = Brand.objects.filter(pk=pk).first()
        if not brand:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = BrandSerializer(brand)
        return Response(serializer.data)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def post_brand(request):
    try:
        serializer = BrandSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_brand(request, pk):
    try:
        brand = Brand.objects.filter(pk=pk).first()
        if not brand:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = BrandSerializer(
            brand,
            data=request.data,
            partial=(request.method == 'PATCH')
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_brand(request, pk):
    try:
        brand = Brand.objects.filter(pk=pk).first()
        if not brand:
            return Response(status=status.HTTP_404_NOT_FOUND)

        brand.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


# =========================================================
# --- MODEL FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_all_models(request):
    try:
        queryset = Model.objects.all()

        name = request.GET.get('name')
        if name:
            queryset = queryset.filter(name__icontains=name)

        brand_id = request.GET.get('brand_id')
        if brand_id:
            queryset = queryset.filter(brand_id=brand_id)

        ordering = request.GET.get('ordering')
        if ordering:
            queryset = queryset.order_by(ordering)

        paginator = Pagination()
        paginated = paginator.paginate_queryset(queryset, request)
        serializer = ModelSerializer(paginated, many=True)
        return paginator.get_paginated_response(serializer.data)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_model(request, pk):
    try:
        obj = Model.objects.filter(pk=pk).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ModelSerializer(obj)
        return Response(serializer.data)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def post_model(request):
    try:
        serializer = ModelSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_model(request, pk):
    try:
        obj = Model.objects.filter(pk=pk).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ModelSerializer(
            obj,
            data=request.data,
            partial=(request.method == 'PATCH')
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_model(request, pk):
    try:
        obj = Model.objects.filter(pk=pk).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


# =========================================================
# --- GENERATION FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_all_generations(request):
    try:
        queryset = Generation.objects.all()

        model_id = request.GET.get('model_id')
        if model_id:
            queryset = queryset.filter(model_id=model_id)

        manufacture_date = request.GET.get('manufacture_date')
        manufacture_date_value = None
        if manufacture_date:
            try:
                manufacture_date_value = date.fromisoformat(f'{manufacture_date}-01')
            except ValueError:
                return Response(
                    {'manufacture_date': 'Используйте формат YYYY-MM.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        ordering = request.GET.get('ordering')
        if ordering:
            queryset = queryset.order_by(ordering)

        if manufacture_date_value:
            queryset = [
                generation
                for generation in queryset
                if configuration_matches_month(generation, manufacture_date_value)
            ]

        paginator = Pagination()
        paginated = paginator.paginate_queryset(queryset, request)
        serializer = GenerationCardSerializer(
            paginated,
            many=True,
            context={'request': request}
        )
        return paginator.get_paginated_response(serializer.data)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_generation(request, pk):
    try:
        obj = Generation.objects.filter(pk=pk).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = GenerationCardSerializer(
            obj,
            context={'request': request}
        )
        return Response(serializer.data)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_model_filter_options(request):
    try:
        model_id = request.GET.get('model_id')

        if not model_id:
            return Response(
                {'error': 'model_id is required'},
                status=status.HTTP_400_BAD_REQUEST
            )

        generations = Generation.objects.filter(model_id=model_id)

        car_data = CarData.objects.filter(
            configuration__generation__model_id=model_id
        )

        regions = []
        for region in generations.values_list('region', flat=True).distinct():
            regions.append({
                'value': region,
                'label': normalize_region_name(region),
            })

        drive_types = list(
            car_data
            .exclude(drive_type__isnull=True)
            .exclude(drive_type='')
            .values_list('drive_type', flat=True)
            .distinct()
        )

        fuel_types = list(
            car_data
            .exclude(fuel_type__isnull=True)
            .exclude(fuel_type='')
            .values_list('fuel_type', flat=True)
            .distinct()
        )

        engine_models = list(
            car_data
            .exclude(engine_model__isnull=True)
            .exclude(engine_model='')
            .values_list('engine_model', flat=True)
            .distinct()
        )

        transmissions = list(
            car_data
            .exclude(transmission__isnull=True)
            .exclude(transmission='')
            .values_list('transmission', flat=True)
            .distinct()
        )

        seats_counts = list(
            car_data
            .exclude(seats_count__isnull=True)
            .exclude(seats_count='')
            .values_list('seats_count', flat=True)
            .distinct()
        )

        return Response({
            'regions': regions,
            'drive_types': drive_types,
            'fuel_types': fuel_types,
            'engine_models': engine_models,
            'transmissions': transmissions,
            'seats_counts': seats_counts,
        })

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_filtered_generations(request):
    try:
        model_id = request.GET.get('model_id')

        if not model_id:
            return Response(
                {'error': 'model_id is required'},
                status=status.HTTP_400_BAD_REQUEST
            )

        region = request.GET.get('region')
        drive_type = request.GET.get('drive_type')
        fuel_type = request.GET.get('fuel_type')
        engine_model = request.GET.get('engine_model')
        transmission = request.GET.get('transmission')
        seats_count = request.GET.get('seats_count')

        queryset = Generation.objects.filter(model_id=model_id)

        if region:
            queryset = queryset.filter(region=region)

        car_filter = {}

        if drive_type:
            car_filter['configuration__cardata__drive_type'] = drive_type

        if fuel_type:
            car_filter['configuration__cardata__fuel_type'] = fuel_type

        if engine_model:
            car_filter['configuration__cardata__engine_model'] = engine_model

        if transmission:
            car_filter['configuration__cardata__transmission'] = transmission

        if seats_count:
            car_filter['configuration__cardata__seats_count'] = seats_count

        if car_filter:
            queryset = queryset.filter(**car_filter)

        queryset = queryset.distinct().order_by('-date_start', '-id')

        paginator = Pagination()
        paginated = paginator.paginate_queryset(queryset, request)
        serializer = GenerationCardSerializer(
            paginated,
            many=True,
            context={'request': request}
        )

        return paginator.get_paginated_response(serializer.data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def post_generation(request):
    try:
        serializer = GenerationSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_generation(request, pk):
    try:
        obj = Generation.objects.filter(pk=pk).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = GenerationSerializer(
            obj,
            data=request.data,
            partial=(request.method == 'PATCH')
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_generation(request, pk):
    try:
        obj = Generation.objects.filter(pk=pk).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


# =========================================================
# --- CONFIGURATION FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_all_configurations(request):
    try:
        queryset = Configuration.objects.all()

        generation_id = request.GET.get('generation_id')
        if generation_id:
            queryset = queryset.filter(generation_id=generation_id)

        ordering = request.GET.get('ordering')
        if ordering:
            queryset = queryset.order_by(ordering)

        paginator = Pagination()
        paginated = paginator.paginate_queryset(queryset, request)
        serializer = ConfigurationSerializer(paginated, many=True)
        return paginator.get_paginated_response(serializer.data)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_configuration(request, pk):
    try:
        obj = Configuration.objects.filter(pk=pk).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ConfigurationSerializer(obj)
        return Response(serializer.data)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_configuration_filter_options(request):
    try:
        generation_id = request.GET.get('generation_id')

        if not generation_id:
            return Response(
                {'error': 'generation_id is required'},
                status=status.HTTP_400_BAD_REQUEST
            )

        manufacture_date = request.GET.get('manufacture_date')
        manufacture_date_value = None

        if manufacture_date:
            try:
                manufacture_date_value = date.fromisoformat(f'{manufacture_date}-01')
            except ValueError:
                return Response(
                    {'manufacture_date': 'Используйте формат YYYY-MM.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        configurations = list(
            Configuration.objects
            .filter(generation_id=generation_id)
            .order_by('id')
        )

        if manufacture_date_value:
            configurations = [
                configuration
                for configuration in configurations
                if configuration_matches_month(configuration, manufacture_date_value)
            ]

        drive_type = request.GET.get('drive_type')
        fuel_type = request.GET.get('fuel_type')
        engine_model = request.GET.get('engine_model')
        transmission = request.GET.get('transmission')
        seats_count = request.GET.get('seats_count')
        engine_power = request.GET.get('engine_power')
        body_code = request.GET.get('body_code')
        front_tires = request.GET.get('front_tires')
        rear_tires = request.GET.get('rear_tires')

        base_car_data = CarData.objects.filter(
            configuration_id__in=[configuration.id for configuration in configurations]
        )

        selected_filters = {
            'drive_type': drive_type,
            'fuel_type': fuel_type,
            'engine_model': engine_model,
            'transmission': transmission,
            'seats_count': seats_count,
            'engine_power_kw': engine_power,
            'front_tires': front_tires,
            'rear_tires': rear_tires,
        }

        def get_car_data_without(excluded_field=None):
            filtered_car_data = base_car_data

            for field_name, value in selected_filters.items():
                if field_name != excluded_field and value:
                    filtered_car_data = filtered_car_data.filter(
                        **{field_name: value}
                    )

            if excluded_field != 'body_code' and body_code:
                matching_configuration_ids = [
                    row.configuration_id
                    for row in filtered_car_data
                    if normalize_body_mark(row.body_mark) == body_code
                ]
                filtered_car_data = filtered_car_data.filter(
                    configuration_id__in=matching_configuration_ids
                )

            return filtered_car_data

        car_data = get_car_data_without()

        drive_types = list(
            get_car_data_without('drive_type')
            .exclude(drive_type__isnull=True)
            .exclude(drive_type='')
            .values_list('drive_type', flat=True)
            .distinct()
            .order_by('drive_type')
        )

        fuel_types = list(
            get_car_data_without('fuel_type')
            .exclude(fuel_type__isnull=True)
            .exclude(fuel_type='')
            .values_list('fuel_type', flat=True)
            .distinct()
            .order_by('fuel_type')
        )

        engine_models = list(
            get_car_data_without('engine_model')
            .exclude(engine_model__isnull=True)
            .exclude(engine_model='')
            .values_list('engine_model', flat=True)
            .distinct()
            .order_by('engine_model')
        )

        transmissions = list(
            get_car_data_without('transmission')
            .exclude(transmission__isnull=True)
            .exclude(transmission='')
            .values_list('transmission', flat=True)
            .distinct()
            .order_by('transmission')
        )

        seats_counts = list(
            get_car_data_without('seats_count')
            .exclude(seats_count__isnull=True)
            .exclude(seats_count='')
            .values_list('seats_count', flat=True)
            .distinct()
            .order_by('seats_count')
        )

        engine_powers_kw = list(
            get_car_data_without('engine_power_kw')
            .exclude(engine_power_kw__isnull=True)
            .values_list('engine_power_kw', flat=True)
            .distinct()
            .order_by('engine_power_kw')
        )

        body_marks_raw = list(
            get_car_data_without('body_code')
            .exclude(body_mark__isnull=True)
            .exclude(body_mark='')
            .values_list('body_mark', flat=True)
            .distinct()
        )

        body_marks = []

        for body_mark in body_marks_raw:
            normalized_body_mark = normalize_body_mark(body_mark)

            if normalized_body_mark and normalized_body_mark not in body_marks:
                body_marks.append(normalized_body_mark)

        body_marks = sorted(body_marks)

        front_tires = list(
            get_car_data_without('front_tires')
            .exclude(front_tires__isnull=True)
            .exclude(front_tires='')
            .values_list('front_tires', flat=True)
            .distinct()
            .order_by('front_tires')
        )

        rear_tires = list(
            get_car_data_without('rear_tires')
            .exclude(rear_tires__isnull=True)
            .exclude(rear_tires='')
            .values_list('rear_tires', flat=True)
            .distinct()
            .order_by('rear_tires')
        )

        turbo_values = list(
            car_data
            .exclude(turbo_present__isnull=True)
            .values_list('turbo_present', flat=True)
            .distinct()
        )

        return Response({
            'drive_types': drive_types,
            'fuel_types': fuel_types,
            'engine_models': engine_models,
            'transmissions': transmissions,
            'seats_counts': seats_counts,
            'engine_powers_kw': engine_powers_kw,
            'body_marks': body_marks,
            'front_tires': front_tires,
            'rear_tires': rear_tires,
            'turbo_values': turbo_values,
        })

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_filtered_configurations(request):
    try:
        generation_id = request.GET.get('generation_id')

        if not generation_id:
            return Response(
                {'error': 'generation_id is required'},
                status=status.HTTP_400_BAD_REQUEST
            )

        name = request.GET.get('name')
        drive_type = request.GET.get('drive_type')
        fuel_type = request.GET.get('fuel_type')
        engine_model = request.GET.get('engine_model')
        transmission = request.GET.get('transmission')
        seats_count = request.GET.get('seats_count')

        manufacture_year = request.GET.get('manufacture_year')
        manufacture_date = request.GET.get('manufacture_date')
        engine_power = request.GET.get('engine_power')
        body_code = request.GET.get('body_code')
        front_tires = request.GET.get('front_tires')
        rear_tires = request.GET.get('rear_tires')
        turbo_present = normalize_bool_param(request.GET.get('turbo_present'))

        queryset = (
            Configuration.objects
            .filter(generation_id=generation_id)
            .select_related('generation')
        )

        if name:
            queryset = queryset.filter(name__icontains=name)

        car_filter = {}

        if drive_type:
            car_filter['cardata__drive_type'] = drive_type

        if fuel_type:
            car_filter['cardata__fuel_type'] = fuel_type

        if engine_model:
            car_filter['cardata__engine_model'] = engine_model

        if transmission:
            car_filter['cardata__transmission'] = transmission

        if seats_count:
            car_filter['cardata__seats_count'] = seats_count

        if turbo_present is not None:
            car_filter['cardata__turbo_present'] = turbo_present

        if engine_power:
            car_filter['cardata__engine_power_kw'] = engine_power

        if car_filter:
            queryset = queryset.filter(**car_filter)

        if front_tires:
            queryset = queryset.filter(cardata__front_tires=front_tires)

        if rear_tires:
            queryset = queryset.filter(cardata__rear_tires=rear_tires)

        queryset = queryset.distinct().order_by('name', 'date_start', 'id')

        if body_code:
            filtered_ids = []

            for configuration in queryset:
                car_data = CarData.objects.filter(configuration_id=configuration.id).first()

                if not car_data:
                    continue

                normalized_body_mark = normalize_body_mark(car_data.body_mark)

                if normalized_body_mark == body_code:
                    filtered_ids.append(configuration.id)

            queryset = Configuration.objects.filter(id__in=filtered_ids).order_by('name', 'date_start', 'id')

        if manufacture_year:
            filtered_ids = [
                configuration.id
                for configuration in queryset
                if configuration_matches_year(configuration, manufacture_year)
            ]

            queryset = Configuration.objects.filter(id__in=filtered_ids).order_by('name', 'date_start', 'id')

        if manufacture_date:
            try:
                manufacture_date_value = date.fromisoformat(f'{manufacture_date}-01')
            except ValueError:
                return Response(
                    {'manufacture_date': 'Используйте формат YYYY-MM.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            filtered_ids = [
                configuration.id
                for configuration in queryset
                if configuration_matches_month(configuration, manufacture_date_value)
            ]

            queryset = Configuration.objects.filter(id__in=filtered_ids).order_by('name', 'date_start', 'id')

        paginator = Pagination()
        paginated = paginator.paginate_queryset(queryset, request)
        serializer = ConfigurationSerializer(paginated, many=True)

        return paginator.get_paginated_response(serializer.data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def post_configuration(request):
    try:
        serializer = ConfigurationSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_configuration(request, pk):
    try:
        obj = Configuration.objects.filter(pk=pk).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ConfigurationSerializer(
            obj,
            data=request.data,
            partial=(request.method == 'PATCH')
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_configuration(request, pk):
    try:
        obj = Configuration.objects.filter(pk=pk).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


# =========================================================
# --- CAR-DATA FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_all_car_data(request):
    try:
        queryset = CarData.objects.all()

        configuration_id = request.GET.get('configuration_id')
        if configuration_id:
            queryset = queryset.filter(configuration_id=configuration_id)

        ordering = request.GET.get('ordering')
        if ordering:
            queryset = queryset.order_by(ordering)

        paginator = Pagination()
        paginated = paginator.paginate_queryset(queryset, request)
        serializer = CarDataSerializer(paginated, many=True)
        return paginator.get_paginated_response(serializer.data)
    except Exception:
        return Response(status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_car_data(request, pk):
    try:
        obj = CarData.objects.get(pk=pk)
        serializer = CarDataSerializer(obj)
        return Response(serializer.data)
    except CarData.DoesNotExist:
        return Response(status=status.HTTP_404_NOT_FOUND)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_car_data_by_configuration(request, configuration_id):
    try:
        obj = (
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

        if not obj:
            return Response(
                {'error': 'Car data not found for this configuration'},
                status=status.HTTP_404_NOT_FOUND
            )

        serializer = CarDataProtocolSerializer(obj)
        return Response(serializer.data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def post_car_data(request):
    serializer = CarDataSerializer(data=request.data)
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_car_data(request, pk):
    try:
        obj = CarData.objects.get(pk=pk)
    except CarData.DoesNotExist:
        return Response(status=status.HTTP_404_NOT_FOUND)

    serializer = CarDataSerializer(
        obj,
        data=request.data,
        partial=(request.method == 'PATCH')
    )
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_car_data(request, pk):
    try:
        obj = CarData.objects.get(pk=pk)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    except CarData.DoesNotExist:
        return Response(status=status.HTTP_404_NOT_FOUND)


# =========================================================
# --- PROTOCOL FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_all_protocols(request):
    try:
        release_expired_protocol_locks()
        queryset = (
            Protocol.objects
            .select_related('locked_by__employee_profile', 'cancelled_by__employee_profile')
            .order_by('-created_at')
        )

        if is_measurer_request(request):
            queryset = queryset.filter(user_id=request.user.id)

        if user_has_role(request.user, 'operator'):
            queryset = queryset.filter(status__in=['operator', 'revision'])

        user_id = request.GET.get('user_id')
        if user_id:
            queryset = queryset.filter(user_id=user_id)

        status_value = request.GET.get('status')
        if status_value:
            if user_has_role(request.user, 'operator'):
                queryset = queryset.filter(status__in=['operator', 'revision'])
            queryset = queryset.filter(status=status_value)

        car_id = request.GET.get('car_id')
        if car_id:
            queryset = queryset.filter(car_id=car_id)

        paginator = Pagination()
        paginated = paginator.paginate_queryset(queryset, request)
        serializer = ProtocolSerializer(paginated, many=True)
        return paginator.get_paginated_response(serializer.data)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol(request, pk):
    try:
        protocol = Protocol.objects.filter(pk=pk).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        if not user_can_access_protocol(request, protocol):
            return Response(status=status.HTTP_403_FORBIDDEN)

        serializer = ProtocolSerializer(protocol)
        return Response(serializer.data)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_protocol(request):
    try:
        data = request.data.copy()
        data['user'] = request.user.id

        # Номер протокола теперь формируется после создания,
        # потому что нужен id протокола.
        data.pop('protocol_number', None)

        # Дата отбора — день создания протокола замерщиком; с сайта не задается.
        data['protocol_date'] = str(timezone.localdate())

        if not data.get('owner_name'):
            data['owner_name'] = ''

        if not data.get('owner_type'):
            data['owner_type'] = 'individual'

        data['status'] = 'measurement'

        serializer = ProtocolCreateSerializer(data=data)

        if serializer.is_valid():
            protocol = serializer.save(user=request.user)

            protocol.protocol_number = str(protocol.id).zfill(5)
            protocol.save(update_fields=['protocol_number'])

            # Папка нужна сразу; если диск недоступен, протокол всё равно создаём —
            # папка появится при первом фото или DOCX.
            try:
                create_protocol_dir(protocol)
            except OSError:
                logger.exception('Protocol %s folder was not created', protocol.id)

            return Response(
                ProtocolSerializer(protocol).data,
                status=status.HTTP_201_CREATED
            )

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_protocol(request, pk):
    try:
        protocol = Protocol.objects.filter(pk=pk).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        if not user_can_access_protocol(request, protocol):
            return Response(status=status.HTTP_403_FORBIDDEN)

        data = request.data.copy()
        data['user'] = protocol.user_id

        partial = request.method == 'PATCH'
        serializer = ProtocolSerializer(protocol, data=data, partial=partial)

        if serializer.is_valid():
            protocol = serializer.save()

            if protocol.status in ['approved', 'cancelled']:
                protocol.locked_by = None
                protocol.locked_at = None
                protocol.save(update_fields=['locked_by', 'locked_at'])

            # VIN входит в имя папки: при его смене папка переименовывается.
            files_warning = sync_protocol_folder(protocol)
            if files_warning:
                logger.warning('Protocol %s folder was not renamed: %s', protocol.id, files_warning)

            notify_protocol_status_changed(protocol)

            return Response({**ProtocolSerializer(protocol).data, 'files_warning': files_warning})

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def start_protocol_editing(request, pk):
    try:
        lock_was_expired = False

        with transaction.atomic():
            protocol = Protocol.objects.select_for_update().filter(pk=pk).first()

            if not protocol:
                return Response(status=status.HTTP_404_NOT_FOUND)

            if not user_can_access_protocol(request, protocol):
                return Response(status=status.HTTP_403_FORBIDDEN)

            if protocol.status in {'approved', 'cancelled'}:
                return Response(
                    {
                        'detail': 'Этот протокол нельзя занять для редактирования.'
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if protocol.locked_by_id:
                if protocol.locked_by_id == request.user.id:
                    protocol.locked_at = timezone.now()
                    protocol.save(update_fields=['locked_at'])

                    return Response(ProtocolSerializer(protocol).data)

                if not is_protocol_lock_expired(protocol):
                    return Response(
                        {
                            'detail': 'Протокол уже редактируется другим пользователем.',
                            'locked_by_id': protocol.locked_by_id,
                            'locked_by_username': (
                                protocol.locked_by.username
                                if protocol.locked_by
                                else None
                            ),
                        },
                        status=423,
                    )

                lock_was_expired = True

            protocol.locked_by = request.user
            protocol.locked_at = timezone.now()
            protocol.save(update_fields=['locked_by', 'locked_at'])

        notify_protocol_status_changed(protocol)

        return Response({
            **ProtocolSerializer(protocol).data,
            'lock_was_expired': lock_was_expired,
        })

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def protocol_heartbeat(request, pk):
    try:
        with transaction.atomic():
            protocol = Protocol.objects.select_for_update().filter(pk=pk).first()

            if not protocol:
                return Response(status=status.HTTP_404_NOT_FOUND)

            if not user_can_access_protocol(request, protocol):
                return Response(status=status.HTTP_403_FORBIDDEN)

            lock_restored = protocol.locked_by_id != request.user.id
            if lock_restored:
                # Блокировка пропала (вкладку перезагрузили, телефон «уснул») — возвращаем ее,
                # если протокол за это время никто другой не занял.
                if protocol.locked_by_id and not is_protocol_lock_expired(protocol):
                    return Response(
                        {'detail': 'Протокол занят другим пользователем.'},
                        status=status.HTTP_403_FORBIDDEN
                    )
                protocol.locked_by = request.user

            protocol.locked_at = timezone.now()
            protocol.save(update_fields=['locked_by', 'locked_at'])

        if lock_restored:
            notify_protocol_status_changed(protocol)

        return Response({
            'status': protocol.status,
            'locked_at': protocol.locked_at,
            'lock_restored': lock_restored,
        })

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@csrf_exempt
def release_protocol_lock_beacon(request, pk):
    """
    Снятие блокировки при закрытии вкладки (navigator.sendBeacon из ProtocolInspection).

    Beacon не умеет передавать заголовок Authorization, поэтому access-токен приходит
    в теле ({"token": ...}). Снимается только блокировка самого пользователя.
    """
    if request.method != 'POST':
        return HttpResponse(status=405)

    try:
        raw_token = json.loads(request.body or b'{}').get('token')
        authentication = JWTAuthentication()
        user = authentication.get_user(authentication.get_validated_token(raw_token))
    except (ValueError, AttributeError, InvalidToken, TokenError, AuthenticationFailed):
        return HttpResponse(status=401)

    with transaction.atomic():
        protocol = (
            Protocol.objects
            .select_for_update()
            .filter(pk=pk, locked_by_id=user.id)
            .first()
        )
        if protocol:
            protocol.locked_by = None
            protocol.locked_at = None
            protocol.save(update_fields=['locked_by', 'locked_at'])

    if protocol:
        notify_protocol_status_changed(protocol)

    return HttpResponse(status=204)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def return_protocol_to_draft(request, pk):
    try:
        with transaction.atomic():
            protocol = Protocol.objects.select_for_update().filter(pk=pk).first()

            if not protocol:
                return Response(status=status.HTTP_404_NOT_FOUND)

            if not user_can_access_protocol(request, protocol):
                return Response(status=status.HTTP_403_FORBIDDEN)

            if protocol.status in {'approved', 'cancelled'}:
                if not is_protocol_reviewer_or_superuser_request(request):
                    return Response(status=status.HTTP_403_FORBIDDEN)

                protocol.status = 'operator'
                protocol.returned_for_revision = False
                protocol.revision_comment = None
                protocol.cancelled_by = None
                protocol.cancelled_at = None
                protocol.locked_by = request.user
                protocol.locked_at = timezone.now()

                with protocol_files_moved_to(protocol, IN_PROGRESS):
                    protocol.save(update_fields=[
                        'status',
                        'files_location',
                        'returned_for_revision',
                        'revision_comment',
                        'cancelled_by',
                        'cancelled_at',
                        'locked_by',
                        'locked_at',
                    ])
            elif protocol.locked_by_id == request.user.id:
                protocol.locked_by = None
                protocol.locked_at = None
                protocol.save(update_fields=['locked_by', 'locked_at'])

        notify_protocol_status_changed(protocol)

        return Response(ProtocolSerializer(protocol).data)

    except ProtocolStorageError as error:
        logger.warning('Protocol %s files were not moved: %s', pk, error)
        return Response({'detail': str(error)}, status=status.HTTP_409_CONFLICT)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def submit_protocol_to_operator(request, pk):
    try:
        with transaction.atomic():
            protocol = Protocol.objects.select_for_update().filter(pk=pk).first()

            if not protocol:
                return Response(status=status.HTTP_404_NOT_FOUND)

            if not user_can_edit_protocol(request, protocol):
                return Response(
                    {'detail': 'Протокол должен быть открыт вами для передачи оператору.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

            if protocol.status != 'measurement':
                return Response(
                    {'detail': 'Передать оператору можно только протокол замерщика.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            protocol.status = 'operator'
            protocol.locked_by = None
            protocol.locked_at = None
            protocol.save(update_fields=['status', 'locked_by', 'locked_at'])

        notify_protocol_status_changed(protocol)
        return Response(ProtocolSerializer(protocol).data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def submit_protocol_for_review(request, pk):
    try:
        with transaction.atomic():
            protocol = Protocol.objects.select_for_update().filter(pk=pk).first()

            if not protocol:
                return Response(status=status.HTTP_404_NOT_FOUND)

            if not user_can_edit_protocol(request, protocol):
                return Response(
                    {'detail': 'Протокол должен быть открыт вами для отправки на проверку.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

            if protocol.status not in {'operator', 'revision'}:
                return Response(
                    {'detail': 'На проверку можно отправить протокол оператора.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            protocol.status = 'review'
            protocol.returned_for_revision = False
            protocol.revision_comment = None
            protocol.cancelled_by = None
            protocol.cancelled_at = None
            protocol.locked_by = None
            protocol.locked_at = None
            protocol.save(update_fields=[
                'status',
                'returned_for_revision',
                'revision_comment',
                'cancelled_by',
                'cancelled_at',
                'locked_by',
                'locked_at',
            ])

        notify_protocol_status_changed(protocol)
        return Response(ProtocolSerializer(protocol).data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def select_protocol_configuration(request, pk):
    try:
        generation_id = request.data.get('generation_id')
        configuration_id = request.data.get('configuration_id')
        manufacture_date = request.data.get('manufacture_date')

        if not generation_id or not configuration_id:
            return Response(
                {'detail': 'generation_id и configuration_id обязательны.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        manufacture_date_value = None
        if manufacture_date:
            try:
                manufacture_date_value = date.fromisoformat(f'{manufacture_date}-01')
            except ValueError:
                return Response(
                    {'detail': 'manufacture_date должен быть в формате YYYY-MM.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        with transaction.atomic():
            protocol = Protocol.objects.select_for_update().filter(pk=pk).first()
            if not protocol:
                return Response(status=status.HTTP_404_NOT_FOUND)

            if not user_can_edit_protocol(request, protocol):
                return Response(
                    {'detail': 'Протокол должен быть открыт вами для выбора конфигурации.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

            generation = Generation.objects.filter(
                pk=generation_id,
                model_id=protocol.model_id,
            ).first()
            configuration = Configuration.objects.filter(
                pk=configuration_id,
                generation_id=generation_id,
            ).first()

            if not generation or not configuration:
                return Response(
                    {'detail': 'Поколение или конфигурация не соответствуют протоколу.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if manufacture_date_value and not configuration_matches_month(
                configuration,
                manufacture_date_value,
            ):
                return Response(
                    {'detail': 'Конфигурация не выпускалась в указанный месяц.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            car_data = (
                CarData.objects
                .select_related(
                    'configuration',
                    'configuration__generation',
                    'configuration__generation__model',
                    'configuration__generation__model__brand',
                )
                .filter(configuration_id=configuration.id)
                .first()
            )
            protocol.generation = generation
            protocol.configuration = configuration
            protocol.car = car_data
            protocol.manufacture_date = manufacture_date_value
            protocol_update_fields = ['generation', 'configuration', 'car', 'manufacture_date']

            if car_data:
                defaults = ProtocolCreateSerializer().get_car_data_defaults(car_data)
                protocol_dash_fields = set(protocol.dash_fields or [])
                for field_name, value in defaults['protocol'].items():
                    if (
                        field_name not in protocol_dash_fields
                        and value is not None
                        and getattr(protocol, field_name) in (None, '')
                    ):
                        setattr(protocol, field_name, value)
                        protocol_update_fields.append(field_name)

                measurement, _ = ProtocolMeasurement.objects.get_or_create(
                    protocol=protocol,
                )
                measurement_dash_fields = set(measurement.dash_fields or [])
                measurement_update_fields = []
                for field_name, value in defaults['measurement'].items():
                    is_drom_mass = field_name == 'vehicle_weight_kg'
                    if (
                        field_name not in measurement_dash_fields
                        and (
                            is_drom_mass
                            or (value is not None and getattr(measurement, field_name) in (None, ''))
                        )
                        and getattr(measurement, field_name) != value
                    ):
                        setattr(measurement, field_name, value)
                        measurement_update_fields.append(field_name)
                if measurement_update_fields:
                    measurement.save(update_fields=measurement_update_fields)

                brake, _ = ProtocolBrake.objects.get_or_create(
                    protocol=protocol,
                )
                brake_dash_fields = set(brake.dash_fields or [])
                brake_update_fields = []
                for field_name, value in defaults['brake'].items():
                    if (
                        field_name not in brake_dash_fields
                        and value is not None
                        and getattr(brake, field_name) in (None, '')
                    ):
                        setattr(brake, field_name, value)
                        brake_update_fields.append(field_name)
                if brake_update_fields:
                    brake.save(update_fields=brake_update_fields)

            protocol.save(update_fields=protocol_update_fields)

        return Response(ProtocolSerializer(protocol).data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def manager_release_protocol_lock(request, pk):
    try:
        if not is_protocol_reviewer_or_superuser_request(request):
            return Response(
                {'detail': 'Освободить занятый протокол может только руководитель или исполнительный директор.'},
                status=status.HTTP_403_FORBIDDEN
            )

        with transaction.atomic():
            protocol = Protocol.objects.select_for_update().filter(pk=pk).first()

            if not protocol:
                return Response(status=status.HTTP_404_NOT_FOUND)

            protocol.locked_by = None
            protocol.locked_at = None
            protocol.save(update_fields=['locked_by', 'locked_at'])

        notify_protocol_status_changed(protocol)

        return Response(ProtocolSerializer(protocol).data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def approve_protocol(request, pk):
    try:
        if not is_protocol_reviewer_or_superuser_request(request):
            return Response(
                {'detail': 'Утвердить протокол может только руководитель или исполнительный директор.'},
                status=status.HTTP_403_FORBIDDEN
            )

        # Имя папки должно совпадать с VIN до переноса (если раньше не вышло).
        # Вне транзакции: откат не вернёт переименованную на диске папку.
        unlocked_protocol = Protocol.objects.filter(pk=pk).first()
        if unlocked_protocol:
            files_warning = sync_protocol_folder(unlocked_protocol)
            if files_warning:
                logger.warning('Protocol %s folder was not renamed: %s', pk, files_warning)

        with transaction.atomic():
            protocol = Protocol.objects.select_for_update().filter(pk=pk).first()

            if not protocol:
                return Response(status=status.HTTP_404_NOT_FOUND)

            if protocol.status != 'review':
                return Response(
                    {'detail': 'Утвердить можно только протокол на проверке.'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            protocol.status = 'approved'
            protocol.returned_for_revision = False
            protocol.revision_comment = None
            protocol.cancelled_by = None
            protocol.cancelled_at = None
            protocol.locked_by = None
            protocol.locked_at = None

            # Сначала переносим папку, потом сохраняем статус;
            # если сохранить не удалось, папка вернётся назад.
            with protocol_files_moved_to(protocol, COMPLETED):
                protocol.save(update_fields=[
                    'status',
                    'files_location',
                    'returned_for_revision',
                    'revision_comment',
                    'cancelled_by',
                    'cancelled_at',
                    'locked_by',
                    'locked_at',
                ])

        notify_protocol_status_changed(protocol)

        return Response(ProtocolSerializer(protocol).data)

    except ProtocolStorageError as error:
        logger.warning('Protocol %s files were not moved: %s', pk, error)
        return Response({'detail': str(error)}, status=status.HTTP_409_CONFLICT)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def cancel_protocol(request, pk):
    try:
        if not is_protocol_reviewer_or_superuser_request(request):
            return Response(
                {'detail': 'Вернуть протокол на доработку может только руководитель или исполнительный директор.'},
                status=status.HTTP_403_FORBIDDEN
            )

        with transaction.atomic():
            protocol = Protocol.objects.select_for_update().filter(pk=pk).first()

            if not protocol:
                return Response(status=status.HTTP_404_NOT_FOUND)

            if protocol.status != 'review':
                return Response(
                    {'detail': 'На доработку можно вернуть только протокол на проверке.'},
                    status=status.HTTP_400_BAD_REQUEST
                )

            revision_comment = str(
                request.data.get('revision_comment', '')
            ).strip()

            protocol.status = 'revision'
            protocol.returned_for_revision = True
            protocol.revision_comment = revision_comment
            protocol.cancelled_by = request.user
            protocol.cancelled_at = timezone.now()
            protocol.locked_by = None
            protocol.locked_at = None

            protocol.save(update_fields=[
                'status',
                'returned_for_revision',
                'revision_comment',
                'cancelled_by',
                'cancelled_at',
                'locked_by',
                'locked_at',
            ])

        notify_protocol_status_changed(protocol)

        return Response(ProtocolSerializer(protocol).data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()

@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_protocol(request, pk):
    try:
        protocol = Protocol.objects.filter(pk=pk).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        if not user_can_access_protocol(request, protocol):
            return Response(status=status.HTTP_403_FORBIDDEN)

        file_dirs = protocol_file_dirs(protocol)
        protocol.delete()
        remove_dirs(file_dirs)
        return Response(status=status.HTTP_204_NO_CONTENT)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


# =========================================================
# --- PROTOCOL-MEASUREMENT FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_measurement(request, protocol_id):
    try:
        obj = ProtocolMeasurement.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ProtocolMeasurementSerializer(obj)
        return Response(serializer.data)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_protocol_measurement(request, protocol_id):
    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        if not user_can_access_protocol(request, protocol):
            return Response(status=status.HTTP_403_FORBIDDEN)

        existing = ProtocolMeasurement.objects.filter(protocol_id=protocol_id).first()
        if existing:
            return Response(
                {'error': 'Measurement already exists for this protocol'},
                status=status.HTTP_400_BAD_REQUEST
            )

        data = request.data.copy()
        data['protocol'] = protocol_id

        # Замерщик не видит масс, проверку 1–5 % делает оператор.
        serializer = ProtocolMeasurementSerializer(
            data=data,
            context={'skip_drom_mass_check': is_measurer_request(request)},
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_protocol_measurement(request, protocol_id):
    try:
        obj = ProtocolMeasurement.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        data = request.data.copy()
        data['protocol'] = protocol_id

        # Замерщик не видит масс, проверку 1–5 % делает оператор.
        serializer = ProtocolMeasurementSerializer(
            obj,
            data=data,
            partial=(request.method == 'PATCH'),
            context={'skip_drom_mass_check': is_measurer_request(request)},
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


# =========================================================
# --- PROTOCOL-BRAKE FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_brake(request, protocol_id):
    try:
        obj = ProtocolBrake.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ProtocolBrakeSerializer(obj)
        return Response(serializer.data)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_protocol_brake(request, protocol_id):
    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        existing = ProtocolBrake.objects.filter(protocol_id=protocol_id).first()
        if existing:
            return Response(
                {'error': 'Brake already exists for this protocol'},
                status=status.HTTP_400_BAD_REQUEST
            )

        data = request.data.copy()
        data['protocol'] = protocol_id

        serializer = ProtocolBrakeSerializer(data=data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_protocol_brake(request, protocol_id):
    try:
        obj = ProtocolBrake.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        data = request.data.copy()
        data['protocol'] = protocol_id

        serializer = ProtocolBrakeSerializer(
            obj,
            data=data,
            partial=(request.method == 'PATCH')
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


# =========================================================
# --- PROTOCOL-LIGHT FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_light(request, protocol_id):
    try:
        obj = ProtocolLight.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ProtocolLightSerializer(obj)
        return Response(serializer.data)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_protocol_light(request, protocol_id):
    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        existing = ProtocolLight.objects.filter(protocol_id=protocol_id).first()
        if existing:
            return Response(
                {'error': 'Light already exists for this protocol'},
                status=status.HTTP_400_BAD_REQUEST
            )

        data = request.data.copy()
        data['protocol'] = protocol_id

        serializer = ProtocolLightSerializer(data=data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_protocol_light(request, protocol_id):
    try:
        obj = ProtocolLight.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        data = request.data.copy()
        data['protocol'] = protocol_id

        serializer = ProtocolLightSerializer(
            obj,
            data=data,
            partial=(request.method == 'PATCH')
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


ALLOWED_PHOTO_EXTENSIONS = [
    '.jpg',
    '.jpeg',
    '.png',
    '.webp',
]


def get_uploaded_photo_file(request):
    """
    Поддерживаем два варианта имени поля:
    - file
    - image

    На frontend лучше отправлять FormData с ключом file.
    """
    return request.FILES.get('file') or request.FILES.get('image')


def validate_photo_file(uploaded_file):
    if not uploaded_file:
        return 'Файл фото не передан'

    extension = Path(uploaded_file.name).suffix.lower()

    if extension not in ALLOWED_PHOTO_EXTENSIONS:
        return 'Разрешены только изображения: jpg, jpeg, png, webp'

    max_size = 10 * 1024 * 1024

    if uploaded_file.size > max_size:
        return 'Размер фото не должен превышать 10 МБ'

    return None


# =========================================================
# --- PROTOCOL-PHOTO FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_form_settings(request):
    settings_obj = ProtocolFormSettings.load()
    return Response({'require_all_fields': settings_obj.require_all_fields})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_photo_slots(request):
    return Response(photo_slots_payload())


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_photos(request, protocol_id):
    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ProtocolPhotoSerializer(
            slot_photos(protocol) + extra_photos(protocol),
            many=True,
            context={'request': request}
        )

        return Response(serializer.data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


def photo_upload_delay_error(protocol, photo_type):
    stand_test_order = PHOTO_SLOT_ORDER['stand_test_photo']
    photo_order = PHOTO_SLOT_ORDER.get(photo_type)
    if photo_order is None or photo_order <= stand_test_order:
        return None

    stand_photo = protocol.photos.filter(
        photo_type='stand_test_photo',
    ).order_by('-created_at', '-id').first()
    if stand_photo is None:
        return {
            'detail': 'Сначала загрузите фото №22 «Испытания на тормозном стенде».',
            'code': 'photo_upload_wait',
            'errors': {},
            'retry_after_seconds': None,
        }

    available_at = stand_photo.created_at + timedelta(minutes=6)
    remaining_seconds = (available_at - timezone.now()).total_seconds()
    if remaining_seconds <= 0:
        return None

    retry_after_seconds = math.ceil(remaining_seconds)
    return {
        'detail': f'Загрузка фото 23–31 будет доступна через {retry_after_seconds} сек.',
        'code': 'photo_upload_wait',
        'errors': {},
        'available_at': available_at.isoformat(),
        'retry_after_seconds': retry_after_seconds,
    }


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_protocol_photo(request, protocol_id):
    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        uploaded_file = get_uploaded_photo_file(request)

        file_error = validate_photo_file(uploaded_file)
        if file_error:
            return Response(
                {'file': file_error},
                status=status.HTTP_400_BAD_REQUEST
            )

        photo_type = request.data.get('photo_type')

        if photo_type == EXTRA_PHOTO_TYPE:
            # Дополнительное фото: любое количество, название обязательно, в протокол не идет.
            title, title_error = clean_extra_photo_title(request.data.get('title'))
            if title_error:
                return Response({'title': title_error}, status=status.HTTP_400_BAD_REQUEST)

            photo = ProtocolPhoto.objects.create(
                protocol=protocol,
                photo_type=EXTRA_PHOTO_TYPE,
                title=title,
                file_path=save_extra_photo_file(protocol, title, uploaded_file),
                sort_order=len(PHOTO_SLOT_ORDER),
            )
            return Response(
                ProtocolPhotoSerializer(photo, context={'request': request}).data,
                status=status.HTTP_201_CREATED,
            )

        if photo_type not in PHOTO_SLOT_TITLES:
            return Response(
                {'photo_type': 'Недопустимый тип фото'},
                status=status.HTTP_400_BAD_REQUEST
            )

        delay_error = photo_upload_delay_error(protocol, photo_type)
        if delay_error:
            return Response(delay_error, status=status.HTTP_400_BAD_REQUEST)

        # Одно фото на слот: новое заменяет старое.
        old_photos = ProtocolPhoto.objects.filter(
            protocol_id=protocol_id,
            photo_type=photo_type
        )

        for old_photo in old_photos:
            delete_photo_file(old_photo, protocol)

        old_photos.delete()

        saved_path = save_photo_file(protocol, PHOTO_SLOT_TITLES[photo_type], uploaded_file)

        photo = ProtocolPhoto.objects.create(
            protocol=protocol,
            photo_type=photo_type,
            file_path=saved_path,
            sort_order=PHOTO_SLOT_ORDER[photo_type],
        )

        serializer = ProtocolPhotoSerializer(
            photo,
            context={'request': request}
        )

        return Response(serializer.data, status=status.HTTP_201_CREATED)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


def clean_extra_photo_title(value):
    title = ' '.join(str(value or '').split())
    if not title:
        return '', 'Укажите название фото.'
    if len(title) > EXTRA_PHOTO_TITLE_MAX_LENGTH:
        return '', f'Название — не длиннее {EXTRA_PHOTO_TITLE_MAX_LENGTH} символов.'
    return title, None


@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
def rename_protocol_photo(request, photo_id):
    # Переименовать можно только дополнительное фото; файл переименовывается вместе с названием.
    try:
        photo = ProtocolPhoto.objects.select_related('protocol').filter(pk=photo_id).first()
        if not photo:
            return Response(status=status.HTTP_404_NOT_FOUND)

        if photo.photo_type != EXTRA_PHOTO_TYPE:
            return Response(
                {'detail': 'Переименовать можно только дополнительное фото.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        title, title_error = clean_extra_photo_title(request.data.get('title'))
        if title_error:
            return Response({'title': title_error}, status=status.HTTP_400_BAD_REQUEST)

        photo.file_path = rename_extra_photo_file(photo, photo.protocol, title)
        photo.title = title
        photo.save(update_fields=['title', 'file_path'])

        return Response(ProtocolPhotoSerializer(photo, context={'request': request}).data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_protocol_photo(request, photo_id):
    try:
        photo = ProtocolPhoto.objects.select_related('protocol').filter(pk=photo_id).first()
        if not photo:
            return Response(status=status.HTTP_404_NOT_FOUND)

        delete_photo_file(photo)

        photo.delete()

        return Response(status=status.HTTP_204_NO_CONTENT)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_photo_file(request, photo_id):
    try:
        photo = ProtocolPhoto.objects.select_related('protocol').filter(pk=photo_id).first()
        if not photo:
            return Response(status=status.HTTP_404_NOT_FOUND)

        path = photo_absolute_path(photo)
        if path is None or not path.is_file():
            return Response(
                {'detail': 'Файл фото не найден на диске.'},
                status=status.HTTP_404_NOT_FOUND
            )

        content_type, _ = mimetypes.guess_type(path.name)

        return FileResponse(
            open(path, 'rb'),
            content_type=content_type or 'application/octet-stream',
        )

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


# =========================================================
# --- PROTOCOL-TEST-CONDITIONS FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_test_conditions(request, protocol_id):
    try:
        obj = ProtocolTestCondition.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ProtocolTestConditionSerializer(obj)
        return Response(serializer.data)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_protocol_test_conditions(request, protocol_id):
    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        existing = ProtocolTestCondition.objects.filter(protocol_id=protocol_id).first()
        if existing:
            return Response(
                {'error': 'Test conditions already exist for this protocol'},
                status=status.HTTP_400_BAD_REQUEST
            )

        data = request.data.copy()
        data['protocol'] = protocol_id

        serializer = ProtocolTestConditionSerializer(data=data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_protocol_test_conditions(request, protocol_id):
    try:
        obj = ProtocolTestCondition.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        data = request.data.copy()
        data['protocol'] = protocol_id

        serializer = ProtocolTestConditionSerializer(
            obj,
            data=data,
            partial=(request.method == 'PATCH')
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


# =========================================================
# --- PROTOCOL-ROAD-CONDITIONS FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_road_conditions(request, protocol_id):
    try:
        obj = ProtocolRoadCondition.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ProtocolRoadConditionSerializer(obj)
        return Response(serializer.data)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_protocol_road_conditions(request, protocol_id):
    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        existing = ProtocolRoadCondition.objects.filter(protocol_id=protocol_id).first()
        if existing:
            return Response(
                {'error': 'Road conditions already exist for this protocol'},
                status=status.HTTP_400_BAD_REQUEST
            )

        data = request.data.copy()
        data['protocol'] = protocol_id

        serializer = ProtocolRoadConditionSerializer(data=data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_protocol_road_conditions(request, protocol_id):
    try:
        obj = ProtocolRoadCondition.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        data = request.data.copy()
        data['protocol'] = protocol_id

        serializer = ProtocolRoadConditionSerializer(
            obj,
            data=data,
            partial=(request.method == 'PATCH')
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


# =========================================================
# --- PROTOCOL-POWER-SUPPLY FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_power_supply(request, protocol_id):
    try:
        obj = ProtocolPowerSupply.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = ProtocolPowerSupplySerializer(obj)
        return Response(serializer.data)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_protocol_power_supply(request, protocol_id):
    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        existing = ProtocolPowerSupply.objects.filter(protocol_id=protocol_id).first()
        if existing:
            return Response(
                {'error': 'Power supply already exists for this protocol'},
                status=status.HTTP_400_BAD_REQUEST
            )

        data = request.data.copy()
        data['protocol'] = protocol_id

        serializer = ProtocolPowerSupplySerializer(data=data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def update_protocol_power_supply(request, protocol_id):
    try:
        obj = ProtocolPowerSupply.objects.filter(protocol_id=protocol_id).first()
        if not obj:
            return Response(status=status.HTTP_404_NOT_FOUND)

        data = request.data.copy()
        data['protocol'] = protocol_id

        serializer = ProtocolPowerSupplySerializer(
            obj,
            data=data,
            partial=(request.method == 'PATCH')
        )
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


# =========================================================
# --- FULL PROTOCOL FUNCTION ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_full_protocol(request, protocol_id):
    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(status=status.HTTP_404_NOT_FOUND)

        if not user_can_access_protocol(request, protocol):
            return Response(status=status.HTTP_403_FORBIDDEN)

        serializer = ProtocolFullSerializer(
            protocol,
            context={'request': request}
        )

        return Response(serializer.data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


# =========================================================
# --- USER FUNCTIONS ---
# =========================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_all_users(request):
    try:
        if not is_executive_director_or_superuser_request(request):
            return Response(
                {'detail': 'Доступ разрешён только исполнительному директору.'},
                status=status.HTTP_403_FORBIDDEN
            )

        queryset = (
            User.objects
            .select_related('employee_profile')
            .filter(
                is_superuser=False,
                is_active=True,
            )
            .order_by('id')
        )

        serializer = UserSerializer(queryset, many=True)
        return Response(serializer.data)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_measurers(request):
    try:
        queryset = (
            User.objects
            .select_related('employee_profile')
            .filter(
                groups__name__in=['measurer', 'manager'],
                is_active=True,
                is_superuser=False,
            )
            .exclude(first_name='', last_name='')
            .distinct()
            .order_by('last_name', 'first_name', 'id')
        )
        return Response([
            {
                'id': employee.id,
                'full_name': format_employee_full_name(employee),
            }
            for employee in queryset
        ])
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_user(request):
    serializer = UserSerializer(request.user)
    return Response(serializer.data)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_employee_user(request):
    try:
        if not is_executive_director_or_superuser_request(request):
            return Response(
                {'detail': 'Создавать сотрудников может только исполнительный директор.'},
                status=status.HTTP_403_FORBIDDEN
            )

        serializer = CreateUserSerializer(data=request.data)

        if serializer.is_valid():
            user = serializer.save()

            return Response(
                UserSerializer(user).data,
                status=status.HTTP_201_CREATED
            )

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()

@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
def update_employee_user(request, user_id):
    try:
        if not is_executive_director_or_superuser_request(request):
            return Response(
                {'detail': 'Изменять сотрудников может только исполнительный директор.'},
                status=status.HTTP_403_FORBIDDEN
            )

        employee = User.objects.filter(pk=user_id).first()

        if not employee:
            return Response(
                {'detail': 'Пользователь не найден.'},
                status=status.HTTP_404_NOT_FOUND
            )

        if employee.is_superuser:
            return Response(
                {'detail': 'Нельзя изменять технический аккаунт суперпользователя.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        serializer = UpdateUserSerializer(
            employee,
            data=request.data,
            partial=True,
            context={'request': request}
        )

        if serializer.is_valid():
            user = serializer.save()

            return Response(
                UserSerializer(user).data,
                status=status.HTTP_200_OK
            )

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()

@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_employee_user(request, user_id):
    try:
        if not is_executive_director_or_superuser_request(request):
            return Response(
                {'detail': 'Удалять сотрудников может только исполнительный директор.'},
                status=status.HTTP_403_FORBIDDEN
            )

        employee = User.objects.filter(pk=user_id).first()

        if not employee:
            return Response(
                {'detail': 'Пользователь не найден.'},
                status=status.HTTP_404_NOT_FOUND
            )

        if employee.id == request.user.id:
            return Response(
                {'detail': 'Нельзя удалить собственный аккаунт.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if employee.is_superuser:
            return Response(
                {'detail': 'Нельзя удалить технический аккаунт суперпользователя.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if not employee.is_active:
            return Response(
                {'detail': 'Сотрудник уже деактивирован.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        confirm_text = str(request.data.get('confirm_text', '')).strip().lower()

        if confirm_text != 'удалить':
            return Response(
                {'detail': 'Для удаления нужно ввести слово "Удалить".'},
                status=status.HTTP_400_BAD_REQUEST
            )

        employee.is_active = False
        employee.save(update_fields=['is_active'])

        return Response(
            {'detail': 'Сотрудник удалён из активного списка.'},
            status=status.HTTP_200_OK
        )

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


# =========================================================
# --- WORD FUNCTIONS ---
# =========================================================

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_word(request):
    try:
        data = request.data
        word_file = create_car_word_doc(data)

        response = HttpResponse(
            word_file.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        )
        filename = f"{data.get('brand', 'car')}_{data.get('model', '')}.docx"
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response

    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


# =========================================================
# --- PROTOCOL-DOCX FUNCTIONS ---
# =========================================================

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def generate_protocol_docx_file(request, protocol_id):
    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(
                {'error': 'Protocol not found'},
                status=status.HTTP_404_NOT_FOUND
            )

        if not user_can_access_protocol(request, protocol):
            return Response(status=status.HTTP_403_FORBIDDEN)

        measurement = ProtocolMeasurement.objects.filter(protocol_id=protocol_id).first()
        if measurement is None or measurement.exhaust_pipe_protrusion_mm is None:
            detail = (
                "Заполните поле «Выступание глушителя за вертикальную проекцию пола, мм» "
                "перед формированием документов."
            )
            return Response(
                {
                    "detail": detail,
                    "code": "exhaust_pipe_protrusion_required",
                    "errors": {
                        "exhaust_pipe_protrusion_mm": [detail],
                    },
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        light = ProtocolLight.objects.filter(protocol_id=protocol_id).first()
        required_light_counts = {
            "high_beam_count": ("Фара дальнего света", {2, 4}),
            "reverse_light_count": ("Фонарь заднего хода", {1, 2}),
            "plate_light_count": (
                "Фонарь освещения заднего государственного регистрационного знака",
                {1, 2},
            ),
        }
        missing_light_counts = {
            field_name: [
                f"Укажите допустимое количество для «{label}»: "
                f"{' или '.join(str(option) for option in sorted(options))}."
            ]
            for field_name, (label, options) in required_light_counts.items()
            if light is None or getattr(light, field_name) not in options
        }
        if missing_light_counts:
            detail = (
                "Заполните допустимое количество для фары дальнего света, "
                "фонаря заднего хода и подсветки ГРЗ."
            )
            return Response(
                {
                    "detail": detail,
                    "code": "required_light_counts",
                    "errors": missing_light_counts,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Кнопка «Сформировать»: все документы протокола сохраняются в его папку,
        # в браузер ничего не скачивается. Без действующих поверок — только admin.
        try:
            result = generate_protocol_documents(
                protocol,
                allow_missing_verifications=is_superuser_request(request),
            )
        except MissingVerificationError as error:
            return Response(
                {'detail': str(error), 'code': 'verification_missing'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        data = {
            'folder': str(result['folder']),
            'files': [path.name for path in result['files']],
            'skipped': result['skipped'],
            'errors': result['errors'],
            'warnings': result['warnings'],
            'first_generated_date': protocol.first_generated_date,
        }

        if result['errors']:
            # Файл открыт в Word: остальные документы собраны, этот — нет.
            return Response(
                {**data, 'detail': ' '.join(result['errors'])},
                status=status.HTTP_409_CONFLICT,
            )

        return Response(data)
    except Exception:
        logger.exception('Unhandled exception in cars API')
        return internal_server_error()


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def preview_protocol_pdf_file(request, protocol_id):
    temp_dir = None
    docx_dir = None

    try:
        protocol = Protocol.objects.filter(pk=protocol_id).first()
        if not protocol:
            return Response(
                {'error': 'Protocol not found'},
                status=status.HTTP_404_NOT_FOUND
            )

        if not user_can_access_protocol(request, protocol):
            return Response(status=status.HTTP_403_FORBIDDEN)

        # Предпросмотр собирается во временной папке, DOCX протокола не трогаем.
        docx_dir = Path(tempfile.mkdtemp(prefix='protocol_docx_'))
        docx_path = generate_protocol_docx(
            protocol,
            output_path=docx_dir / f'{protocol_number_label(protocol)} Протокол.docx',
        )
        temp_dir, pdf_path = convert_docx_to_pdf(docx_path)
        shutil.rmtree(docx_dir, ignore_errors=True)

        response = FileResponse(
            open(pdf_path, 'rb'),
            as_attachment=False,
            filename=f'protocol_{protocol.id}.pdf',
            content_type='application/pdf',
        )
        response._resource_closers.append(
            lambda: cleanup_pdf_preview(temp_dir)
        )
        return response
    except FileNotFoundError as error:
        if docx_dir:
            shutil.rmtree(docx_dir, ignore_errors=True)
        if temp_dir:
            cleanup_pdf_preview(temp_dir)
        logger.warning('Protocol PDF preview is unavailable: %s', error)
        return Response(
            {'error': 'Предпросмотр PDF недоступен: установите LibreOffice на сервере.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    except Exception:
        if docx_dir:
            shutil.rmtree(docx_dir, ignore_errors=True)
        if temp_dir:
            cleanup_pdf_preview(temp_dir)
        logger.exception('Unhandled exception in protocol PDF preview')
        return internal_server_error()


# =========================================================
# --- ПОВЕРКИ ОБОРУДОВАНИЯ ---
# Страница «Поверки оборудования»: только исполнительный директор и admin.
# =========================================================

def equipment_payload(equipment, today):
    verifications = list(equipment.verifications.all())
    current = verification_on(verifications, today)
    status_value = verification_status(current, today)

    if current is None:
        status_value = 'expired' if any(item.end_date < today for item in verifications) else 'missing'
    elif status_value == 'expiring':
        # Новую поверку уже внесли — предупреждать не о чем.
        next_day = current.end_date + timedelta(days=1)
        if any(item.id != current.id and item.start_date <= next_day <= item.end_date for item in verifications):
            status_value = 'active'

    return {
        'id': equipment.id,
        'code': equipment.code,
        'name': equipment.name,
        'kind': equipment.kind,
        'status': status_value,
        'current_verification_id': current.id if current else None,
        'verifications': EquipmentVerificationSerializer(verifications, many=True).data,
    }


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_equipment_verifications(request):
    if not is_executive_director_or_superuser_request(request):
        return Response(status=status.HTTP_403_FORBIDDEN)

    today = timezone.localdate()
    equipment = sorted(
        Equipment.objects.filter(is_active=True).exclude(kind='vo').prefetch_related('verifications'),
        key=equipment_sort_key,
    )
    return Response([equipment_payload(item, today) for item in equipment])


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_equipment_verification(request, equipment_id):
    if not is_executive_director_or_superuser_request(request):
        return Response(status=status.HTTP_403_FORBIDDEN)

    equipment = Equipment.objects.filter(pk=equipment_id).first()
    if not equipment:
        return Response(status=status.HTTP_404_NOT_FOUND)

    serializer = EquipmentVerificationSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    serializer.save(equipment=equipment, created_by=request.user)
    equipment = Equipment.objects.prefetch_related('verifications').get(pk=equipment.pk)
    return Response(equipment_payload(equipment, timezone.localdate()), status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_protocol_verification_check(request, protocol_id):
    # Предупреждение на странице протокола: оборудование без действующей поверки на дату отбора.
    protocol = Protocol.objects.filter(pk=protocol_id).first()
    if not protocol:
        return Response(status=status.HTTP_404_NOT_FOUND)

    _, missing = build_equipment_verification_values(protocol, allow_missing=False)
    return Response({
        'sample_date': protocol_sample_date(protocol),
        'missing': [{'code': item.code, 'name': item.name} for item in missing],
    })


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_equipment_verification(request, verification_id):
    # Удаление ошибочной поверки — только с подтверждением словом «УДАЛИТЬ».
    if not is_executive_director_or_superuser_request(request):
        return Response(status=status.HTTP_403_FORBIDDEN)

    verification = EquipmentVerification.objects.filter(pk=verification_id).first()
    if not verification:
        return Response(status=status.HTTP_404_NOT_FOUND)

    confirm_text = str(request.data.get('confirm_text', '')).strip().lower()
    if confirm_text != 'удалить':
        return Response(
            {'detail': 'Для удаления нужно ввести слово «УДАЛИТЬ».'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    used_in = protocols_with_pinned(verification)
    if used_in:
        return Response(
            {'detail': f'Поверка использована в протоколах № {", ".join(used_in)} — удалить нельзя.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    equipment_id = verification.equipment_id
    verification.delete()
    equipment = Equipment.objects.prefetch_related('verifications').get(pk=equipment_id)
    return Response(equipment_payload(equipment, timezone.localdate()))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def use_equipment_verification_now(request, verification_id):
    # Переключатель «Используется сейчас» в истории поверок.
    if not is_executive_director_or_superuser_request(request):
        return Response(status=status.HTTP_403_FORBIDDEN)

    verification = EquipmentVerification.objects.select_related('equipment').filter(pk=verification_id).first()
    if not verification:
        return Response(status=status.HTTP_404_NOT_FOUND)

    try:
        with transaction.atomic():
            use_verification_now(verification)
    except VerificationNotActiveError as error:
        return Response({'detail': str(error)}, status=status.HTTP_400_BAD_REQUEST)

    equipment = Equipment.objects.prefetch_related('verifications').get(pk=verification.equipment_id)
    return Response(equipment_payload(equipment, timezone.localdate()))


@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
def update_equipment_verification(request, verification_id):
    # Исправление ошибочной записи; удаления нет — история нужна для старых протоколов.
    if not is_executive_director_or_superuser_request(request):
        return Response(status=status.HTTP_403_FORBIDDEN)

    verification = EquipmentVerification.objects.filter(pk=verification_id).first()
    if not verification:
        return Response(status=status.HTTP_404_NOT_FOUND)

    serializer = EquipmentVerificationSerializer(verification, data=request.data, partial=True)
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    serializer.save()
    equipment = Equipment.objects.prefetch_related('verifications').get(pk=verification.equipment_id)
    return Response(equipment_payload(equipment, timezone.localdate()))
