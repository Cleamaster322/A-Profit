import {useCallback, useEffect, useRef, useState} from "react";
import {useLocation, useNavigate, useParams} from "react-router-dom";
import api from "../shared/api.jsx";
import {baseURL} from "../shared/config.jsx";
import {getApiErrorMessage} from "../shared/errorHandler.jsx";
import {validateProtocolNumericRanges} from "../Features/ProtocolInspection/numericRangeValidation.js";
import {
    normalizeProtocolTextField,
    validateProtocolTextFields,
} from "../Features/ProtocolInspection/protocolTextValidation.js";
import {calculateMeasuredSpeedKmh} from "../Features/ProtocolInspection/speedCalculations.js";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";

import ProtocolInspectionHeader from "../Features/ProtocolInspection/ProtocolInspectionHeader.jsx";
import ProtocolInspectionExperts from "../Features/ProtocolInspection/ProtocolInspectionExperts.jsx";
import {calculateBrakeMetrics, validateBrakeMetrics} from "../Features/ProtocolInspection/brakeCalculations.js";
import ProtocolInspectionConditions from "../Features/ProtocolInspection/ProtocolInspectionConditions.jsx";
import ProtocolInspectionPhotos from "../Features/ProtocolInspection/ProtocolInspectionPhotos.jsx";
import ProtocolExtraPhotos from "../Features/ProtocolInspection/ProtocolExtraPhotos.jsx";
import {withoutFuelHiddenFields} from "../Features/ProtocolInspection/electricVehicleFields.js";
import {getProtocolPhotoSlots} from "../shared/protocolPhotoApi.jsx";
import {
    buildMissingFieldsMessage,
    clearMissingMark,
    findMissingRequiredFields,
    markMissingFields,
    missingFieldSx,
} from "../Features/ProtocolInspection/requiredFields.js";
import {
    applyProtocolDraft,
    clearProtocolDraft,
    readProtocolDraft,
    saveProtocolDraft,
} from "../Features/ProtocolInspection/protocolDraft.js";
import ProtocolInspectionVehicle from "../Features/ProtocolInspection/ProtocolInspectionVehicle.jsx";
import ProtocolInspectionEngine from "../Features/ProtocolInspection/ProtocolInspectionEngine.jsx";
import ProtocolInspectionSteeringTransmission
    from "../Features/ProtocolInspection/ProtocolInspectionSteeringTransmission.jsx";
import ProtocolInspectionBrakes from "../Features/ProtocolInspection/ProtocolInspectionBrakes.jsx";
import ProtocolInspectionLightsMain from "../Features/ProtocolInspection/ProtocolInspectionLightsMain.jsx";
import ProtocolInspectionLightsGeometry from "../Features/ProtocolInspection/ProtocolInspectionLightsGeometry.jsx";
import ProtocolInspectionMisc from "../Features/ProtocolInspection/ProtocolInspectionMisc.jsx";
import AppHeader from "../Features/AppHeader/AppHeader.jsx";

import {
    pageSx,
    pageInnerSx,
    sectionPaperSx,
    sectionTitleSx,
    subsectionTitleSx,
    textFieldSx,
    selectFieldSx,
} from "../Features/ProtocolInspection/protocolInspectionStyles.jsx";

function normalizeCatalogReviewValue(key, value) {
    const text = String(value ?? "").trim().toLowerCase();
    if (!text) return value;

    if (key === "fuel_type") {
        // Гибрид проверяем первым: «гибрид дизель» содержит и «диз».
        if (/гибрид|hybrid/.test(text)) return /диз|diesel/.test(text) ? "hybrid_diesel" : "hybrid_petrol";
        if (/бенз|petrol|gasoline/.test(text)) return "petrol";
        if (/диз|diesel/.test(text)) return "diesel";
        if (/элект|electric/.test(text)) return "electric";
    }

    if (key === "drive_type") {
        if (/полн|full|4wd|awd|4x4/.test(text)) return "4x4";
        if (/перед|front|fwd/.test(text)) return "4x2_front";
        if (/зад|rear|rwd/.test(text)) return "4x2_rear";
    }

    if (key === "transmission") {
        if (/вариатор|cvt/.test(text)) return "variator";
        if (/механ|мкпп|manual/.test(text)) return "manual";
        if (/робот|robot/.test(text)) return "robot";
        if (/редуктор|reductor/.test(text)) return "reductor";
        if (/автомат|акпп|automatic/.test(text)) return "automatic";
    }

    if (key === "cylinder_layout") {
        if (/ряд|inline/.test(text)) return "inline";
        if (/оппозит|opposed/.test(text)) return "opposed";
        if (/v[- ]?образ|^v$/.test(text)) return "v_shape";
    }

    return value;
}

function formatReviewValue(key, value) {
    if (value === null || value === undefined || String(value).trim() === "") {
        return "—";
    }

    const normalizedValue = normalizeCatalogReviewValue(key, value);
    const text = String(normalizedValue).trim();
    const numericValue = Number(text.replace(",", "."));

    return text && Number.isFinite(numericValue) ? String(numericValue) : normalizedValue;
}

function areReviewValuesEqual(key, left, right) {
    const leftValue = formatReviewValue(key, left);
    const rightValue = formatReviewValue(key, right);

    return String(leftValue).trim().toLowerCase() === String(rightValue).trim().toLowerCase();
}

const initialForm = {
    protocol_number: "",
    appendix_number: "",
    protocol_date: "",
    first_generated_date: "",
    status: "",
    model_id: "",
    generation_id: "",
    configuration_id: "",
    revision_comment: "",
    owner_full_name: "",
    owner_address: "",
    expert_1: "",
    expert_2: "",
    owner_legal_entity: "",
    owner_requisites: "",
    manufacturer_info: "",
    header_document_selections: [],
    header_documents_other: "",

    ambient_temp_c: "",
    ambient_humidity_pct: "",
    atmospheric_pressure_kpa: "",
    road_ambient_temp_c: "",
    road_ambient_humidity_pct: "",
    electric_frequency_hz: "",
    voltage_phase_a_zero: "",
    voltage_phase_b_zero: "",
    voltage_phase_c_zero: "",
    voltage_phase_ab: "",
    voltage_phase_bc: "",
    voltage_phase_ac: "",

    photos_comment: "",

    brand_name: "",
    commercial_name: "",
    vin: "",
    category: "",
    body_type: "",
    mileage_km: "",
    tire_marking_front: "",
    tire_marking_rear: "",
    tire_season: "",
    tire_spikes_present: "",
    manufacture_year: "",
    color: "",
    wheel_formula: "",
    mufflers_count: "",
    seats_count: "",
    double_leaf_door_present: "",
    side_steps_present: "",

    engine_model: "",
    engine_power_kw: "",
    supercharger: "",
    engine_layout: "",
    cylinder_layout: "",
    cylinders_count: "",
    fuel_type: "",
    turbo_present: "",

    steering_booster_type: "",
    steering_backlash_deg: "",
    transmission_type: "",

    service_brake_type: "",
    parking_brake_type: "",
    service_brake_control_force_axle1_n: "",
    service_brake_control_force_axle2_n: "",
    parking_brake_control_force_n: "",
    axle_1_brake_difference_pct: "",
    axle_2_brake_difference_pct: "",
    service_brake_front_left_kn: "",
    service_brake_front_right_kn: "",
    service_brake_rear_left_kn: "",
    service_brake_rear_right_kn: "",
    parking_brake_left_kn: "",
    parking_brake_right_kn: "",

    low_beam_count: "",
    low_beam_color: "",
    high_beam_count: "",
    high_beam_color: "",
    front_fog_count: "",
    front_fog_color: "",
    reverse_light_count: "",
    reverse_light_color: "",
    turn_signal_count: "",
    turn_signal_color: "",
    front_position_light_count: "",
    front_position_light_color: "",
    rear_position_light_count: "",
    rear_position_light_color: "",
    main_brake_signal_count: "",
    main_brake_signal_color: "",
    additional_brake_signal_count: "",
    additional_brake_signal_color: "",
    rear_fog_count: "",
    rear_fog_color: "",
    plate_light_count: "",
    plate_light_color: "",
    daytime_running_light_count: "",
    daytime_running_light_color: "",

    parking_light_count: "",
    parking_light_color: "",
    rear_parking_light_count: "",
    rear_parking_light_color: "",
    adaptive_front_lighting_count: "",
    adaptive_front_lighting_color: "",

    headlight_washer_present: "",
    left_34v_cd: "",
    left_52h_cd: "",
    left_high_beam_cd: "",
    right_34v_cd: "",
    right_52h_cd: "",
    right_high_beam_cd: "",
    turn_signal_frequency_per_min: "",
    turn_signal_frequency_hz: "",

    low_beam_upper_point_mm: "",
    low_beam_lower_point_mm: "",
    fog_light_upper_point_mm: "",
    fog_light_lower_point_mm: "",
    fog_light_left_distance_mm: "",
    fog_light_right_distance_mm: "",
    brake_signal_upper_point_mm: "",
    brake_signal_lower_point_mm: "",
    brake_signal_left_distance_mm: "",
    brake_signal_right_distance_mm: "",
    additional_brake_signal_from_glass_edge_mm: "",
    additional_brake_signal_from_support_surface_mm: "",
    additional_brake_signal_optical_center_shift_mm: "",
    rear_fog_upper_point_mm: "",
    rear_fog_lower_point_mm: "",

    spare_wheel_present: "",
    steering_lock_present: "",
    gas_equipment_present: "",
    glonass_button_present: "",
    pneumatic_suspension_present: "",

    bumper_ends_bent_to_body: "",
    bumper_to_body_distance_mm: "",
    bumper_to_body_distance_front_right_mm: "",
    bumper_to_body_distance_front_left_mm: "",
    bumper_to_body_distance_rear_right_mm: "",
    bumper_to_body_distance_rear_left_mm: "",
    opening_roof_present: "",
    roof_protruding_elements_present: "",
    roof_rails_ribs_present: "",
    fuel_leak_prevention_measure: "",
    protruding_elements_doors_mm: "",
    protruding_elements_front_left_mm: "",
    protruding_elements_front_right_mm: "",
    protruding_elements_rear_left_mm: "",
    protruding_elements_rear_right_mm: "",
    protruding_elements_trunk_mm: "",
    protruding_elements_other_mm: "",
    emblems_protrusion_mm: "",
    exhaust_pipe_protrusion_mm: "",
    glass_transparency_right_pct: "",
    glass_transparency_left_pct: "",
    glass_transparency_windshield_pct: "",
    sun_strip_width_mm: "",
    speed_by_speedometer_kmh: "",
    actual_speed_kmh: "",
    exhaust_noise_constant_db: "",
    exhaust_noise_deceleration_db: "",
    exhaust_pipe_diameter_mm: "",
    exhaust_air_flow_speed_ms: "",
    co_min_pct: "",
    co_max_pct: "",
    light_absorption_1: "",
    light_absorption_2: "",
    light_absorption_3: "",
    light_absorption_4: "",
    light_absorption_5: "",
    light_absorption_6: "",
    vehicle_length_mm: "",
    vehicle_width_mm: "",
    vehicle_height_mm: "",
    vehicle_weight_kg: "",
    axle1_load_kg: "",
    axle2_load_kg: "",

    tire_depth_fl_mm: "",
    tire_depth_rl_mm: "",
    tire_depth_fr_mm: "",
    tire_depth_rr_mm: "",
};

function isDashValue(value) {
    return typeof value === "string" && value.trim() === "-";
}

function toOwnerFullNameFormValue(protocol, dashFields = []) {
    const ownerName = toFormValue(protocol.owner_name, dashFields, "owner_name");

    if (ownerName) {
        return ownerName;
    }

    const dashNameFields = ["owner_last_name", "owner_first_name", "owner_middle_name"];
    const hasDashName = dashNameFields.some((fieldName) => dashFields.includes(fieldName));

    if (hasDashName && !protocol.owner_last_name && !protocol.owner_first_name && !protocol.owner_middle_name) {
        return "-";
    }

    return [protocol.owner_last_name, protocol.owner_first_name, protocol.owner_middle_name]
        .map((part) => (part == null ? "" : String(part).trim()))
        .filter(Boolean)
        .join(" ");
}

function toFormValue(value, dashFields = [], apiFieldName = null) {
    if (value === null || value === undefined) {
        if (
            apiFieldName &&
            Array.isArray(dashFields) &&
            dashFields.includes(apiFieldName)
        ) {
            return "-";
        }

        return "";
    }

    return value;
}

// Десятичные поля приходят из API с двумя знаками ("1.50"), а варианты в списке — "1.5".
// Без приведения выпадающий список не находит значение и выглядит пустым.
function toDecimalOptionFormValue(value) {
    if (value === "" || value === "-" || Number.isNaN(Number(value))) {
        return value;
    }

    return String(Number(value));
}

function toLightCountFormValue(value, dashFields, apiFieldName) {
    if (value !== null && value !== undefined && Number(value) === 0) {
        return "";
    }

    return toFormValue(value, dashFields, apiFieldName);
}

function booleanToSelect(value) {
    if (value === true) return "true";
    if (value === false) return "false";
    return "";
}

function emptyToNull(value) {
    if (value === null || value === undefined) {
        return null;
    }

    if (typeof value === "string") {
        const trimmedValue = value.trim();

        if (trimmedValue === "" || trimmedValue === "-") {
            return null;
        }

        return trimmedValue;
    }

    return value;
}

function normalizeDecimalComma(value) {
    if (typeof value !== "string") {
        return value;
    }

    const trimmedValue = value.trim();

    if (trimmedValue === "" || trimmedValue === "-") {
        return value;
    }

    return trimmedValue.replace(",", ".");
}

function normalizeNumericPayload(payload, numericFields) {
    const normalizedPayload = {
        ...payload,
    };

    numericFields.forEach((fieldName) => {
        if (fieldName in normalizedPayload) {
            normalizedPayload[fieldName] = normalizeDecimalComma(
                normalizedPayload[fieldName]
            );
        }
    });

    return normalizedPayload;
}

function formatProtocolNumber(value) {
    if (value === null || value === undefined) {
        return null;
    }

    const digits = String(value).replace(/\D/g, "");

    if (!digits) {
        return null;
    }

    return digits.padStart(5, "0");
}

function stringToBooleanOrNull(value) {
    if (value === "true") return true;
    if (value === "false") return false;
    return null;
}

function buildDashFields(form, fieldMap) {
    return fieldMap
        .filter(({formField}) => isDashValue(form[formField]))
        .map(({apiField}) => apiField);
}

function formatDateForChip(value) {
    if (!value) {
        return "не указана";
    }

    const parts = String(value).split("-");

    if (parts.length !== 3) {
        return value;
    }

    const [year, month, day] = parts;

    return `${day}-${month}-${year}`;
}

function formatApiError(errorData) {
    if (!errorData) {
        return "Ошибка сохранения блока";
    }

    if (typeof errorData === "string") {
        return errorData;
    }

    if (Array.isArray(errorData)) {
        return errorData.join(", ");
    }

    if (typeof errorData === "object") {
        return Object.entries(errorData)
            .map(([field, messages]) => {
                if (Array.isArray(messages)) {
                    return `${field}: ${messages.join(", ")}`;
                }

                return `${field}: ${messages}`;
            })
            .join("\n");
    }

    return "Ошибка сохранения блока";
}

function getErrorFields(errorData) {
    if (!errorData || typeof errorData !== "object" || Array.isArray(errorData)) {
        return [];
    }

    return Object.keys(errorData);
}

function hasAnyField(errorFields, expectedFields) {
    return errorFields.some((field) => expectedFields.includes(field));
}

function BlockError({message}) {
    if (!message) {
        return null;
    }

    return (
        <Alert
            severity="error"
            sx={{
                mb: 2,
                borderRadius: 0,
                border: "1px solid #b3261e",
                whiteSpace: "pre-line",
            }}
        >
            {message}
        </Alert>
    );
}

