import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import Grid from "@mui/material/Grid";
import TextField from "@mui/material/TextField";
import {renderField, renderSelect} from "./protocolInspectionHelpers.jsx";
import {calculateMeasuredSpeedKmh} from "./speedCalculations.js";
import {isDieselLikeVehicle, isElectricVehicle, isLowMileageVehicle, isPetrolLikeVehicle} from "./electricVehicleFields.js";
import {calculateGasSampleVolumeLPerH} from "./gasSampleCalculations.js";

function ProtocolInspectionMisc({
                                    form,
                                    handleChange,
    measurementMode = false,
                                    textFieldSx,
                                    selectFieldSx,
                                    sectionPaperSx,
                                    sectionTitleSx,
                                    subsectionTitleSx,
                                }) {
    const measuredSpeedKmh = calculateMeasuredSpeedKmh(form.speed_by_speedometer_kmh);
    const gasSampleVolumeLPerH = calculateGasSampleVolumeLPerH(
        form.exhaust_pipe_diameter_mm,
        form.exhaust_air_flow_speed_ms,
    );
    const electric = isElectricVehicle(form);
    // CO у дизеля не меряют, коэффициент поглощения света — у бензина.
    const lowMileage = isLowMileageVehicle(form);
    const showCo = !isDieselLikeVehicle(form) && !lowMileage;
    const showLightAbsorption = !isPetrolLikeVehicle(form) && !lowMileage;

    return (
        <Paper sx={sectionPaperSx}>
            <Typography variant="h5" sx={sectionTitleSx}>
                10. Прочее
            </Typography>

            <Typography variant="h6" sx={subsectionTitleSx}>
                Комплектность и противоугонное устройство
            </Typography>

            <Grid container spacing={2} sx={{mb: 3}}>
                {renderSelect({
                    form,
                    handleChange,
                    selectFieldSx,
                    label: "Запасное колесо",
                    name: "spare_wheel_present",
                    md: 4,
                    options: [
                        {value: "true", label: "Есть"},
                        {value: "false", label: "Нет"},
                    ],
                })}
                {renderSelect({
                    form,
                    handleChange,
                    selectFieldSx,
                    label: "Блокировка рулевого управления",
                    name: "steering_lock_present",
                    md: 4,
                    options: [
                        {value: "true", label: "Есть"},
                        {value: "false", label: "Нет"},
                    ],
                })}
                {renderSelect({
                    form,
                    handleChange,
                    selectFieldSx,
                    label: "Кнопка ГЛОНАСС",
                    name: "glonass_button_present",
                    md: 4,
                    options: [
                        {value: "true", label: "Имеется"},
                        {value: "false", label: "Отсутствует"},
                    ],
                })}
                {renderSelect({
                    form,
                    handleChange,
                    selectFieldSx,
                    label: "Пневматическая подвеска",
                    name: "pneumatic_suspension_present",
                    md: 4,
                    options: [
                        {value: "true", label: "Да"},
                        {value: "false", label: "Нет"},
                    ],
                })}
            </Grid>

            <Typography variant="h6" sx={subsectionTitleSx}>
                Остаточная глубина рисунка протектора
            </Typography>

            <Grid container spacing={2} sx={{mb: 3}}>
                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Левое переднее, мм",
                    name: "tire_depth_fl_mm",
                    md: 3,
                })}

                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Правое переднее, мм",
                    name: "tire_depth_fr_mm",
                    md: 3,
                })}

                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Левое заднее, мм",
                    name: "tire_depth_rl_mm",
                    md: 3,
                })}

                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Правое заднее, мм",
                    name: "tire_depth_rr_mm",
                    md: 3,
                })}
            </Grid>

            <Typography variant="h6" sx={subsectionTitleSx}>
                Кузов (расстояние между краем бампера и кузовом)
            </Typography>

            <Grid container spacing={2} sx={{mb: 3}}>
                {[
                    ["bumper_to_body_distance_front_right_mm", "Спереди справа, мм"],
                    ["bumper_to_body_distance_front_left_mm", "Спереди слева, мм"],
                    ["bumper_to_body_distance_rear_right_mm", "Сзади справа, мм"],
                    ["bumper_to_body_distance_rear_left_mm", "Сзади слева, мм"],
                ].map(([name, label]) => renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label,
                    name,
                    md: 3,
                }))}

                {renderSelect({
                    form,
                    handleChange,
                    selectFieldSx,
                    label: "Открывающаяся крыша",
                    name: "opening_roof_present",
                    md: 6,
                    options: [
                        {value: "true", label: "Да"},
                        {value: "false", label: "Нет"},
                    ],
                })}

                {/* А.18.4.2 и А.18.4.4: при «Нет» пункт «не применяется». */}
                {renderSelect({
                    form,
                    handleChange,
                    selectFieldSx,
                    label: "Выступающие элементы крыши (п. А.18.4.2)",
                    name: "roof_protruding_elements_present",
                    md: 6,
                    options: [
                        {value: "true", label: "Да"},
                        {value: "false", label: "Нет"},
                    ],
                })}

                {renderSelect({
                    form,
                    handleChange,
                    selectFieldSx,
                    label: "Планки и рёбра крыши (п. А.18.4.4)",
                    name: "roof_rails_ribs_present",
                    md: 6,
                    options: [
                        {value: "true", label: "Да"},
                        {value: "false", label: "Нет"},
                    ],
                })}
            </Grid>

            <Typography variant="h6" sx={subsectionTitleSx}>
                Выступающие элементы (ручки дверей и багажника, а также другие элементы, выступающие за наружную поверхность кузова)
            </Typography>

            <Grid container spacing={2} sx={{mb: 3}}>
                {[
                    ["protruding_elements_front_left_mm", "Передняя левая дверь, мм"],
                    ["protruding_elements_front_right_mm", "Передняя правая дверь, мм"],
                    ["protruding_elements_rear_left_mm", "Задняя левая дверь, мм"],
                    ["protruding_elements_rear_right_mm", "Задняя правая дверь, мм"],
                    ["protruding_elements_trunk_mm", "Ручка багажника, мм"],
                ].map(([name, label]) => renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label,
                    name,
                    md: 4,
                }))}

                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Остальные элементы (максимальное значение), мм",
                    name: "protruding_elements_other_mm",
                    md: 6,
                })}

                {/* А.16.2: в техзапись (максимальное значение) и в таблицу для техзаписи; в протоколе всегда «не применяется». */}
                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Эмблемы и другие декоративные объекты, мм",
                    name: "emblems_protrusion_mm",
                    md: 6,
                })}
                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Выступание глушителя за вертикальную проекцию пола, мм",
                    name: "exhaust_pipe_protrusion_mm",
                    md: 6,
                })}
            </Grid>

            <Typography variant="h6" sx={subsectionTitleSx}>
                Светопропускание стекол
            </Typography>

            <Grid container spacing={2} sx={{mb: 3}}>
                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Правое, %",
                    name: "glass_transparency_right_pct",
                    md: 4,
                })}

                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Левое, %",
                    name: "glass_transparency_left_pct",
                    md: 4,
                })}

                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Ветровое, %",
                    name: "glass_transparency_windshield_pct",
                    md: 4,
                })}
            </Grid>

            <Typography variant="h6" sx={subsectionTitleSx}>
                Дополнительные параметры
            </Typography>

            <Grid container spacing={2} sx={{mb: 3}}>
                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Ширина светозащитной полосы, мм",
                    name: "sun_strip_width_mm",
                    md: 6,
                })}

                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Суммарный люфт в Р/У, °",
                    name: "steering_backlash_deg",
                    md: 6,
                })}
            </Grid>

            <Typography variant="h6" sx={subsectionTitleSx}>
                Скорость транспортного средства
            </Typography>

            <Grid container spacing={2} sx={{mb: 3}}>
                {/* По таблице диапазонов скорость задают только 20 или 25 км/ч. */}
                {renderSelect({
                    form,
                    handleChange,
                    selectFieldSx,
                    label: "Заданная скорость по спидометру, км/ч",
                    name: "speed_by_speedometer_kmh",
                    md: 6,
                    options: [
                        {value: "20", label: "20"},
                        {value: "25", label: "25"},
                    ],
                })}

                <Grid size={{xs: 12, md: 6}}>
                    <TextField
                        id="actual_speed_kmh"
                        label="Скорость по прибору, км/ч (расчетная)"
                        value={measuredSpeedKmh}
                        fullWidth
                        slotProps={{input: {readOnly: true}}}
                        sx={textFieldSx}
                    />
                </Grid>
            </Grid>

            {/* У электромобиля нет выхлопа: экологию, шум и дымность не показываем. */}
            {!electric && (
                <>
                <Typography variant="h6" sx={subsectionTitleSx}>
                    Экология и шум
                </Typography>

                <Grid container spacing={2} sx={{mb: 3}}>
                    {renderField({
                        form,
                        handleChange,
                        textFieldSx,
                        label: "Шум на повышенных оборотах, дБА",
                        name: "exhaust_noise_constant_db",
                        md: 6,
                    })}

                    {renderField({
                        form,
                        handleChange,
                        textFieldSx,
                        label: "Шум в режиме замедления, дБА",
                        name: "exhaust_noise_deceleration_db",
                        md: 6,
                    })}

                    {showCo && renderField({
                        form,
                        handleChange,
                        textFieldSx,
                        label: "Min обороты: CO, %",
                        name: "co_min_pct",
                        md: 6,
                    })}

                    {showCo && renderField({
                        form,
                        handleChange,
                        textFieldSx,
                        label: "Max обороты: CO, %",
                        name: "co_max_pct",
                        md: 6,
                    })}

                    {/* Газовые измерения по ТЗ идут после CO. */}
                    {showCo && renderField({
                        form,
                        handleChange,
                        textFieldSx,
                        label: "Диаметр выхлопной трубы, мм",
                        name: "exhaust_pipe_diameter_mm",
                        md: 4,
                    })}

                    {showCo && renderField({
                        form,
                        handleChange,
                        textFieldSx,
                        label: "Скорость потока воздуха, м/с",
                        name: "exhaust_air_flow_speed_ms",
                        md: 4,
                    })}

                    {showCo && (
                        <Grid size={{xs: 12, md: 4}}>
                            <TextField
                                id="gas_sample_volume_l_per_h"
                                label="Объем анализируемой смеси, л/ч (расчетный)"
                                value={gasSampleVolumeLPerH}
                                fullWidth
                                slotProps={{input: {readOnly: true}}}
                                sx={textFieldSx}
                            />
                        </Grid>
                    )}
                </Grid>

                {showLightAbsorption && (
                    <>
                    <Typography variant="h6" sx={subsectionTitleSx}>
                        Коэффициент поглощения света
                    </Typography>

                    <Grid container spacing={2} sx={{mb: 3}}>
                        {renderField({
                            form,
                            handleChange,
                            textFieldSx,
                            label: "Значение 1, м-1",
                            name: "light_absorption_1",
                            md: 2,
                        })}

                        {renderField({
                            form,
                            handleChange,
                            textFieldSx,
                            label: "Значение 2, м-1",
                            name: "light_absorption_2",
                            md: 2,
                        })}

                        {renderField({
                            form,
                            handleChange,
                            textFieldSx,
                            label: "Значение 3, м-1",
                            name: "light_absorption_3",
                            md: 2,
                        })}

                        {renderField({
                            form,
                            handleChange,
                            textFieldSx,
                            label: "Значение 4, м-1",
                            name: "light_absorption_4",
                            md: 2,
                        })}

                        {renderField({
                            form,
                            handleChange,
                            textFieldSx,
                            label: "Значение 5, м-1",
                            name: "light_absorption_5",
                            md: 2,
                        })}

                        {renderField({
                            form,
                            handleChange,
                            textFieldSx,
                            label: "Значение 6, м-1",
                            name: "light_absorption_6",
                            md: 2,
                        })}
                    </Grid>
                    </>
                )}
                </>
            )}

            {!measurementMode && <Typography variant="h6" sx={subsectionTitleSx}>
                Габаритные размеры ТС
            </Typography>}

            {!measurementMode && <Grid container spacing={2} sx={{mb: 3}}>
                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Длина, мм",
                    name: "vehicle_length_mm",
                    md: 4,
                })}

                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Ширина, мм",
                    name: "vehicle_width_mm",
                    md: 4,
                })}

                {renderField({
                    form,
                    handleChange,
                    textFieldSx,
                    label: "Высота, мм",
                    name: "vehicle_height_mm",
                    md: 4,
                })}
            </Grid>}

        </Paper>
    );
}

export default ProtocolInspectionMisc;