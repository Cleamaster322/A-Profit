import Grid from "@mui/material/Grid";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";

import {renderSelect} from "./protocolInspectionHelpers.jsx";

function ProtocolInspectionExperts({
  form,
  handleChange,
  measurers,
  selectFieldSx,
  sectionPaperSx,
  sectionTitleSx,
}) {
  const expertOptions = (measurers || []).map((employee) => ({
    value: String(employee.id),
    label: employee.full_name,
  }));

  return (
    <Paper sx={sectionPaperSx}>
      <Typography variant="h5" sx={sectionTitleSx}>
        Эксперты
      </Typography>
      <Grid container spacing={2}>
        {renderSelect({
          form,
          handleChange,
          selectFieldSx,
          label: "Эксперт ИЛ 1 (ФИО)",
          name: "expert_1",
          md: 6,
          options: expertOptions,
        })}
        {renderSelect({
          form,
          handleChange,
          selectFieldSx,
          label: "Эксперт ИЛ 2 (ФИО)",
          name: "expert_2",
          md: 6,
          options: expertOptions,
        })}
      </Grid>
    </Paper>
  );
}

export default ProtocolInspectionExperts;