const PROTOCOL_DASH_FIELDS = [
    {formField: "protocol_number", apiField: "protocol_number"},
    {formField: "appendix_number", apiField: "appendix_number"},
    {formField: "owner_full_name", apiField: "owner_name"},
    {formField: "owner_address", apiField: "owner_address"},
    {formField: "owner_legal_entity", apiField: "owner_legal_entity"},
    {formField: "owner_requisites", apiField: "owner_requisites"},
    {formField: "manufacturer_info", apiField: "manufacturer_info"},
    {formField: "brand_name", apiField: "brand_name"},
    {formField: "commercial_name", apiField: "commercial_name"},
    {formField: "vin", apiField: "vin"},
    {formField: "category", apiField: "vehicle_category"},
    {formField: "body_type", apiField: "body_type"},
    {formField: "tire_marking_front", apiField: "wheel_marking_front"},
    {formField: "tire_marking_rear", apiField: "wheel_marking_rear"},
    {formField: "tire_season", apiField: "tire_season"},
    {formField: "manufacture_year", apiField: "manufacture_year"},
    {formField: "color", apiField: "color"},
];

const TEST_CONDITIONS_DASH_FIELDS = [
    {formField: "ambient_temp_c", apiField: "ambient_temperature_c"},
    {formField: "ambient_humidity_pct", apiField: "relative_humidity_pct"},
    {formField: "atmospheric_pressure_kpa", apiField: "atmospheric_pressure_kpa"},
];

const ROAD_CONDITIONS_DASH_FIELDS = [
    {formField: "road_ambient_temp_c", apiField: "road_ambient_temperature_c"},
    {formField: "road_ambient_humidity_pct", apiField: "road_relative_humidity_pct"},
];

const POWER_SUPPLY_DASH_FIELDS = [
    {formField: "electric_frequency_hz", apiField: "frequency_hz"},
    {formField: "voltage_phase_a_zero", apiField: "phase_a_n_voltage_v"},
    {formField: "voltage_phase_b_zero", apiField: "phase_b_n_voltage_v"},
    {formField: "voltage_phase_c_zero", apiField: "phase_c_n_voltage_v"},
    {formField: "voltage_phase_ab", apiField: "phase_ab_voltage_v"},
    {formField: "voltage_phase_bc", apiField: "phase_bc_voltage_v"},
    {formField: "voltage_phase_ac", apiField: "phase_ac_voltage_v"},
];

const MEASUREMENT_DASH_FIELDS = [
    {formField: "mileage_km", apiField: "mileage_km"},

    {formField: "wheel_formula", apiField: "wheel_formula"},
    {formField: "mufflers_count", apiField: "mufflers_count"},
    {formField: "seats_count", apiField: "seats_count"},

    {formField: "engine_model", apiField: "engine_model"},
    {formField: "engine_power_kw", apiField: "engine_power_kw"},
    {formField: "engine_layout", apiField: "engine_layout"},
    {formField: "cylinder_layout", apiField: "cylinder_layout"},
    {formField: "cylinders_count", apiField: "cylinders_count"},
    {formField: "fuel_type", apiField: "fuel_type"},

    {formField: "steering_booster_type", apiField: "steering_booster_type"},
    {formField: "steering_backlash_deg", apiField: "steering_backlash_deg"},
    {formField: "transmission_type", apiField: "transmission_type"},

    {formField: "tire_depth_fl_mm", apiField: "tire_depth_fl_mm"},
    {formField: "tire_depth_fr_mm", apiField: "tire_depth_fr_mm"},
    {formField: "tire_depth_rl_mm", apiField: "tire_depth_rl_mm"},
    {formField: "tire_depth_rr_mm", apiField: "tire_depth_rr_mm"},

    {formField: "bumper_to_body_distance_mm", apiField: "bumper_to_body_distance_mm"},
    {formField: "bumper_to_body_distance_front_right_mm", apiField: "bumper_to_body_distance_front_right_mm"},
    {formField: "bumper_to_body_distance_front_left_mm", apiField: "bumper_to_body_distance_front_left_mm"},
    {formField: "bumper_to_body_distance_rear_right_mm", apiField: "bumper_to_body_distance_rear_right_mm"},
    {formField: "bumper_to_body_distance_rear_left_mm", apiField: "bumper_to_body_distance_rear_left_mm"},
    {formField: "fuel_leak_prevention_measure", apiField: "fuel_tank_leak_protection_measure"},
    {formField: "protruding_elements_doors_mm", apiField: "protruding_elements_doors_mm"},
    {formField: "protruding_elements_front_left_mm", apiField: "protruding_elements_front_left_mm"},
    {formField: "protruding_elements_front_right_mm", apiField: "protruding_elements_front_right_mm"},
    {formField: "protruding_elements_rear_left_mm", apiField: "protruding_elements_rear_left_mm"},
    {formField: "protruding_elements_rear_right_mm", apiField: "protruding_elements_rear_right_mm"},
    {formField: "protruding_elements_trunk_mm", apiField: "protruding_elements_trunk_mm"},
    {formField: "protruding_elements_other_mm", apiField: "protruding_elements_other_mm"},
    {formField: "emblems_protrusion_mm", apiField: "emblems_protrusion_mm"},
    {formField: "exhaust_pipe_protrusion_mm", apiField: "exhaust_pipe_protrusion_mm"},

    {formField: "glass_transparency_right_pct", apiField: "glass_transparency_right_pct"},
    {formField: "glass_transparency_left_pct", apiField: "glass_transparency_left_pct"},
    {formField: "glass_transparency_windshield_pct", apiField: "glass_transparency_windshield_pct"},
    {formField: "sun_strip_width_mm", apiField: "sun_strip_width_mm"},

    {formField: "speed_by_speedometer_kmh", apiField: "speed_by_speedometer_kmh"},
    {formField: "actual_speed_kmh", apiField: "actual_speed_kmh"},

    {formField: "exhaust_noise_constant_db", apiField: "exhaust_noise_constant_db"},
    {formField: "exhaust_noise_deceleration_db", apiField: "exhaust_noise_deceleration_db"},
    {formField: "exhaust_pipe_diameter_mm", apiField: "exhaust_pipe_diameter_mm"},
    {formField: "exhaust_air_flow_speed_ms", apiField: "exhaust_air_flow_speed_ms"},
    {formField: "co_min_pct", apiField: "co_min_pct"},
    {formField: "co_max_pct", apiField: "co_max_pct"},

    {formField: "light_absorption_1", apiField: "light_absorption_1"},
    {formField: "light_absorption_2", apiField: "light_absorption_2"},
    {formField: "light_absorption_3", apiField: "light_absorption_3"},
    {formField: "light_absorption_4", apiField: "light_absorption_4"},
    {formField: "light_absorption_5", apiField: "light_absorption_5"},
    {formField: "light_absorption_6", apiField: "light_absorption_6"},

    {formField: "vehicle_length_mm", apiField: "vehicle_length_mm"},
    {formField: "vehicle_width_mm", apiField: "vehicle_width_mm"},
    {formField: "vehicle_height_mm", apiField: "vehicle_height_mm"},
    {formField: "vehicle_weight_kg", apiField: "vehicle_weight_kg"},

    {formField: "axle1_load_kg", apiField: "axle1_load_kg"},
    {formField: "axle2_load_kg", apiField: "axle2_load_kg"},
];

const BRAKE_DASH_FIELDS = [
    {formField: "service_brake_type", apiField: "service_brake_type"},
    {formField: "parking_brake_type", apiField: "parking_brake_type"},

    {formField: "service_brake_control_force_axle1_n", apiField: "service_brake_control_force_axle1_n"},
    {formField: "service_brake_control_force_axle2_n", apiField: "service_brake_control_force_axle2_n"},
    {formField: "parking_brake_control_force_n", apiField: "parking_brake_control_force_n"},

    {formField: "axle_1_brake_difference_pct", apiField: "axle_1_brake_difference_pct"},
    {formField: "axle_2_brake_difference_pct", apiField: "axle_2_brake_difference_pct"},

    {formField: "service_brake_front_left_kn", apiField: "service_brake_front_left_kn"},
    {formField: "service_brake_front_right_kn", apiField: "service_brake_front_right_kn"},
    {formField: "service_brake_rear_left_kn", apiField: "service_brake_rear_left_kn"},
    {formField: "service_brake_rear_right_kn", apiField: "service_brake_rear_right_kn"},

    {formField: "parking_brake_left_kn", apiField: "parking_brake_left_kn"},
    {formField: "parking_brake_right_kn", apiField: "parking_brake_right_kn"},
];

const LIGHT_DASH_FIELDS = [
    {formField: "low_beam_count", apiField: "low_beam_count"},
    {formField: "low_beam_color", apiField: "low_beam_color"},
    {formField: "high_beam_color", apiField: "high_beam_color"},
    {formField: "front_fog_count", apiField: "front_fog_count"},
    {formField: "front_fog_color", apiField: "front_fog_color"},
    {formField: "reverse_light_color", apiField: "reverse_light_color"},
    {formField: "turn_signal_count", apiField: "turn_signal_count"},
    {formField: "turn_signal_color", apiField: "turn_signal_color"},
    {formField: "front_position_light_count", apiField: "front_position_light_count"},
    {formField: "front_position_light_color", apiField: "front_position_light_color"},
    {formField: "rear_position_light_count", apiField: "rear_position_light_count"},
    {formField: "rear_position_light_color", apiField: "rear_position_light_color"},
    {formField: "main_brake_signal_count", apiField: "main_brake_signal_count"},
    {formField: "main_brake_signal_color", apiField: "main_brake_signal_color"},
    {formField: "additional_brake_signal_count", apiField: "additional_brake_signal_count"},
    {formField: "additional_brake_signal_color", apiField: "additional_brake_signal_color"},
    {formField: "rear_fog_count", apiField: "rear_fog_count"},
    {formField: "rear_fog_color", apiField: "rear_fog_color"},
    {formField: "plate_light_color", apiField: "plate_light_color"},
    {formField: "daytime_running_light_count", apiField: "daytime_running_light_count"},
    {formField: "daytime_running_light_color", apiField: "daytime_running_light_color"},

    {formField: "parking_light_count", apiField: "parking_light_count"},
    {formField: "parking_light_color", apiField: "parking_light_color"},
    {formField: "rear_parking_light_count", apiField: "rear_parking_light_count"},
    {formField: "rear_parking_light_color", apiField: "rear_parking_light_color"},
    {formField: "adaptive_front_lighting_count", apiField: "adaptive_front_lighting_count"},
    {formField: "adaptive_front_lighting_color", apiField: "adaptive_front_lighting_color"},


    {formField: "left_34v_cd", apiField: "left_34v_cd"},
    {formField: "left_52h_cd", apiField: "left_52h_cd"},
    {formField: "left_high_beam_cd", apiField: "left_high_beam_cd"},
    {formField: "right_34v_cd", apiField: "right_34v_cd"},
    {formField: "right_52h_cd", apiField: "right_52h_cd"},
    {formField: "right_high_beam_cd", apiField: "right_high_beam_cd"},
    {formField: "turn_signal_frequency_per_min", apiField: "turn_signal_frequency_per_min"},
    {formField: "turn_signal_frequency_hz", apiField: "turn_signal_frequency_hz"},

    {formField: "low_beam_upper_point_mm", apiField: "low_beam_upper_point_mm"},
    {formField: "low_beam_lower_point_mm", apiField: "low_beam_lower_point_mm"},
    {formField: "fog_light_upper_point_mm", apiField: "fog_light_upper_point_mm"},
    {formField: "fog_light_lower_point_mm", apiField: "fog_light_lower_point_mm"},
    {formField: "fog_light_left_distance_mm", apiField: "fog_light_left_distance_mm"},
    {formField: "fog_light_right_distance_mm", apiField: "fog_light_right_distance_mm"},
    {formField: "brake_signal_upper_point_mm", apiField: "brake_signal_upper_point_mm"},
    {formField: "brake_signal_lower_point_mm", apiField: "brake_signal_lower_point_mm"},
    {formField: "brake_signal_left_distance_mm", apiField: "brake_signal_left_distance_mm"},
    {formField: "brake_signal_right_distance_mm", apiField: "brake_signal_right_distance_mm"},
    {formField: "additional_brake_signal_from_glass_edge_mm", apiField: "additional_brake_signal_from_glass_edge_mm"},
    {
        formField: "additional_brake_signal_from_support_surface_mm",
        apiField: "additional_brake_signal_from_support_surface_mm",
    },
    {
        formField: "additional_brake_signal_optical_center_shift_mm",
        apiField: "additional_brake_signal_optical_center_shift_mm",
    },
    {formField: "rear_fog_upper_point_mm", apiField: "rear_fog_upper_point_mm"},
    {formField: "rear_fog_lower_point_mm", apiField: "rear_fog_lower_point_mm"},
];

const MEASUREMENT_ENGINE_FIELDS = [
    "engine_model",
    "engine_power_kw",
    "engine_layout",
    "cylinder_layout",
    "cylinders_count",
    "fuel_type",
    "turbo_present",
];

const MEASUREMENT_STEERING_TRANSMISSION_FIELDS = [
    "steering_booster_type",
    "steering_backlash_deg",
    "transmission_type",
];

const MEASUREMENT_MISC_FIELDS = [
    "tire_depth_fl_mm",
    "tire_depth_fr_mm",
    "tire_depth_rl_mm",
    "tire_depth_rr_mm",
    "bumper_bends_to_body",
    "bumper_to_body_distance_mm",
    "bumper_to_body_distance_front_right_mm",
    "bumper_to_body_distance_front_left_mm",
    "bumper_to_body_distance_rear_right_mm",
    "bumper_to_body_distance_rear_left_mm",
    "opening_roof_present",
    "roof_protruding_elements_present",
    "roof_rails_ribs_present",
    "pneumatic_suspension_present",
    "fuel_tank_leak_protection_measure",
    "protruding_elements_doors_mm",
    "protruding_elements_front_left_mm",
    "protruding_elements_front_right_mm",
    "protruding_elements_rear_left_mm",
    "protruding_elements_rear_right_mm",
    "protruding_elements_trunk_mm",
    "protruding_elements_other_mm",
    "emblems_protrusion_mm",
    "exhaust_pipe_protrusion_mm",
    "glass_transparency_right_pct",
    "glass_transparency_left_pct",
    "glass_transparency_windshield_pct",
    "sun_strip_width_mm",
    "speed_by_speedometer_kmh",
    "actual_speed_kmh",
    "exhaust_noise_constant_db",
    "exhaust_noise_deceleration_db",
    "exhaust_pipe_diameter_mm",
    "exhaust_air_flow_speed_ms",
    "co_min_pct",
    "co_max_pct",
    "light_absorption_1",
    "light_absorption_2",
    "light_absorption_3",
    "light_absorption_4",
    "light_absorption_5",
    "light_absorption_6",
    "vehicle_length_mm",
    "vehicle_width_mm",
    "vehicle_height_mm",
    "vehicle_weight_kg",
    "axle1_load_kg",
    "axle2_load_kg",
    "spare_wheel_present",
    "steering_lock_present",
    "gas_equipment_present",
    "glonass_button_present",
];

const LIGHT_GEOMETRY_FIELDS = [
    "low_beam_upper_point_mm",
    "low_beam_lower_point_mm",
    "fog_light_upper_point_mm",
    "fog_light_lower_point_mm",
    "fog_light_left_distance_mm",
    "fog_light_right_distance_mm",
    "brake_signal_upper_point_mm",
    "brake_signal_lower_point_mm",
    "brake_signal_left_distance_mm",
    "brake_signal_right_distance_mm",
    "additional_brake_signal_from_glass_edge_mm",
    "additional_brake_signal_from_support_surface_mm",
    "additional_brake_signal_optical_center_shift_mm",
    "rear_fog_upper_point_mm",
    "rear_fog_lower_point_mm",
];

const PROTOCOL_NUMERIC_FIELDS = [
    "manufacture_year",
];

const TEST_CONDITIONS_NUMERIC_FIELDS = [
    "ambient_temperature_c",
    "relative_humidity_pct",
    "atmospheric_pressure_kpa",
];

