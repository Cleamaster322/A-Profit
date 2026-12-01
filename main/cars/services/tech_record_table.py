"""
«Таблица для техзаписи» (Excel): бланк для записи от руки, в колонке D — значения из протокола.

Шаблон — templates/tech_record_table_template.xlsx (по «Таблица для техзаписи.xlsx» из templates/11.30.26):
в колонках B/C подписи с местом для ручки («___ кН»), в D — {{ tt_... }}.
Условия из шаблона:
- строки дымности — только для дизеля и дизель-гибрида (п. А.21.8 применяется, как в листе оценки);
- «Объем анализируемой смеси для газоанализатора» — только для бензина и бензин-гибрида (п. А.21.7 применяется).
Блок, который не применяется, удаляется вместе с пустой строкой-разделителем над ним.
"""
from openpyxl import load_workbook
from openpyxl.worksheet.cell_range import CellRange

from .evaluation_sheet import evaluation_conditions
from .protocol_docx.calculations import calc_gas_sample_volume_l_per_h, get_related_safe, get_value
from .protocol_docx.formatters import round_half_up
from .xlsx_renderer import fill_placeholders

BRAKE_FIELDS = (
    "service_brake_front_left_kn",
    "service_brake_rear_left_kn",
    "service_brake_front_right_kn",
    "service_brake_rear_right_kn",
    "parking_brake_left_kn",
    "parking_brake_right_kn",
)
SMOKE_FIELDS = tuple(f"light_absorption_{index}" for index in range(1, 7))
GAS_SAMPLE_FIELDS = ("exhaust_pipe_diameter_mm", "exhaust_air_flow_speed_ms")
EMBLEMS_FIELD = "emblems_protrusion_mm"

SMOKE_PLACEHOLDER = "tt_light_absorption_"
GAS_SAMPLE_PLACEHOLDERS = ("tt_exhaust_pipe_diameter_mm", "tt_exhaust_air_flow_speed_ms", "tt_gas_sample_volume_l_per_h")

# Отметка выбранного вида тормозного механизма (п. А.5.1.1.4).
BRAKE_MECHANISM_MARK = "✓"
BRAKE_MECHANISM_TYPES = ("disc_disc", "disc_drum")


def number_or_dash(value, digits=2):
    rounded = round_half_up(value, digits)
    return float(rounded) if rounded is not None else "-"


def build_tech_record_table_context(protocol):
    measurement = get_related_safe(protocol, "measurement")
    brake = get_related_safe(protocol, "brake")
    light = get_related_safe(protocol, "light")
    conditions = evaluation_conditions(protocol, measurement, brake, light)

    context = {f"tt_{field}": number_or_dash(get_value(brake, field)) for field in BRAKE_FIELDS}
    context.update({f"tt_{field}": number_or_dash(get_value(measurement, field)) for field in SMOKE_FIELDS})
    context.update({f"tt_{field}": number_or_dash(get_value(measurement, field)) for field in GAS_SAMPLE_FIELDS})
    context["tt_gas_sample_volume_l_per_h"] = number_or_dash(calc_gas_sample_volume_l_per_h(measurement), 0)
    context[f"tt_{EMBLEMS_FIELD}"] = number_or_dash(get_value(measurement, EMBLEMS_FIELD))

    service_brake_type = get_value(brake, "service_brake_type")
    for mechanism in BRAKE_MECHANISM_TYPES:
        context[f"tt_brake_mechanism_{mechanism}"] = BRAKE_MECHANISM_MARK if service_brake_type == mechanism else ""

    context["tt_smoke_applicable"] = conditions["ev_diesel_like"]
    context["tt_gas_sample_applicable"] = conditions["ev_petrol_like"]
    return context


def placeholder_rows(worksheet, prefixes):
    return sorted({
        cell.row
        for row in worksheet.iter_rows()
        for cell in row
        if isinstance(cell.value, str) and any(prefix in cell.value for prefix in prefixes)
    })


def row_is_empty(worksheet, row_index):
    return all(cell.value is None for cell in worksheet[row_index])


def delete_row_block(worksheet, first, last):
    """
    Удаляет строки first..last. openpyxl при delete_rows не сдвигает объединенные ячейки
    и высоты строк — сдвигаем сами, иначе блоки ниже «разъезжаются».
    """
    count = last - first + 1
    merged = [CellRange(str(cell_range)) for cell_range in worksheet.merged_cells.ranges]
    for cell_range in merged:
        worksheet.unmerge_cells(str(cell_range))

    heights = {
        index: dimension.height
        for index, dimension in worksheet.row_dimensions.items()
        if dimension.height is not None
    }
    worksheet.delete_rows(first, count)

    for cell_range in merged:
        if cell_range.max_row < first:
            worksheet.merge_cells(cell_range.coord)
        elif cell_range.min_row > last:
            cell_range.shift(row_shift=-count)
            worksheet.merge_cells(cell_range.coord)
        # Объединения внутри удаленного блока пропадают вместе с ним.

    for index in list(worksheet.row_dimensions):
        if index >= first:
            worksheet.row_dimensions[index].height = None
    for index, height in heights.items():
        if index > last:
            worksheet.row_dimensions[index - count].height = height


def remove_block(worksheet, prefixes):
    """Удаляет строки с плейсхолдерами блока и пустую строку-разделитель над ними."""
    rows = placeholder_rows(worksheet, prefixes)
    if not rows:
        return
    first, last = rows[0], rows[-1]
    if first > 1 and row_is_empty(worksheet, first - 1):
        first -= 1
    delete_row_block(worksheet, first, last)


def remove_smoke_rows(worksheet):
    remove_block(worksheet, (SMOKE_PLACEHOLDER,))


def remove_gas_sample_rows(worksheet):
    remove_block(worksheet, GAS_SAMPLE_PLACEHOLDERS)


def render_tech_record_table(template_path, output_path, protocol):
    context = build_tech_record_table_context(protocol)
    workbook = load_workbook(template_path)
    worksheet = workbook.active

    # Сначала нижний блок, чтобы номера строк верхнего не сдвинулись.
    if not context["tt_gas_sample_applicable"]:
        remove_gas_sample_rows(worksheet)
    if not context["tt_smoke_applicable"]:
        remove_smoke_rows(worksheet)

    fill_placeholders(worksheet, context)
    workbook.save(output_path)
    return output_path