const ROAD_CONDITIONS_NUMERIC_FIELDS = [
    "road_ambient_temperature_c",
    "road_relative_humidity_pct",
];

const POWER_SUPPLY_NUMERIC_FIELDS = [
    "frequency_hz",
    "phase_a_n_voltage_v",
    "phase_b_n_voltage_v",
    "phase_c_n_voltage_v",
    "phase_ab_voltage_v",
    "phase_bc_voltage_v",
    "phase_ac_voltage_v",
];

const MEASUREMENT_NUMERIC_FIELDS = [
    "mileage_km",
    "mufflers_count",

    "engine_power_kw",
    "cylinders_count",

    "steering_backlash_deg",

    "tire_depth_fl_mm",
    "tire_depth_fr_mm",
    "tire_depth_rl_mm",
    "tire_depth_rr_mm",

    "bumper_to_body_distance_mm",
    "bumper_to_body_distance_front_right_mm",
    "bumper_to_body_distance_front_left_mm",
    "bumper_to_body_distance_rear_right_mm",
    "bumper_to_body_distance_rear_left_mm",
    "protruding_elements_doors_mm",
    "protruding_elements_front_left_mm",
    "protruding_elements_front_right_mm",
    "protruding_elements_rear_left_mm",
    "protruding_elements_rear_right_mm",
    "protruding_elements_trunk_mm",
    "protruding_elements_other_mm",
    "emblems_protrusion_mm",
    "exhaust_pipe_protrusion_mm",

    "glass_transparency_right_pct",
    "glass_transparency_left_pct",
    "glass_transparency_windshield_pct",
    "sun_strip_width_mm",

    "speed_by_speedometer_kmh",
    "actual_speed_kmh",

    "exhaust_noise_constant_db",
    "exhaust_noise_deceleration_db",
    "exhaust_pipe_diameter_mm",
    "exhaust_air_flow_speed_ms",

    "co_min_pct",
    "co_max_pct",

    "light_absorption_1",
    "light_absorption_2",
    "light_absorption_3",
    "light_absorption_4",
    "light_absorption_5",
    "light_absorption_6",

    "vehicle_length_mm",
    "vehicle_width_mm",
    "vehicle_height_mm",
    "vehicle_weight_kg",

    "axle1_load_kg",
    "axle2_load_kg",
];

const BRAKE_NUMERIC_FIELDS = [
    "service_brake_control_force_axle1_n",
    "service_brake_control_force_axle2_n",
    "parking_brake_control_force_n",

    "axle_1_brake_difference_pct",
    "axle_2_brake_difference_pct",

    "service_brake_front_left_kn",
    "service_brake_front_right_kn",
    "service_brake_rear_left_kn",
    "service_brake_rear_right_kn",

    "parking_brake_left_kn",
    "parking_brake_right_kn",
];

const LIGHT_NUMERIC_FIELDS = [
    "low_beam_count",
    "high_beam_count",
    "front_fog_count",
    "reverse_light_count",
    "turn_signal_count",
    "front_position_light_count",
    "rear_position_light_count",
    "main_brake_signal_count",
    "additional_brake_signal_count",
    "rear_fog_count",
    "plate_light_count",
    "daytime_running_light_count",
    "parking_light_count",
    "rear_parking_light_count",
    "adaptive_front_lighting_count",

    "left_34v_cd",
    "left_52h_cd",
    "left_high_beam_cd",
    "right_34v_cd",
    "right_52h_cd",
    "right_high_beam_cd",

    "turn_signal_frequency_per_min",
    "turn_signal_frequency_hz",

    "low_beam_upper_point_mm",
    "low_beam_lower_point_mm",

    "fog_light_upper_point_mm",
    "fog_light_lower_point_mm",
    "fog_light_left_distance_mm",
    "fog_light_right_distance_mm",

    "brake_signal_upper_point_mm",
    "brake_signal_lower_point_mm",
    "brake_signal_left_distance_mm",
    "brake_signal_right_distance_mm",

    "additional_brake_signal_from_glass_edge_mm",
    "additional_brake_signal_from_support_surface_mm",
    "additional_brake_signal_optical_center_shift_mm",

    "rear_fog_upper_point_mm",
    "rear_fog_lower_point_mm",
];

function mapProtocolToForm(data) {
    const protocol = data || {};
    const measurement = protocol.measurement || {};
    const brake = protocol.brake || {};
    const light = protocol.light || {};
    const testConditions = protocol.test_conditions || {};
    const roadConditions = protocol.road_conditions || {};
    const powerSupply = protocol.power_supply || {};

    const protocolDashFields = protocol.dash_fields || [];
    const measurementDashFields = measurement.dash_fields || [];
    const brakeDashFields = brake.dash_fields || [];
    const lightDashFields = light.dash_fields || [];
    const testConditionsDashFields = testConditions.dash_fields || [];
    const roadConditionsDashFields = roadConditions.dash_fields || [];
    const powerSupplyDashFields = powerSupply.dash_fields || [];
    const tireMarkingFront = normalizeProtocolTextField(
        "tire_marking_front",
        toFormValue(protocol.wheel_marking_front, protocolDashFields, "wheel_marking_front"),
    );
    const savedTireMarkingRear = normalizeProtocolTextField(
        "tire_marking_rear",
        toFormValue(protocol.wheel_marking_rear, protocolDashFields, "wheel_marking_rear"),
    );
    const fogLightSharedDistance = light.fog_light_left_distance_mm ?? light.fog_light_right_distance_mm;
    const brakeSignalSharedDistance = light.brake_signal_left_distance_mm ?? light.brake_signal_right_distance_mm;

    return {
        ...initialForm,

        protocol_number: toFormValue(protocol.protocol_number, protocolDashFields, "protocol_number"),
        appendix_number: toFormValue(protocol.appendix_number, protocolDashFields, "appendix_number"),
        protocol_date: protocol.protocol_date || "",
        first_generated_date: protocol.first_generated_date || "",
        status: protocol.status || "",
        model_id: protocol.model || "",
        generation_id: protocol.generation || "",
        configuration_id: protocol.configuration || "",
        revision_comment: protocol.revision_comment || "",
        supercharger: toFormValue(protocol.supercharger, protocolDashFields, "supercharger"),

        owner_full_name: toOwnerFullNameFormValue(protocol, protocolDashFields),
        owner_address: toFormValue(protocol.owner_address, protocolDashFields, "owner_address"),
        owner_legal_entity: toFormValue(protocol.owner_legal_entity, protocolDashFields, "owner_legal_entity"),
        owner_requisites: toFormValue(protocol.owner_requisites, protocolDashFields, "owner_requisites"),
        manufacturer_info: toFormValue(protocol.manufacturer_info, protocolDashFields, "manufacturer_info"),
        header_documents_other: protocol.header_documents_other || "",
        header_document_selections: Array.isArray(protocol.header_document_selections)
            ? protocol.header_document_selections
            : [],
        expert_1: protocol.expert_1 == null ? "" : String(protocol.expert_1),
        expert_2: protocol.expert_2 == null ? "" : String(protocol.expert_2),

        ambient_temp_c: toFormValue(testConditions.ambient_temperature_c, testConditionsDashFields, "ambient_temperature_c"),
        ambient_humidity_pct: toFormValue(testConditions.relative_humidity_pct, testConditionsDashFields, "relative_humidity_pct"),
        atmospheric_pressure_kpa: toFormValue(testConditions.atmospheric_pressure_kpa, testConditionsDashFields, "atmospheric_pressure_kpa"),

        road_ambient_temp_c: toFormValue(roadConditions.road_ambient_temperature_c, roadConditionsDashFields, "road_ambient_temperature_c"),
        road_ambient_humidity_pct: toFormValue(roadConditions.road_relative_humidity_pct, roadConditionsDashFields, "road_relative_humidity_pct"),

        // "50.00" из API показываем как "50".
        electric_frequency_hz: toDecimalOptionFormValue(
            toFormValue(powerSupply.frequency_hz, powerSupplyDashFields, "frequency_hz")
        ),
        voltage_phase_a_zero: toFormValue(powerSupply.phase_a_n_voltage_v, powerSupplyDashFields, "phase_a_n_voltage_v"),
        voltage_phase_b_zero: toFormValue(powerSupply.phase_b_n_voltage_v, powerSupplyDashFields, "phase_b_n_voltage_v"),
        voltage_phase_c_zero: toFormValue(powerSupply.phase_c_n_voltage_v, powerSupplyDashFields, "phase_c_n_voltage_v"),
        voltage_phase_ab: toFormValue(powerSupply.phase_ab_voltage_v, powerSupplyDashFields, "phase_ab_voltage_v"),
        voltage_phase_bc: toFormValue(powerSupply.phase_bc_voltage_v, powerSupplyDashFields, "phase_bc_voltage_v"),
        voltage_phase_ac: toFormValue(powerSupply.phase_ac_voltage_v, powerSupplyDashFields, "phase_ac_voltage_v"),

        brand_name: toFormValue(protocol.brand_name, protocolDashFields, "brand_name"),
        commercial_name: toFormValue(protocol.commercial_name, protocolDashFields, "commercial_name"),
        vin: normalizeProtocolTextField("vin", toFormValue(protocol.vin, protocolDashFields, "vin")),
        category: toFormValue(protocol.vehicle_category, protocolDashFields, "vehicle_category"),
        body_type: toFormValue(protocol.body_type, protocolDashFields, "body_type"),
        mileage_km: toFormValue(measurement.mileage_km, measurementDashFields, "mileage_km"),
        tire_marking_front: tireMarkingFront,
        tire_marking_rear: savedTireMarkingRear || tireMarkingFront,
        tire_season: toFormValue(protocol.tire_season, protocolDashFields, "tire_season"),
        tire_spikes_present: booleanToSelect(protocol.has_spikes),
        manufacture_year: toFormValue(protocol.manufacture_year, protocolDashFields, "manufacture_year"),
        color: toFormValue(protocol.color, protocolDashFields, "color"),

        wheel_formula: toFormValue(measurement.wheel_formula, measurementDashFields, "wheel_formula"),
        mufflers_count: toFormValue(measurement.mufflers_count, measurementDashFields, "mufflers_count"),
        seats_count: toFormValue(measurement.seats_count, measurementDashFields, "seats_count"),
        double_leaf_door_present: booleanToSelect(measurement.double_leaf_door_present),
        side_steps_present: booleanToSelect(measurement.steps_present),

        engine_model: toFormValue(measurement.engine_model, measurementDashFields, "engine_model"),
        engine_power_kw: toFormValue(measurement.engine_power_kw, measurementDashFields, "engine_power_kw"),
        engine_layout: toFormValue(measurement.engine_layout, measurementDashFields, "engine_layout"),
        cylinder_layout: toFormValue(measurement.cylinder_layout, measurementDashFields, "cylinder_layout"),
        cylinders_count: toFormValue(measurement.cylinders_count, measurementDashFields, "cylinders_count"),
        fuel_type: toFormValue(measurement.fuel_type, measurementDashFields, "fuel_type"),
        turbo_present: booleanToSelect(measurement.turbo_present),

        steering_booster_type: toFormValue(measurement.steering_booster_type, measurementDashFields, "steering_booster_type"),
        steering_backlash_deg: toFormValue(measurement.steering_backlash_deg, measurementDashFields, "steering_backlash_deg"),
        transmission_type: toFormValue(measurement.transmission_type, measurementDashFields, "transmission_type"),

        service_brake_type: toFormValue(brake.service_brake_type, brakeDashFields, "service_brake_type"),
        parking_brake_type: toFormValue(brake.parking_brake_type, brakeDashFields, "parking_brake_type"),
        service_brake_control_force_axle1_n: toFormValue(brake.service_brake_control_force_axle1_n, brakeDashFields, "service_brake_control_force_axle1_n"),
        service_brake_control_force_axle2_n: toFormValue(brake.service_brake_control_force_axle2_n, brakeDashFields, "service_brake_control_force_axle2_n"),
        parking_brake_control_force_n: toFormValue(brake.parking_brake_control_force_n, brakeDashFields, "parking_brake_control_force_n"),
        axle_1_brake_difference_pct: toFormValue(brake.axle_1_brake_difference_pct, brakeDashFields, "axle_1_brake_difference_pct"),
        axle_2_brake_difference_pct: toFormValue(brake.axle_2_brake_difference_pct, brakeDashFields, "axle_2_brake_difference_pct"),
        service_brake_front_left_kn: toFormValue(brake.service_brake_front_left_kn, brakeDashFields, "service_brake_front_left_kn"),
        service_brake_front_right_kn: toFormValue(brake.service_brake_front_right_kn, brakeDashFields, "service_brake_front_right_kn"),
        service_brake_rear_left_kn: toFormValue(brake.service_brake_rear_left_kn, brakeDashFields, "service_brake_rear_left_kn"),
        service_brake_rear_right_kn: toFormValue(brake.service_brake_rear_right_kn, brakeDashFields, "service_brake_rear_right_kn"),
        parking_brake_left_kn: toFormValue(brake.parking_brake_left_kn, brakeDashFields, "parking_brake_left_kn"),
        parking_brake_right_kn: toFormValue(brake.parking_brake_right_kn, brakeDashFields, "parking_brake_right_kn"),

        low_beam_count: toLightCountFormValue(light.low_beam_count, lightDashFields, "low_beam_count"),
        low_beam_color: toFormValue(light.low_beam_color, lightDashFields, "low_beam_color"),
        high_beam_count: toLightCountFormValue(light.high_beam_count, lightDashFields, "high_beam_count"),
        high_beam_color: toFormValue(light.high_beam_color, lightDashFields, "high_beam_color"),
        front_fog_count: toLightCountFormValue(light.front_fog_count, lightDashFields, "front_fog_count"),
        front_fog_color: toFormValue(light.front_fog_color, lightDashFields, "front_fog_color"),
        reverse_light_count: toLightCountFormValue(light.reverse_light_count, lightDashFields, "reverse_light_count"),
        reverse_light_color: toFormValue(light.reverse_light_color, lightDashFields, "reverse_light_color"),
        turn_signal_count: toLightCountFormValue(light.turn_signal_count, lightDashFields, "turn_signal_count"),
        turn_signal_color: toFormValue(light.turn_signal_color, lightDashFields, "turn_signal_color"),
        front_position_light_count: toLightCountFormValue(light.front_position_light_count, lightDashFields, "front_position_light_count"),
        front_position_light_color: toFormValue(light.front_position_light_color, lightDashFields, "front_position_light_color"),
        rear_position_light_count: toLightCountFormValue(light.rear_position_light_count, lightDashFields, "rear_position_light_count"),
        rear_position_light_color: toFormValue(light.rear_position_light_color, lightDashFields, "rear_position_light_color"),
        main_brake_signal_count: toLightCountFormValue(light.main_brake_signal_count, lightDashFields, "main_brake_signal_count"),
        main_brake_signal_color: toFormValue(light.main_brake_signal_color, lightDashFields, "main_brake_signal_color"),
        additional_brake_signal_count: toLightCountFormValue(light.additional_brake_signal_count, lightDashFields, "additional_brake_signal_count"),
        additional_brake_signal_color: toFormValue(light.additional_brake_signal_color, lightDashFields, "additional_brake_signal_color"),
        rear_fog_count: toLightCountFormValue(light.rear_fog_count, lightDashFields, "rear_fog_count"),
        rear_fog_color: toFormValue(light.rear_fog_color, lightDashFields, "rear_fog_color"),
        plate_light_count: toLightCountFormValue(light.plate_light_count, lightDashFields, "plate_light_count"),
        plate_light_color: toFormValue(light.plate_light_color, lightDashFields, "plate_light_color"),
        daytime_running_light_count: toLightCountFormValue(light.daytime_running_light_count, lightDashFields, "daytime_running_light_count"),
        daytime_running_light_color: toFormValue(light.daytime_running_light_color, lightDashFields, "daytime_running_light_color"),

        parking_light_count: toLightCountFormValue(light.parking_light_count, lightDashFields, "parking_light_count"),
        parking_light_color: toFormValue(light.parking_light_color, lightDashFields, "parking_light_color"),
        rear_parking_light_count: toLightCountFormValue(light.rear_parking_light_count, lightDashFields, "rear_parking_light_count"),
        rear_parking_light_color: toFormValue(light.rear_parking_light_color, lightDashFields, "rear_parking_light_color"),
        adaptive_front_lighting_count: toLightCountFormValue(light.adaptive_front_lighting_count, lightDashFields, "adaptive_front_lighting_count"),
        adaptive_front_lighting_color: toFormValue(light.adaptive_front_lighting_color, lightDashFields, "adaptive_front_lighting_color"),

        headlight_washer_present: booleanToSelect(light.headlight_washer_present),

        left_34v_cd: toFormValue(light.left_34v_cd, lightDashFields, "left_34v_cd"),
        left_52h_cd: toFormValue(light.left_52h_cd, lightDashFields, "left_52h_cd"),
        left_high_beam_cd: toFormValue(light.left_high_beam_cd, lightDashFields, "left_high_beam_cd"),
        right_34v_cd: toFormValue(light.right_34v_cd, lightDashFields, "right_34v_cd"),
        right_52h_cd: toFormValue(light.right_52h_cd, lightDashFields, "right_52h_cd"),
        right_high_beam_cd: toFormValue(light.right_high_beam_cd, lightDashFields, "right_high_beam_cd"),
        turn_signal_frequency_per_min: toFormValue(light.turn_signal_frequency_per_min, lightDashFields, "turn_signal_frequency_per_min"),
        turn_signal_frequency_hz: toDecimalOptionFormValue(
            toFormValue(light.turn_signal_frequency_hz, lightDashFields, "turn_signal_frequency_hz")
        ),

        low_beam_upper_point_mm: toFormValue(light.low_beam_upper_point_mm, lightDashFields, "low_beam_upper_point_mm"),
        low_beam_lower_point_mm: toFormValue(light.low_beam_lower_point_mm, lightDashFields, "low_beam_lower_point_mm"),
        fog_light_upper_point_mm: toFormValue(light.fog_light_upper_point_mm, lightDashFields, "fog_light_upper_point_mm"),
        fog_light_lower_point_mm: toFormValue(light.fog_light_lower_point_mm, lightDashFields, "fog_light_lower_point_mm"),
        fog_light_left_distance_mm: toFormValue(fogLightSharedDistance, lightDashFields, "fog_light_left_distance_mm"),
        fog_light_right_distance_mm: toFormValue(fogLightSharedDistance, lightDashFields, "fog_light_left_distance_mm"),
        brake_signal_upper_point_mm: toFormValue(light.brake_signal_upper_point_mm, lightDashFields, "brake_signal_upper_point_mm"),
        brake_signal_lower_point_mm: toFormValue(light.brake_signal_lower_point_mm, lightDashFields, "brake_signal_lower_point_mm"),
        brake_signal_left_distance_mm: toFormValue(brakeSignalSharedDistance, lightDashFields, "brake_signal_left_distance_mm"),
        brake_signal_right_distance_mm: toFormValue(brakeSignalSharedDistance, lightDashFields, "brake_signal_left_distance_mm"),
        additional_brake_signal_from_glass_edge_mm: toFormValue(light.additional_brake_signal_from_glass_edge_mm, lightDashFields, "additional_brake_signal_from_glass_edge_mm"),
        additional_brake_signal_from_support_surface_mm: toFormValue(light.additional_brake_signal_from_support_surface_mm, lightDashFields, "additional_brake_signal_from_support_surface_mm"),
        additional_brake_signal_optical_center_shift_mm: toFormValue(light.additional_brake_signal_optical_center_shift_mm, lightDashFields, "additional_brake_signal_optical_center_shift_mm"),
        rear_fog_upper_point_mm: Number(light.rear_fog_count) > 0
            ? toFormValue(light.rear_fog_upper_point_mm, lightDashFields, "rear_fog_upper_point_mm")
            : "",
        rear_fog_lower_point_mm: Number(light.rear_fog_count) > 0
            ? toFormValue(light.rear_fog_lower_point_mm, lightDashFields, "rear_fog_lower_point_mm")
            : "",

        spare_wheel_present: booleanToSelect(measurement.spare_wheel_present),
        steering_lock_present: booleanToSelect(measurement.steering_lock_present),
        gas_equipment_present: booleanToSelect(measurement.gas_equipment_present),
        glonass_button_present: booleanToSelect(measurement.glonass_button_present),
        pneumatic_suspension_present: booleanToSelect(measurement.pneumatic_suspension_present),

        tire_depth_fl_mm: toFormValue(measurement.tire_depth_fl_mm, measurementDashFields, "tire_depth_fl_mm"),
        tire_depth_rl_mm: toFormValue(measurement.tire_depth_rl_mm, measurementDashFields, "tire_depth_rl_mm"),
        tire_depth_fr_mm: toFormValue(measurement.tire_depth_fr_mm, measurementDashFields, "tire_depth_fr_mm"),
        tire_depth_rr_mm: toFormValue(measurement.tire_depth_rr_mm, measurementDashFields, "tire_depth_rr_mm"),
        bumper_ends_bent_to_body: booleanToSelect(measurement.bumper_bends_to_body),
        bumper_to_body_distance_mm: toFormValue(measurement.bumper_to_body_distance_mm, measurementDashFields, "bumper_to_body_distance_mm"),
        bumper_to_body_distance_front_right_mm: toFormValue(measurement.bumper_to_body_distance_front_right_mm, measurementDashFields, "bumper_to_body_distance_front_right_mm"),
        bumper_to_body_distance_front_left_mm: toFormValue(measurement.bumper_to_body_distance_front_left_mm, measurementDashFields, "bumper_to_body_distance_front_left_mm"),
        bumper_to_body_distance_rear_right_mm: toFormValue(measurement.bumper_to_body_distance_rear_right_mm, measurementDashFields, "bumper_to_body_distance_rear_right_mm"),
        bumper_to_body_distance_rear_left_mm: toFormValue(measurement.bumper_to_body_distance_rear_left_mm, measurementDashFields, "bumper_to_body_distance_rear_left_mm"),
        opening_roof_present: booleanToSelect(measurement.opening_roof_present),
        roof_protruding_elements_present: booleanToSelect(measurement.roof_protruding_elements_present),
        roof_rails_ribs_present: booleanToSelect(measurement.roof_rails_ribs_present),
        fuel_leak_prevention_measure: toFormValue(measurement.fuel_tank_leak_protection_measure, measurementDashFields, "fuel_tank_leak_protection_measure"),
        protruding_elements_doors_mm: toFormValue(measurement.protruding_elements_doors_mm, measurementDashFields, "protruding_elements_doors_mm"),
        protruding_elements_front_left_mm: toFormValue(measurement.protruding_elements_front_left_mm, measurementDashFields, "protruding_elements_front_left_mm"),
        protruding_elements_front_right_mm: toFormValue(measurement.protruding_elements_front_right_mm, measurementDashFields, "protruding_elements_front_right_mm"),
        protruding_elements_rear_left_mm: toFormValue(measurement.protruding_elements_rear_left_mm, measurementDashFields, "protruding_elements_rear_left_mm"),
        protruding_elements_rear_right_mm: toFormValue(measurement.protruding_elements_rear_right_mm, measurementDashFields, "protruding_elements_rear_right_mm"),
        protruding_elements_trunk_mm: toFormValue(measurement.protruding_elements_trunk_mm, measurementDashFields, "protruding_elements_trunk_mm"),
        protruding_elements_other_mm: toFormValue(measurement.protruding_elements_other_mm, measurementDashFields, "protruding_elements_other_mm"),
        emblems_protrusion_mm: toFormValue(measurement.emblems_protrusion_mm, measurementDashFields, "emblems_protrusion_mm"),
        exhaust_pipe_protrusion_mm: toFormValue(measurement.exhaust_pipe_protrusion_mm, measurementDashFields, "exhaust_pipe_protrusion_mm"),
        glass_transparency_right_pct: toFormValue(measurement.glass_transparency_right_pct, measurementDashFields, "glass_transparency_right_pct"),
        glass_transparency_left_pct: toFormValue(measurement.glass_transparency_left_pct, measurementDashFields, "glass_transparency_left_pct"),
        glass_transparency_windshield_pct: toFormValue(measurement.glass_transparency_windshield_pct, measurementDashFields, "glass_transparency_windshield_pct"),
        sun_strip_width_mm: toFormValue(measurement.sun_strip_width_mm, measurementDashFields, "sun_strip_width_mm"),
        speed_by_speedometer_kmh: toDecimalOptionFormValue(
            toFormValue(measurement.speed_by_speedometer_kmh, measurementDashFields, "speed_by_speedometer_kmh")
        ),
        actual_speed_kmh: calculateMeasuredSpeedKmh(measurement.speed_by_speedometer_kmh),
        exhaust_noise_constant_db: toFormValue(measurement.exhaust_noise_constant_db, measurementDashFields, "exhaust_noise_constant_db"),
        exhaust_noise_deceleration_db: toFormValue(measurement.exhaust_noise_deceleration_db, measurementDashFields, "exhaust_noise_deceleration_db"),
        exhaust_pipe_diameter_mm: toFormValue(measurement.exhaust_pipe_diameter_mm, measurementDashFields, "exhaust_pipe_diameter_mm"),
        exhaust_air_flow_speed_ms: toFormValue(measurement.exhaust_air_flow_speed_ms, measurementDashFields, "exhaust_air_flow_speed_ms"),
        co_min_pct: toFormValue(measurement.co_min_pct, measurementDashFields, "co_min_pct"),
        co_max_pct: toFormValue(measurement.co_max_pct, measurementDashFields, "co_max_pct"),
        light_absorption_1: toFormValue(measurement.light_absorption_1, measurementDashFields, "light_absorption_1"),
        light_absorption_2: toFormValue(measurement.light_absorption_2, measurementDashFields, "light_absorption_2"),
        light_absorption_3: toFormValue(measurement.light_absorption_3, measurementDashFields, "light_absorption_3"),
        light_absorption_4: toFormValue(measurement.light_absorption_4, measurementDashFields, "light_absorption_4"),
        light_absorption_5: toFormValue(measurement.light_absorption_5, measurementDashFields, "light_absorption_5"),
        light_absorption_6: toFormValue(measurement.light_absorption_6, measurementDashFields, "light_absorption_6"),
        vehicle_length_mm: toFormValue(measurement.vehicle_length_mm, measurementDashFields, "vehicle_length_mm"),
        vehicle_width_mm: toFormValue(measurement.vehicle_width_mm, measurementDashFields, "vehicle_width_mm"),
        vehicle_height_mm: toFormValue(measurement.vehicle_height_mm, measurementDashFields, "vehicle_height_mm"),
        vehicle_weight_kg: toFormValue(measurement.vehicle_weight_kg, measurementDashFields, "vehicle_weight_kg"),
        axle1_load_kg: toFormValue(measurement.axle1_load_kg, measurementDashFields, "axle1_load_kg"),
        axle2_load_kg: toFormValue(measurement.axle2_load_kg, measurementDashFields, "axle2_load_kg"),
    };
}

function buildProtocolPayload(form) {
    const payload = {
        protocol_number: formatProtocolNumber(form.protocol_number),
        appendix_number: emptyToNull(form.appendix_number),
        owner_name: emptyToNull(form.owner_full_name) || "",
        owner_last_name: null,
        owner_first_name: null,
        owner_middle_name: null,
        owner_address: emptyToNull(form.owner_address) || "",
        expert_1: emptyToNull(form.expert_1),
        expert_2: emptyToNull(form.expert_2),
        owner_legal_entity: emptyToNull(form.owner_legal_entity),
        owner_requisites: emptyToNull(form.owner_requisites),
        manufacturer_info: emptyToNull(form.manufacturer_info),
        header_document_selections: form.header_document_selections || [],
        header_documents_other: emptyToNull(form.header_documents_other),

        brand_name: emptyToNull(form.brand_name),
        commercial_name: emptyToNull(form.commercial_name),
        vin: emptyToNull(normalizeProtocolTextField("vin", form.vin)),
        vehicle_category: emptyToNull(form.category),
        body_type: emptyToNull(form.body_type),
        supercharger: emptyToNull(form.supercharger),
        wheel_marking_front: emptyToNull(normalizeProtocolTextField("tire_marking_front", form.tire_marking_front)),
        wheel_marking_rear: emptyToNull(normalizeProtocolTextField("tire_marking_rear", form.tire_marking_rear)),
        tire_season: emptyToNull(form.tire_season),
        has_spikes: stringToBooleanOrNull(form.tire_spikes_present),
        manufacture_year: emptyToNull(form.manufacture_year),
        color: emptyToNull(form.color),
        dash_fields: buildDashFields(form, PROTOCOL_DASH_FIELDS),
    };

    return normalizeNumericPayload(payload, PROTOCOL_NUMERIC_FIELDS);
}

function buildTestConditionsPayload(form) {
    const payload = {
        ambient_temperature_c: emptyToNull(form.ambient_temp_c),
        relative_humidity_pct: emptyToNull(form.ambient_humidity_pct),
        atmospheric_pressure_kpa: emptyToNull(form.atmospheric_pressure_kpa),
        dash_fields: buildDashFields(form, TEST_CONDITIONS_DASH_FIELDS),
    };

    return normalizeNumericPayload(payload, TEST_CONDITIONS_NUMERIC_FIELDS);
}

function buildRoadConditionsPayload(form) {
    const payload = {
        road_ambient_temperature_c: emptyToNull(form.road_ambient_temp_c),
        road_relative_humidity_pct: emptyToNull(form.road_ambient_humidity_pct),
        dash_fields: buildDashFields(form, ROAD_CONDITIONS_DASH_FIELDS),
    };

    return normalizeNumericPayload(payload, ROAD_CONDITIONS_NUMERIC_FIELDS);
}

function buildPowerSupplyPayload(form) {
    const payload = {
        frequency_hz: emptyToNull(form.electric_frequency_hz),
        phase_a_n_voltage_v: emptyToNull(form.voltage_phase_a_zero),
        phase_b_n_voltage_v: emptyToNull(form.voltage_phase_b_zero),
        phase_c_n_voltage_v: emptyToNull(form.voltage_phase_c_zero),
        phase_ab_voltage_v: emptyToNull(form.voltage_phase_ab),
        phase_bc_voltage_v: emptyToNull(form.voltage_phase_bc),
        phase_ac_voltage_v: emptyToNull(form.voltage_phase_ac),
        dash_fields: buildDashFields(form, POWER_SUPPLY_DASH_FIELDS),
    };

    return normalizeNumericPayload(payload, POWER_SUPPLY_NUMERIC_FIELDS);
}

function buildMeasurementPayload(form, dromMassKg = form.vehicle_weight_kg) {
    const payload = {
        mileage_km: emptyToNull(form.mileage_km),

        wheel_formula: emptyToNull(form.wheel_formula),
        mufflers_count: emptyToNull(form.mufflers_count),
        seats_count: emptyToNull(form.seats_count),
        double_leaf_door_present: stringToBooleanOrNull(form.double_leaf_door_present),
        steps_present: stringToBooleanOrNull(form.side_steps_present),

        engine_model: emptyToNull(form.engine_model),
        engine_power_kw: emptyToNull(form.engine_power_kw),
        engine_layout: emptyToNull(form.engine_layout),
        cylinder_layout: emptyToNull(form.cylinder_layout),
        cylinders_count: emptyToNull(form.cylinders_count),
        fuel_type: emptyToNull(form.fuel_type),
        turbo_present: stringToBooleanOrNull(form.turbo_present),

        steering_booster_type: emptyToNull(form.steering_booster_type),
        steering_backlash_deg: emptyToNull(form.steering_backlash_deg),
        transmission_type: emptyToNull(form.transmission_type),

        tire_depth_fl_mm: emptyToNull(form.tire_depth_fl_mm),
        tire_depth_fr_mm: emptyToNull(form.tire_depth_fr_mm),
        tire_depth_rl_mm: emptyToNull(form.tire_depth_rl_mm),
        tire_depth_rr_mm: emptyToNull(form.tire_depth_rr_mm),

        bumper_bends_to_body: stringToBooleanOrNull(form.bumper_ends_bent_to_body),
        bumper_to_body_distance_mm: emptyToNull(form.bumper_to_body_distance_mm),
        bumper_to_body_distance_front_right_mm: emptyToNull(form.bumper_to_body_distance_front_right_mm),
        bumper_to_body_distance_front_left_mm: emptyToNull(form.bumper_to_body_distance_front_left_mm),
        bumper_to_body_distance_rear_right_mm: emptyToNull(form.bumper_to_body_distance_rear_right_mm),
        bumper_to_body_distance_rear_left_mm: emptyToNull(form.bumper_to_body_distance_rear_left_mm),
        opening_roof_present: stringToBooleanOrNull(form.opening_roof_present),
        roof_protruding_elements_present: stringToBooleanOrNull(form.roof_protruding_elements_present),
        roof_rails_ribs_present: stringToBooleanOrNull(form.roof_rails_ribs_present),
        fuel_tank_leak_protection_measure: emptyToNull(form.fuel_leak_prevention_measure),

        protruding_elements_doors_mm: emptyToNull(form.protruding_elements_doors_mm),
        protruding_elements_front_left_mm: emptyToNull(form.protruding_elements_front_left_mm),
        protruding_elements_front_right_mm: emptyToNull(form.protruding_elements_front_right_mm),
        protruding_elements_rear_left_mm: emptyToNull(form.protruding_elements_rear_left_mm),
        protruding_elements_rear_right_mm: emptyToNull(form.protruding_elements_rear_right_mm),
        protruding_elements_trunk_mm: emptyToNull(form.protruding_elements_trunk_mm),
        protruding_elements_other_mm: emptyToNull(form.protruding_elements_other_mm),
        emblems_protrusion_mm: emptyToNull(form.emblems_protrusion_mm),
        exhaust_pipe_protrusion_mm: emptyToNull(form.exhaust_pipe_protrusion_mm),

        glass_transparency_right_pct: emptyToNull(form.glass_transparency_right_pct),
        glass_transparency_left_pct: emptyToNull(form.glass_transparency_left_pct),
        glass_transparency_windshield_pct: emptyToNull(form.glass_transparency_windshield_pct),
        sun_strip_width_mm: emptyToNull(form.sun_strip_width_mm),

        speed_by_speedometer_kmh: emptyToNull(form.speed_by_speedometer_kmh),
        actual_speed_kmh: emptyToNull(calculateMeasuredSpeedKmh(form.speed_by_speedometer_kmh)),

        exhaust_noise_constant_db: emptyToNull(form.exhaust_noise_constant_db),
        exhaust_noise_deceleration_db: emptyToNull(form.exhaust_noise_deceleration_db),
        exhaust_pipe_diameter_mm: emptyToNull(form.exhaust_pipe_diameter_mm),
        exhaust_air_flow_speed_ms: emptyToNull(form.exhaust_air_flow_speed_ms),
        co_min_pct: emptyToNull(form.co_min_pct),
        co_max_pct: emptyToNull(form.co_max_pct),

        light_absorption_1: emptyToNull(form.light_absorption_1),
        light_absorption_2: emptyToNull(form.light_absorption_2),
        light_absorption_3: emptyToNull(form.light_absorption_3),
        light_absorption_4: emptyToNull(form.light_absorption_4),
        light_absorption_5: emptyToNull(form.light_absorption_5),
        light_absorption_6: emptyToNull(form.light_absorption_6),

        vehicle_length_mm: emptyToNull(form.vehicle_length_mm),
        vehicle_width_mm: emptyToNull(form.vehicle_width_mm),
        vehicle_height_mm: emptyToNull(form.vehicle_height_mm),
        vehicle_weight_kg: emptyToNull(dromMassKg),

        axle1_load_kg: emptyToNull(form.axle1_load_kg),
        axle2_load_kg: emptyToNull(form.axle2_load_kg),

        spare_wheel_present: stringToBooleanOrNull(form.spare_wheel_present),
        steering_lock_present: stringToBooleanOrNull(form.steering_lock_present),
        gas_equipment_present: stringToBooleanOrNull(form.gas_equipment_present),
        glonass_button_present: stringToBooleanOrNull(form.glonass_button_present),
        pneumatic_suspension_present: stringToBooleanOrNull(form.pneumatic_suspension_present),

        dash_fields: buildDashFields(form, MEASUREMENT_DASH_FIELDS),
    };

    return normalizeNumericPayload(payload, MEASUREMENT_NUMERIC_FIELDS);
}

function buildBrakePayload(form) {
    const brakeMetrics = calculateBrakeMetrics(form);
    const payload = {
        service_brake_type: emptyToNull(form.service_brake_type),
        parking_brake_type: emptyToNull(form.parking_brake_type),

        service_brake_control_force_axle1_n: emptyToNull(form.service_brake_control_force_axle1_n),
        service_brake_control_force_axle2_n: emptyToNull(form.service_brake_control_force_axle2_n),
        parking_brake_control_force_n: form.parking_brake_type === "electric"
            ? null
            : emptyToNull(form.parking_brake_control_force_n),

        axle_1_brake_difference_pct: brakeMetrics.axle1DifferencePct === null ? null : brakeMetrics.axle1DifferencePct.toFixed(2),
        axle_2_brake_difference_pct: brakeMetrics.axle2DifferencePct === null ? null : brakeMetrics.axle2DifferencePct.toFixed(2),

        service_brake_front_left_kn: emptyToNull(form.service_brake_front_left_kn),
        service_brake_front_right_kn: emptyToNull(form.service_brake_front_right_kn),
        service_brake_rear_left_kn: emptyToNull(form.service_brake_rear_left_kn),
        service_brake_rear_right_kn: emptyToNull(form.service_brake_rear_right_kn),

        parking_brake_left_kn: emptyToNull(form.parking_brake_left_kn),
        parking_brake_right_kn: emptyToNull(form.parking_brake_right_kn),

        dash_fields: buildDashFields(form, BRAKE_DASH_FIELDS),
    };
    return normalizeNumericPayload(payload, BRAKE_NUMERIC_FIELDS);
}

function buildLightPayload(form) {
    const payload = {
        low_beam_count: emptyToNull(form.low_beam_count),
        low_beam_color: emptyToNull(form.low_beam_color),

        high_beam_count: emptyToNull(form.high_beam_count),
        high_beam_color: emptyToNull(form.high_beam_color),

        front_fog_count: emptyToNull(form.front_fog_count),
        front_fog_color: emptyToNull(form.front_fog_color),

        reverse_light_count: emptyToNull(form.reverse_light_count),
        reverse_light_color: emptyToNull(form.reverse_light_color),

        turn_signal_count: emptyToNull(form.turn_signal_count),
        turn_signal_color: emptyToNull(form.turn_signal_color),

        front_position_light_count: emptyToNull(form.front_position_light_count),
        front_position_light_color: emptyToNull(form.front_position_light_color),

        rear_position_light_count: emptyToNull(form.rear_position_light_count),
        rear_position_light_color: emptyToNull(form.rear_position_light_color),

        main_brake_signal_count: emptyToNull(form.main_brake_signal_count),
        main_brake_signal_color: emptyToNull(form.main_brake_signal_color),

        additional_brake_signal_count: emptyToNull(form.additional_brake_signal_count),
        additional_brake_signal_color: emptyToNull(form.additional_brake_signal_color),

        rear_fog_count: emptyToNull(form.rear_fog_count),
        rear_fog_color: emptyToNull(form.rear_fog_color),

        plate_light_count: emptyToNull(form.plate_light_count),
        plate_light_color: emptyToNull(form.plate_light_color),

        daytime_running_light_count: emptyToNull(form.daytime_running_light_count),
        daytime_running_light_color: emptyToNull(form.daytime_running_light_color),

        parking_light_count: emptyToNull(form.parking_light_count),
        parking_light_color: emptyToNull(form.parking_light_color),

        rear_parking_light_count: emptyToNull(form.rear_parking_light_count),
        rear_parking_light_color: emptyToNull(form.rear_parking_light_color),

        adaptive_front_lighting_count: emptyToNull(form.adaptive_front_lighting_count),
        adaptive_front_lighting_color: emptyToNull(form.adaptive_front_lighting_color),

        headlight_washer_present: stringToBooleanOrNull(form.headlight_washer_present),

        left_34v_cd: emptyToNull(form.left_34v_cd),
        left_52h_cd: emptyToNull(form.left_52h_cd),
        left_high_beam_cd: emptyToNull(form.left_high_beam_cd),

        right_34v_cd: emptyToNull(form.right_34v_cd),
        right_52h_cd: emptyToNull(form.right_52h_cd),
        right_high_beam_cd: emptyToNull(form.right_high_beam_cd),

        turn_signal_frequency_per_min: emptyToNull(form.turn_signal_frequency_per_min),
        turn_signal_frequency_hz: emptyToNull(form.turn_signal_frequency_hz),

        low_beam_upper_point_mm: emptyToNull(form.low_beam_upper_point_mm),
        low_beam_lower_point_mm: emptyToNull(form.low_beam_lower_point_mm),

        fog_light_upper_point_mm: emptyToNull(form.fog_light_upper_point_mm),
        fog_light_lower_point_mm: emptyToNull(form.fog_light_lower_point_mm),
        fog_light_left_distance_mm: emptyToNull(form.fog_light_left_distance_mm),
        fog_light_right_distance_mm: emptyToNull(form.fog_light_left_distance_mm),

        brake_signal_upper_point_mm: emptyToNull(form.brake_signal_upper_point_mm),
        brake_signal_lower_point_mm: emptyToNull(form.brake_signal_lower_point_mm),
        brake_signal_left_distance_mm: emptyToNull(form.brake_signal_left_distance_mm),
        brake_signal_right_distance_mm: emptyToNull(form.brake_signal_left_distance_mm),

        additional_brake_signal_from_glass_edge_mm: emptyToNull(form.additional_brake_signal_from_glass_edge_mm),
        additional_brake_signal_from_support_surface_mm: emptyToNull(form.additional_brake_signal_from_support_surface_mm),
        additional_brake_signal_optical_center_shift_mm: emptyToNull(form.additional_brake_signal_optical_center_shift_mm),

        rear_fog_upper_point_mm: emptyToNull(form.rear_fog_upper_point_mm),
        rear_fog_lower_point_mm: emptyToNull(form.rear_fog_lower_point_mm),

        dash_fields: buildDashFields(form, LIGHT_DASH_FIELDS),
    };

    return normalizeNumericPayload(payload, LIGHT_NUMERIC_FIELDS);
}

function ProtocolInspection({measurementMode = false}) {
    const {id} = useParams();
    const navigate = useNavigate();
    const location = useLocation();

    const currentProtocolId = id;

    const [form, setForm] = useState(initialForm);
    const [measurers, setMeasurers] = useState([]);
    const [photos, setPhotos] = useState([]);
    const [photoSlots, setPhotoSlots] = useState([]);
    // Оборудование без действующей поверки на дату отбора: {sample_date, missing: [{code, name}]}.
    const [verificationCheck, setVerificationCheck] = useState(null);

    const formStatusRef = useRef("");
    const protocolLockActiveRef = useRef(false);
    const appendixManuallyEditedRef = useRef(false);

    const serverFormRef = useRef(null);   // последняя форма, пришедшая с сервера
    const draftReadyRef = useRef(false);  // true только после успешной загрузки
    const formRef = useRef(form);
    formRef.current = form;

    const [draftNotice, setDraftNotice] = useState(null);

    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [generatingDocuments, setGeneratingDocuments] = useState(false);
    const [successMessage, setSuccessMessage] = useState("");
    const [errorMessage, setErrorMessage] = useState("");
    const [blockErrors, setBlockErrors] = useState({});
    // «Проверять заполнение всех полей» из админки; по умолчанию проверка включена.
    const [requireAllFields, setRequireAllFields] = useState(true);
    const formContainerRef = useRef(null);
    const [catalogConfiguration, setCatalogConfiguration] = useState(null);
    const [dataReviewOpen, setDataReviewOpen] = useState(
        Boolean(location.state?.openDataReview)
    );
    const [dataReviewChoices, setDataReviewChoices] = useState({});
    const openDataReviewRequested = Boolean(location.state?.openDataReview);
    const catalogMatchesConfiguration = catalogConfiguration
        && String(catalogConfiguration.id) === String(form.configuration_id);
    const dromMassKg = !form.configuration_id
        ? null
        : catalogMatchesConfiguration
            ? catalogConfiguration.vehicle_weight_kg
            : form.vehicle_weight_kg;

    const headerRef = useRef(null);
    const conditionsRef = useRef(null);
    const vehicleRef = useRef(null);
    const engineRef = useRef(null);
    const steeringTransmissionRef = useRef(null);
    const brakesRef = useRef(null);
    const lightsMainRef = useRef(null);
    const lightsGeometryRef = useRef(null);
    const miscRef = useRef(null);

    const scrollToBlock = (blockRef) => {
        setTimeout(() => {
            blockRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "start",
            });
        }, 100);
    };

    const setBlockErrorAndScroll = (blockKey, blockRef, error) => {
        const errorText = formatApiError(error.response?.data);

        setBlockErrors((prev) => ({
            ...prev,
            [blockKey]: errorText,
        }));

        scrollToBlock(blockRef);
    };

    const getMeasurementErrorTarget = (error) => {
        const errorFields = getErrorFields(error.response?.data);

        if (hasAnyField(errorFields, MEASUREMENT_ENGINE_FIELDS)) {
            return {
                key: "engine",
                ref: engineRef,
            };
        }

        if (hasAnyField(errorFields, MEASUREMENT_STEERING_TRANSMISSION_FIELDS)) {
            return {
                key: "steeringTransmission",
                ref: steeringTransmissionRef,
            };
        }

        if (hasAnyField(errorFields, MEASUREMENT_MISC_FIELDS)) {
            return {
                key: "misc",
                ref: miscRef,
            };
        }

        return {
            key: "vehicle",
            ref: vehicleRef,
        };
    };

    const getLightErrorTarget = (error) => {
        const errorFields = getErrorFields(error.response?.data);

        if (hasAnyField(errorFields, LIGHT_GEOMETRY_FIELDS)) {
            return {
                key: "lightsGeometry",
                ref: lightsGeometryRef,
            };
        }

        return {
            key: "lightsMain",
            ref: lightsMainRef,
        };
    };

    const handleChange = (e) => {
        const {name, value} = e.target;

        if (name === "appendix_number") {
            appendixManuallyEditedRef.current = true;

            setForm((prev) => ({
                ...prev,
                appendix_number: value,
            }));

            return;
        }

        if (name === "protocol_number") {
            setForm((prev) => ({
                ...prev,
                protocol_number: value,
                appendix_number: appendixManuallyEditedRef.current
                    ? prev.appendix_number
                    : value,
            }));

            return;
        }

        const normalizedValue = normalizeProtocolTextField(name, value);
        setForm((prev) => ({
            ...prev,
            [name]: normalizedValue,
            ...(name === "front_fog_count" && !(Number(value) > 0)
                ? {
                    fog_light_upper_point_mm: "",
                    fog_light_lower_point_mm: "",
                    fog_light_left_distance_mm: "",
                    fog_light_right_distance_mm: "",
                }
                : {}),
            ...(name === "rear_fog_count" && !(Number(value) > 0)
                ? {
                    rear_fog_upper_point_mm: "",
                    rear_fog_lower_point_mm: "",
                }
                : {}),
            ...(name === "tire_marking_front"
                ? {tire_marking_rear: normalizedValue}
                : {}),
            ...(name === "tire_depth_fl_mm"
                ? {
                    tire_depth_fr_mm: normalizedValue,
                    tire_depth_rl_mm: normalizedValue,
                    tire_depth_rr_mm: normalizedValue,
                }
                : {}),
            ...(name === "bumper_to_body_distance_front_left_mm"
                ? {
                    bumper_to_body_distance_front_right_mm: normalizedValue,
                    bumper_to_body_distance_rear_left_mm: normalizedValue,
                    bumper_to_body_distance_rear_right_mm: normalizedValue,
                }
                : {}),
            // Ручка багажника не копируется.
            ...(name === "protruding_elements_front_left_mm"
                ? {
                    protruding_elements_front_right_mm: normalizedValue,
                    protruding_elements_rear_left_mm: normalizedValue,
                    protruding_elements_rear_right_mm: normalizedValue,
                }
                : {}),
            ...(name === "turn_signal_frequency_hz"
                ? {turn_signal_frequency_per_min: value ? String(Number(value) * 60) : ""}
                : {}),
            ...(name === "speed_by_speedometer_kmh"
                ? {actual_speed_kmh: calculateMeasuredSpeedKmh(value)}
                : {}),
            ...(name === "fog_light_left_distance_mm"
                ? {fog_light_right_distance_mm: value}
                : {}),
            ...(name === "brake_signal_left_distance_mm"
                ? {brake_signal_right_distance_mm: value}
                : {}),
        }));
    };

    // Повторно занять протокол (для загрузки фото, если блокировка потерялась).
    // start-editing для того же пользователя безопасен: он только продлевает блокировку.
    const restoreProtocolLock = useCallback(async () => {
        await api.post(`/cars/protocols/${currentProtocolId}/start-editing/`);
        protocolLockActiveRef.current = true;
    }, [currentProtocolId]);

    const loadProtocol = useCallback(async (
        protocolId = currentProtocolId,
        options = {}
    ) => {
        const {startEditing = false, restoreDraft = false} = options;

        if (!protocolId) return;

        try {
            setLoading(true);
            setErrorMessage("");

            let response = await api.get(`/cars/protocols/${protocolId}/full/`);
            let data = response.data;

            if (startEditing && !["approved", "cancelled"].includes(data.status)) {
                await api.post(`/cars/protocols/${protocolId}/start-editing/`);
                protocolLockActiveRef.current = true;
                response = await api.get(`/cars/protocols/${protocolId}/full/`);
                data = response.data;
            }

            const mappedForm = mapProtocolToForm(data);

            if (!mappedForm.appendix_number && mappedForm.protocol_number) {
                mappedForm.appendix_number = mappedForm.protocol_number;
            }

            let nextForm = mappedForm;

            if (restoreDraft) {
                const draft = readProtocolDraft(protocolId);

                if (draft) {
                    const restored = applyProtocolDraft(mappedForm, draft);

                    if (restored.count > 0) {
                        nextForm = restored.form;
                        setDraftNotice({count: restored.count, savedAt: draft.savedAt});
                    } else {
                        clearProtocolDraft(protocolId);
                    }
                }
            }

            serverFormRef.current = mappedForm;

            appendixManuallyEditedRef.current = Boolean(
                nextForm.appendix_number &&
                nextForm.protocol_number &&
                nextForm.appendix_number !== nextForm.protocol_number
            );
            setForm(nextForm);
            setPhotos(data.photos || []);
            draftReadyRef.current = true;
        } catch (error) {
            console.error("Ошибка загрузки протокола:", error);

            if (error.response?.status === 423) {
                protocolLockActiveRef.current = false;
                setErrorMessage(
                    `Протокол уже редактируется пользователем: ${
                        error.response.data?.locked_by_username || "неизвестно"
                    }`
                );
            } else {
                setErrorMessage(getApiErrorMessage(error, "Не удалось загрузить данные протокола"));
            }
        } finally {
            setLoading(false);
        }
    }, [currentProtocolId]);

    const releaseProtocolLock = useCallback(async () => {
        if (!currentProtocolId) {
            return;
        }

        if (!protocolLockActiveRef.current) {
            return;
        }

        if (["approved", "cancelled"].includes(formStatusRef.current)) {
            return;
        }

        try {
            protocolLockActiveRef.current = false;

            await api.post(`/cars/protocols/${currentProtocolId}/return-to-draft/`);

            await loadProtocol(currentProtocolId);
        } catch (error) {
            console.error("Ошибка освобождения протокола:", error);

            protocolLockActiveRef.current = true;

            throw error;
        }
    }, [currentProtocolId, loadProtocol]);

    const persistDraft = useCallback(() => {
        if (!currentProtocolId || !draftReadyRef.current || !serverFormRef.current) {
            return;
        }

        if (["approved", "cancelled"].includes(formRef.current.status)) {
            clearProtocolDraft(currentProtocolId);
            return;
        }

        saveProtocolDraft(currentProtocolId, serverFormRef.current, formRef.current);
    }, [currentProtocolId]);

    // запись черновика с задержкой при вводе
    useEffect(() => {
        if (!draftReadyRef.current) {
            return;
        }

        const timer = setTimeout(persistDraft, 400);
        return () => clearTimeout(timer);
    }, [form, persistDraft]);

    // мгновенная запись при уходе со страницы (камера, смена вкладки)
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (document.visibilityState === "hidden") {
                persistDraft();
            }
        };

        document.addEventListener("visibilitychange", handleVisibilityChange);
        window.addEventListener("pagehide", persistDraft);

        return () => {
            document.removeEventListener("visibilitychange", handleVisibilityChange);
            window.removeEventListener("pagehide", persistDraft);
        };
    }, [persistDraft]);

    useEffect(() => {
        if (id) {
            draftReadyRef.current = false;
            loadProtocol(id, {startEditing: true, restoreDraft: true});
        } else {
            setErrorMessage("Не передан ID протокола");
        }
    }, [id, loadProtocol]);

    useEffect(() => {
        let cancelled = false;

        const loadMeasurers = async () => {
            try {
                const response = await api.get("/cars/get-measurers/");
                if (!Array.isArray(response.data)) {
                    throw new Error("Сервер вернул некорректный список замерщиков");
                }
                if (!cancelled) {
                    setMeasurers(response.data);
                }
            } catch (error) {
                console.error("Ошибка загрузки списка замерщиков:", error);
                if (!cancelled) {
                    setErrorMessage(getApiErrorMessage(error, "Не удалось загрузить список замерщиков"));
                }
            }
        };

        loadMeasurers();
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (!form.configuration_id) {
            setCatalogConfiguration(null);
            return;
        }

        let isCurrent = true;
        api.get(`/cars/configurations/${form.configuration_id}/`)
            .then((response) => {
                if (!isCurrent) return;
                setCatalogConfiguration(response.data);
                if (openDataReviewRequested) {
                    setDataReviewOpen(true);
                    navigate(location.pathname, {
                        replace: true,
                        state: {...location.state, openDataReview: false},
                    });
                }
            })
            .catch((error) => {
                if (!isCurrent) return;
                console.error("Ошибка загрузки данных Drom:", error);
                if (openDataReviewRequested) {
                    setErrorMessage("Не удалось загрузить данные Drom для проверки");
                }
            });

        return () => {
            isCurrent = false;
        };
    }, [form.configuration_id, location.pathname, location.state, navigate, openDataReviewRequested]);

    useEffect(() => {
        formStatusRef.current = form.status;
    }, [form.status]);

    useEffect(() => {
        return () => {
            if (!currentProtocolId) {
                return;
            }

            if (!protocolLockActiveRef.current) {
                return;
            }

            if (["approved", "cancelled", "review"].includes(formStatusRef.current)) {
                return;
            }

            releaseProtocolLock().catch((error) => {
                console.error("Ошибка освобождения протокола при переходе со страницы:", error);
            });
        };
    }, [currentProtocolId, releaseProtocolLock]);

    // Heartbeat продлевает блокировку, а если она пропала и протокол свободен — возвращает ее.
    // force — после возврата страницы из кэша браузера, когда блокировку сняли при уходе.
    const sendHeartbeat = useCallback(async ({force = false} = {}) => {
        if (!currentProtocolId) {
            return;
        }

        if (!force && !protocolLockActiveRef.current) {
            return;
        }

        if (["approved", "cancelled"].includes(formStatusRef.current)) {
            return;
        }

        try {
            await api.post(`/cars/protocols/${currentProtocolId}/heartbeat/`);
            protocolLockActiveRef.current = true;
        } catch (error) {
            if (error.response?.status === 403) {
                protocolLockActiveRef.current = false;
                setErrorMessage(
                    "Редактирование остановлено: протокол занят другим пользователем."
                );
                return;
            }

            console.error("Ошибка heartbeat протокола:", error);
        }
    }, [currentProtocolId]);

    useEffect(() => {
        if (!currentProtocolId) {
            return;
        }

        const heartbeatIntervalId = setInterval(sendHeartbeat, 30000);

        // Снять блокировку beacon-ом: обычный запрос при закрытии страницы не успевает уйти.
        const releaseLockWithBeacon = () => {
            if (!protocolLockActiveRef.current) {
                return false;
            }

            if (["approved", "cancelled"].includes(formStatusRef.current)) {
                return false;
            }

            const token = localStorage.getItem("accessToken");
            const body = new Blob([JSON.stringify({token})], {type: "text/plain"});

            if (token && navigator.sendBeacon?.(
                `${baseURL}/cars/protocols/${currentProtocolId}/release-lock/`,
                body,
            )) {
                protocolLockActiveRef.current = false;
                return true;
            }

            return false;
        };

        // Телефон убивает свернутый браузер без события закрытия, поэтому на сенсорных
        // устройствах блокировку снимаем уже при сворачивании (камера, другое приложение),
        // а при возврате heartbeat занимает протокол снова, если его никто не взял.
        // На компьютере переход на другую вкладку блокировку не снимает.
        const isTouchDevice = window.matchMedia?.("(pointer: coarse)").matches;
        let releasedWhileHidden = false;

        const handleVisibilityChange = () => {
            if (document.visibilityState === "hidden") {
                if (isTouchDevice) {
                    releasedWhileHidden = releaseLockWithBeacon() || releasedWhileHidden;
                }
                return;
            }

            // В фоне таймеры браузер замедляет — при возврате сразу продлеваем (или возвращаем).
            sendHeartbeat({force: releasedWhileHidden});
            releasedWhileHidden = false;
        };

        // Закрытие вкладки крестиком, перезагрузка, уход со страницы.
        const handlePageHide = () => {
            releaseLockWithBeacon();
        };

        // Страница вернулась из кэша браузера (кнопка «Назад») — занимаем протокол снова.
        const handlePageShow = (event) => {
            if (event.persisted) {
                sendHeartbeat({force: true});
            }
        };

        document.addEventListener("visibilitychange", handleVisibilityChange);
        window.addEventListener("pagehide", handlePageHide);
        window.addEventListener("pageshow", handlePageShow);

        return () => {
            clearInterval(heartbeatIntervalId);
            document.removeEventListener("visibilitychange", handleVisibilityChange);
            window.removeEventListener("pagehide", handlePageHide);
            window.removeEventListener("pageshow", handlePageShow);
        };
    }, [currentProtocolId, sendHeartbeat]);

    const handleSave = async (options = {}) => {
        const {showSuccessMessage = true} = options;
        // Поля, скрытые по виду топлива (у электро — ДВС, экология, шум, дымность;
        // у дизеля — CO; у бензина — коэффициент поглощения), уходят пустыми,
        // чтобы не проверялись и не попадали в документы.
        const activeForm = withoutFuelHiddenFields(options.formOverride || form);

        try {
            setSaving(true);
            setSuccessMessage("");
            setErrorMessage("");
            setBlockErrors({});

            const protocolId = currentProtocolId;

            if (!protocolId) {
                setErrorMessage("Не передан ID протокола");
                return false;
            }

            const numericErrors = validateProtocolNumericRanges(activeForm);
            const textErrors = validateProtocolTextFields(activeForm);
            // Замерщик не видит масс: проверку 1–5 % от массы Drom делает оператор.
            const brakeMetricErrors = validateBrakeMetrics(activeForm, dromMassKg, {
                skipDromMassCheck: measurementMode,
            });
            const validationErrors = [...numericErrors, ...textErrors, ...brakeMetricErrors];
            if (validationErrors.length) {
                setErrorMessage(
                    ["Исправьте значения:", ...validationErrors.map(({message}) => message)].join("\n"),
                );
                window.requestAnimationFrame(() => {
                    const invalidField = document.getElementById(validationErrors[0].fieldName);
                    invalidField?.scrollIntoView({behavior: "smooth", block: "center"});
                    invalidField?.focus({preventScroll: true});
                });
                return false;
            }

            // Сервер переименовывает папку протокола при смене VIN; если не вышло —
            // присылает предупреждение, показываем его после сохранения.
            let filesWarning = null;

            const saveSteps = [
                {
                    key: "header",
                    ref: headerRef,
                    request: async () => {
                        const response = await api.patch(
                            `/cars/protocols/${protocolId}/update/`,
                            buildProtocolPayload(activeForm)
                        );
                        filesWarning = response.data?.files_warning || null;
                    },
                },
                {
                    key: "conditions",
                    ref: conditionsRef,
                    request: async () => {
                        await api.patch(
                            `/cars/protocols/${protocolId}/test-conditions/update/`,
                            buildTestConditionsPayload(activeForm)
                        );

                        await api.patch(
                            `/cars/protocols/${protocolId}/road-conditions/update/`,
                            buildRoadConditionsPayload(activeForm)
                        );

                        await api.patch(
                            `/cars/protocols/${protocolId}/power-supply/update/`,
                            buildPowerSupplyPayload(activeForm)
                        );
                    },
                },
                {
                    key: "vehicle",
                    ref: vehicleRef,
                    getErrorTarget: getMeasurementErrorTarget,
                    request: () =>
                        api.patch(
                            `/cars/protocols/${protocolId}/measurement/update/`,
                            buildMeasurementPayload(activeForm, dromMassKg)
                        ),
                },
                {
                    key: "brakes",
                    ref: brakesRef,
                    request: () =>
                        api.patch(
                            `/cars/protocols/${protocolId}/brake/update/`,
                            buildBrakePayload(activeForm)
                        ),
                },
                {
                    key: "lightsMain",
                    ref: lightsMainRef,
                    getErrorTarget: getLightErrorTarget,
                    request: () =>
                        api.patch(
                            `/cars/protocols/${protocolId}/light/update/`,
                            buildLightPayload(activeForm)
                        ),
                },
            ];

            for (const step of saveSteps) {
                try {
                    await step.request();
                } catch (error) {
                    console.error(`Ошибка сохранения блока ${step.key}:`, error);

                    const target = step.getErrorTarget
                        ? step.getErrorTarget(error)
                        : {
                            key: step.key,
                            ref: step.ref,
                        };

                    setBlockErrorAndScroll(target.key, target.ref, error);
                    setErrorMessage("Ошибка при сохранении данных. Проверьте выделенный блок.");

                    return false;
                }
            }

            await loadProtocol(protocolId);

            clearProtocolDraft(protocolId);
            setDraftNotice(null);

            if (showSuccessMessage) {
                setSuccessMessage("Протокол успешно сохранён");
            }

            if (filesWarning) {
                setErrorMessage(`Протокол сохранён, но: ${filesWarning}`);
            }

            return true;
        } catch (error) {
            console.error("Ошибка сохранения:", error);
            setErrorMessage("Ошибка при сохранении данных");
            return false;
        } finally {
            setSaving(false);
        }
    };

    // Все видимые поля должны быть заполнены: пустые подсвечиваем и прокручиваем к первому.
    const ensureAllFieldsFilled = () => {
        if (!requireAllFields) {
            return true;
        }

        const container = formContainerRef.current;
        const missingFields = findMissingRequiredFields(container);
        markMissingFields(container, missingFields);

        if (!missingFields.length) {
            return true;
        }

        setSuccessMessage("");
        setErrorMessage(buildMissingFieldsMessage(missingFields));
        missingFields[0].scrollIntoView({behavior: "smooth", block: "center"});
        missingFields[0].focus({preventScroll: true});
        return false;
    };

    const handleCompleteProtocol = async () => {
        if (!currentProtocolId) {
            setErrorMessage("Не передан ID протокола");
            return;
        }

        if (!ensureAllFieldsFilled()) {
            return;
        }

        const confirmed = window.confirm(
            measurementMode
                ? "Передать протокол оператору? После этого замерщик больше не сможет его редактировать."
                : "Отправить протокол на проверку? После этого он перейдёт руководителю."
        );

        if (!confirmed) {
            return;
        }

        // Сначала сохраняем форму: иначе несохранённые изменения не уйдут вместе с протоколом.
        // Если сохранение не прошло (ошибки в блоках), протокол не передаём.
        const saved = await handleSave({
            showSuccessMessage: false,
        });

        if (!saved) {
            return;
        }

        try {
            setSaving(true);
            setSuccessMessage("");
            setErrorMessage("");

            const transitionPath = measurementMode
                ? "submit-to-operator"
                : "submit-for-review";

            await api.post(`/cars/protocols/${currentProtocolId}/${transitionPath}/`);

            protocolLockActiveRef.current = false;
            formStatusRef.current = measurementMode ? "operator" : "review";

            setForm((prev) => ({
                ...prev,
                status: measurementMode ? "operator" : "review",
            }));

            setSuccessMessage(
                measurementMode
                    ? "Протокол передан оператору"
                    : "Протокол отправлен на проверку"
            );

            navigate(measurementMode ? "/home" : "/protocols");
        } catch (error) {
            console.error("Ошибка завершения протокола:", error);
            setErrorMessage("Не удалось завершить протокол");
        } finally {
            setSaving(false);
        }
    };

    const handleReturnToDraft = async () => {
        if (!currentProtocolId) {
            setErrorMessage("Не передан ID протокола");
            return;
        }

        const isFinalized = ["approved", "cancelled"].includes(form.status);
        const confirmed = window.confirm(
            "Вернуть протокол на этап оформления оператором?"
        );

        if (!confirmed) {
            return;
        }

        try {
            setSaving(true);
            setSuccessMessage("");
            setErrorMessage("");

            await api.post(`/cars/protocols/${currentProtocolId}/return-to-draft/`);

            protocolLockActiveRef.current = isFinalized;
            formStatusRef.current = isFinalized ? "operator" : "draft";
            if (isFinalized) {
                setForm((previous) => ({...previous, status: "operator"}));
            }

            await loadProtocol(currentProtocolId);

            setSuccessMessage("Протокол возвращён на этап оформления оператором");
        } catch (error) {
            console.error("Ошибка возврата протокола в черновик:", error);
            setErrorMessage("Не удалось вернуть протокол в черновик");
        } finally {
            setSaving(false);
        }
    };

    // Итог формирования: папка, собранные файлы и документы без шаблона.
    const describeGeneratedDocuments = (data) => {
        const parts = [`Документы сохранены в папку ${data.folder}: ${data.files.join(", ")}.`];

        if (data.warnings?.length) {
            parts.push(data.warnings.join(" "));
        }

        if (data.skipped?.length) {
            parts.push(`Не сформированы: ${data.skipped.join("; ")}.`);
        }

        return parts.join(" ");
    };

    const handleGenerateDocuments = async () => {
        if (!currentProtocolId) {
            setErrorMessage("Сначала сохраните протокол");
            return;
        }

        if (!ensureAllFieldsFilled()) {
            return;
        }

        if (String(form.exhaust_pipe_protrusion_mm ?? "").trim() === "") {
            const field = formContainerRef.current?.querySelector(
                '[name="exhaust_pipe_protrusion_mm"]',
            );
            setErrorMessage(
                "Заполните поле «Выступание глушителя за вертикальную проекцию пола, мм» перед формированием документов.",
            );
            field?.scrollIntoView({behavior: "smooth", block: "center"});
            field?.focus({preventScroll: true});
            return;
        }

        const requiredLightCounts = [
            ["high_beam_count", "Фара дальнего света"],
            ["reverse_light_count", "Фонарь заднего хода"],
            ["plate_light_count", "Фонарь освещения заднего государственного регистрационного знака"],
        ];
        const missingLightCount = requiredLightCounts.find(
            ([fieldName]) => {
                const count = String(form[fieldName] ?? "").trim();
                return !count || count === "-";
            },
        );
        if (missingLightCount) {
            const [fieldName, label] = missingLightCount;
            const field = formContainerRef.current?.querySelector(`[name="${fieldName}"]`);
            setErrorMessage(`Укажите количество: ${label}.`);
            field?.scrollIntoView({behavior: "smooth", block: "center"});
            field?.focus({preventScroll: true});
            return;
        }

        setGeneratingDocuments(true);

        try {
            const saved = await handleSave({
                showSuccessMessage: false,
            });

            if (!saved) {
                return;
            }

            setErrorMessage("");
            setSuccessMessage("");

            // Документы сохраняются только в папку протокола на сервере, в браузер не скачиваются.
            const response = await api.generateProtocolDocuments(currentProtocolId);

            // Первое «Сформировать» фиксирует дату протокола — показываем ее в шапке.
            setForm((previous) => ({
                ...previous,
                first_generated_date: response.data.first_generated_date || previous.first_generated_date,
            }));
            setSuccessMessage(describeGeneratedDocuments(response.data));
        } catch (error) {
            console.error("Ошибка формирования документов:", error);

            // 409: часть файлов открыта в Word — остальные документы всё равно собраны.
            const data = error.response?.data;
            setSuccessMessage(data?.files?.length ? describeGeneratedDocuments(data) : "");
            setErrorMessage(getApiErrorMessage(error, "Не удалось сформировать документы"));
        } finally {
            setGeneratingDocuments(false);
        }
    };

    const handlePreviewPdf = async () => {
        if (!currentProtocolId) {
            setErrorMessage("Сначала сохраните протокол");
            return;
        }

        const previewWindow = window.open("about:blank", "_blank");

        if (!previewWindow) {
            setErrorMessage("Браузер заблокировал новую вкладку предпросмотра");
            return;
        }

        const saved = await handleSave({
            showSuccessMessage: false,
        });

        if (!saved) {
            previewWindow.close();
            return;
        }

        try {
            setErrorMessage("");
            setSuccessMessage("Данные сохранены, формируется предпросмотр PDF...");

            const response = await api.previewProtocolPdf(currentProtocolId);
            const blob = new Blob([response.data], {type: "application/pdf"});
            const url = window.URL.createObjectURL(blob);

            previewWindow.location.href = url;
            window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
            setSuccessMessage("Предпросмотр PDF открыт в новой вкладке");
        } catch (error) {
            console.error("Ошибка предпросмотра PDF:", error);
            previewWindow.close();
            setErrorMessage(
                error.response?.status === 503
                    ? "Предпросмотр недоступен: LibreOffice не установлен на сервере"
                    : "Не удалось открыть предпросмотр PDF"
            );
        }
    };

    useEffect(() => {
        let cancelled = false;

        api.get("/cars/protocol-form-settings/")
            .then((response) => {
                if (!cancelled) {
                    setRequireAllFields(response.data.require_all_fields !== false);
                }
            })
            .catch((error) => {
                console.error("Ошибка загрузки настроек формы:", error);
            });

        return () => {
            cancelled = true;
        };
    }, []);

    // Предупреждение заранее: без действующих поверок протокол нельзя будет выпустить.
    useEffect(() => {
        if (!currentProtocolId) {
            return undefined;
        }

        let cancelled = false;

        api.get(`/cars/protocols/${currentProtocolId}/verification-check/`)
            .then((response) => {
                if (!cancelled) {
                    setVerificationCheck(response.data);
                }
            })
            .catch((error) => {
                console.error("Ошибка проверки поверок оборудования:", error);
            });

        return () => {
            cancelled = true;
        };
    }, [currentProtocolId]);

    useEffect(() => {
        let cancelled = false;

        getProtocolPhotoSlots()
            .then((slots) => {
                if (!cancelled) {
                    setPhotoSlots(slots);
                }
            })
            .catch((error) => {
                console.error("Ошибка загрузки списка фото:", error);
            });

        return () => {
            cancelled = true;
        };
    }, []);

    // Группа «Фотофиксация» после блока страницы (group — из photo_slots.py).
    const renderPhotoGroup = (group) => (
        <ProtocolInspectionPhotos
            {...commonSectionProps}
            protocolId={currentProtocolId}
            group={group}
            slots={photoSlots}
            photos={photos}
            setPhotos={setPhotos}
            onRestoreLock={restoreProtocolLock}
        />
    );

    const commonSectionProps = {
        form,
        handleChange,
        measurers,
        measurementMode,
        dromMassKg,
        textFieldSx,
        selectFieldSx,
        sectionPaperSx,
        sectionTitleSx,
        subsectionTitleSx,
    };

    const isFinal = ["approved", "cancelled"].includes(form.status);
    const isOperatorStage = !measurementMode && ["operator", "revision"].includes(form.status);
    const dataReviewRows = [
        {
            key: "front_tires",
            label: "Передние шины",
            catalog: catalogConfiguration?.front_tires,
            measured: form.tire_marking_front,
            formField: "tire_marking_front",
        },
        {
            key: "rear_tires",
            label: "Задние шины",
            catalog: catalogConfiguration?.rear_tires,
            measured: form.tire_marking_rear,
            formField: "tire_marking_rear",
        },
        {
            key: "fuel_type",
            label: "Топливо",
            catalog: catalogConfiguration?.fuel_type,
            measured: form.fuel_type,
            formField: "fuel_type",
        },
        {
            key: "drive_type",
            label: "Привод",
            catalog: catalogConfiguration?.drive_type,
            measured: form.wheel_formula,
            formField: "wheel_formula",
        },
        {
            key: "transmission",
            label: "Коробка передач",
            catalog: catalogConfiguration?.transmission,
            measured: form.transmission_type,
            formField: "transmission_type",
        },
        {
            key: "seats_count",
            label: "Количество мест",
            catalog: catalogConfiguration?.seats_count,
            measured: form.seats_count,
            formField: "seats_count",
        },
        {
            key: "body_type",
            label: "Тип / код кузова",
            catalog: catalogConfiguration?.body_mark || catalogConfiguration?.body_type,
            measured: form.body_type,
            formField: "body_type",
        },
        {
            key: "manufacture_year",
            label: "Модельный год выпуска",
            catalog: catalogConfiguration?.manufacture_year,
            measured: form.manufacture_year,
            formField: "manufacture_year",
        },
        {
            key: "engine_model",
            label: "Модель двигателя",
            catalog: catalogConfiguration?.engine_model,
            measured: form.engine_model,
            formField: "engine_model",
        },
        {
            key: "engine_power_kw",
            label: "Мощность двигателя, кВт",
            catalog: catalogConfiguration?.engine_power_kw,
            measured: form.engine_power_kw,
            formField: "engine_power_kw",
        },
        {
            key: "cylinder_layout",
            label: "Расположение цилиндров",
            catalog: catalogConfiguration?.cylinder_layout,
            measured: form.cylinder_layout,
            formField: "cylinder_layout",
        },
        {
            key: "cylinders_count",
            label: "Количество цилиндров",
            catalog: catalogConfiguration?.cylinders_count,
            measured: form.cylinders_count,
            formField: "cylinders_count",
        },
        {
            key: "vehicle_length_mm",
            label: "Длина по данным Drom, мм",
            catalog: catalogConfiguration?.vehicle_length_mm,
            measured: form.vehicle_length_mm,
            formField: "vehicle_length_mm",
        },
        {
            key: "vehicle_width_mm",
            label: "Ширина по данным Drom, мм",
            catalog: catalogConfiguration?.vehicle_width_mm,
            measured: form.vehicle_width_mm,
            formField: "vehicle_width_mm",
        },
        {
            key: "vehicle_height_mm",
            label: "Высота по данным Drom, мм",
            catalog: catalogConfiguration?.vehicle_height_mm,
            measured: form.vehicle_height_mm,
            formField: "vehicle_height_mm",
        },
    ];

    const handleDataReviewSave = async () => {
        const nextForm = {...form};
        const selectedValues = {};

        dataReviewRows.forEach((row) => {
            const selectedSource = dataReviewChoices[row.key] || "catalog";
            const sourceValue = selectedSource === "measured" ? row.measured : row.catalog;
            if (sourceValue === null || sourceValue === undefined || sourceValue === "") return;

            const normalizedValue = normalizeProtocolTextField(
                row.formField,
                normalizeCatalogReviewValue(row.key, sourceValue),
            );
            nextForm[row.formField] = normalizedValue;
            selectedValues[row.key] = normalizedValue;
        });

        if (
            "front_tires" in selectedValues
            && !("rear_tires" in selectedValues)
        ) {
            nextForm.tire_marking_rear = nextForm.tire_marking_front;
        }

        const textErrors = validateProtocolTextFields(nextForm);
        if (textErrors.length) {
            setErrorMessage(textErrors.map(({message}) => message).join("\n"));
            return;
        }

        setForm(nextForm);
        setSaving(true);
        setErrorMessage("");
        setSuccessMessage("");

        try {
            const protocolPayload = buildProtocolPayload(nextForm);
            const protocolFieldMap = {
                front_tires: "wheel_marking_front",
                rear_tires: "wheel_marking_rear",
                body_type: "body_type",
            };
            const protocolUpdate = Object.fromEntries(
                Object.entries(protocolFieldMap)
                    .filter(([reviewKey]) => reviewKey in selectedValues)
                    .map(([, apiField]) => [apiField, protocolPayload[apiField]])
            );

            if (Object.keys(protocolUpdate).length) {
                protocolUpdate.dash_fields = protocolPayload.dash_fields;
                await api.patch(
                    `/cars/protocols/${currentProtocolId}/update/`,
                    protocolUpdate
                );
            }

            const measurementPayload = buildMeasurementPayload(nextForm, dromMassKg);
            const measurementFieldMap = {
                fuel_type: "fuel_type",
                drive_type: "wheel_formula",
                transmission: "transmission_type",
                seats_count: "seats_count",
                engine_model: "engine_model",
                engine_power_kw: "engine_power_kw",
                cylinder_layout: "cylinder_layout",
                cylinders_count: "cylinders_count",
                vehicle_length_mm: "vehicle_length_mm",
                vehicle_width_mm: "vehicle_width_mm",
                vehicle_height_mm: "vehicle_height_mm",
            };
            const measurementUpdate = Object.fromEntries(
                Object.entries(measurementFieldMap)
                    .filter(([reviewKey]) => reviewKey in selectedValues)
                    .map(([, apiField]) => [apiField, measurementPayload[apiField]])
            );
            if (Object.keys(measurementUpdate).length) {
                measurementUpdate.dash_fields = measurementPayload.dash_fields;
                await api.patch(
                    `/cars/protocols/${currentProtocolId}/measurement/update/`,
                    measurementUpdate
                );
            }

            setDataReviewOpen(false);
            setSuccessMessage("Проверка данных сохранена");
            await loadProtocol(currentProtocolId);
        } catch (error) {
            console.error("Ошибка сохранения результатов проверки:", error);
            setErrorMessage(getApiErrorMessage(error, "Не удалось сохранить результаты проверки"));
        } finally {
            setSaving(false);
        }
    };
    const actionButtons = (
        <Box
            sx={{
                display: "flex",
                gap: 1.5,
                flexWrap: "wrap",
                justifyContent: {
                    xs: "flex-start",
                    md: "flex-end",
                },
            }}
        >
            {!measurementMode && <Button
                variant="contained"
                onClick={handlePreviewPdf}
                disabled={!currentProtocolId || saving || loading}
                sx={{
                    bgcolor: "black",
                    color: "white",
                    borderRadius: 0,
                    textTransform: "none",
                    px: 3,
                    py: 1,
                    fontWeight: 800,
                    boxShadow: "none",
                    "&:hover": {
                        bgcolor: "#222",
                        boxShadow: "none",
                    },
                }}
            >
                {saving ? "Сохранение..." : "Предпросмотр PDF"}
            </Button>}

            {!measurementMode && <>
                <Button
                    variant="outlined"
                    onClick={handleGenerateDocuments}
                    disabled={!currentProtocolId || saving || loading}
                    sx={{
                        borderColor: "#5f6b2f",
                        color: "#414a20",
                        borderRadius: 0,
                        textTransform: "none",
                        px: 3,
                        py: 1,
                        fontWeight: 800,
                        "&:hover": {
                            borderColor: "#414a20",
                            bgcolor: "#f1f2e9",
                        },
                    }}
                >
                    {saving ? "Сохранение..." : "Сформировать"}
                </Button>
            </>}

            {isFinal ? (
                <Button
                    variant="contained"
                    onClick={handleReturnToDraft}
                    disabled={saving || loading || !currentProtocolId}
                    sx={{
                        bgcolor: "white",
                        color: "black",
                        border: "2px solid black",
                        borderRadius: 0,
                        textTransform: "none",
                        px: 3,
                        py: 1,
                        fontWeight: 800,
                        boxShadow: "none",
                        "&:hover": {
                            bgcolor: "#eeeeee",
                            boxShadow: "none",
                        },
                    }}
                >
                    Освободить протокол
                </Button>
            ) : (
                <Button
                    variant="contained"
                    onClick={handleCompleteProtocol}
                    disabled={saving || loading || !currentProtocolId}
                    sx={{
                        bgcolor: "#333333",
                        color: "white",
                        borderRadius: 0,
                        textTransform: "none",
                        px: 3,
                        py: 1,
                        fontWeight: 800,
                        boxShadow: "none",
                        "&:hover": {
                            bgcolor: "#111111",
                            boxShadow: "none",
                        },
                    }}
                >
                    {saving
                        ? "Сохранение..."
                        : measurementMode
                            ? "Передать оператору"
                            : "Отправить на проверку"}
                </Button>
            )}

            <Button
                variant="contained"
                onClick={handleSave}
                disabled={saving || loading}
                sx={{
                    bgcolor: "black",
                    color: "white",
                    borderRadius: 0,
                    textTransform: "none",
                    px: 3,
                    py: 1,
                    fontWeight: 800,
                    boxShadow: "none",
                    "&:hover": {
                        bgcolor: "#222",
                        boxShadow: "none",
                    },
                }}
            >
                {saving ? "Сохранение..." : "Сохранить"}
            </Button>
        </Box>
    );

    return (
        <>
            <Dialog
                open={generatingDocuments}
                BackdropProps={{
                    sx: {
                        bgcolor: "rgba(0, 0, 0, 0.35)",
                        backdropFilter: "blur(4px)",
                    },
                }}
                PaperProps={{
                    sx: {
                        borderRadius: 0,
                        border: "2px solid black",
                        boxShadow: "none",
                    },
                }}
            >
                <DialogContent
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: 2.5,
                        px: 4,
                        py: 3,
                    }}
                >
                    <CircularProgress size={36} thickness={4} sx={{color: "black"}} />
                    <Typography sx={{fontWeight: 800}}>
                        Формируются документы...
                    </Typography>
                </DialogContent>
            </Dialog>
            <Dialog
                open={dataReviewOpen && Boolean(catalogConfiguration)}
                onClose={() => setDataReviewOpen(false)}
                maxWidth="lg"
                fullWidth
            >
                <DialogTitle sx={{fontWeight: 800}}>
                    Проверка данных автомобиля
                </DialogTitle>
                <DialogContent dividers>
                    {errorMessage && (
                        <Alert severity="error" sx={{mb: 2, borderRadius: 0, whiteSpace: "pre-line"}}>
                            {errorMessage}
                        </Alert>
                    )}
                    <Typography variant="body2" sx={{mb: 2, color: "text.secondary"}}>
                        Сравните данные каталога Drom с фактическими данными замерщика.
                    </Typography>
                    <Box sx={{display: "grid", gap: 1}}>
                        <Box
                            sx={{
                                display: "grid",
                                gridTemplateColumns: "1.2fr 1fr 1fr 1.2fr",
                                gap: 1,
                                fontWeight: 800,
                                px: 1,
                            }}
                        >
                            <Typography>Параметр</Typography>
                            <Typography>Drom</Typography>
                            <Typography>Замерщик</Typography>
                            <Typography>Итог</Typography>
                        </Box>
                        {dataReviewRows.map((row) => {
                            const catalogValue = formatReviewValue(row.key, row.catalog);
                            const measuredValue = formatReviewValue(row.key, row.measured);
                            const same = areReviewValuesEqual(row.key, row.catalog, row.measured);
                            const choice = dataReviewChoices[row.key] || "catalog";

                            return (
                                <Box
                                    key={row.key}
                                    sx={{
                                        display: "grid",
                                        gridTemplateColumns: "1.2fr 1fr 1fr 1.2fr",
                                        gap: 1,
                                        alignItems: "center",
                                        border: "1px solid #ddd",
                                        p: 1,
                                        bgcolor: same ? "#f7fff7" : "#fffaf0",
                                    }}
                                >
                                    <Typography sx={{fontWeight: 700}}>{row.label}</Typography>
                                    <Typography variant="body2">{catalogValue}</Typography>
                                    <Typography variant="body2">{measuredValue}</Typography>
                                    {same ? (
                                        <Chip label="Совпадает" size="small" sx={{borderRadius: 0, bgcolor: "#d9f2d9", color: "black", width: "fit-content"}} />
                                    ) : (
                                        <TextField
                                            select
                                            size="small"
                                            value={choice}
                                            label="Выбрать"
                                            onChange={(event) => setDataReviewChoices((previous) => ({
                                                ...previous,
                                                [row.key]: event.target.value,
                                            }))}
                                        >
                                            <MenuItem value="catalog">Drom</MenuItem>
                                            <MenuItem value="measured">Замерщик</MenuItem>
                                        </TextField>
                                    )}
                                </Box>
                            );
                        })}
                    </Box>
                </DialogContent>
                <DialogActions sx={{p: 2}}>
                    <Button onClick={() => setDataReviewOpen(false)} sx={{color: "black", textTransform: "none"}}>
                        Позже
                    </Button>
                    <Button onClick={handleDataReviewSave} disabled={saving} variant="contained" sx={{bgcolor: "black", borderRadius: 0, textTransform: "none", boxShadow: "none", "&:hover": {bgcolor: "#222", boxShadow: "none"}}}>
                        {saving ? "Сохранение..." : "Сохранить результаты проверки"}
                    </Button>
                </DialogActions>
            </Dialog>
            <AppHeader beforeNavigate={releaseProtocolLock}/>

            <Box sx={pageSx}>
                <Box
                    ref={formContainerRef}
                    sx={{...pageInnerSx, ...missingFieldSx}}
                    onInput={(event) => clearMissingMark(event.target)}
                    onChange={(event) => clearMissingMark(event.target)}
                >
                    <Box
                        sx={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "flex-start",
                            gap: 2,
                            flexWrap: "wrap",
                            mb: 3,
                        }}
                    >
                        <Box>
                            <Typography
                                variant="h4"
                                sx={{
                                    color: "black",
                                    fontWeight: 800,
                                    mb: 0.8,
                                }}
                            >
                                {measurementMode ? "Ввод данных замерщика" : "Осмотр автомобиля"}
                            </Typography>

                            <Typography
                                variant="body1"
                                sx={{
                                    color: "text.secondary",
                                    mb: 1.5,
                                }}
                            >
                                {measurementMode
                                    ? "Заполните доступные данные и передайте протокол оператору."
                                    : "Заполнение данных осмотра, условий испытаний, фотографий и результатов замеров."}
                            </Typography>

                            {measurementMode && (
                                <Box
                                    sx={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 1,
                                        flexWrap: "wrap",
                                    }}
                                >
                                    <Chip
                                        label="Этап 1 из 2"
                                        sx={{
                                            borderRadius: 0,
                                            bgcolor: "black",
                                            color: "white",
                                            fontWeight: 800,
                                        }}
                                    />
                                    <Typography variant="body2" sx={{fontWeight: 700}}>
                                        После передачи протокол продолжит оператор
                                    </Typography>
                                </Box>
                            )}

                            {isOperatorStage && (
                                <Box sx={{display: "grid", gap: 1, maxWidth: 760}}>
                                    <Box
                                        sx={{
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 1,
                                            flexWrap: "wrap",
                                        }}
                                    >
                                        <Chip
                                            label="Этап 2 из 2"
                                            sx={{
                                                borderRadius: 0,
                                                bgcolor: "black",
                                                color: "white",
                                                fontWeight: 800,
                                            }}
                                        />
                                        <Typography variant="body2" sx={{fontWeight: 700}}>
                                            Выберите поколение и конфигурацию, затем заполните протокол
                                        </Typography>
                                    </Box>

                                    {form.status === "revision" && form.revision_comment && (
                                        <Alert severity="error" sx={{borderRadius: 0}}>
                                            <b>Что нужно исправить:</b> {form.revision_comment}
                                        </Alert>
                                    )}
                                </Box>
                            )}

                            {!measurementMode && <Box
                                sx={{
                                    display: "flex",
                                    gap: 1,
                                    flexWrap: "wrap",
                                }}
                            >
                                <Chip
                                    label={`Протокол № ${form.protocol_number || currentProtocolId || "новый"}`}
                                    sx={{
                                        borderRadius: 0,
                                        bgcolor: "black",
                                        color: "white",
                                        fontWeight: 800,
                                    }}
                                />

                                <Chip
                                    label={
                                        form.brand_name || form.commercial_name
                                            ? `${form.brand_name || ""} ${form.commercial_name || ""}`.trim()
                                            : "Автомобиль не указан"
                                    }
                                    sx={{
                                        borderRadius: 0,
                                        bgcolor: "white",
                                        border: "1px solid black",
                                        color: "black",
                                        fontWeight: 800,
                                    }}
                                />

                                <Chip
                                    label={`Дата: ${formatDateForChip(form.protocol_date)}`}
                                    sx={{
                                        borderRadius: 0,
                                        bgcolor: "white",
                                        border: "1px solid black",
                                        color: "black",
                                        fontWeight: 800,
                                    }}
                                />
                            </Box>}
                        </Box>

                        {actionButtons}
                    </Box>

                    {loading && (
                        <Alert
                            severity="info"
                            sx={{
                                mb: 2,
                                borderRadius: 0,
                            }}
                        >
                            Загрузка данных...
                        </Alert>
                    )}

                    {draftNotice && (
                        <Alert
                            severity="warning"
                            onClose={() => setDraftNotice(null)}
                            sx={{mb: 2, borderRadius: 0}}
                        >
                            Восстановлены несохранённые изменения (полей: {draftNotice.count}),
                            записанные в {new Date(draftNotice.savedAt).toLocaleTimeString("ru-RU", {hour: "2-digit", minute: "2-digit"})}.
                            Проверьте данные и нажмите «Сохранить».
                        </Alert>
                    )}

                    {successMessage && (
                        <Alert
                            severity="success"
                            sx={{
                                mb: 2,
                                borderRadius: 0,
                            }}
                        >
                            {successMessage}
                        </Alert>
                    )}

                    {errorMessage && (
                        <Alert
                            severity="error"
                            sx={{
                                mb: 2,
                                borderRadius: 0,
                                whiteSpace: "pre-line",
                            }}
                        >
                            {errorMessage}
                        </Alert>
                    )}

                    {verificationCheck?.missing?.length > 0 && (
                        <Alert severity="warning" sx={{mb: 2, borderRadius: 0}}>
                            Нет действующей поверки на дату отбора{" "}
                            {String(verificationCheck.sample_date || "").split("-").reverse().join(".")}:{" "}
                            {verificationCheck.missing.map((item) => `${item.code} ${item.name}`).join("; ")}.
                            {" "}Протокол нельзя будет выпустить — сообщите исполнительному директору.
                        </Alert>
                    )}

                    <ProtocolInspectionExperts
                        {...commonSectionProps}
                    />

                    {!measurementMode && ["operator", "revision"].includes(form.status) && (
                        <Box
                            sx={{
                                mb: 2,
                                p: 2,
                                border: "2px solid black",
                                bgcolor: "white",
                            }}
                        >
                            <Typography variant="h6" sx={{fontWeight: 800, mb: 1.5}}>
                                Автомобиль для протокола
                            </Typography>
                            <Typography variant="body2" sx={{mb: 1.5, color: "text.secondary"}}>
                                Откройте отдельный экран с фотографиями, регионами и характеристиками поколений.
                            </Typography>
                            <Button
                                variant="contained"
                                onClick={() => navigate(`/protocols/${currentProtocolId}/vehicle-selection`)}
                                sx={{
                                    bgcolor: "black",
                                    color: "white",
                                    borderRadius: 0,
                                    textTransform: "none",
                                    fontWeight: 800,
                                    boxShadow: "none",
                                    "&:hover": {bgcolor: "#222", boxShadow: "none"},
                                }}
                            >
                                Открыть выбор поколения и конфигурации
                            </Button>
                            {(form.generation_id || form.configuration_id) && (
                                <Typography variant="body2" sx={{mt: 1, fontWeight: 700}}>
                                    Выбор уже сохранён. Его можно изменить на отдельной странице.
                                </Typography>
                            )}
                        </Box>
                    )}

                    {!measurementMode && (
                        <Box ref={headerRef}>
                            <BlockError message={blockErrors.header}/>
                            <ProtocolInspectionHeader {...commonSectionProps} />
                        </Box>
                    )}

                    {renderPhotoGroup("after_header")}

                    <Box ref={lightsMainRef}>
                        <BlockError message={blockErrors.lightsMain}/>
                        <ProtocolInspectionLightsMain {...commonSectionProps} />
                    </Box>

                    {renderPhotoGroup("after_lights_geometry")}

                    <Box ref={conditionsRef}>
                        <BlockError message={blockErrors.conditions}/>
                        <ProtocolInspectionConditions {...commonSectionProps} />
                    </Box>

                    <Box ref={engineRef}>
                        <BlockError message={blockErrors.engine}/>
                        <ProtocolInspectionEngine {...commonSectionProps} />
                    </Box>

                    {renderPhotoGroup("after_engine")}

                    <Box ref={vehicleRef}>
                        <BlockError message={blockErrors.vehicle}/>
                        <ProtocolInspectionVehicle {...commonSectionProps} />
                    </Box>

                    <Box ref={steeringTransmissionRef}>
                        <BlockError message={blockErrors.steeringTransmission}/>
                        <ProtocolInspectionSteeringTransmission {...commonSectionProps} />
                    </Box>

                    {renderPhotoGroup("after_steering_transmission")}
                    {renderPhotoGroup("after_gas_test")}

                    <Box ref={brakesRef}>
                        <BlockError message={blockErrors.brakes}/>
                        <ProtocolInspectionBrakes {...commonSectionProps} />
                    </Box>

                    {renderPhotoGroup("after_brakes")}

                    <Box ref={lightsGeometryRef}>
                        <BlockError message={blockErrors.lightsGeometry}/>
                        <ProtocolInspectionLightsGeometry {...commonSectionProps} />
                    </Box>

                    {renderPhotoGroup("after_lights_main")}

                    <Box ref={miscRef}>
                        <BlockError message={blockErrors.misc}/>
                        <ProtocolInspectionMisc {...commonSectionProps} />
                    </Box>

                    {renderPhotoGroup("after_misc")}

                    {/* Доп. фото для оператора: не попадают в протокол. */}
                    {currentProtocolId && (
                        <ProtocolExtraPhotos
                            protocolId={currentProtocolId}
                            photos={photos}
                            setPhotos={setPhotos}
                            onRestoreLock={restoreProtocolLock}
                            sectionPaperSx={sectionPaperSx}
                            sectionTitleSx={sectionTitleSx}
                        />
                    )}

                    <Box
                        sx={{
                            position: {xs: "static", md: "sticky"},
                            bottom: {xs: "auto", md: 0},
                            display: "flex",
                            justifyContent: "flex-end",
                            mt: 2,
                            py: {xs: 1.5, md: 2},
                            bgcolor: "#f2f2f2",
                            borderTop: "2px solid black",
                            zIndex: {xs: "auto", md: 10},
                        }}
                    >
                        {actionButtons}
                    </Box>
                </Box>
            </Box>
        </>
    );
}

export default ProtocolInspection;